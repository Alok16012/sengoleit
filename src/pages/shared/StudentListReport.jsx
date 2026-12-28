import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import { Search, Download, FileX, Edit, FileText, CreditCard, ClipboardList, Send, Lock } from 'lucide-react'
import { generateStudentPDF } from '../../utils/generateStudentPDF'
import { phdDocVisible, ID_CARD_DOC } from '../../utils/isPhdStudent'
import { generateIDCard, generateRegistrationCertificate, generateOfferLetter, generateEntranceClearance, generateHallTicket, isPhdProgram } from '../../utils/generateStudentCards'
import { admitCardsForMany } from '../../utils/semesterAdmitCards'
import { resolveStudentDocUrls } from '../../utils/resolveStudentDocs'
import { formatDate } from '../../utils/formatDate'
import DateRange from '../../components/ui/DateRange'
import ExportButtons from '../../components/ExportButtons'
import { inDateRange, dateRangeText } from '../../utils/dateRange'
import { computeCumulativeCourseFee, holdAmount } from '../../utils/courseFee'
import { letterOptsFor } from '../../utils/letterSettings'
import AdmitCardListModal from '../../components/AdmitCardListModal'
import ForwardStudentModal from '../../components/ForwardStudentModal'

// A Ph.D candidate's ID card the Research Dept has hidden (Hide / Unhide).
const idHidden = s => isPhdProgram(s.programs?.program_name) && !phdDocVisible(s, ID_CARD_DOC)

const STATUS_META = {
  Pending:    { color: 'amber',   label: 'Pending Students',    desc: 'Forms submitted — not yet forwarded to the Document Dept.' },
  Hold:       { color: 'indigo',  label: 'Hold Students',       desc: 'Sent back for correction by the Document Dept.' },
  Forwarding: { color: 'blue',    label: 'Forwarding Students', desc: 'Forwarded by the center — under Document / Account Dept. processing' },
  Approved:   { color: 'emerald', label: 'Approved Students',   desc: 'Entire process complete — Admission confirmed' },
  Rejected:   { color: 'red',     label: 'Rejected Students',   desc: 'Application has been rejected' },
}

