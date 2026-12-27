import { useEffect, useState } from 'react'
import { Search, ChevronRight } from 'lucide-react'
import Modal from './ui/Modal'
import { Notice } from './ui/FormBits'
import { CertificateApplyModal } from './CertificateApply'
import PendingDocsModal from './PendingDocsModal'
import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../utils/fetchAllRows'
import { fetchDeclaredSemesters } from '../utils/semesterResults'
import { courseComplete } from '../utils/reRegistration'

// Center login: Apply Now (students whose course is complete) and Pending
// Documents (any student of the center) — choose the student, then the form.
// `student` skips the choosing: the button was on that student's own row.
export default function CenterStudentAction({ kind, centerId, student: preset = null, onClose }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [student, setStudent] = useState(preset)
  const [mode, setMode] = useState(kind)
  const apply = kind === 'apply'

  useEffect(() => {
    if (preset) return
    let off = false
    async function load() {
      const { data, error } = await fetchAllRows(() => {
        const b = supabase.from('students')
          .select('id, student_name, enrollment_no, admission_number, mobile_no, status, semester_year, programs(program_name, duration, semester_year)')
          .eq('center_id', centerId).neq('status', 'Rejected')
        return (apply ? b.eq('status', 'Approved') : b).order('student_name').order('id')
      })
      if (error) throw error
      if (!apply) return data
      const results = await fetchDeclaredSemesters(data.map(s => s.id))
      return data.filter(s => courseComplete(s, results))
    }
    load().then(r => { if (!off) setRows(r) }).catch(e => { if (!off) { setErr(e.message); setRows([]) } })
    return () => { off = true }
  }, [centerId, apply, preset])

  if (student && mode === 'apply') return <CertificateApplyModal student={student} onClose={onClose} onPendingDocs={() => setMode('docs')} />
  if (student) return <PendingDocsModal student={student} onClose={onClose} />

  const t = q.trim().toLowerCase()
  const list = (rows || []).filter(s => !t || [s.student_name, s.enrollment_no, s.admission_number, s.mobile_no, s.programs?.program_name].filter(Boolean).join(' ').toLowerCase().includes(t))

  return (
    <Modal isOpen onClose={onClose} title={apply ? 'Apply Now — Choose Student' : 'Pending Documents — Choose Student'} size="lg">
      <div className="relative mb-3">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
        <input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, enrollment no, mobile..."
          className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15" />
      </div>
      {err && <Notice>{err}</Notice>}
      {!rows ? <p className="text-sm text-gray-400 py-8 text-center">Loading…</p> : !list.length ? (
        <p className="text-sm text-gray-400 py-8 text-center">{t ? 'No student matches your search' : apply ? 'No student has completed the course yet. Certificates open once every semester is declared and passed.' : 'No students yet'}</p>
      ) : (
        <div className="max-h-[50vh] overflow-y-auto divide-y divide-gray-100 border border-gray-100 rounded-xl">
          {list.map(s => (
            <button key={s.id} type="button" onClick={() => setStudent(s)} className="w-full flex items-center gap-3 px-4 py-3 text-left hover:bg-orange-50/40">
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-semibold text-gray-900">{s.student_name}</span>
                <span className="block text-[11px] text-gray-500 truncate">{[s.enrollment_no || s.admission_number, s.programs?.program_name].filter(Boolean).join(' · ')}</span>
              </span>
              <ChevronRight size={15} className="text-gray-400 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </Modal>
  )
}
