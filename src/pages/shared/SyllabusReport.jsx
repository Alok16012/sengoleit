import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import PageHeader from '../../components/ui/PageHeader'
import { SearchableSelect } from '../../components/ui/SearchSelect'
import { BookMarked, ChevronDown, Download, FileText } from 'lucide-react'
import { formatDate } from '../../utils/formatDate'
import { fetchAllRows } from '../../utils/fetchAllRows'
import { programLabel } from '../../utils/programLabel'

const semName = r => (r.semester ? `Semester ${r.semester}` : 'Course')

// Read-only syllabus viewer for centers / super centers: pick a session, then
// one of the programmes the admin has put a syllabus up for in that session,
// and see its semester-wise papers plus the course PDF if one was uploaded.
export default function SyllabusReport() {
  const [programs, setPrograms] = useState([])
  const [sessions, setSessions] = useState([])
  // One { program_id, session_id } per syllabus row or PDF; no session_id =
  // the syllabus is for every session. null until loaded.
  const [published, setPublished] = useState(null)
  const [failed, setFailed] = useState(false)
  const [programId, setProgramId] = useState('')
  const [sessionId, setSessionId] = useState('')
  const [rows, setRows] = useState([])
  const [pdfUrl, setPdfUrl] = useState('')
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState([])   // semesters shown; the rest are just a heading

  useEffect(() => {
    supabase.from('academic_sessions').select('id, session_name, status').order('start_date', { ascending: true, nullsFirst: false }).order('session_name')
      .then(({ data }) => setSessions((data || []).filter(s => (s.status || 'Active').toLowerCase() !== 'inactive')))
    Promise.all([
      fetchAllRows(() => supabase.from('programs').select('id, program_name, complete_duration, phd_school').order('program_name').order('phd_school').order('id')),
      fetchAllRows(() => supabase.from('syllabus_subjects').select('program_id, session_id').order('id')),
      fetchAllRows(() => supabase.from('course_syllabus_pdfs').select('program_id, session_id').order('id')),
    ]).then(([p, subs, pdfs]) => {
      setFailed(!!(p.error || subs.error || pdfs.error))
      setPrograms(p.data)
      setPublished([...subs.data, ...pdfs.data])
    })
  }, [])

  const inSession = r => !r.session_id || r.session_id === sessionId
  const withSyllabus = new Set((published || []).filter(inSession).map(r => r.program_id))
  const listed = sessionId ? programs.filter(p => withSyllabus.has(p.id)) : []
  // Two courses can share a name (a 1-year and a 2-year Diploma in Hotel
  // Management) — those carry their duration so they can be told apart.
  const options = listed.map(p => {
    const twin = listed.some(o => o.id !== p.id && programLabel(o) === programLabel(p))
    return { id: p.id, label: twin && p.complete_duration ? `${programLabel(p)} (${p.complete_duration})` : programLabel(p) }
  })

  function pickSession(id) {
    setSessionId(id === 'all' ? '' : id)
    setProgramId('')
  }

  useEffect(() => {
    if (!programId || !sessionId) return
    let stale = false
    async function load() {
      setLoading(true)
      const [{ data }, { data: pdfs }] = await Promise.all([
        supabase.from('syllabus_subjects')
          .select('id, semester, paper_no, subject_code, subject_name, exam_date, sort_order, session_id')
          .eq('program_id', programId)
          .order('sort_order', { ascending: true }),
        supabase.from('course_syllabus_pdfs').select('session_id, pdf_url').eq('program_id', programId),
      ])
      if (stale) return
      // This session's rows, and the ones for every session.
      const mine = (data || []).filter(r => !r.session_id || r.session_id === sessionId)
        .sort((a, b) => (a.semester || 0) - (b.semester || 0))   // stable: papers keep their order
      setRows(mine)
      setOpen(mine.length ? [semName(mine[0])] : [])
      // This session's PDF, else the all-sessions one — never another session's.
      const pdf = (pdfs || []).find(p => p.session_id === sessionId) || (pdfs || []).find(p => !p.session_id)
      setPdfUrl(pdf?.pdf_url || '')
      setLoading(false)
    }
    load()
    return () => { stale = true }
  }, [programId, sessionId])

  const bySem = rows.reduce((acc, r) => {
    const k = semName(r)
    ;(acc[k] = acc[k] || []).push(r)
    return acc
  }, {})

  const sems = Object.keys(bySem)
  const allOpen = sems.every(k => open.includes(k))

  return (
    <div className="p-6 space-y-4 max-w-5xl">
      <PageHeader title="Syllabus" subtitle="Programme syllabus and curriculum — as published by the university" />

      <div className="flex items-end gap-3 flex-wrap">
        <SearchableSelect label="Session" allLabel="Select a session" minWidth={200}
          value={sessionId || 'all'} onChange={pickSession}
          options={sessions.map(x => ({ id: x.id, label: x.session_name }))} />
        <SearchableSelect label="Programme" allLabel={sessionId ? 'Select a programme' : 'Select a session first'} minWidth={320}
          disabled={!sessionId || !published} emptyText="Syllabus not found"
          value={programId || 'all'} onChange={id => setProgramId(id === 'all' ? '' : id)} options={options} />
        {programId && !loading && pdfUrl && (
          <a href={pdfUrl} target="_blank" rel="noreferrer"
            className="flex items-center gap-2 bg-[#933d18] hover:bg-[#7a3215] text-white px-4 py-2.5 rounded-xl font-bold text-sm transition-colors">
            <Download size={14} /> Syllabus PDF
          </a>
        )}
      </div>

      {failed ? (
        <Empty icon={FileText}>Could not load the syllabus. Please refresh the page.</Empty>
      ) : !sessionId ? (
        <Empty icon={BookMarked}>Pick a session, then a programme, to see its syllabus.</Empty>
      ) : !published || loading ? (
        <div className="p-8 text-center text-gray-400">Loading...</div>
      ) : options.length === 0 ? (
        <Empty icon={FileText}>Syllabus not found for this session.</Empty>
      ) : !programId ? (
        <Empty icon={BookMarked}>Pick a programme to see its syllabus.</Empty>
      ) : rows.length === 0 && !pdfUrl ? (
        <Empty icon={FileText}>Syllabus not found for this programme.</Empty>
      ) : (
        <>
          {sems.length > 1 && (
            <div className="flex justify-end">
              <button type="button" onClick={() => setOpen(allOpen ? [] : sems)} className="text-xs font-bold text-[#933d18] hover:underline">
                {allOpen ? 'Hide all' : 'Show all'}
              </button>
            </div>
          )}
          {Object.entries(bySem).map(([sem, subs]) => (
          <div key={sem} className="bg-white border border-gray-200 rounded-2xl overflow-hidden">
            <button type="button" aria-expanded={open.includes(sem)}
              onClick={() => setOpen(o => (o.includes(sem) ? o.filter(x => x !== sem) : [...o, sem]))}
              className="w-full flex items-center justify-between gap-3 bg-[#933d18]/5 hover:bg-[#933d18]/10 px-5 py-3 text-left transition-colors">
              <span className="text-sm font-bold text-[#933d18]">{sem}
                <span className="ml-2 text-xs font-medium text-gray-400">{subs.length} paper{subs.length === 1 ? '' : 's'}</span>
              </span>
              <span className="flex items-center gap-1 text-xs font-semibold text-[#933d18]">
                {open.includes(sem) ? 'Hide' : 'Show'}
                <ChevronDown size={15} className={`transition-transform ${open.includes(sem) ? 'rotate-180' : ''}`} />
              </span>
            </button>
            {open.includes(sem) && (
            <table className="w-full text-sm border-t border-gray-100">
              <thead>
                <tr className="text-[11px] uppercase tracking-wider text-gray-400 border-b border-gray-100">
                  <th className="text-left font-semibold px-5 py-2 w-[18%]">Paper</th>
                  <th className="text-left font-semibold px-5 py-2 w-[18%]">Code</th>
                  <th className="text-left font-semibold px-5 py-2">Subject</th>
                  <th className="text-left font-semibold px-5 py-2 w-[18%]">Exam Date</th>
                </tr>
              </thead>
              <tbody>
                {subs.map(r => (
                  <tr key={r.id} className="border-b border-gray-50 last:border-0">
                    <td className="px-5 py-2.5 text-gray-600">{r.paper_no || '—'}</td>
                    <td className="px-5 py-2.5 font-mono text-xs text-gray-600">{r.subject_code || '—'}</td>
                    <td className="px-5 py-2.5 font-semibold text-gray-800">{r.subject_name || '—'}</td>
                    <td className="px-5 py-2.5 text-gray-600">{r.exam_date ? formatDate(r.exam_date) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            )}
          </div>
          ))}
        </>
      )}
    </div>
  )
}

function Empty({ icon: Icon, children }) {
  return (
    <div className="bg-white rounded-xl border border-gray-200 p-12 text-center">
      <Icon size={40} className="text-gray-200 mx-auto mb-3" />
      <p className="text-gray-400">{children}</p>
    </div>
  )
}
