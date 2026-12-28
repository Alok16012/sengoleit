import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Table, Thead, Tbody, Th, Td, Tr } from './ui/Table'
import Button from './ui/Button'
import DateInput from './ui/DateInput'
import { Notice } from './ui/FormBits'
import { Printer, Eye, Check, Search } from 'lucide-react'
import { fetchAllRows } from '../utils/fetchAllRows'
import { DOC, docKey } from '../utils/printDocs'
import { openPrintJobWindow, fillPrintJob, printConsolidated } from '../utils/printJob'
import { certTitle, detailLines, errorText, recordCertificatePrints, todayLocal } from '../utils/certificates'
import { formatDate } from '../utils/formatDate'
import { useAuth } from '../context/AuthContext'

const TYPE = { PROVISIONAL: DOC.PROVISIONAL, MIGRATION_TC: DOC.MIGRATION, DEGREE: DOC.DEGREE }
const declared = r => r.status && r.status !== 'Pending'

async function fetchVerified() {
  const { data, error } = await fetchAllRows(() => supabase.from('certificate_applications')
    .select('*, students(id, student_name, gender, mobile_no, enrollment_no, programme_id, session_id, programs(program_name, duration), centers(center_name, center_code))')
    .eq('status', 'Approved').order('decided_at', { ascending: false }).order('id'))
  if (error) return { error }
  const rows = (data || []).filter(a => a.students)
  const ids = [...new Set(rows.map(a => a.student_id))]
  const results = {}, records = {}
  for (let i = 0; i < ids.length; i += 100) {
    const part = ids.slice(i, i + 100)
    const [res, rec] = await Promise.all([
      fetchAllRows(() => supabase.from('student_results').select('*').in('student_id', part).order('id')),
      fetchAllRows(() => supabase.from('print_documents').select('*').in('student_id', part).order('id')),
    ])
    if (res.error || rec.error) return { error: res.error || rec.error }
    for (const r of res.data) (results[r.student_id] ||= []).push(r)
    for (const r of rec.data) records[docKey(r.student_id, r.doc_type, r.semester)] = r
  }
  return { rows, results, records }
}

