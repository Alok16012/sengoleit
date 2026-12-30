import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import { Plus, Search, Edit, Download, KeyRound, Copy, RefreshCw, X, Trash2, AlertTriangle, Eye, EyeOff, Send, BadgeCheck, FileText, CreditCard, ClipboardList, Award, FileSpreadsheet, FolderDown, Truck, Power, PowerOff, FileUp, FileBadge } from 'lucide-react'
import { generateStudentPDF } from '../../utils/generateStudentPDF'
import { generateIDCard, generateRegistrationCertificate, isPhdProgram } from '../../utils/generateStudentCards'
import { admitCardsForMany } from '../../utils/semesterAdmitCards'
import { resolveStudentDocUrls } from '../../utils/resolveStudentDocs'
import { formatDate, localDay } from '../../utils/formatDate'
import DateInput from '../../components/ui/DateInput'
import { exportCsv, exportPdf } from '../../utils/exportTable'
import { matchesSearch } from '../../utils/studentSearch'
import { generateAllDocumentsPDF } from '../../utils/generateAllDocumentsPDF'
import ReRegistrationModal from '../../components/ReRegistrationModal'
import { CertificateApplyModal } from '../../components/CertificateApply'
import { OfficePendingDocsModal } from '../../components/PendingDocsModal'
import { coursePeriod } from '../../utils/courseDuration'
import { fetchReRegistrations, nextTerm, reRegDone, reRegState, reRegBlocker, courseComplete, semesterProgress } from '../../utils/reRegistration'
import { fetchExamEndDates } from '../../utils/examSettings'
import { fetchCourierSems } from '../../utils/courierSems'
import { fetchResultsForMany, fetchDeclaredSemesters } from '../../utils/semesterResults'
import SemesterResultViewModal from '../../components/SemesterResultViewModal'
import { fetchPrintedDocs, openStatementOfGrades, openFinalCertificate } from '../../utils/printedDocs'
import { docTitle } from '../../utils/printDocs'
import { fetchAllRows } from '../../utils/fetchAllRows'
import StudentExportModal from '../../components/StudentExportModal'
import RegistrationCardModal from '../../components/RegistrationCardModal'
import AdmitCardListModal from '../../components/AdmitCardListModal'
import CourierDocsModal from '../../components/CourierDocsModal'
import StudentDocsModal from '../../components/StudentDocsModal'
import ActionMenu from '../../components/ui/ActionMenu'
import { useAuth } from '../../context/AuthContext'
import { programLabel } from '../../utils/programLabel'

// RR = re-registration, split into the RR_TABS below.
// Course Complete = every semester's result declared and passed.
const STATUS_FILTERS = ['All', 'Pending', 'Hold', 'Approved', 'Rejected', 'RR', 'Course Complete']
const tabKey = s => s.toLowerCase().replace(/ /g, '_')
const RR_TABS = [['complete', 'Complete'], ['pending', 'Pending']]

// The documents a lookup role checks for, and can upload when missing: [column, label].
const PENDING_DOCS = [
  ['photo_url', 'Photo'], ['signature_url', 'Signature'],
  ['aadhar_url', 'Aadhar (front)'], ['aadhar_back_url', 'Aadhar (back)'],
  ['declaration_url', 'Declaration'],
  ['tenth_marksheet_url', '10th Marksheet'], ['twelfth_marksheet_url', '12th Marksheet'],
  ['tc_url', 'Transfer Certificate (TC)'], ['migration_url', 'Migration Certificate'],
]

function genPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  let pwd = 'Sg@'
  for (let i = 0; i < 5; i++) pwd += chars[Math.floor(Math.random() * chars.length)]
  return pwd
}

