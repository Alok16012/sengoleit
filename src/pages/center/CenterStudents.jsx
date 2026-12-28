import { useEffect, useState } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import Button from '../../components/ui/Button'
import { Plus, Search, Download, Send, PencilLine, FileBadge } from 'lucide-react'
import { courseComplete, fetchReRegistrations, nextTerm, reRegBlocker } from '../../utils/reRegistration'
import { admitCardsForMany } from '../../utils/semesterAdmitCards'
import ForwardStudentModal from '../../components/ForwardStudentModal'
import CenterStudentAction from '../../components/CenterStudentAction'
import { fetchDeclaredSemesters } from '../../utils/semesterResults'
import { generateStudentPDF } from '../../utils/generateStudentPDF'
import { resolveStudentDocUrls } from '../../utils/resolveStudentDocs'
import DateRange from '../../components/ui/DateRange'
import ExportButtons from '../../components/ExportButtons'
import { formatDate } from '../../utils/formatDate'
import { inDateRange, dateRangeText } from '../../utils/dateRange'

const STATUS_FILTERS = ['All', 'Pending', 'Reviewing', 'Document Verified', 'Account Section', 'Hold', 'Rejected', 'Admitted', 'Course Complete']

const STATUS_DISPLAY = {
  'Pending': 'Pending',
  'Reviewing': 'Documents Verification',
  'Document Verified': 'Documents Verified',
  'Account Section': 'Under Process for Enrollment',
  'Rejected': 'Rejected',
  'Admitted': 'Enrolled',
  'Hold': 'Hold',
}

const STATUS_COLOR = {
  'Pending': 'bg-amber-50 text-amber-700',
  'Reviewing': 'bg-blue-50 text-blue-700',
  'Document Verified': 'bg-indigo-50 text-indigo-700',
  'Account Section': 'bg-purple-50 text-purple-700',
  'Rejected': 'bg-red-50 text-red-700',
  'Admitted': 'bg-emerald-50 text-emerald-700',
  'Hold': 'bg-orange-50 text-orange-700',
}

// The DB status is only Pending / Hold / Approved / Rejected; the finer stage
// (shown as the tabs & badge) is derived from status + the workflow flags.
function stageOf(s) {
  if (s.status === 'Rejected') return 'Rejected'
  if (s.status === 'Approved') return 'Admitted'                 // Enrolled
  if (s.status === 'Hold') return s.doc_verified_at ? 'Account Section' : 'Hold'
  return s.forwarded_at ? 'Reviewing' : 'Pending'                // Pending status
}

// Match a student to the selected tab. 'Documents Verified' and 'Under Process
// for Enrollment' are the same underlying state (doc-verified, at Account).
function matchesFilter(s, filter, results) {
  if (filter === 'All') return true
  // Every semester's result declared and passed — the admin list's own rule.
  if (filter === 'Course Complete') return courseComplete(s, results)
  const st = stageOf(s)
  if (filter === 'Document Verified' || filter === 'Account Section') return st === 'Account Section'
  return st === filter
}

