import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import Button from '../../components/ui/Button'
import { Search, RefreshCw, CheckCircle, Clock } from 'lucide-react'
import ReRegistrationModal from '../../components/ReRegistrationModal'
import { fetchReRegistrations, nextTerm, reRegBlocker, reRegDone, reRegState } from '../../utils/reRegistration'
import { admitCardsForMany } from '../../utils/semesterAdmitCards'
import { fetchDeclaredSemesters } from '../../utils/semesterResults'
import { fetchExamEndDates, examEndDateFor } from '../../utils/examSettings'
import { formatDate } from '../../utils/formatDate'
import DateRange from '../../components/ui/DateRange'
import ExportButtons from '../../components/ExportButtons'
import { inDateRange, dateRangeText } from '../../utils/dateRange'

// Re-Registration for the centre: every enrolled student in one place, with
// the term they are in, the term they can move into, and where their request
// has reached. Raising one used to mean hunting for a single icon on a
// student's row in the Status List — this is the same action, given the screen
// a recurring termly job needs.
//
// The centre RAISES the request and its fee is held from the wallet there and
// then; the university's Account Dept verifies it.
const FILTERS = [
  { key: 'due', label: 'Can Re-Register' },
  { key: 'waiting', label: 'Exams Not Over' },
  { key: 'blocked', label: 'Exam / Result Pending' },
  { key: 'pending', label: 'Awaiting Verification' },
  { key: 'final', label: 'Course Complete' },
  { key: 'all', label: 'All Enrolled' },
]

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