export default function StudentListReport({ status }) {
  const { user, profile } = useAuth()
  const navigate = useNavigate()
  const role = profile?.role || user?.user_metadata?.role || 'center'
  const editBase = role === 'super_center' ? '/super-center' : role === 'admin' ? '/admin' : '/center'
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [range, setRange] = useState({ from: '', to: '' })   // by Submitted On
  const [downloading, setDownloading] = useState(null)
  const [myCenterId, setMyCenterId] = useState(null)
  const [forwardStudent, setForwardStudent] = useState(null)   // whose forward window is open
  // Every issued (and, for a centre, released) semester card, keyed by
  // student id — lets the Admit Card action open a picker instead of always
  // downloading just the latest semester.
  const [admitCards, setAdmitCards] = useState({})
  const [admitListStudent, setAdmitListStudent] = useState(null)
  // Released semester results, keyed `${student}__${semester}`. RLS already
  // limits a centre to its own students' released rows.
  // What each forwarded student's hold SHOULD be today, keyed by student id.
  // fee_held is a snapshot taken at forward time; once a further semester's
  // exams finish the fee due grows and that snapshot is short, so the list
  // shows the shortfall instead of quietly under-reporting the fee.
  const [holdDue, setHoldDue] = useState({})

  const meta = STATUS_META[status] || { color: 'gray', label: status + ' Students', desc: '' }

  useEffect(() => {
    if (!user) return
    supabase.from('centers').select('id').eq('email', user.email).single()
      .then(({ data: cd }) => {
        if (!cd) return
        setMyCenterId(cd.id)
        fetchStudents(cd.id)
      })
  }, [user, status])

  async function fetchStudents(centerId) {
    setLoading(true)

    let centerIds = [centerId]

    if (role === 'super_center') {
      const { data: subCenters } = await supabase
        .from('centers')
        .select('id')
        .eq('super_center_id', centerId)
      centerIds = [centerId, ...(subCenters || []).map(c => c.id)]
    }

    let q = supabase
      .from('students')
      .select('id, student_name, enrollment_no, registration_no, admission_number, semester_year, mobile_no, gender, status, remarks, submitted_by, created_at, doc_verified_at, forwarded_at, admit_card_released_at, exam_result_status, exam_result_obtained_marks, exam_result_total_marks, exam_result_marksheet_url, exam_result_declared_at, exam_result_remarks, fee_held, coupon_discount, course_coupon_discount, course_coupon_code, fee_sharing_pct, center_id, programme_id, session_id, programs(program_name, semester_year, duration), academic_sessions(session_name), centers(id, center_name, center_code, virtual_balance, is_staging)')
      .in('center_id', centerIds)
      .not('is_hidden', 'is', true)   // students hidden by admin must not show to centers

    // Stage routing:
    //  - Pending   : submitted by center, NOT yet forwarded (forwarded_at null).
    //  - Forwarding: forwarded by center & still in processing — either awaiting
    //                Document Dept. verification (status Pending + forwarded_at set)
    //                or doc-verified & sent to Account Dept. (status Hold + doc_verified_at set).
    //  - Hold      : Document Dept. sent it back for correction (status Hold + doc_verified_at null).
    if (status === 'Pending') {
      q = q.eq('status', 'Pending').is('forwarded_at', null)
    } else if (status === 'Forwarding') {
      q = q.or('and(status.eq.Pending,forwarded_at.not.is.null),and(status.eq.Hold,doc_verified_at.not.is.null)')
    } else if (status === 'Hold') {
      q = q.eq('status', 'Hold').is('doc_verified_at', null)
    } else {
      q = q.eq('status', status)
    }

    const { data: students } = await q.order('created_at', { ascending: false })

    // Staging-center students are admin-managed drafts (entered for Transfer &
    // Forward) — they must not appear in the CENTER portal's own lists.
    let rows = role === 'center'
      ? (students || []).filter(s => !s.centers?.is_staging)
      : (students || [])

    // Ph.D publication flags live behind add_phd_portal_flow.sql. They are read
    // in a separate query so a database without that migration still lists
    // students normally — the flags simply stay undefined.
    if (rows.length) {
      // hall_ticket_active is newer still (add_hall_ticket.sql) — retry without
      // it so the older flags keep working on a partially migrated database.
      let { data: flags, error: flagsErr } = await supabase
        .from('students')
        .select('id, hall_ticket_active, offer_letter_active, entrance_letter_active, result_released_at')
        .in('id', rows.map(r => r.id))
      if (flagsErr) {
        ;({ data: flags } = await supabase
          .from('students')
          .select('id, offer_letter_active, entrance_letter_active, result_released_at')
          .in('id', rows.map(r => r.id)))
      }
      if (flags) {
        const byId = Object.fromEntries(flags.map(f => [f.id, f]))
        rows = rows.map(r => ({ ...r, ...(byId[r.id] || {}) }))
      }
      // Hide / Unhide of the ID card (add_phd_doc_visibility.sql) — read apart
      // so an older database keeps the flags above.
      const { data: vis } = await supabase.from('students').select('id, phd_doc_visible').in('id', rows.map(r => r.id))
      if (vis) {
        const visById = Object.fromEntries(vis.map(v => [v.id, v.phd_doc_visible || {}]))
        rows = rows.map(r => ({ ...r, phd_doc_visible: visById[r.id] || {} }))
      }
    }
    setData(rows)
    setLoading(false)
    loadHoldsDue(rows)
    // null = add_semester_admit_cards.sql not run yet. RLS already limits a
    // centre to its students' RELEASED cards, so no extra filtering is needed
    // here — an unreleased (hidden) semester simply never comes back.
    setAdmitCards(await admitCardsForMany(rows.map(r => r.id)))
  }

  // Recompute today's required hold for every student whose fee is still held.
  // Students on the same centre + programme + session + entry semester share a
  // fee, so the calculation is done once per distinct combination, not once per
  // row. The CENTRE is part of the key because the fee is now net of that
  // centre's commission — two centres on the same programme owe different
  // amounts, and grouping without it would quote one centre's fee for both.
  async function loadHoldsDue(rows) {
    const held = rows.filter(r => Number(r.fee_held || 0) > 0)
    if (!held.length) { setHoldDue({}); return }
    const groups = {}
    held.forEach(r => {
      const key = `${r.center_id}|${r.fee_sharing_pct}|${r.programme_id}|${r.session_id}|${r.semester_year}`
      ;(groups[key] ||= []).push(r)
    })
    const next = {}
    await Promise.all(Object.values(groups).map(async members => {
      const s = members[0]
      const { courseFee, entryHold } = await computeCumulativeCourseFee({
        programme_id: s.programme_id,
        session_id: s.session_id,
        semester_year: s.semester_year,
        semYear: s.programs?.semester_year,
        duration: s.programs?.duration,
        programName: s.programs?.program_name,
        center_id: s.center_id,
        sharing_pct: s.fee_sharing_pct,
      })
      // The coupon is per student, so only the course fee is shared.
      members.forEach(m => { next[m.id] = holdAmount(courseFee, m.coupon_discount, m.course_coupon_discount, entryHold) })
    }))
    setHoldDue(next)
  }

  async function handleDownload(studentId) {
    setDownloading(studentId)
    const { data: s } = await supabase
      .from('students')
      .select('*, programs(program_name), academic_sessions(session_name), centers(center_name, center_code), departments(name), study_modes(mode_name)')
      .eq('id', studentId)
      .single()
    if (s) {
      const resolved = await resolveStudentDocUrls(s)
      generateStudentPDF(resolved, resolved.programs?.program_name, resolved.academic_sessions?.session_name, resolved.centers?.center_name)
    }
    setDownloading(null)
  }

  // Registration Certificate / ID Card / Admit Card for enrolled students.
  async function handleCard(studentId, type) {
    setDownloading(`${studentId}-${type}`)
    const { data: s } = await supabase
      .from('students')
      .select('*, programs(program_name, duration, complete_duration, semester_year), academic_sessions(session_name, start_date), centers(center_name, center_code), departments(name), study_modes(mode_name)')
      .eq('id', studentId)
      .single()
    if (s) {
      const resolved = await resolveStudentDocUrls(s)
      if (type === 'reg') generateRegistrationCertificate(resolved)
      else if (type === 'id') generateIDCard(resolved)
      // Reuse the Ref. No. / dates the Research Dept issued for these letters.
      else if (type === 'hall') generateHallTicket(resolved, await letterOptsFor(studentId, 'Hall Ticket', resolved.session_id))
      else if (type === 'offer') generateOfferLetter(resolved, await letterOptsFor(studentId, 'Offer Letter', resolved.session_id))
      else if (type === 'entrance') generateEntranceClearance(resolved, await letterOptsFor(studentId, 'Entrance Certificate', resolved.session_id))
    }
    setDownloading(null)
  }

  const filtered = data.filter(s =>
    `${s.student_name} ${s.enrollment_no} ${s.mobile_no} ${s.admission_number}`.toLowerCase().includes(search.toLowerCase())
    && inDateRange(s.created_at, range)
  )
  const narrowed = !!(search || range.from || range.to)
  const semLabel = s => (s.semester_year
    ? `${String(s.semester_year).replace(/\s*(semesters?|sems?|years?)\s*/gi, '').trim() || s.semester_year} ${s.programs?.semester_year === 'Year' ? 'Year' : 'Sem'}`
    : '')

  const colorMap = {
    amber:   { bg: 'bg-amber-50',   border: 'border-amber-200',   text: 'text-amber-700',   count: 'bg-amber-500' },
    indigo:  { bg: 'bg-indigo-50',  border: 'border-indigo-200',  text: 'text-indigo-700',  count: 'bg-indigo-500' },
    blue:    { bg: 'bg-blue-50',    border: 'border-blue-200',    text: 'text-blue-700',    count: 'bg-blue-500' },
    emerald: { bg: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700', count: 'bg-emerald-500' },
    red:     { bg: 'bg-red-50',     border: 'border-red-200',     text: 'text-red-700',     count: 'bg-red-500' },
    gray:    { bg: 'bg-gray-50',    border: 'border-gray-200',    text: 'text-gray-700',    count: 'bg-gray-500' },
  }
  const c = colorMap[meta.color]

  return (
    <div className="p-6">
      <PageHeader title={meta.label} subtitle={meta.desc} />

      {/* Count banner */}
      <div className={`${c.bg} ${c.border} border rounded-2xl p-4 mb-5 flex items-center gap-4`}>
        <div className={`${c.count} text-white text-2xl font-black w-14 h-14 rounded-xl flex items-center justify-center shrink-0`}>
          {loading ? '…' : data.length}
        </div>
        <div>
          <p className={`font-bold text-base ${c.text}`}>{data.length} {meta.label}</p>
          <p className="text-xs text-gray-500 mt-0.5">{meta.desc}</p>
        </div>
      </div>

      {/* Search */}
      <div className="mb-4 flex flex-wrap items-end gap-3">
      <div className="relative w-full max-w-sm">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input
          className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white"
          placeholder="Search by name, mobile, admission no..."
          value={search}
          onChange={e => setSearch(e.target.value)}
        />
      </div>
      <DateRange label="Submitted From" value={range} onChange={setRange} />
      <ExportButtons className="ml-auto" title={meta.label} filename={meta.label.toLowerCase().replace(/\W+/g, '-')} rows={filtered}
        meta={[...(search.trim() ? [`Search: ${search.trim()}`] : []), ...dateRangeText('Submitted', range)]}
        columns={[
          { header: 'Student Name', value: s => s.student_name || '' },
          { header: 'Gender', value: s => s.gender || '' },
          { header: 'Application No', value: s => s.admission_number || '' },
          ...(status === 'Approved' ? [{ header: 'Enrollment No', value: s => s.enrollment_no || '' }] : []),
          { header: 'Program', value: s => s.programs?.program_name || '' },
          { header: 'Sem / Year', value: semLabel },
          { header: 'Session', value: s => s.academic_sessions?.session_name || '' },
          ...(role === 'super_center' ? [{ header: 'Center', value: s => s.centers?.center_name || '' }] : []),
          { header: 'Mobile', value: s => s.mobile_no || '' },
          { header: 'Submitted On', value: s => (s.created_at ? formatDate(s.created_at) : '') },
          { header: 'Remarks', value: s => s.remarks || '' },
          { header: 'Status', value: s => (s.status === 'Hold' ? (s.doc_verified_at ? 'Awaiting Account Dept.' : 'Sent back for correction') : s.status || '') },
        ]} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : filtered.length === 0 ? (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-16 flex flex-col items-center justify-center text-center">
          <div className={`w-14 h-14 ${c.bg} rounded-2xl flex items-center justify-center mb-3`}>
            <FileX size={26} className={c.text} />
          </div>
          <p className="font-bold text-gray-700">{narrowed ? 'No results found' : `No ${status} students`}</p>
          <p className="text-xs text-gray-400 mt-1">
            {narrowed ? 'Try changing your search or dates' : `No students are in ${status} status yet`}
          </p>
        </div>
      ) : (
        <Table className={status === 'Approved' ? 'min-w-[1480px]' : 'min-w-[1000px]'}>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Student Name</Th>
              <Th>Application No</Th>
              {status === 'Approved' && <Th>Enrollment No</Th>}
              {status === 'Approved' && <Th>Registration / Application No</Th>}
              <Th>Program</Th>
              <Th>Sem / Year</Th>
              <Th>Session</Th>
              {role === 'super_center' && <Th>Center</Th>}
              <Th>Mobile</Th>
              <Th>Submitted On</Th>
              {(status === 'Rejected' || status === 'Hold' || status === 'Forwarding' || status === 'Approved') &&<Th>Remarks</Th>}
              <Th>Status</Th>
              <Th>{status === 'Approved' ? 'Downloads' : 'Download'}</Th>
            </tr>
          </Thead>
          <Tbody>
            {filtered.map((s, i) => (
              <Tr key={s.id}>
                <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                <Td>
                  <p className="font-semibold text-gray-900">{s.student_name}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{s.gender}</p>
                </Td>
                <Td>
                  {s.admission_number
                    ? <span className="font-mono text-xs font-bold text-[#933d18]">{s.admission_number}</span>
                    : <span className="text-xs text-gray-300">—</span>}
                </Td>
                {status === 'Approved' && (
                  <Td>
                    {s.enrollment_no
                      ? <span className="font-mono text-xs font-bold text-emerald-700">{s.enrollment_no}</span>
                      : <span className="text-xs text-gray-300">—</span>}
                  </Td>
                )}
                {status === 'Approved' && (
                  <Td>
                    {(s.registration_no || s.admission_number)
                      ? <span className="font-mono text-xs font-bold text-indigo-700">{s.registration_no || s.admission_number}</span>
                      : <span className="text-xs text-gray-300">—</span>}
                  </Td>
                )}
                <Td className="text-gray-500 text-xs whitespace-nowrap">{s.programs?.program_name || '—'}</Td>
                <Td className="text-gray-500 text-xs whitespace-nowrap">
                  {semLabel(s) || '—'}
                </Td>
                <Td className="text-gray-500 text-xs">{s.academic_sessions?.session_name || '—'}</Td>
                {role === 'super_center' && (
                  <Td>
                    <p className="text-xs font-medium text-gray-700">{s.centers?.center_name || '—'}</p>
                    {s.centers?.id === myCenterId && (
                      <span className="text-[10px] bg-purple-50 text-purple-600 font-bold px-1.5 py-0.5 rounded-full">Mine</span>
                    )}
                  </Td>
                )}
                <Td className="text-gray-500">{s.mobile_no || '—'}</Td>
                <Td className="text-gray-400 text-xs">
                  {formatDate(s.created_at)}
                </Td>
                {(status === 'Rejected' || status === 'Hold' || status === 'Forwarding' || status === 'Approved') &&(
                  <Td className="text-xs max-w-[240px] align-top" title={s.remarks}>
                    {s.remarks
                      ? <span className={`whitespace-pre-line break-words ${status === 'Rejected' ? 'text-red-600 font-medium' : 'text-gray-500'}`}>{s.remarks}</span>
                      : <span className="text-gray-300">—</span>}
                  </Td>
                )}
                <Td>
                  <Badge status={s.status?.toLowerCase()}>{s.status}</Badge>
                  {s.status === 'Hold' && (
                    <p className={`text-[10px] font-semibold mt-0.5 ${s.doc_verified_at ? 'text-indigo-500' : 'text-amber-600'}`}>
                      {s.doc_verified_at ? 'Awaiting Account Dept.' : 'Sent back for correction'}
                    </p>
                  )}
                  {s.status === 'Pending' && s.forwarded_at && (() => {
                    const heldNow = Number(s.fee_held || 0)
                    const due = holdDue[s.id]
                    const shortfall = due == null ? 0 : Math.max(due - heldNow, 0)
                    return (
                      <>
                        <p className="text-[10px] font-semibold mt-0.5 text-blue-600 flex items-center gap-0.5">
                          <Lock size={9} /> ₹{heldNow.toLocaleString('en-IN')} held
                        </p>
                        {shortfall > 0 && (
                          <p className="text-[10px] font-semibold text-amber-600"
                            title={`A further semester's fee has fallen due since this student was forwarded. ₹${due.toLocaleString('en-IN')} is now required; the ₹${shortfall.toLocaleString('en-IN')} difference is deducted from the wallet when the Account Dept. approves.`}>
                            + ₹{shortfall.toLocaleString('en-IN')} due on approval
                          </p>
                        )}
                      </>
                    )
                  })()}
                </Td>
                <Td>
                  <div className="flex items-center gap-1 flex-nowrap whitespace-nowrap">
                    {status === 'Pending' && role !== 'admin' && !s.forwarded_at && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setForwardStudent(s)}
                        title={s.centers?.is_staging ? 'Transfer to a center & forward (holds the fee from that center)' : 'Forward to Document Dept. (holds the full fee)'}
                      >
                        <Send size={14} className="text-blue-600" />
                        <span className="text-xs ml-1 text-blue-600">{s.centers?.is_staging ? 'Transfer' : 'Forward'}</span>
                      </Button>
                    )}
                    {s.status === 'Hold' && !s.doc_verified_at && role !== 'admin' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => navigate(`${editBase}/students/edit/${s.id}`)}
                        title="Correct & resubmit"
                      >
                        <Edit size={14} className="text-amber-600" />
                        <span className="text-xs ml-1 text-amber-600">Correct</span>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDownload(s.id)}
                      disabled={downloading === s.id}
                      title="Download Admission Form PDF"
                    >
                      <Download size={14} className={downloading === s.id ? 'animate-pulse text-[#933d18]' : 'text-gray-500'} />
                      <span className="text-xs ml-1">{downloading === s.id ? '...' : 'Form'}</span>
                    </Button>
                    {s.status === 'Approved' && (
                      <>
                        {!isPhdProgram(s.programs?.program_name) && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleCard(s.id, 'reg')}
                            disabled={downloading === `${s.id}-reg`}
                            title="Download Registration Certificate"
                          >
                            <FileText size={14} className={downloading === `${s.id}-reg` ? 'animate-pulse text-[#933d18]' : 'text-indigo-600'} />
                            <span className="text-xs ml-1 text-indigo-600">{downloading === `${s.id}-reg` ? '...' : 'Reg Card'}</span>
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => handleCard(s.id, 'id')}
                          disabled={!s.enrollment_no || idHidden(s) || downloading === `${s.id}-id`}
                          title={idHidden(s) ? 'ID card not released by the Research Dept yet' : s.enrollment_no ? 'Download ID Card' : 'ID card is issued after the Enrollment Number is generated'}
                        >
                          <CreditCard size={14} className={downloading === `${s.id}-id` ? 'animate-pulse text-[#933d18]' : 'text-emerald-600'} />
                          <span className="text-xs ml-1 text-emerald-600">{downloading === `${s.id}-id` ? '...' : 'ID Card'}</span>
                        </Button>
                        {isPhdProgram(s.programs?.program_name) && (
                          <>
                            <Button size="sm" variant="ghost" onClick={() => handleCard(s.id, 'hall')} disabled={!s.hall_ticket_active || downloading === `${s.id}-hall`} title={s.hall_ticket_active ? 'Download Ph.D Entrance Exam Hall Ticket' : 'Hall ticket not released by the Research Dept yet'}>
                              <FileText size={14} className={downloading === `${s.id}-hall` ? 'animate-pulse text-[#933d18]' : 'text-[#933d18]'} />
                              <span className="text-xs ml-1 text-[#933d18]">{downloading === `${s.id}-hall` ? '...' : 'Hall Ticket'}</span>
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => handleCard(s.id, 'offer')} disabled={!s.offer_letter_active || downloading === `${s.id}-offer`} title={s.offer_letter_active ? 'Download Ph.D Offer Letter' : 'Offer letter not released by the Research Dept yet'}>
                              <FileText size={14} className={downloading === `${s.id}-offer` ? 'animate-pulse text-[#933d18]' : 'text-[#933d18]'} />
                              <span className="text-xs ml-1 text-[#933d18]">{downloading === `${s.id}-offer` ? '...' : 'Offer Letter'}</span>
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => handleCard(s.id, 'entrance')} disabled={!s.entrance_letter_active || downloading === `${s.id}-entrance`} title={s.entrance_letter_active ? 'Download Ph.D Entrance Clearance Certificate' : 'Entrance certificate not released by the Research Dept yet'}>
                              <FileText size={14} className={downloading === `${s.id}-entrance` ? 'animate-pulse text-[#933d18]' : 'text-[#933d18]'} />
                              <span className="text-xs ml-1 text-[#933d18]">{downloading === `${s.id}-entrance` ? '...' : 'Entrance Clr.'}</span>
                            </Button>
                          </>
                        )}
                        {/* admit_card_released_at is the old single-flag release
                            and stays untouched by the per-semester flow, so a
                            student with released semester cards but no flag
                            would otherwise show no button at all — check both. */}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setAdmitListStudent(s)}
                          disabled={!s.admit_card_released_at && !(admitCards?.[s.id]?.length > 0)}
                          title={s.admit_card_released_at || admitCards?.[s.id]?.length > 0 ? 'Admit Card — all issued semesters' : 'Admit card not released by the Exam Section yet'}
                        >
                          <ClipboardList size={14} className="text-[#933d18]" />
                          <span className="text-xs ml-1 text-[#933d18]">Admit Card</span>
                        </Button>
                        {/* No Result here. The university issues results; a centre does
                            not see them in its portal, so no button and no result data
                            are fetched for this list. */}
                      </>
                    )}
                  </div>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {forwardStudent && (
        <ForwardStudentModal student={forwardStudent} onClose={() => setForwardStudent(null)}
          onDone={() => { setForwardStudent(null); fetchStudents(myCenterId) }} />
      )}

      {admitListStudent && (
        <AdmitCardListModal student={admitListStudent} onClose={() => setAdmitListStudent(null)} />
      )}
    </div>
  )
}