export default function CenterStudents() {
  const [data, setData] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [range, setRange] = useState({ from: '', to: '' })   // by Entered On
  const [downloading, setDownloading] = useState(null)
  // Re-Registration: latest request per student ({} = none, null = table missing)
  const [reReg, setReReg] = useState({})
  // What the Exam Section has done for each enrolled student — the admit cards
  // it has issued and the results it has declared. Re-Registration opens off
  // these, not off enrolment. null = migration not run, so the gate stands down.
  const [admitCards, setAdmitCards] = useState({})
  const [results, setResults] = useState({})
  const [myCenterId, setMyCenterId] = useState(null)
  const [forwardStudent, setForwardStudent] = useState(null)   // whose "Forward?" window is open
  const [applyStudent, setApplyStudent] = useState(null)       // Apply Now: certificates of a finished course
  const { user } = useAuth()
  // The header search bar lands here as ?q=… — adopt it as the list filter.
  const location = useLocation()
  useEffect(() => {
    const q = new URLSearchParams(location.search).get('q')
    if (q != null) setSearch(q)
  }, [location.search])
  const navigate = useNavigate()

  useEffect(() => {
    if (!user) return
    supabase.from('centers').select('id').eq('email', user.email).single()
      .then(({ data: cd }) => { if (cd) { setMyCenterId(cd.id); fetchStudents(cd.id) } })
  }, [user])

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

  async function fetchStudents(centerId) {
    setLoading(true)
    const { data } = await supabase
      .from('students')
      .select('id, student_name, enrollment_no, admission_number, mobile_no, gender, status, remarks, created_at, doc_verified_at, forwarded_at, semester_year, fee_collected, coupon_discount, course_coupon_discount, course_coupon_code, fee_sharing_pct, center_id, programme_id, session_id, programs(program_name, duration, semester_year), academic_sessions(session_name), centers(id, center_name, virtual_balance, is_staging)')
      .eq('center_id', centerId)
      .order('created_at', { ascending: false })
    setData(data || [])
    // Cards and results are only asked for the enrolled students — they are the
    // only rows that can carry a Re-Reg button, and the whole list would send
    // every id of the centre into the filter for nothing.
    const enrolled = (data || []).filter(s => s.status === 'Approved').map(s => s.id)
    const [rr, cards, res] = await Promise.all([
      // null = add_re_registration.sql not run yet, so the feature stays hidden.
      fetchReRegistrations((data || []).map(s => s.id)),
      admitCardsForMany(enrolled),
      fetchDeclaredSemesters(enrolled),
    ])
    setReReg(rr); setAdmitCards(cards); setResults(res)
    setLoading(false)
  }

  const filtered = data.filter(s => {
    const searchStr = `${s.student_name} ${s.enrollment_no} ${s.mobile_no} ${s.admission_number} ${s.programs?.program_name || ''} ${s.academic_sessions?.session_name || ''}`.toLowerCase()
    const matchSearch = searchStr.includes(search.toLowerCase())
    // "Pending" must mean the same thing as the sidebar Pending Student List:
    // status Pending AND not yet forwarded to the Document Dept. A forwarded
    // pending student is "in process", so it drops out of this tab.
    return matchSearch && inDateRange(s.created_at, range) && matchesFilter(s, statusFilter, results)
  })

  const tabLabel = STATUS_DISPLAY[statusFilter] || statusFilter

  return (
    <div className="p-6">
      <PageHeader
        title="My Students"
        subtitle={`${data.length} students`}
        action={{ label: <><Plus size={15} /> Add Student</>, onClick: () => navigate('/center/students/new') }}
      />

      <div className="flex flex-wrap gap-3 mb-4">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm w-64 focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white"
            placeholder="Search students..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <div className="flex gap-1.5 flex-wrap">
          {STATUS_FILTERS.map(s => (
            <button key={s} onClick={() => setStatusFilter(s)}
              className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                statusFilter === s ? 'bg-[#933d18] text-white shadow-sm' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#933d18]/40 hover:text-[#933d18]'
              }`}>
              {s === 'All' ? 'All' : (STATUS_DISPLAY[s] || s)}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <DateRange label="Entered From" value={range} onChange={setRange} />
        {/* The open tab, exactly as searched and dated. */}
        <ExportButtons className="ml-auto" title={`Students — ${tabLabel}`} filename={`students-${tabLabel.toLowerCase().replace(/\W+/g, '-')}`} rows={filtered}
          meta={[
            ...(data[0]?.centers?.center_name ? [data[0].centers.center_name] : []),
            ...(search.trim() ? [`Search: ${search.trim()}`] : []),
            ...dateRangeText('Entered', range),
          ]}
          columns={[
            { header: 'Student Name', value: s => s.student_name || '' },
            { header: 'Gender', value: s => s.gender || '' },
            { header: 'Application No', value: s => s.admission_number || '' },
            { header: 'Enrollment No', value: s => (s.status === 'Approved' ? s.enrollment_no || '' : '') },
            { header: 'Program', value: s => s.programs?.program_name || '' },
            { header: 'Session', value: s => s.academic_sessions?.session_name || '' },
            { header: 'Mobile', value: s => s.mobile_no || '' },
            { header: 'Entered On', value: s => (s.created_at ? formatDate(s.created_at) : '') },
            { header: 'Status', value: s => STATUS_DISPLAY[stageOf(s)] || stageOf(s) },
            { header: 'Remarks', value: s => s.remarks || '' },
          ]} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Student Name</Th>
              <Th>Application No</Th>
              <Th>Enrollment No</Th>
              <Th>Program</Th>
              <Th>Session</Th>
              <Th>Mobile</Th>
              <Th>Entered On</Th>
              <Th>Remarks</Th>
              <Th>Status</Th>
              <Th>Actions</Th>
            </tr>
          </Thead>
          <Tbody>
            {filtered.length === 0 ? (
              <Tr><Td colSpan={11} className="text-center text-gray-400 py-12">No students found</Td></Tr>
            ) : filtered.map((s, i) => (
              <Tr key={s.id}>
                <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                <Td>
                  <p className="font-semibold text-gray-900">{s.student_name}</p>
                  <p className="text-xs text-gray-400 mt-0.5">{s.gender}</p>
                </Td>
                <Td>
                  {s.admission_number
                    ? <span className="font-mono text-xs font-bold text-[#933d18]">{s.admission_number}</span>
                    : <span className="text-xs text-gray-300">—</span>
                  }
                </Td>
                <Td>
                  {s.status === 'Approved'
                    ? <span className="font-mono text-xs font-bold text-emerald-700">{s.enrollment_no || '—'}</span>
                    : <span className="text-xs text-gray-300">—</span>
                  }
                </Td>
                <Td className="text-gray-500 text-xs">{s.programs?.program_name || '—'}</Td>
                <Td className="text-gray-500 text-xs">{s.academic_sessions?.session_name || '—'}</Td>
                <Td className="text-gray-500">{s.mobile_no || '—'}</Td>
                <Td className="text-gray-500 text-xs whitespace-nowrap">{s.created_at ? formatDate(s.created_at) : '—'}</Td>
                <Td className={`text-xs max-w-[240px] align-top ${s.remarks ? 'min-w-[200px]' : ''}`} title={s.remarks}>
                  {s.remarks
                    ? <span className={`whitespace-pre-line break-words ${s.status === 'Rejected' ? 'text-red-600 font-medium' : 'text-gray-500'}`}>{s.remarks}</span>
                    : <span className="text-gray-300">—</span>
                  }
                </Td>
                <Td>
                  {(() => { const st = stageOf(s); return (
                    <span className={`text-[11px] font-bold px-2 py-1 rounded-full whitespace-nowrap ${STATUS_COLOR[st] || 'bg-gray-50 text-gray-600'}`}>
                      {STATUS_DISPLAY[st] || st}
                    </span>
                  )})()}
                </Td>
                <Td>
                  <div className="flex gap-1 items-center">
                    {/* Sent back for correction. The centre has to be able to
                        act on it from here: the Hold Student List that used to
                        carry this button is hidden from centres, which left a
                        held student with no way back into the form at all.
                        The form itself unlocks only the flagged fields and
                        returns the student to Pending on save. */}
                    {stageOf(s) === 'Hold' && (
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/center/students/edit/${s.id}`)} title="Correct and resubmit">
                        <PencilLine size={13} className="text-[#933d18]" />
                        <span className="text-xs ml-1 text-[#933d18]">Correct</span>
                      </Button>
                    )}
                    {/* Not forwarded yet: the whole form is still the centre's
                        to change. Forwarding closes it. */}
                    {stageOf(s) === 'Pending' && (
                      <Button size="sm" variant="ghost" onClick={() => navigate(`/center/students/edit/${s.id}`)} title="Edit the application">
                        <PencilLine size={13} className="text-blue-600" />
                        <span className="text-xs ml-1 text-blue-600">Edit</span>
                      </Button>
                    )}
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDownload(s.id)}
                      disabled={downloading === s.id}
                      title="Download Form PDF"
                    >
                      <Download size={14} className={downloading === s.id ? 'animate-pulse text-[#933d18]' : 'text-gray-500'} />
                    </Button>
                    {statusFilter === 'Course Complete' && (
                      <Button size="sm" variant="ghost" onClick={() => setApplyStudent(s)} title="Apply for a certificate">
                        <FileBadge size={13} className="text-[#933d18]" />
                        <span className="text-xs ml-1 text-[#933d18] whitespace-nowrap">Apply Now</span>
                      </Button>
                    )}
                    {s.status === 'Pending' && !s.forwarded_at && !s.centers?.is_staging && (
                      <Button size="sm" variant="ghost" onClick={() => setForwardStudent(s)} title="Forward to Document Dept.">
                        <Send size={13} className="text-[#933d18]" />
                        <span className="text-xs ml-1 text-[#933d18]">Forward</span>
                      </Button>
                    )}
                    {/* Re-Registration — only for an enrolled student, only one
                        open request at a time, and only while there is a next
                        term to register into. A 1-year (2-semester) course
                        with both semesters already re-registered has nothing
                        left, and offering the button just to have the modal
                        say so is noise the centre has no use for.
                        Enrolment on its own is NOT enough: the term the student
                        is in has to have been examined first, which is why the
                        row can say what is still owed instead of the button. */}
                    {s.status === 'Approved' && reReg !== null && (
                      reReg[s.id]?.status === 'Pending' ? (
                        <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded whitespace-nowrap">
                          Re-Reg pending
                        </span>
                      ) : nextTerm(s).atEnd ? null : (() => {
                        const blocked = reRegBlocker(s, { admitCards, results, reReg })
                        return blocked ? (
                          <span
                            className="text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-1 rounded whitespace-nowrap"
                            title="Re-Registration opens once the Exam Section has issued this semester's admit card and declared its result."
                          >
                            {blocked.label}
                          </span>
                        ) : (
                          // Status only, like the Status column beside it. This
                          // list is for reading; a re-registration is raised
                          // from the Re-Registration page, so there is one place
                          // the fee ever leaves the wallet from.
                          <span
                            className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded whitespace-nowrap"
                            title="Ready to re-register — raise it from the Re-Registration page."
                          >
                            Re-Reg open
                          </span>
                        )
                      })()
                    )}
                  </div>
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {applyStudent && (
        <CenterStudentAction kind="apply" centerId={myCenterId} student={applyStudent} onClose={() => setApplyStudent(null)} />
      )}
      {forwardStudent && (
        <ForwardStudentModal student={forwardStudent} onClose={() => setForwardStudent(null)}
          onDone={() => { setForwardStudent(null); fetchStudents(myCenterId) }} />
      )}
    </div>
  )
}