export default function CenterReRegistration() {
  const { user } = useAuth()
  const [data, setData] = useState([])
  const [reReg, setReReg] = useState({})     // null = migration not run
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('due')
  const [range, setRange] = useState({ from: '', to: '' })   // by the date column of the open tab
  const [reRegStudent, setReRegStudent] = useState(null)
  const [myCenterId, setMyCenterId] = useState(null)
  // Examination end dates, keyed `${session_id}:${semester}` — the gate that
  // decides when a student turns up as due.
  const [endDates, setEndDates] = useState({})
  // What the Exam Section has actually done for the term the student is in:
  // the admit cards it issued and the results it declared. null = migration not
  // run, which stands the gate down rather than emptying the queue.
  const [admitCards, setAdmitCards] = useState({})
  const [results, setResults] = useState({})

  useEffect(() => {
    if (!user) return
    supabase.from('centers').select('id').eq('email', user.email).single()
      .then(({ data: cd }) => { if (cd) { setMyCenterId(cd.id); fetchStudents(cd.id) } })
  }, [user])

  async function fetchStudents(centerId) {
    setLoading(true)
    // Only enrolled students can re-register — the rest are still in admission.
    const { data: rows } = await supabase
      .from('students')
      .select('id, student_name, enrollment_no, admission_number, mobile_no, gender, status, created_at, semester_year, fee_collected, coupon_discount, course_coupon_discount, fee_sharing_pct, center_id, programme_id, session_id, programs(program_name, duration, semester_year), academic_sessions(session_name)')
      .eq('center_id', centerId)
      .eq('status', 'Approved')
      .not('is_hidden', 'is', true)
      .order('created_at', { ascending: false })
    setData(rows || [])
    const ids = (rows || []).map(s => s.id)
    const [rr, ends, cards, res] = await Promise.all([
      fetchReRegistrations(ids),
      fetchExamEndDates((rows || []).map(s => s.session_id)),
      admitCardsForMany(ids),
      fetchDeclaredSemesters(ids),
    ])
    setReReg(rr); setEndDates(ends); setAdmitCards(cards); setResults(res)
    setLoading(false)
  }

  const stateOf = (s) => reRegState(s, { reReg, endDates, admitCards, results })

  // A request waiting for the university goes by the day it was sent; every
  // other tab by the day the student was entered.
  const dateIn = (s, tab) => (tab === 'pending' ? reReg?.[s.id]?.requested_at : s.created_at)
  const dateName = filter === 'pending' ? 'Requested' : 'Entered'
  // The Status column in words, for the export.
  const statusText = (s) => {
    const st = stateOf(s), req = reReg?.[s.id]
    if (st === 'pending') return 'Awaiting verification'
    if (st === 'final') return `Final ${nextTerm(s).unit.toLowerCase()}`
    if (st === 'waiting') return `Exams end ${formatDate(examEndDateFor(s, endDates))}`
    if (st === 'blocked') return reRegBlocker(s, { admitCards, results, reReg })?.label || ''
    if (reRegDone(s, req)) return `${req.to_term} verified`
    return req?.status === 'Rejected' ? 'Last request rejected' : 'Not requested'
  }

  const filtered = data.filter(s => {
    const hay = `${s.student_name} ${s.enrollment_no} ${s.admission_number} ${s.mobile_no}`.toLowerCase()
    if (search && !hay.includes(search.toLowerCase())) return false
    if (!inDateRange(dateIn(s, filter), range)) return false
    if (filter === 'all') return true
    return stateOf(s) === filter
  })

  const counts = FILTERS.reduce((acc, f) => {
    acc[f.key] = data.filter(s => inDateRange(dateIn(s, f.key), range) && (f.key === 'all' || stateOf(s) === f.key)).length
    return acc
  }, {})

  return (
    <div className="p-6">
      <PageHeader title="Re-Registration" subtitle="Move an enrolled student into their next semester or year" />

      {reReg === null ? (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700">
          Re-Registration is not enabled yet. Ask the university to run <code className="font-mono">add_re_registration.sql</code>.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-3 mb-4">
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                className="pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm w-64 focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white"
                placeholder="Search students..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            <div className="flex gap-1.5 flex-wrap">
              {FILTERS.map(f => (
                <button key={f.key} onClick={() => setFilter(f.key)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                    filter === f.key ? 'bg-[#933d18] text-white shadow-sm' : 'bg-white border border-gray-200 text-gray-500 hover:border-[#933d18]/40 hover:text-[#933d18]'
                  }`}>
                  {f.label}{counts[f.key] > 0 && <span className={`ml-1.5 ${filter === f.key ? 'text-white/70' : 'text-gray-400'}`}>({counts[f.key]})</span>}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3 mb-4">
            <DateRange label={`${dateName} From`} value={range} onChange={setRange} />
            <ExportButtons className="ml-auto" title={`Re-Registration — ${FILTERS.find(f => f.key === filter).label}`} filename={`re-registration-${filter}`} rows={filtered}
              meta={[...(search.trim() ? [`Search: ${search.trim()}`] : []), ...dateRangeText(dateName, range)]}
              columns={[
                { header: 'Student Name', value: s => s.student_name || '' },
                { header: 'Mobile', value: s => s.mobile_no || '' },
                { header: 'Enrollment No', value: s => s.enrollment_no || '' },
                { header: 'Program', value: s => s.programs?.program_name || '' },
                { header: 'Session', value: s => s.academic_sessions?.session_name || '' },
                { header: `${dateName} On`, value: s => (dateIn(s, filter) ? formatDate(dateIn(s, filter)) : '') },
                { header: 'Current Term', value: s => nextTerm(s).currentLabel || '' },
                { header: 'Next Term', value: s => (nextTerm(s).atEnd ? '' : nextTerm(s).nextLabel) },
                { header: 'Status', value: statusText },
                ...(filter === 'pending' ? [{ header: 'Fee', value: s => Number(reReg?.[s.id]?.fee_amount || 0), pdfValue: s => money(reReg?.[s.id]?.fee_amount) }] : []),
              ]} />
          </div>

          <p className="text-[11px] text-gray-400 mb-3">
            A student becomes available once their current term is finished — its admit card issued and its result declared by the Examination Section. Raise the request here — for the next semester or for several together. The fee leaves your wallet when you send it: 100% of every semester whose Admit Card Issue Date has come, 50% of the others. The university's Account Dept then verifies it.
          </p>

          {loading ? (
            <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
          ) : (
            <Table>
              <Thead>
                <tr>
                  <Th>#</Th>
                  <Th>Student Name</Th>
                  <Th>Enrollment No</Th>
                  <Th>Program</Th>
                  <Th>Session</Th>
                  <Th>{dateName} On</Th>
                  <Th>Current Term</Th>
                  <Th>Next Term</Th>
                  <Th>Status</Th>
                  <Th>Action</Th>
                </tr>
              </Thead>
              <Tbody>
                {filtered.length === 0 ? (
                  <Tr><Td colSpan={10} className="text-center text-gray-400 py-12">No students here</Td></Tr>
                ) : filtered.map((s, i) => {
                  const t = nextTerm(s)
                  const st = stateOf(s)
                  const req = reReg?.[s.id]
                  return (
                    <Tr key={s.id}>
                      <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                      <Td>
                        <p className="font-semibold text-gray-900">{s.student_name}</p>
                        <p className="text-xs text-gray-400 mt-0.5">{s.mobile_no || ''}</p>
                      </Td>
                      <Td className="text-gray-500 font-mono text-xs">{s.enrollment_no || '—'}</Td>
                      <Td className="text-gray-500 text-xs">{s.programs?.program_name || '—'}</Td>
                      <Td className="text-gray-500 text-xs">{s.academic_sessions?.session_name || '—'}</Td>
                      <Td className="text-gray-500 text-xs whitespace-nowrap">{dateIn(s, filter) ? formatDate(dateIn(s, filter)) : '—'}</Td>
                      <Td className="text-gray-700 text-xs font-semibold">{t.currentLabel}</Td>
                      <Td className="text-xs font-semibold">
                        {t.atEnd ? <span className="text-gray-300">—</span> : <span className="text-[#933d18]">{t.nextLabel}</span>}
                      </Td>
                      <Td>
                        {st === 'pending' ? (
                          // Say what happened to the money, not just that the
                          // request is waiting: a centre watching its balance
                          // otherwise cannot tell a hold that failed from one
                          // that is not due until the university approves.
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-lg whitespace-nowrap">
                            <Clock size={11} /> Awaiting verification
                            {req && (req.held_at
                              ? ` · ${money(req.fee_amount)} held`
                              : Number(req.fee_amount) > 0
                                ? ` · ${money(req.fee_amount)} on approval`
                                : ' · nothing to hold')}
                          </span>
                        ) : st === 'final' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-1 rounded-lg whitespace-nowrap">
                            Final {t.unit.toLowerCase()}
                          </span>
                        ) : st === 'waiting' ? (
                          // Named, so it is obvious this is a date away and not
                          // something the centre has left undone.
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 bg-blue-50 px-2 py-1 rounded-lg whitespace-nowrap">
                            <Clock size={11} /> Exams end {formatDate(examEndDateFor(s, endDates))}
                          </span>
                        ) : st === 'blocked' ? (
                          // Which of the two the university still owes, so the
                          // centre chases the right thing instead of reading a
                          // missing button as the page being broken.
                          <span
                            className="inline-flex items-center gap-1 text-[10px] font-bold text-gray-600 bg-gray-100 px-2 py-1 rounded-lg whitespace-nowrap"
                            title="The current term has to be examined before the next one can be registered into."
                          >
                            <Clock size={11} /> {reRegBlocker(s, { admitCards, results, reReg })?.label}
                          </span>
                        ) : reRegDone(s, req) ? (
                          // Context, not a blocker: last term's re-registration
                          // went through; the next one can still be raised.
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg whitespace-nowrap">
                            <CheckCircle size={11} /> {req.to_term} verified{req.decided_at ? ` · ${formatDate(req.decided_at)}` : ''}
                          </span>
                        ) : req?.status === 'Rejected' ? (
                          <span className="text-[10px] font-bold text-red-600">Last request rejected</span>
                        ) : (
                          <span className="text-[10px] font-bold text-gray-400">Not requested</span>
                        )}
                      </Td>
                      <Td>
                        {st === 'due' ? (
                          <Button size="sm" variant="primary" onClick={() => setReRegStudent(s)}>
                            <RefreshCw size={13} /> Re-Register
                          </Button>
                        ) : (
                          <span className="text-xs text-gray-300">—</span>
                        )}
                      </Td>
                    </Tr>
                  )
                })}
              </Tbody>
            </Table>
          )}
        </>
      )}

      {reRegStudent && (
        <ReRegistrationModal
          student={{ ...reRegStudent, center_id: reRegStudent.center_id || myCenterId }}
          mode="request"
          onClose={() => setReRegStudent(null)}
          onDone={() => { setReRegStudent(null); if (myCenterId) fetchStudents(myCenterId) }}
        />
      )}
    </div>
  )
}