// Exam Section → Print → Other: certificates applied for through Apply Now,
// once the Account Dept has verified the payment.
export default function CertificatePrints({ onCount, onPrinted }) {
  const { may } = useAuth()
  const [d, setD] = useState(null)      // { rows, results, records }
  const [err, setErr] = useState('')
  const [show, setShow] = useState('pending')
  const [search, setSearch] = useState('')
  const [issueDate, setIssueDate] = useState(todayLocal)
  const [notice, setNotice] = useState(null)

  const take = (x) => {
    if (x.error) { setErr(errorText(x.error)); setD({ rows: [], results: {}, records: {} }); return }
    setD(x)
    onCount?.(x.rows.filter(a => !a.print_count).length)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchVerified().then(take) }, [])

  // The marks on the final certificates (division, passing year) come from the
  // semesters sent to Print, so every declared one must have been sent.
  function notReady(a) {
    if (a.certificate === 'DUPLICATE_MARKSHEET' || a.details?.doc_type === DOC.MARKSHEET) return ''
    const res = d.results[a.student_id] || []
    const total = Number(a.students.programs?.duration) || 0
    for (let n = 1; n <= total; n++) {
      const r = res.find(x => Number(x.semester) === n)
      if (!r || !declared(r)) return `Sem ${n} result is not declared`
      if (!r.print_forwarded_at) return `Send the Sem ${n} result to Print first (Result tab)`
    }
    return ''
  }

  // ── Printing ──
  // The print window asks what printed and reports it here, against the job.
  const jobs = useRef({})               // jobId → { app, win, date }
  async function record(app, jobId, date) {
    try {
      await recordCertificatePrints([app.id], jobId)
      const type = TYPE[app.certificate]
      // The first Date of Issue is kept; the function leaves a later one alone.
      if (type) await supabase.rpc('set_print_issue_dates', { p_items: [{ student_id: app.student_id, doc_type: type, issue_date: date || todayLocal() }] })
      take(await fetchVerified())
      onPrinted?.()
      const text = `${certTitle(app)} of ${app.students.student_name} recorded as printed.`
      setNotice({ tone: 'ok', text })
      return { ok: true, message: text }
    } catch (e) {
      setNotice({ tone: 'error', text: `Not recorded: ${e.message}` })
      return { ok: false, message: `Not recorded: ${e.message}` }
    }
  }
  const recordRef = useRef(null)
  useEffect(() => { recordRef.current = record })
  useEffect(() => {
    async function onMessage(e) {
      const m = e.data
      const job = m && m.type === 'sog-print-job' ? jobs.current[m.jobId] : null
      if (!job || e.source !== job.win || !Array.isArray(m.items)) return
      const need = job.app.semesters?.length || 1
      const res = m.items.length < need
        ? { ok: false, message: 'Tick every marksheet of this application — they are recorded together.' }
        : await recordRef.current(job.app, m.jobId, job.date)
      try { e.source.postMessage({ type: 'sog-print-job-recorded', jobId: m.jobId, ...res }, '*') } catch { /* closed */ }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  function print(a) {
    setNotice(null)
    const s = a.students
    const results = d.results[a.student_id] || []
    if (a.certificate === 'TRANSCRIPT') { printConsolidated(s, results, { title: 'Transcript Certificate' }); return }
    const doc = (doc_type, semester = 0) => {
      const rec = d.records[docKey(s.id, doc_type, semester)]
      return { key: docKey(s.id, doc_type, semester), student_id: s.id, doc_type, semester, count: Number(rec?.print_count) || 0, record: rec, result: null }
    }
    const docs = a.certificate === 'DUPLICATE_MARKSHEET'
      ? [...a.semesters].sort((x, y) => x - y).map(n => doc(DOC.MARKSHEET, n))
      : a.certificate === 'CORRECTION' ? [doc(a.details.doc_type, a.details.semester)] : [doc(TYPE[a.certificate])]
    const title = `${certTitle(a)} — ${s.student_name || ''}`
    const win = openPrintJobWindow(title)
    if (!win) return
    const jobId = crypto.randomUUID()
    jobs.current[jobId] = { app: a, win, date: issueDate }
    fillPrintJob(win, docs.map(x => ({
      student: s, doc: x, results,
      issueDate: x.record?.issue_date ? String(x.record.issue_date).slice(0, 10) : undefined,
    })), { jobId, title, issueDate: issueDate || undefined })
      .catch(e => { try { win.document.body.textContent = 'Could not prepare the document: ' + (e?.message || e) } catch { /* closed */ } })
  }

  if (!d) return <p className="text-center text-gray-400 text-sm py-12">Loading…</p>

  const q = search.trim().toLowerCase()
  const found = d.rows.filter(a => !q || [a.students.student_name, a.students.enrollment_no, a.students.mobile_no,
    a.students.centers?.center_name, a.students.centers?.center_code, certTitle(a)].filter(Boolean).join(' ').toLowerCase().includes(q))
  const inTab = k => found.filter(a => (k === 'pending' ? !a.print_count : a.print_count > 0))
  const list = inTab(show)

  return (
    <>
      {err && <div className="mb-4"><Notice tone="warn">{err}</Notice></div>}
      {notice && <div className="mb-4"><Notice tone={notice.tone}>{notice.text}</Notice></div>}
      <div className="flex flex-wrap items-center gap-3 mb-3">
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
          {[['pending', 'To Print'], ['printed', 'Printed']].map(([k, l]) => (
            <button key={k} onClick={() => setShow(k)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold ${show === k ? 'bg-white text-[#933d18] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
              {l} <span className="ml-1 text-xs text-gray-400">({inTab(k).length})</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student, center, certificate..."
            className="pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm w-72 focus:outline-none focus:border-[#933d18] bg-white" />
        </div>
        {may('exam_section.print') && (
          <div className="flex items-center gap-1.5 ml-auto">
            <span className="text-xs font-semibold text-gray-500 whitespace-nowrap">Certificate Date of Issue:</span>
            <div className="w-32"><DateInput value={issueDate} onChange={e => setIssueDate(e.target.value)} /></div>
          </div>
        )}
      </div>
      <Table stickyScroll>
        <Thead>
          <tr><Th>#</Th><Th>Student</Th><Th>Programme</Th><Th>Center</Th><Th>Enrollment No.</Th><Th>Certificate</Th><Th>Applied</Th><Th>Payment Verified</Th><Th>Printed</Th><Th>Action</Th></tr>
        </Thead>
        <Tbody>
          {list.length === 0 ? (
            <Tr><Td colSpan={10} className="text-center text-gray-400 py-12">{q ? 'Nothing matches your search' : show === 'pending' ? 'No verified certificate is waiting to be printed' : 'Nothing printed yet'}</Td></Tr>
          ) : list.map((a, i) => {
            const hold = notReady(a)
            return (
              <Tr key={a.id}>
                <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                <Td><p className="font-semibold text-gray-900">{a.students.student_name}</p><p className="text-xs text-gray-400">{a.students.mobile_no || ''}</p></Td>
                <Td className="text-gray-500 text-xs min-w-[130px] whitespace-normal">{a.students.programs?.program_name || '—'}</Td>
                <Td className="text-gray-700 text-xs">{a.students.centers?.center_name || '—'}</Td>
                <Td className="font-mono text-xs font-bold text-emerald-700">{a.students.enrollment_no || '—'}</Td>
                <Td className="font-semibold text-gray-800 "><p className="whitespace-nowrap">{certTitle(a)}</p>{detailLines(a).map(l => <p key={l} className="text-[11px] font-normal text-gray-500 max-w-[260px] whitespace-normal break-words">{l}</p>)}{a.certificate === 'CORRECTION' && !a.print_count && <p className="text-[11px] font-normal text-amber-700">Correct the record first, then print.</p>}</Td>
                <Td className="text-xs text-gray-500 whitespace-nowrap">{formatDate(a.created_at)}<p className="text-gray-400">by {a.applied_by}</p></Td>
                <Td className="text-xs text-gray-500 whitespace-nowrap">{formatDate(a.decided_at)}<p className="text-gray-400">{a.decided_by || ''}</p></Td>
                <Td className="text-xs whitespace-nowrap">{a.print_count ? <><b className="text-emerald-700">{formatDate(a.first_printed_at)}</b>{a.print_count > 1 && <p className="text-amber-700">{a.print_count} times</p>}</> : <span className="text-gray-400">Not printed</span>}</Td>
                <Td>
                  {hold ? <p className="text-[11px] text-amber-700 max-w-[160px] whitespace-normal">{hold}</p> : may('exam_section.print') ? (
                    <div className="flex gap-1">
                      <Button size="xs" variant={a.print_count ? 'outline' : 'primary'} onClick={() => print(a)}>{a.print_count ? <><Eye size={11} /> View / Reprint</> : <><Printer size={11} /> Print</>}</Button>
                      {/* Its window prints on its own and reports nothing back. */}
                      {a.certificate === 'TRANSCRIPT' && !a.print_count && (
                        <Button size="xs" variant="success" onClick={() => window.confirm(`Mark the Transcript of ${a.students.student_name} as printed?`) && record(a, null)}><Check size={11} /> Mark Printed</Button>
                      )}
                    </div>
                  ) : <span className="text-gray-300 text-xs">—</span>}
                </Td>
              </Tr>
            )
          })}
        </Tbody>
      </Table>
    </>
  )
}