function ResultViewModal({ student, onClose }) {
  const pct = (o, t) => (o && t ? `${((Number(o) / Number(t)) * 100).toFixed(1)}%` : '—')
  const pass = student.exam_result_status === 'Pass'
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <Award size={18} className={pass ? 'text-emerald-600' : 'text-red-500'} />
            <div>
              <h3 className="font-bold text-gray-900 leading-tight">Exam Result</h3>
              <p className="text-xs text-gray-400">{student.student_name}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>
        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm text-gray-500">Status</span>
            <span className={`text-xs font-black px-3 py-1 rounded-lg ${pass ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>
              {student.exam_result_status}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Obtained Marks" value={student.exam_result_obtained_marks ?? '—'} />
            <Field label="Total Marks" value={student.exam_result_total_marks ?? '—'} />
            <Field label="Percentage" value={pct(student.exam_result_obtained_marks, student.exam_result_total_marks)} />
            <Field label="Declared On" value={formatDate(student.exam_result_declared_at)} />
          </div>
          {student.exam_result_remarks && (
            <p className="text-sm text-gray-600 italic bg-gray-50 rounded-xl px-3 py-2">"{student.exam_result_remarks}"</p>
          )}
          {student.exam_result_marksheet_url && (
            <a href={student.exam_result_marksheet_url} target="_blank" rel="noreferrer"
              className="inline-flex items-center gap-2 text-sm font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-4 py-2 rounded-xl transition-colors">
              <Download size={14} /> Download Marksheet
            </a>
          )}
        </div>
      </div>
    </div>
  )
}

function Field({ label, value }) {
  return (
    <div>
      <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wide">{label}</p>
      <p className="text-sm font-bold text-gray-800">{value}</p>
    </div>
  )
}

function CredModal({ studentId, onClose }) {
  const [cred, setCred] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [copied, setCopied] = useState('')

  useEffect(() => {
    supabase.from('students')
      .select('student_name, enrollment_no, email, login_password')
      .eq('id', studentId)
      .single()
      .then(({ data }) => { setCred(data); setLoading(false) })
  }, [studentId])

  async function handleGenerate() {
    setSaving(true)
    const pwd = genPassword()
    await supabase.from('students').update({ login_password: pwd }).eq('id', studentId)
    setCred(prev => ({ ...prev, login_password: pwd }))
    setSaving(false)
  }

  function copyText(text, key) {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(key)
      setTimeout(() => setCopied(''), 1500)
    })
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4">
        <div className="flex items-center justify-between p-5 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <KeyRound size={16} className="text-[#933d18]" />
            <h3 className="font-bold text-gray-900">Student Login Credentials</h3>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors">
            <X size={16} className="text-gray-500" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {loading ? (
            <div className="text-center text-gray-400 py-8">Loading...</div>
          ) : (
            <>
              <div className="bg-gray-50 rounded-xl p-4">
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1">Student</p>
                <p className="font-semibold text-gray-900">{cred?.student_name}</p>
              </div>

              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1.5">
                  {cred?.enrollment_no ? 'Enrollment Number' : 'Email ID (Login ID)'}
                </p>
                <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3">
                  <span className="flex-1 font-mono text-sm font-semibold text-gray-800">
                    {cred?.enrollment_no || cred?.email || '—'}
                  </span>
                  {(cred?.enrollment_no || cred?.email) && (
                    <button
                      onClick={() => copyText(cred.enrollment_no || cred.email, 'enroll')}
                      className="text-[#933d18] hover:text-[#933d18]/70 transition-colors"
                      title="Copy"
                    >
                      {copied === 'enroll' ? <span className="text-xs font-bold text-emerald-600">Copied!</span> : <Copy size={14} />}
                    </button>
                  )}
                </div>
                {!cred?.enrollment_no && (
                  <p className="text-[11px] text-gray-400 mt-1.5">
                    No enrollment number yet (issued once forwarded to the Exam Section) — this PhD student logs in with their Email ID instead.
                  </p>
                )}
              </div>

              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-1.5">Password</p>
                <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 rounded-xl px-4 py-3">
                  <span className="flex-1 font-mono text-sm font-semibold text-gray-800">
                    {cred?.login_password || <span className="text-gray-300 italic text-xs font-sans">Not generated yet</span>}
                  </span>
                  {cred?.login_password && (
                    <button
                      onClick={() => copyText(cred.login_password, 'pwd')}
                      className="text-[#933d18] hover:text-[#933d18]/70 transition-colors"
                      title="Copy"
                    >
                      {copied === 'pwd' ? <span className="text-xs font-bold text-emerald-600">Copied!</span> : <Copy size={14} />}
                    </button>
                  )}
                </div>
              </div>

              <button
                onClick={handleGenerate}
                disabled={saving}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-[#933d18] text-white text-sm font-bold hover:bg-[#b05a30] transition-colors disabled:opacity-60"
              >
                <RefreshCw size={14} className={saving ? 'animate-spin' : ''} />
                {cred?.login_password ? 'Reset Password' : 'Generate Password'}
              </button>

              {cred?.login_password && (
                <p className="text-center text-xs text-gray-400">
                  Share {cred?.enrollment_no ? 'enrollment number' : 'email ID'} + password with the student to login at{' '}
                  <span className="font-semibold text-[#933d18]">/student/login</span>
                </p>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export default function Students() {
  const { profile, can, may, mayTab } = useAuth()
  // A staff role with "Show students only after a search" sees nothing until
  // it searches by at least two of: student name, father's name, date of
  // birth — a lookup desk, not a browsable list.
  const searchOnly = profile?.role === 'staff' && can('students.search_only')
  const [sName, setSName] = useState('')
  const [sFather, setSFather] = useState('')
  const [sDob, setSDob] = useState('')
  const [sEnroll, setSEnroll] = useState('')
  // The status tabs this login may open (User Management → Roles → Tabs).
  const statusTabs = STATUS_FILTERS.filter(s => mayTab('students', tabKey(s)))
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  // Why the list could not be read — shown on the page. A failed read used to
  // look exactly like "No students found", with the reason only in the console.
  const [loadError, setLoadError] = useState('')
  // Export → tick the details wanted.
  const [exportOpen, setExportOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState(() => statusTabs[0] || 'All')
  // A lookup role always searches — no tab ever lists students without one.
  // The status tabs its role ticks (e.g. Pending, Approved) narrow the search
  // to that status; with none ticked it searches every student. In the
  // Pending tab a found student can also be edited (with Edit student); in
  // the others only missing documents are uploaded.
  const listTabs = searchOnly && statusTabs.length < STATUS_FILTERS.length ? statusTabs : []
  const [view, setView] = useState(() => listTabs[0] || 'all')
  const lookup = searchOnly
  const lookupCanEdit = searchOnly && view === 'Pending' && may('students.edit')
  // Form-submission date range — how many admissions came in over a period.
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  // Re-Registration: latest request per student ({} = none, null = table missing)
  const [reReg, setReReg] = useState({})
  // What decides whether a re-registration is due: { endDates, results }.
  // null until read, and then nobody is listed as due.
  const [reRegGate, setReRegGate] = useState(null)
  const [rrTab, setRrTab] = useState('complete')
  const [applyStudent, setApplyStudent] = useState(null)       // Apply Now window
  const [pendingDocsFor, setPendingDocsFor] = useState(null)   // Pending Documents window
  const [reRegStudent, setReRegStudent] = useState(null)
  // Every issued semester card, keyed by student id — lets the Admit Card
  // icon open a picker instead of only ever downloading the latest semester.
  const [admitCards, setAdmitCards] = useState({})
  const [admitListStudent, setAdmitListStudent] = useState(null)
  // studentId -> semesters couriered (Courier Details); null = migration not run
  const [courier, setCourier] = useState(null)
  const [docsStudent, setDocsStudent] = useState(null)   // whose Documents list is open
  const [courierStudent, setCourierStudent] = useState(null)   // whose courier documents are open
  // Registration Certificate is issued per YEAR — a picker gates each year on fee.
  const [regCardStudent, setRegCardStudent] = useState(null)
  const [downloading, setDownloading] = useState(null)
  const [credStudentId, setCredStudentId] = useState(null)
  // The header search bar lands here as ?q=… — adopt it as the list filter.
  const location = useLocation()
  useEffect(() => {
    const q = new URLSearchParams(location.search).get('q')
    if (q != null) setSearch(q)
  }, [location.search])
  const [resultStudent, setResultStudent] = useState(null)
  const [deleteTarget, setDeleteTarget] = useState(null)
  // Whether the fee collected for the student goes back to the centre wallet
  // on delete (the held fee always does). Off until the admin ticks it.
  // See add_student_delete_refund.sql.
  const [refundOnDelete, setRefundOnDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [showHidden, setShowHidden] = useState(false)
  // Whether students.is_active exists (add_student_active.sql); until it does
  // the Activate / Deactivate controls stay hidden.
  const [activeReady, setActiveReady] = useState(false)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [ticked, setTicked] = useState(() => new Set())   // student ids ticked for Activate / Deactivate
  // Filter dropdowns
  const [superFilter, setSuperFilter] = useState('all')
  const [centerFilter, setCenterFilter] = useState('all')
  const [programFilter, setProgramFilter] = useState('all')
  const [sessionFilter, setSessionFilter] = useState('all')
  const [superCenters, setSuperCenters] = useState([])
  const [centerList, setCenterList] = useState([])
  const [programList, setProgramList] = useState([])
  const [sessionList, setSessionList] = useState([])
  const navigate = useNavigate()

  useEffect(() => {
    (async () => {
      const [sc, ct, pr, se] = await Promise.all([
        supabase.from('centers').select('id, center_name, center_code').eq('center_type', 'super_center').order('center_name'),
        supabase.from('centers').select('id, center_name, center_code, super_center_id').eq('center_type', 'center').order('center_name'),
        supabase.from('programs').select('id, program_name, phd_school').order('program_name').order('phd_school'),
        supabase.from('academic_sessions').select('id, session_name').order('start_date', { ascending: true, nullsFirst: false }).order('session_name'),
      ])
      setSuperCenters(sc.data || [])
      setCenterList(ct.data || [])
      setProgramList(pr.data || [])
      setSessionList(se.data || [])
    })()
  }, [])

  // Activate / Deactivate the student's portal login. A deactivated student
  // cannot sign in, and their open portal sessions end (add_student_active.sql).
  async function toggleActive(s) {
    const next = s.is_active === false
    if (!next && !confirm(`Deactivate ${s.student_name}?\n\nThey will be signed out of the student portal and cannot log in until activated again.`)) return
    const { error } = await supabase.from('students').update({ is_active: next }).eq('id', s.id)
    if (error) { alert('Could not update: ' + error.message); return }
    setData(prev => prev.map(x => x.id === s.id ? { ...x, is_active: next } : x))
  }

  // The ticked students, or every student on screen for the chosen centre.
  // `whose` reads after the count: "of <centre>", or "" for ticked ones.
  async function bulkActive(next, list, whose) {
    const targets = list.filter(s => (s.is_active !== false) !== next)
    if (!targets.length) return alert(`All ${list.length} student${list.length === 1 ? '' : 's'} are already ${next ? 'active' : 'deactivated'}.`)
    if (!confirm(`${next ? 'Activate' : 'Deactivate'} ${targets.length} student${targets.length === 1 ? '' : 's'}${whose}?${next ? '' : '\n\nThey will be signed out of the student portal and cannot log in until activated again.'}`)) return
    setBulkBusy(true)
    const ids = targets.map(s => s.id)
    for (let i = 0; i < ids.length; i += 200) {
      const chunk = ids.slice(i, i + 200)
      const { error } = await supabase.from('students').update({ is_active: next }).in('id', chunk)
      if (error) { setBulkBusy(false); alert(`Stopped after ${i} students — ${error.message}`); return }
      setData(prev => prev.map(x => chunk.includes(x.id) ? { ...x, is_active: next } : x))
    }
    setTicked(new Set())
    setBulkBusy(false)
  }

  async function toggleHide(s) {
    const newVal = !s.is_hidden
    const { error } = await supabase.from('students').update({ is_hidden: newVal }).eq('id', s.id)
    if (error) { alert('Could not update: ' + error.message); return }
    setData(prev => prev.map(x => x.id === s.id ? { ...x, is_hidden: newVal } : x))
  }

  // After account verification, the student is forwarded to the Exam Section.
  // The admit card is NOT generated here — it is generated only in the Exam Section.
  async function forwardToExam(s) {
    const now = new Date().toISOString()
    const { error } = await supabase.from('students').update({ exam_forwarded_at: now }).eq('id', s.id)
    if (error) { alert('Could not forward to Exam Section: ' + error.message); return }
    setData(prev => prev.map(x => x.id === s.id ? { ...x, exam_forwarded_at: now } : x))
  }

  useEffect(() => { fetchData() }, [])

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    // One transaction in the database: the money the centre's wallet paid for
    // this student goes back, a reserved coupon is released, a record is kept
    // in deleted_students, and the student is removed. A plain delete used to
    // leave that money out of the wallet with nothing left to show where it
    // went.
    const { data: res, error } = await supabase.rpc('admin_delete_student', {
      p_student: deleteTarget.id,
      p_refund_collected: refundOnDelete,
    })
    setDeleting(false)
    if (error) {
      alert(/admin_delete_student|PGRST202|schema cache/i.test(error.message || '')
        ? 'Deleting a student needs a database update — nothing was deleted.\n\nPlease run add_student_delete_refund.sql in Supabase.'
        : 'Delete failed: ' + error.message)
      return
    }
    const back = Number(res?.refunded || 0)
    if (back > 0) alert(`Deleted. ₹${back.toLocaleString('en-IN')} went back to ${deleteTarget.centers?.center_name || 'the centre'}'s wallet.`)
    setData(prev => prev.filter(s => s.id !== deleteTarget.id))
    setDeleteTarget(null)
  }

  // Upload one missing document straight onto the student (lookup role).
  // Same bucket and naming as the admission form's own uploads.
  const [docUploading, setDocUploading] = useState(null)   // `${studentId}:${column}`
  // Semester-wise results of the students a lookup found (student_results),
  // and the student whose results are open.
  const [semResults, setSemResults] = useState({})
  // What the Exam Section has printed for the students a lookup found.
  const [printedDocs, setPrintedDocs] = useState({})
  const [openingDoc, setOpeningDoc] = useState(null)
  const [semResultStudent, setSemResultStudent] = useState(null)
  async function uploadPendingDoc(s, column, file) {
    if (!file) return
    setDocUploading(`${s.id}:${column}`)
    try {
      const ext = file.name.split('.').pop()
      const path = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${column}.${ext}`
      const up = await supabase.storage.from('student-docs').upload(path, file, { upsert: true })
      if (up.error) throw up.error
      const { data: { publicUrl } } = supabase.storage.from('student-docs').getPublicUrl(path)
      const { data: saved, error } = await supabase.from('students').update({ [column]: publicUrl }).eq('id', s.id).select('id')
      if (error) throw error
      if (!saved?.length) throw new Error('Not allowed to update this student — ask the admin for "Upload missing documents" on your role.')
      setData(rows => rows.map(r => r.id === s.id ? { ...r, [column]: publicUrl } : r))
    } catch (err) {
      alert('Upload failed: ' + (err.message || err))
    }
    setDocUploading(null)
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

  // Registration Certificate / ID Card / Admit Card.
  // Every uploaded document as one printable set, for the office file.
  async function handleAllDocuments(studentId) {
    setDownloading(`${studentId}-docs`)
    const { data: s } = await supabase
      .from('students')
      .select('*, programs(program_name), academic_sessions(session_name), centers(center_name, center_code)')
      .eq('id', studentId)
      .single()
    if (s) generateAllDocumentsPDF(await resolveStudentDocUrls(s))
    setDownloading(null)
  }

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
    }
    setDownloading(null)
  }

  // Programme, session and centre attached by id — for the no-joins fallback.
  async function attachLookups(rows) {
    const [pr, se, ce] = await Promise.all([
      supabase.from('programs').select('id, program_name, duration, complete_duration, semester_year'),
      supabase.from('academic_sessions').select('id, session_name, start_date'),
      supabase.from('centers').select('id, center_name, center_code, super_center_id, virtual_balance'),
    ])
    const byId = list => Object.fromEntries((list || []).map(x => [x.id, x]))
    const P = byId(pr.data), S = byId(se.data), C = byId(ce.data)
    return (rows || []).map(r => ({
      ...r,
      programs: P[r.programme_id] || null,
      academic_sessions: S[r.session_id] || null,
      centers: C[r.center_id] || null,
    }))
  }

  async function fetchData() {
    setLoading(true)
    const FULL = 'id, student_name, fathers_name, photo_url, tc_url, migration_url, signature_url, aadhar_url, aadhar_back_url, declaration_url, tenth_marksheet_url, twelfth_marksheet_url, enrollment_no, registration_no, admission_number, mobile_no, gender, date_of_birth, status, remarks, doc_verified_at, date_of_submission, date_of_admission, created_at, entry_type, semester_year, fee_collected, fee_held, coupon_discount, course_coupon_discount, fee_sharing_pct, is_hidden, center_id, programme_id, session_id, exam_forwarded_at, admit_card_released_at, exam_result_status, exam_result_obtained_marks, exam_result_total_marks, exam_result_marksheet_url, exam_result_declared_at, exam_result_remarks, programs(program_name, duration, complete_duration, semester_year), academic_sessions(session_name, start_date), centers(center_name, center_code, super_center_id, virtual_balance)'
    // Fallback for DBs where the exam-result / admit-card columns are not yet
    // created (run_all_migrations.sql not applied) — students still list; only
    // the admit-card / result actions stay inactive.
    const MIN = 'id, student_name, fathers_name, photo_url, tc_url, migration_url, signature_url, aadhar_url, aadhar_back_url, declaration_url, tenth_marksheet_url, twelfth_marksheet_url, enrollment_no, registration_no, admission_number, mobile_no, gender, date_of_birth, status, remarks, doc_verified_at, date_of_submission, date_of_admission, created_at, entry_type, semester_year, fee_collected, fee_held, coupon_discount, course_coupon_discount, fee_sharing_pct, is_hidden, center_id, programme_id, session_id, exam_forwarded_at, programs(program_name, duration, complete_duration, semester_year), academic_sessions(session_name, start_date), centers(center_name, center_code, super_center_id, virtual_balance)'

    // Last resort: no embedded joins at all. Programme / session / centre are
    // looked up separately and attached, so a join PostgREST refuses (an
    // ambiguous or missing relationship) cannot blank the whole list.
    const BARE = MIN.replace(/, programs\([^)]*\)|, academic_sessions\([^)]*\)|, centers\([^)]*\)/g, '')

    // Paged: one unpaged read of every student, with three joins each, is the
    // heaviest query in the app — past PostgREST's row cap it silently dropped
    // students, and on a large table it can run out of time altogether.
    const read = (sel) => fetchAllRows(() => supabase
      .from('students')
      .select(sel)
      .order('created_at', { ascending: false })
      .order('id'))

    setLoadError('')
    let { data, error } = await read(FULL)
    if (error) {
      console.error('Students fetch error (full select), retrying minimal:', error)
      ;({ data, error } = await read(MIN))
    }
    if (error) {
      console.error('Students fetch error (minimal select), retrying without joins:', error)
      ;({ data, error } = await read(BARE))
      if (!error) data = await attachLookups(data)
    }
    if (error) {
      console.error('Students fetch error (no joins):', error)
      setLoadError([error.message, error.code && `(${error.code})`, error.details, error.hint].filter(Boolean).join(' '))
    }
    setData(data || [])
    // Read on its own so a database without the column still lists students.
    {
      const { data: act, error: actErr } = await fetchAllRows(() => supabase.from('students').select('id, is_active').order('id'))
      setActiveReady(!actErr)
      if (!actErr) {
        const off = new Set(act.filter(r => r.is_active === false).map(r => r.id))
        setData(prev => prev.map(x => ({ ...x, is_active: !off.has(x.id) })))
      }
    }
    // The extras below decorate the list; none of them may stop it showing.
    try {
      // null = add_re_registration.sql not run yet, so the feature stays hidden.
      setReReg(await fetchReRegistrations((data || []).map(s => s.id)))
    } catch (e) { console.error('Re-registrations fetch failed:', e) }
    try {
      // null = add_semester_admit_cards.sql not run yet — admit_card_released_at
      // (the old single-flag) is the fallback for whether the icon shows at all.
      setAdmitCards(await admitCardsForMany((data || []).map(s => s.id)))
    } catch (e) { console.error('Admit cards fetch failed:', e) }
    try {
      const [endDates, results] = await Promise.all([
        fetchExamEndDates((data || []).map(s => s.session_id)),
        fetchDeclaredSemesters((data || []).map(s => s.id)),
      ])
      setReRegGate({ endDates, results })
    } catch (e) { console.error('Re-registration due check failed:', e) }
    try {
      setCourier(await fetchCourierSems())
    } catch (e) { console.error('Courier fetch failed:', e) }
    setLoading(false)
  }

  // "Sem 1, 2" for Marksheets, plus any final documents (Provisional,
  // Migration, Degree, Other) that have no semester of their own.
  function courierLabel(entry) {
    if (!entry) return ''
    const finals = [...entry.docTypes].filter(t => t !== 'Marksheet')
    const parts = []
    if (entry.sems.length) parts.push(`Sem ${entry.sems.join(', ')}`)
    if (finals.length) parts.push(finals.join(', '))
    return parts.join(' · ')
  }

  const hiddenCount = data.filter(s => s.is_hidden).length

  // Center dropdown narrows to the chosen super center's centers.
  const scopedCenters = centerList.filter(c => superFilter === 'all' ? true : c.super_center_id === superFilter)

  const norm = v => String(v || '').toLowerCase().replace(/\s+/g, ' ').trim()
  const lookupFields = [sName, sFather, sDob, sEnroll].filter(v => String(v).trim()).length
  const lookupReady = !lookup || lookupFields >= 2

  // Which RR tab a student belongs to, or null for neither. Pending = the
  // re-registration is still to be done: the current term is finished and the
  // next not requested, or a request is waiting or was rejected. Someone who
  // re-registered once and now owes the next term is Pending, not Complete.
  //
  // An approved request counts only while the student is in the term it was for
  // (or past it): one moved back to an earlier term has not re-registered.
  const rrTabOf = (s) => {
    const req = reReg?.[s.id]
    const last = req?.status === 'Approved' && !reRegDone(s, req) ? null : req
    if (last && last.status !== 'Approved') return 'pending'
    if (s.status === 'Approved' && reReg && reRegGate
      && reRegState(s, { reReg, admitCards, ...reRegGate }) === 'due') return 'pending'
    return last ? 'complete' : null
  }

  // Everything but the status tab, so the RR tabs can count what they hold.
  const inScope = !lookupReady ? [] : data.filter(s => {
    if (lookup) {
      if (sName.trim() && !norm(s.student_name).includes(norm(sName))) return false
      if (sFather.trim() && !norm(s.fathers_name).includes(norm(sFather))) return false
      if (sDob && String(s.date_of_birth || '').slice(0, 10) !== sDob) return false
      if (sEnroll.trim() && !norm(s.enrollment_no).includes(norm(sEnroll))) return false
    }
    // Hidden students are excluded unless "Show Hidden" is on (then show ONLY hidden).
    if (showHidden ? !s.is_hidden : s.is_hidden) return false
    if (superFilter !== 'all' && s.centers?.super_center_id !== superFilter) return false
    if (centerFilter !== 'all' && s.center_id !== centerFilter) return false
    if (programFilter !== 'all' && s.programme_id !== programFilter) return false
    if (sessionFilter !== 'all' && s.session_id !== sessionFilter) return false
    // Entry-date range (inclusive) — when the form was actually recorded, not
    // the date typed into it. Compared on the LOCAL day so a late-evening
    // entry doesn't fall into the previous day via UTC.
    const day = localDay(s.created_at)
    if (fromDate && (!day || day < fromDate)) return false
    if (toDate && (!day || day > toDate)) return false
    return matchesSearch(s, search)
  })
  const onRR = !lookup && statusFilter === 'RR'
  const rrOf = lookup ? {} : Object.fromEntries(inScope.map(s => [s.id, rrTabOf(s)]))
  // Whether a student belongs under a tab — one test for the list and its count.
  // A finished student is in Approved as well as Course Complete.
  const inTab = (s, tab) => (tab === 'RR' ? !!rrOf[s.id]
    : tab === 'Course Complete' ? courseComplete(s, reRegGate?.results)
    : tab === 'All' || s.status === tab)
  const filtered = inScope.filter(s => {
    if (lookup) return view === 'all' || inTab(s, view)
    return onRR ? rrOf[s.id] === rrTab : inTab(s, statusFilter)
  })
  // "Sem 1, 2" — the semesters with a declared result ('done') or to come
  // ('left'). On the RR tab one with its admit card issued is done already.
  const semText = (s, part) => {
    const sems = semesterProgress(s, reRegGate?.results, onRR ? admitCards : null)?.[part] || []
    return sems.length ? `Sem ${sems.join(', ')}` : ''
  }
  // The number on each tab, within the filters and search above it. None where
  // what the tab is worked out from could not be read.
  const tabCount = tab => (loading || (tab === 'RR' && !reReg) || (tab === 'Course Complete' && !reRegGate)
    ? null : inScope.filter(s => inTab(s, tab)).length)

  // Ticks count only for students on screen: one ticked and then filtered out
  // must not be activated or deactivated unseen.
  const canTick = !lookup && activeReady && may('students.activate')
  const tickedList = canTick ? filtered.filter(s => ticked.has(s.id)) : []
  const allTicked = tickedList.length > 0 && tickedList.length === filtered.length
  const toggleTick = id => setTicked(prev => {
    const n = new Set(prev)
    if (!n.delete(id)) n.add(id)
    return n
  })

  // The university's own documents for a student, for the Documents list.
  function docLinks(s) {
    const approved = s.status === 'Approved'
    const docs = may('students.documents')
    const andClose = fn => () => { setDocsStudent(null); fn() }
    return [
      docs && { label: 'Admission Form', onClick: () => handleDownload(s.id) },
      docs && approved && !isPhdProgram(s.programs?.program_name) && { label: 'Registration Certificate', onClick: andClose(() => setRegCardStudent(s)) },
      docs && approved && s.enrollment_no && { label: 'ID Card', onClick: () => handleCard(s.id, 'id') },
      // admit_card_released_at is the old single-flag release and stays
      // untouched by the per-semester flow — check both.
      approved && (s.admit_card_released_at || admitCards?.[s.id]?.length > 0) && { label: 'Admit Cards', onClick: andClose(() => setAdmitListStudent(s)) },
      approved && s.exam_result_status && s.exam_result_status !== 'Pending' && { label: 'Result', onClick: andClose(() => setResultStudent(s)) },
    ].filter(Boolean)
  }

  // Raising a re-registration for the centre follows the same rules as the
  // centre's own page: exams over, admit card issued, result declared. When it
  // cannot be raised the menu says why. VERIFYING one is the Account Dept's.
  function reRegAction(s) {
    if (s.status !== 'Approved' || reReg === null || !reRegGate) return null
    const icon = <RefreshCw size={14} />
    const st = reRegState(s, { reReg, admitCards, ...reRegGate })
    if (st === 'pending') return { label: 'Re-Registration', icon, disabled: true, note: 'Requested — verify in Account Dept' }
    if (st === 'final' || !may('students.re_register')) return null
    if (st === 'due') return { label: 'Re-Registration', icon, onClick: () => setReRegStudent(s) }
    return { label: 'Re-Registration', icon, disabled: true,
      note: st === 'waiting' ? 'Exams are not over yet' : reRegBlocker(s, { admitCards, reReg, ...reRegGate })?.label }
  }

  // The same action as a button in the RR column, or why it cannot be done.
  function rrButton(s) {
    const a = reRegAction(s)
    if (!a) return <span className="text-gray-300 text-xs">—</span>
    if (a.disabled) return <span className="block text-[11px] text-gray-500 max-w-[130px] whitespace-normal">{a.note}</span>
    return <Button size="sm" className="whitespace-nowrap" onClick={a.onClick}><RefreshCw size={13} /> Re-Register</Button>
  }

  const examAction = s => s.status === 'Approved' && (s.exam_forwarded_at
    ? { label: 'In Exam Section', icon: <BadgeCheck size={14} className="text-emerald-600" />, disabled: true, note: 'Already forwarded' }
    : may('exam_section.admit_cards') && { label: 'Forward to Exam Section', icon: <Send size={14} />, onClick: () => forwardToExam(s) })

  // The RR tab is for re-registering: its menu holds only that and the Exam
  // Section. Everything else is on the other tabs.
  const actionsFor = s => (onRR ? [reRegAction(s), examAction(s)] : [
    may('students.edit')
      ? { label: 'Edit', icon: <Edit size={14} />, onClick: () => navigate(`/admin/students/edit/${s.id}`) }
      : { label: 'View', icon: <Eye size={14} />, onClick: () => navigate(`/admin/students/view/${s.id}`) },
    (docLinks(s).length > 0 || may('students.documents')) && { label: 'Documents', icon: <FileText size={14} />, onClick: () => setDocsStudent(s) },
    // Papers the office has received itself: scan, or hard copy with who took it.
    may('students.upload_docs') && { label: 'Pending Documents', icon: <FileUp size={14} />, onClick: () => setPendingDocsFor(s) },
    // Certificates, once every semester is declared and passed.
    statusFilter === 'Course Complete' && may('students.edit') && { label: 'Apply Now', icon: <FileBadge size={14} />, onClick: () => setApplyStudent(s) },
    may('students.documents') && { label: 'Download Form', icon: <Download size={14} />, onClick: () => handleDownload(s.id) },
    may('students.credentials') && { label: 'Login Credentials', icon: <KeyRound size={14} />, onClick: () => setCredStudentId(s.id) },
    reRegAction(s),
    examAction(s),
    activeReady && may('students.activate') && (s.is_active === false
      ? { label: 'Activate', icon: <Power size={14} className="text-emerald-600" />, onClick: () => toggleActive(s) }
      : { label: 'Deactivate', icon: <PowerOff size={14} />, onClick: () => toggleActive(s) }),
    may('students.hide') && (s.is_hidden
      ? { label: 'Unhide', icon: <Eye size={14} />, onClick: () => toggleHide(s) }
      : { label: 'Hide', icon: <EyeOff size={14} />, onClick: () => toggleHide(s) }),
    may('students.delete') && { label: 'Delete', icon: <Trash2 size={14} />, tone: 'danger', onClick: () => { setRefundOnDelete(false); setDeleteTarget(s) } },
  ])

  // "1st Semester → 2nd Semester" as "1st Sem → 2nd Sem", to fit the column.
  const shortTerm = t => String(t || '').replace(/\bSemester\b/gi, 'Sem')

  // The lookup role's matches are few — fetch their semester results.
  const lookupIds = lookup ? filtered.map(s => s.id).join(',') : ''
  useEffect(() => {
    if (!lookupIds) return
    let cancelled = false
    fetchResultsForMany(lookupIds.split(',')).then(byKey => {
      if (cancelled || !byKey) return
      const by = {}
      Object.values(byKey).forEach(r => { if (r.status && r.status !== 'Pending') (by[r.student_id] ||= []).push(r) })
      setSemResults(by)
    })
    fetchPrintedDocs(lookupIds.split(',')).then(m => { if (!cancelled) setPrintedDocs(m) })
    return () => { cancelled = true }
  }, [lookupIds])

  // Open a printed document again, as the Print tab printed it.
  async function openPrinted(s, d) {
    setOpeningDoc(`${s.id}:${d.doc_type}:${d.semester}`)
    try {
      const results = semResults[s.id] || []
      const err = d.doc_type === 'MARKSHEET'
        ? await (async () => {
            const r = results.find(x => Number(x.semester) === Number(d.semester))
            return r ? openStatementOfGrades(s, r) : 'This semester has no result on record.'
          })()
        : await openFinalCertificate(s, d, results)
      if (err) alert(err)
    } catch (e) { alert('Could not open the document: ' + (e.message || e)) }
    setOpeningDoc(null)
  }

  // What the Excel / PDF exports contain — the list exactly as filtered.
  const EXPORT_COLUMNS = [
    { header: 'Student Name', value: s => s.student_name },
    { header: 'Enrollment No', value: s => s.enrollment_no || '' },
    { header: 'Gender', value: s => s.gender || '' },
    { header: 'Date of Birth', value: s => (s.date_of_birth ? formatDate(s.date_of_birth) : '') },
    { header: 'Mobile', value: s => s.mobile_no || '' },
    { header: 'Program', value: s => s.programs?.program_name || '' },
    { header: 'Center', value: s => s.centers?.center_name || '' },
    { header: 'Session', value: s => s.academic_sessions?.session_name || '' },
    { header: 'Course Duration', value: coursePeriod },
    { header: 'Completed Sem', value: s => semText(s, 'done') },
    { header: 'Pending Sem', value: s => semText(s, 'left') },
    { header: 'Entry', value: s => s.entry_type || '' },
    { header: 'Entered On', value: s => (s.created_at ? formatDate(s.created_at) : '') },
    { header: 'Form Date', value: s => (s.date_of_submission ? formatDate(s.date_of_submission) : '') },
    { header: 'Status', value: s => s.status || '' },
    { header: 'Hold / Reject Reason', value: s => (s.status === 'Hold' || s.status === 'Rejected' ? s.remarks || '' : '') },
    { header: 'Courier', value: s => courierLabel(courier?.[s.id]) },
    { header: 'Re-Registration', value: s => (reReg?.[s.id] ? `${reReg[s.id].from_term} → ${reReg[s.id].to_term} · ${reReg[s.id].status}` : '') },
    ...(onRR ? [{ header: 'Center Wallet Balance', value: s => (s.centers ? Math.round(Number(s.centers.virtual_balance) || 0) : '') }] : []),
  ]
  const exportMeta = () => {
    const m = []
    if (fromDate || toDate) {
      m.push(`Entered: ${fromDate ? formatDate(fromDate) : 'start'} to ${toDate ? formatDate(toDate) : 'today'}`)
    }
    if (statusFilter !== 'All') m.push(`Status: ${statusFilter}${onRR ? ` ${RR_TABS.find(([k]) => k === rrTab)[1]}` : ''}`)
    // programList / sessionList / centerList are what this page actually holds.
    // These lines named programs / sessions / centers, which do not exist here,
    // so choosing any of those filters made Export PDF throw on click and do
    // nothing — Excel kept working only because it never builds this header.
    if (programFilter !== 'all') m.push(`Program: ${programLabel(programList.find(p => p.id === programFilter))}`)
    if (sessionFilter !== 'all') m.push(`Session: ${sessionList.find(s => s.id === sessionFilter)?.session_name || ''}`)
    if (centerFilter !== 'all') m.push(`Center: ${centerList.find(c => c.id === centerFilter)?.center_name || ''}`)
    return m
  }
  const exportName = () => {
    const range = fromDate || toDate ? `_${fromDate || 'start'}_to_${toDate || 'today'}` : ''
    return `students${range}`
  }

  return (
    <div className="p-6">
      <PageHeader
        title="Students"
        subtitle={lookup ? 'Search to find a student' : `${data.length} students`}
        action={may('students.add') ? { label: <><Plus size={15} /> Add Student</>, onClick: () => navigate('/admin/students/new') } : null}
      />

      {loadError && (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
          <p className="text-sm font-bold text-red-700">Could not load students</p>
          <p className="text-xs text-red-600 mt-1 font-mono break-all">{loadError}</p>
        </div>
      )}

      {listTabs.length > 0 && (
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit mb-4">
          {listTabs.map(t => [t, t]).map(([k, label]) => (
            <button key={k} onClick={() => setView(k)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${view === k ? 'bg-white text-[#933d18] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
              {label}
            </button>
          ))}
        </div>
      )}

      {lookup && (
        <div className="mb-4 bg-white border border-gray-200 rounded-2xl p-4">
          <p className="text-sm font-bold text-gray-900 mb-0.5">Find a student</p>
          <p className="text-xs text-gray-500 mb-3">Fill at least two of the four — the list shows only the students that match.</p>
          <div className="flex flex-wrap gap-3 items-end">
            <div className="flex flex-col">
              <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Student Name</label>
              <input value={sName} onChange={e => setSName(e.target.value)} placeholder="Student name"
                className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm w-64 focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white" />
            </div>
            <div className="flex flex-col">
              <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Father Name</label>
              <input value={sFather} onChange={e => setSFather(e.target.value)} placeholder="Father's name"
                className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm w-64 focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white" />
            </div>
            <div className="flex flex-col">
              <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Date of Birth</label>
              <div className="w-40"><DateInput bare value={sDob} onChange={e => setSDob(e.target.value)}
                className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm w-full focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white" /></div>
            </div>
            <div className="flex flex-col">
              <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Enrollment No.</label>
              <input value={sEnroll} onChange={e => setSEnroll(e.target.value)} placeholder="Enrollment no."
                className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm w-52 font-mono focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white" />
            </div>
            {lookupFields > 0 && (
              <button type="button" onClick={() => { setSName(''); setSFather(''); setSDob(''); setSEnroll('') }}
                className="text-xs font-semibold text-gray-500 hover:text-gray-800 underline mb-3">Clear</button>
            )}
          </div>
        </div>
      )}

      {/* The search-only lookup has nothing but its own three fields. */}
      {!lookup && (
      <div className="flex flex-wrap xl:flex-nowrap gap-3 mb-3 items-end">
        {!lookup && (
        <div className="relative flex-1 min-w-[150px]">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className="pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm w-full focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white"
            placeholder="Search name, enrollment, mobile, program, center..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        )}
        <div className="flex flex-col flex-1 min-w-[130px]">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Super Center</label>
          <select
            value={superFilter}
            onChange={e => { setSuperFilter(e.target.value); setCenterFilter('all') }}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 cursor-pointer w-full"
          >
            <option value="all">All Super Centers</option>
            {superCenters.map(sc => (
              <option key={sc.id} value={sc.id}>{sc.center_name}{sc.center_code ? ` (${sc.center_code})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col flex-1 min-w-[130px]">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Center</label>
          <select
            value={centerFilter}
            onChange={e => setCenterFilter(e.target.value)}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 cursor-pointer w-full"
          >
            <option value="all">All Centers</option>
            {scopedCenters.map(c => (
              <option key={c.id} value={c.id}>{c.center_name}{c.center_code ? ` (${c.center_code})` : ''}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col flex-1 min-w-[130px]">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Program</label>
          <select
            value={programFilter}
            onChange={e => setProgramFilter(e.target.value)}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 cursor-pointer w-full"
          >
            <option value="all">All Programs</option>
            {programList.map(p => (
              <option key={p.id} value={p.id}>{programLabel(p)}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col flex-1 min-w-[130px]">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Session</label>
          <select
            value={sessionFilter}
            onChange={e => setSessionFilter(e.target.value)}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 cursor-pointer w-full"
          >
            <option value="all">All Sessions</option>
            {sessionList.map(se => (
              <option key={se.id} value={se.id}>{se.session_name}</option>
            ))}
          </select>
        </div>
        {/* How many admissions came in over a period — filters on the form's
            submission date, and the exports below carry the same range. */}
        <div className="flex flex-col w-[148px] shrink-0">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">Entered From</label>
          <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 w-full" />
        </div>
        <div className="flex flex-col w-[148px] shrink-0">
          <label className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">To</label>
          <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}
            className="py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 w-full" />
        </div>
        {(fromDate || toDate) && (
          <button onClick={() => { setFromDate(''); setToDate('') }}
            className="py-2.5 text-xs font-bold text-gray-500 hover:text-[#933d18] underline whitespace-nowrap shrink-0">
            Clear dates
          </button>
        )}
      </div>
      )}

      {/* A lookup role picks its list from the tabs above, not this bar. */}
      {!searchOnly && (
      <div className="flex flex-wrap gap-3 mb-4">
        <div className="flex gap-1.5 flex-wrap">
          {statusTabs.map(s => {
            const n = tabCount(s)
            // While searching, the tabs that hold a match stand out.
            const found = search.trim() && s !== 'All' && n > 0 && statusFilter !== s
            return (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
                statusFilter === s
                  ? 'bg-[#933d18] text-white shadow-sm'
                  : found ? 'bg-amber-50 border border-amber-400 text-amber-800 ring-2 ring-amber-200'
                  : 'bg-white border border-gray-200 text-gray-500 hover:border-[#933d18]/40 hover:text-[#933d18]'
              }`}
            >
              {s}
              {n !== null && (
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${statusFilter === s ? 'bg-white/20 text-white' : found ? 'bg-amber-400 text-white' : 'bg-gray-100 text-gray-500'}`}>{n}</span>
              )}
            </button>
            )
          })}
          {!lookup && (
          <button
            onClick={() => setShowHidden(v => !v)}
            title={showHidden ? 'Back to visible students' : 'Show hidden students'}
            className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1.5 ${
              showHidden
                ? 'bg-gray-700 text-white shadow-sm'
                : 'bg-white border border-gray-200 text-gray-500 hover:border-gray-400 hover:text-gray-700'
            }`}
          >
            {showHidden ? <EyeOff size={13} /> : <Eye size={13} />}
            {showHidden ? 'Hidden' : 'Show Hidden'}
            {hiddenCount > 0 && !lookup && (
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${showHidden ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500'}`}>{hiddenCount}</span>
            )}
          </button>
          )}
          {may('students.export') && (
            <button onClick={() => setExportOpen(true)} title="Tick the details you want, then Excel or PDF"
              className="px-3 py-2 rounded-xl text-xs font-semibold transition-all inline-flex items-center gap-1.5 bg-white border border-gray-200 text-[#933d18] hover:border-[#933d18]">
              <FileSpreadsheet size={13} /> Export
            </button>
          )}
        </div>
        {onRR && (
        <div className="w-full flex items-center gap-1.5 flex-wrap">
          {RR_TABS.map(([key, label]) => (
            <button key={key} onClick={() => setRrTab(key)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                rrTab === key
                  ? 'bg-[#933d18] text-white shadow-sm'
                  : 'bg-white border border-gray-200 text-gray-500 hover:border-[#933d18]/40 hover:text-[#933d18]'
              }`}>
              {label}
              <span className={`ml-1.5 ${rrTab === key ? 'text-white/70' : 'text-gray-400'}`}>
                ({inScope.filter(s => rrOf[s.id] === key).length})
              </span>
            </button>
          ))}
          <span className="text-[11px] text-gray-400 ml-1">
            {rrTab === 'pending'
              ? 'Current term finished (admit card issued, result declared) — re-registration for the next term still to be done'
              : 'Re-registered — nothing due right now'}
          </span>
        </div>
        )}
      </div>
      )}

      <StudentExportModal isOpen={exportOpen} onClose={() => setExportOpen(false)}
        students={filtered.map(s => ({ ...s, sems_done: semText(s, 'done'), sems_left: semText(s, 'left') }))} meta={exportMeta()} />

      {!loading && canTick && filtered.length > 0 && (centerFilter !== 'all' || tickedList.length > 0) && (() => {
        const cName = centerFilter === 'all' ? 'All centers' : centerList.find(c => c.id === centerFilter)?.center_name || 'this centre'
        const inactive = filtered.filter(s => s.is_active === false).length
        const some = tickedList.length > 0
        const target = some ? tickedList : filtered
        const whose = some ? '' : ` of ${cName}`
        return (
          <div className="flex items-center justify-between gap-3 flex-wrap bg-white border border-gray-200 rounded-xl px-4 py-2.5">
            <p className="text-sm text-gray-700">
              <span className="font-semibold">{cName}</span> — {filtered.length} student{filtered.length === 1 ? '' : 's'} shown
              <span className="text-gray-400"> · {filtered.length - inactive} active · {inactive} inactive</span>
              {some && <span className="font-bold text-[#933d18]"> · {tickedList.length} ticked</span>}
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => bulkActive(true, target, whose)}>
                <Power size={13} className="text-emerald-600" /> {some ? `Activate (${tickedList.length})` : 'Activate all'}
              </Button>
              <Button size="sm" variant="secondary" disabled={bulkBusy} onClick={() => bulkActive(false, target, whose)}>
                <PowerOff size={13} className="text-red-500" /> {some ? `Deactivate (${tickedList.length})` : 'Deactivate all'}
              </Button>
            </div>
          </div>
        )
      })()}

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : lookup ? (
        // The lookup role's view: who the student is, and every document and
        // certificate in one row — plus what is still missing, uploadable here.
        <Table>
          <Thead>
            <tr>
              <Th>#</Th><Th>Student Name</Th><Th>Father's Name</Th><Th>Enrollment</Th><Th>Program</Th><Th>Session</Th>
              <Th>Admission Form</Th><Th>Documents</Th><Th>Registration Certificate</Th><Th>ID Card</Th>
              <Th>Admit Card</Th><Th>Result</Th><Th>Pending Documents</Th><Th>View</Th>
            </tr>
          </Thead>
          <Tbody>
            {filtered.length === 0 ? (
              <Tr><Td colSpan={14} className="text-center text-gray-400 py-12">
                {lookupReady ? 'No students found' : 'Search by at least two of: student name, father name, date of birth, enrollment no.'}
              </Td></Tr>
            ) : filtered.map((s, i) => {
              const approved = s.status === 'Approved'
              const hasAdmit = s.admit_card_released_at || admitCards?.[s.id]?.length > 0
              const semDone = semResults[s.id] || []
              const hasResult = semDone.length > 0 || (s.exam_result_status && s.exam_result_status !== 'Pending')
              const missing = PENDING_DOCS.filter(([col]) => !s[col])
              const dash = <span className="text-gray-300 text-xs">—</span>
              return (
                <Tr key={s.id}>
                  <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                  <Td>
                    <p className="font-semibold text-gray-900">{s.student_name}</p>
                    <p className="text-xs text-gray-400 mt-0.5">{s.date_of_birth ? formatDate(s.date_of_birth) : ''}</p>
                  </Td>
                  <Td className="text-gray-600 text-sm">{s.fathers_name || '—'}</Td>
                  <Td className="text-gray-500 font-mono text-xs">{s.enrollment_no || '—'}</Td>
                  <Td className="text-gray-500 text-xs min-w-[150px] whitespace-normal break-words">{s.programs?.program_name || '—'}</Td>
                  <Td className="text-gray-500 text-xs">{s.academic_sessions?.session_name || '—'}</Td>
                  <Td>
                    {may('students.documents') ? (
                      <Button size="sm" variant="ghost" onClick={() => handleDownload(s.id)} disabled={downloading === s.id} title="Admission Form PDF">
                        <Download size={14} className={downloading === s.id ? 'animate-pulse text-[#933d18]' : 'text-gray-600'} />
                      </Button>
                    ) : dash}
                  </Td>
                  <Td>
                    {may('students.documents') ? (
                      <Button size="sm" variant="ghost" onClick={() => handleAllDocuments(s.id)} disabled={downloading === `${s.id}-docs`} title="All uploaded documents">
                        <FolderDown size={14} className={downloading === `${s.id}-docs` ? 'animate-pulse text-[#933d18]' : 'text-gray-600'} />
                      </Button>
                    ) : dash}
                  </Td>
                  <Td>
                    {approved && !isPhdProgram(s.programs?.program_name) && may('students.documents') ? (
                      <Button size="sm" variant="ghost" onClick={() => setRegCardStudent(s)} title="Registration Certificate">
                        <FileText size={14} className="text-indigo-600" />
                      </Button>
                    ) : dash}
                  </Td>
                  <Td>
                    {approved && s.enrollment_no && may('students.documents') ? (
                      <Button size="sm" variant="ghost" onClick={() => handleCard(s.id, 'id')} disabled={downloading === `${s.id}-id`} title="ID Card">
                        <CreditCard size={14} className={downloading === `${s.id}-id` ? 'animate-pulse text-[#933d18]' : 'text-emerald-600'} />
                      </Button>
                    ) : dash}
                  </Td>
                  <Td>
                    {hasAdmit ? (
                      <Button size="sm" variant="ghost" onClick={() => setAdmitListStudent(s)} title="Admit Cards">
                        <ClipboardList size={14} className="text-[#933d18]" />
                      </Button>
                    ) : dash}
                  </Td>
                  <Td>
                    {hasResult ? (
                      <Button size="sm" variant="ghost" onClick={() => semDone.length ? setSemResultStudent(s) : setResultStudent(s)}
                        title={semDone.length ? `Result — Sem ${semDone.map(r => r.semester).sort((a, b) => a - b).join(', ')}` : 'Result'}>
                        <Award size={14} className={(semDone.length ? semDone.every(r => r.status !== 'Fail') : s.exam_result_status === 'Pass') ? 'text-emerald-600' : 'text-red-500'} />
                        {semDone.length > 0 && <span className="text-[10px] font-bold text-gray-500">{semDone.length}</span>}
                      </Button>
                    ) : !printedDocs[s.id]?.length && dash}
                    {/* Printed by the Exam Section — click to see it again. */}
                    {printedDocs[s.id]?.length > 0 && (
                      <div className="flex flex-col items-start gap-1 mt-1">
                        {printedDocs[s.id].map(d => {
                          const k = `${s.id}:${d.doc_type}:${d.semester}`
                          return (
                            <button key={k} onClick={() => openPrinted(s, d)} disabled={openingDoc === k}
                              title={`View the printed ${docTitle(d)}`}
                              className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded bg-emerald-50 text-emerald-700 hover:bg-emerald-100 whitespace-nowrap disabled:opacity-50">
                              <Eye size={10} /> {openingDoc === k ? '…' : docTitle(d)}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </Td>
                  <Td className="min-w-[190px]">
                    {missing.length === 0 ? (
                      <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">All uploaded</span>
                    ) : (
                      <div className="space-y-1">
                        {missing.map(([col, label]) => {
                          const busy = docUploading === `${s.id}:${col}`
                          return (
                            <div key={col} className="flex items-center justify-between gap-2">
                              <span className="text-xs text-red-600">{label}</span>
                              {may('students.upload_docs') && (
                                <label className={`text-[11px] font-bold px-2 py-0.5 rounded-md border cursor-pointer ${busy ? 'text-gray-400 border-gray-200' : 'text-[#933d18] border-[#933d18]/30 hover:bg-[#933d18]/5'}`}>
                                  {busy ? 'Uploading…' : 'Upload'}
                                  <input type="file" accept="image/*,application/pdf" className="hidden" disabled={busy}
                                    onChange={e => { uploadPendingDoc(s, col, e.target.files?.[0]); e.target.value = '' }} />
                                </label>
                              )}
                            </div>
                          )
                        })}
                      </div>
                    )}
                  </Td>
                  <Td>
                    <div className="flex items-center gap-1">
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/admin/students/view/${s.id}`)} title="View student and documents">
                        <Eye size={14} className="text-[#933d18]" />
                      </Button>
                      {lookupCanEdit && (
                        <Button size="sm" variant="ghost" onClick={() => navigate(`/admin/students/edit/${s.id}`)} title="Edit student">
                          <Edit size={14} />
                        </Button>
                      )}
                    </div>
                  </Td>
                </Tr>
              )
            })}
          </Tbody>
        </Table>
      ) : (
        <Table stickyScroll>
          <Thead>
            <tr>
              {canTick && (
                <Th className="w-10 !pr-0">
                  <input type="checkbox" title="Tick all students shown" className="w-4 h-4 accent-[#933d18] cursor-pointer align-middle"
                    checked={allTicked} ref={el => { if (el) el.indeterminate = tickedList.length > 0 && !allTicked }}
                    onChange={() => setTicked(allTicked ? new Set() : new Set(filtered.map(s => s.id)))} />
                </Th>
              )}
              <Th>#</Th>
              <Th>Student Name</Th>
              <Th>Enrollment No</Th>
              <Th>Program</Th>
              {!lookup && <Th>Center</Th>}
              <Th>Session</Th>
              <Th>Course Duration</Th>
              <Th>Complete</Th>
              <Th>Pending</Th>
              <Th>Mobile</Th>
              <Th>Entry</Th>
              {!lookup && <Th>Entered On</Th>}
              <Th>Status</Th>
              {onRR && <Th>Wallet Balance</Th>}
              {onRR && <Th>RR</Th>}
              <Th>Courier</Th>
              <Th>Actions</Th>
            </tr>
          </Thead>
          <Tbody>
            {filtered.length === 0 ? (
              <Tr><Td colSpan={18} className="text-center text-gray-400 py-12">
                {lookupReady ? 'No students found' : 'Search by at least two of: student name, father name, date of birth, enrollment no.'}
              </Td></Tr>
            ) : filtered.map((s, i) => (
              <Tr key={s.id} className={canTick && ticked.has(s.id) ? 'bg-orange-50/60' : ''}>
                {canTick && (
                  <Td className="w-10 !pr-0">
                    <input type="checkbox" className="w-4 h-4 accent-[#933d18] cursor-pointer align-middle" aria-label={`Tick ${s.student_name}`}
                      checked={ticked.has(s.id)} onChange={() => toggleTick(s.id)} />
                  </Td>
                )}
                <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                <Td>
                  <div className="flex items-center gap-2">
                    <p className="font-semibold text-gray-900">{s.student_name}</p>
                    {s.is_hidden && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500 border border-gray-200 inline-flex items-center gap-0.5">
                        <EyeOff size={9} /> Hidden
                      </span>
                    )}
                    {s.is_active === false && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-red-50 text-red-600 border border-red-200 inline-flex items-center gap-0.5">
                        <PowerOff size={9} /> Inactive
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 mt-0.5">{s.gender}{s.date_of_birth ? ` · ${formatDate(s.date_of_birth)}` : ''}</p>
                  {/* Why: the remark written when it was put on hold or rejected. */}
                  {!onRR && (s.status === 'Hold' || s.status === 'Rejected') && (
                    <div className="mt-1 w-[220px] whitespace-normal text-[11px] leading-snug">
                      {s.status === 'Hold' && (
                        <p className={`font-semibold ${s.doc_verified_at ? 'text-indigo-500' : 'text-amber-600'}`}>
                          {s.doc_verified_at ? 'With Account Dept.' : 'Sent back for correction'}
                        </p>
                      )}
                      <p className="text-gray-600 whitespace-pre-line break-words">{s.remarks?.trim() || 'No reason was written'}</p>
                    </div>
                  )}
                </Td>
                <Td className="text-gray-500 font-mono text-xs">{s.enrollment_no || '—'}</Td>
                <Td className="text-gray-500 text-xs min-w-[160px] whitespace-normal break-words">{s.programs?.program_name || '—'}</Td>
                {!lookup && <Td className="text-gray-500 text-xs">{s.centers?.center_name || '—'}</Td>}
                <Td className="text-gray-500 text-xs">{s.academic_sessions?.session_name || '—'}</Td>
                <Td className="text-gray-500 text-xs">
                  {/* One month per line, so the column stays narrow. */}
                  {coursePeriod(s).split(' - ').map((m, k) => <span key={k} className="block whitespace-nowrap">{k ? `- ${m}` : m || '—'}</span>)}
                </Td>
                <Td className="text-emerald-700 text-xs font-semibold min-w-[72px]">{semText(s, 'done') || '—'}</Td>
                <Td className="text-amber-700 text-xs font-semibold min-w-[72px]">{semText(s, 'left') || '—'}</Td>
                <Td className="text-gray-500">{s.mobile_no || '—'}</Td>
                <Td className="text-gray-500 text-xs">{s.entry_type || '—'}</Td>
                {!lookup && (
                <Td className="text-gray-600 text-xs whitespace-nowrap"
                  title={s.created_at ? new Date(s.created_at).toLocaleString('en-IN') : ''}>
                  {s.created_at ? formatDate(s.created_at) : '—'}
                </Td>
                )}
                <Td>
                  {/* On the RR tab the column reads the re-registration — which
                      term to which. The tab already says Complete or Pending;
                      only a rejected request is named. */}
                  {onRR && rrTab === 'pending' && (reReg?.[s.id]?.status || 'Approved') === 'Approved' ? (
                    <span className="inline-block text-[10px] font-bold px-2 py-1 rounded-lg whitespace-nowrap bg-amber-50 text-amber-700">
                      {shortTerm(nextTerm(s).currentLabel)} → {shortTerm(nextTerm(s).nextLabel)}
                    </span>
                  ) : onRR && reReg?.[s.id] ? (() => {
                    const rr = reReg[s.id]
                    const tone = rr.status === 'Approved' ? 'bg-emerald-50 text-emerald-700'
                      : rr.status === 'Rejected' ? 'bg-red-50 text-red-700' : 'bg-amber-50 text-amber-700'
                    return (
                      <span className={`inline-block text-[10px] font-bold px-2 py-1 rounded-lg whitespace-nowrap ${tone}`}
                        title={rr.requested_at ? `Requested ${formatDate(rr.requested_at)}` : ''}>
                        {shortTerm(rr.from_term)} → {shortTerm(rr.to_term)}{rr.status === 'Rejected' ? ' · Rejected' : ''}
                      </span>
                    )
                  })() : <Badge status={s.status?.toLowerCase()}>{s.status || 'Pending'}</Badge>}
                </Td>
                {/* The center's money, seen before re-registering from it. */}
                {onRR && (
                  <Td className={`text-xs font-bold whitespace-nowrap ${Number(s.centers?.virtual_balance) > 0 ? 'text-emerald-700' : 'text-red-600'}`}>
                    {s.centers ? `₹${Math.round(Number(s.centers.virtual_balance) || 0).toLocaleString('en-IN')}` : '—'}
                  </Td>
                )}
                {onRR && <Td>{rrButton(s)}</Td>}
                <Td>
                  {/* Documents (and, for a Marksheet, which semesters) that have
                      gone by courier (Courier Details). */}
                  {courierLabel(courier?.[s.id]) ? (
                    <button type="button" onClick={() => setCourierStudent(s)} disabled={!may('students.documents')}
                      className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded-lg whitespace-nowrap bg-sky-50 text-sky-700 enabled:hover:bg-sky-100 enabled:cursor-pointer transition-colors"
                      title={courier[s.id].couriers.map(c =>
                        `${c.date ? formatDate(c.date) : '—'}${c.docs ? ` · ${c.docs}` : ''}${c.sems.length ? ` · Sem ${c.sems.join(', ')}` : ''}${c.tracking_no ? ` · ${c.tracking_no}` : ''}`).join('\n')}>
                      <Truck size={11} /> {courierLabel(courier?.[s.id])} {may('students.documents') && <Eye size={11} />}
                    </button>
                  ) : <span className="text-gray-300 text-xs">—</span>}
                </Td>
                <Td><ActionMenu items={actionsFor(s)} /></Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {/* Daily / range report — exports exactly what the filters above show. */}
      <div className="flex items-center justify-between gap-3 flex-wrap mt-4">
        <p className="text-xs text-gray-500">
          Showing <span className="font-bold text-gray-700">{filtered.length}</span>{lookup ? ' matching' : ` of ${data.length}`} students
          {(fromDate || toDate) && (
            <> · entered {fromDate ? formatDate(fromDate) : 'start'} — {toDate ? formatDate(toDate) : 'today'}</>
          )}
        </p>
        {may('students.export') && (
        <div className="flex gap-2">
          <Button variant="primary" size="md" title="Tick the details you want, then Excel or PDF"
            onClick={() => setExportOpen(true)}>
            <FileSpreadsheet size={14} /> Export — Choose Details
          </Button>
          <Button variant="secondary" size="md"
            onClick={() => exportCsv(exportName(), EXPORT_COLUMNS, filtered)}>
            <FileSpreadsheet size={14} /> Export Excel
          </Button>
          <Button variant="secondary" size="md"
            onClick={() => exportPdf('Student Admission Report', EXPORT_COLUMNS, filtered, exportMeta())}>
            <FileText size={14} /> Export PDF
          </Button>
        </div>
        )}
      </div>

      {/* Raise-only: a pending request is decided in the Account Dept queue,
          so this modal never opens in review mode from this page any more. */}
      {reRegStudent && (
        <ReRegistrationModal
          student={reRegStudent}
          request={null}
          mode="request"
          onClose={() => setReRegStudent(null)}
          onDone={() => { setReRegStudent(null); fetchData() }}
        />
      )}

      {applyStudent && (
        <CertificateApplyModal student={applyStudent} onClose={() => setApplyStudent(null)}
          onPendingDocs={may('students.upload_docs') ? () => { setPendingDocsFor(applyStudent); setApplyStudent(null) } : undefined} />
      )}
      {pendingDocsFor && (
        <OfficePendingDocsModal student={pendingDocsFor} onClose={() => setPendingDocsFor(null)} onDone={fetchData} />
      )}

      {regCardStudent && (
        <RegistrationCardModal student={regCardStudent} onClose={() => setRegCardStudent(null)} actionLabel={searchOnly ? 'Download' : 'Generate'} showFee={!searchOnly} />
      )}

      {docsStudent && (
        <StudentDocsModal student={docsStudent} links={docLinks(docsStudent)} showFiles={may('students.documents')} onClose={() => setDocsStudent(null)} />
      )}

      {courierStudent && courier?.[courierStudent.id] && (
        <CourierDocsModal student={courierStudent} entry={courier[courierStudent.id]} onClose={() => setCourierStudent(null)} />
      )}

      {admitListStudent && (
        <AdmitCardListModal student={admitListStudent} onClose={() => setAdmitListStudent(null)} />
      )}

      {credStudentId && (
        <CredModal studentId={credStudentId} onClose={() => setCredStudentId(null)} />
      )}

      {resultStudent && (
        <ResultViewModal student={resultStudent} onClose={() => setResultStudent(null)} />
      )}
      {semResultStudent && (
        <SemesterResultViewModal student={semResultStudent} onClose={() => setSemResultStudent(null)} printable />
      )}

      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm mx-4">
            <div className="p-5 border-b border-gray-100 flex items-center gap-2">
              <div className="w-9 h-9 rounded-xl bg-red-100 flex items-center justify-center shrink-0">
                <AlertTriangle size={17} className="text-red-600" />
              </div>
              <h3 className="font-bold text-gray-900">Delete Student</h3>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-sm text-gray-600">
                Are you sure you want to permanently delete{' '}
                <span className="font-bold text-gray-900">{deleteTarget.student_name}</span>?
                This action cannot be undone.
              </p>
              {(() => {
                const held = Number(deleteTarget.fee_held || 0)
                const collected = Number(deleteTarget.fee_collected || 0)
                if (held <= 0 && collected <= 0) return null
                const back = held + (refundOnDelete ? collected : 0)
                return (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3 text-xs text-emerald-800 space-y-1.5">
                    {held > 0 && <p>Held from the centre's wallet: <b>₹{held.toLocaleString('en-IN')}</b> — goes back.</p>}
                    {collected > 0 && (
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input type="checkbox" className="mt-0.5" checked={refundOnDelete} onChange={e => setRefundOnDelete(e.target.checked)} />
                        <span>Return the fee collected — <b>₹{collected.toLocaleString('en-IN')}</b> — to the centre's wallet</span>
                      </label>
                    )}
                    <p className="font-bold">Back to {deleteTarget.centers?.center_name || 'the centre'}'s wallet: ₹{back.toLocaleString('en-IN')}</p>
                  </div>
                )
              })()}
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-700">
                Any coupon reserved by this application will be released back for reuse.
              </div>
            </div>
            <div className="p-5 pt-0 flex gap-2 justify-end">
              <Button variant="outline" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</Button>
              <Button variant="danger" onClick={handleDelete} disabled={deleting}>
                <Trash2 size={14} /> {deleting ? 'Deleting...' : 'Delete'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
