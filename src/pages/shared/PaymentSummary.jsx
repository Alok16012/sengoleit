import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import { Search, Wallet, IndianRupee, Users } from 'lucide-react'
import DateRange from '../../components/ui/DateRange'
import ExportButtons from '../../components/ExportButtons'
import { inDateRange, dateRangeText } from '../../utils/dateRange'
import { formatDate } from '../../utils/formatDate'
import { fetchFeeLedger, LEDGER_KIND_LABEL } from '../../utils/feeLedger'
import { fetchAllRows } from '../../utils/fetchAllRows'
import { SearchableSelect } from '../../components/ui/SearchSelect'

function StatCard({ label, value, sub, color = 'gray', icon: Icon }) {
  const colors = {
    green: 'bg-emerald-50 border-emerald-100 text-emerald-700',
    amber: 'bg-amber-50 border-amber-100 text-amber-700',
    blue: 'bg-blue-50 border-blue-100 text-blue-700',
    gray: 'bg-gray-50 border-gray-100 text-gray-700',
  }
  return (
    <div className={`rounded-2xl border p-5 ${colors[color]}`}>
      <div className="flex items-center gap-2 mb-1">
        {Icon && <Icon size={14} className="opacity-60" />}
        <p className="text-xs font-bold uppercase tracking-widest opacity-60">{label}</p>
      </div>
      <p className="text-2xl font-black">{value}</p>
      {sub && <p className="text-xs opacity-70 mt-1">{sub}</p>}
    </div>
  )
}

// The discount coupons a student's fee was reduced by; the deductions are what
// was left to pay from the wallet. An Admission Coupon counts in the student's
// Total Deducted (the center holds it like money); a Course Coupon does not.
const admissionCoupon = s => Number(s.coupon_discount) || 0
const couponsOf = s => [
  { label: 'Admission Coupon', code: s.coupon_code, amount: admissionCoupon(s) },
  { label: 'Course Coupon', code: s.course_coupon_code, amount: Number(s.course_coupon_discount) || 0 },
].filter(c => c.amount > 0)
const sum = list => list.reduce((t, c) => t + c.amount, 0)

export default function PaymentSummary() {
  const { user, profile } = useAuth()
  const role = profile?.role || user?.user_metadata?.role || 'center'
  // The admin, and staff given this page: every center, not one of their own.
  const office = role === 'admin' || role === 'staff'
  const withCenter = office || role === 'super_center'
  const [allData, setAllData] = useState([])
  const [centerFilter, setCenterFilter] = useState('all')   // office only
  const [loadError, setLoadError] = useState('')
  const [balance, setBalance] = useState(0)
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [view, setView] = useState('all')   // 'all' deductions | 'student' wise
  const [range, setRange] = useState({ from: '', to: '' })
  const [myCenterId, setMyCenterId] = useState(null)
  // Deductions keyed by student id ({} = none, null = migration not run).
  const [ledger, setLedger] = useState({})
  const [allHeld, setAllHeld] = useState([])
  // Re-registration fees taken from the wallet for requests the university has
  // not decided yet. They are out of the wallet (so in the Wallet Summary's
  // Used Balance) but on no student's fee_collected until approval.
  const [allReRegHeld, setAllReRegHeld] = useState([])

  useEffect(() => {
    if (!user) return
    if (office) {
      // The office has no center — fetch all students directly.
      fetchPayments(null)
      return
    }
    supabase.from('centers').select('id, virtual_balance').eq('email', user.email).single()
      .then(({ data: cd }) => {
        if (!cd) { setLoading(false); return }
        setMyCenterId(cd.id)
        setBalance(Number(cd.virtual_balance || 0))
        fetchPayments(cd.id)
      })
  }, [user])

  async function fetchPayments(centerId) {
    setLoading(true)
    let centerIds = null               // the office: every center
    if (!office) {
      centerIds = [centerId]
      if (role === 'super_center') {
        const { data: subCenters } = await supabase
          .from('centers').select('id').eq('super_center_id', centerId)
        centerIds = [centerId, ...(subCenters || []).map(c => c.id)]
      }
    }
    const { data: students, error: stErr } = await fetchAllRows(() => {
      const query = supabase
        .from('students')
        .select('id, student_name, admission_number, enrollment_no, fee_collected, coupon_code, coupon_discount, course_coupon_code, course_coupon_discount, status, created_at, programs(program_name), academic_sessions(session_name), centers(id, center_name, center_code)')
        .eq('status', 'Approved')
      return (centerIds ? query.in('center_id', centerIds) : query)
        .order('created_at', { ascending: false }).order('id')
    })
    setLoadError(stErr ? stErr.message : '')
    setAllData(students || [])
    // Money taken from the wallet for students not approved yet (held at
    // forwarding) — part of the Wallet Summary's Used Balance, so it is shown
    // here too or the two pages never agree.
    let hq = supabase.from('students')
      .select('id, student_name, admission_number, enrollment_no, fee_held, status, forwarded_at, created_at, programs(program_name), centers(id, center_name, center_code)')
      .gt('fee_held', 0).neq('status', 'Approved')
    if (centerIds) hq = hq.in('center_id', centerIds)
    const { data: heldRows } = await hq
    setAllHeld(heldRows || [])
    // held_at arrives with add_re_registration_hold.sql; without it nothing is
    // held at request time, so an error correctly means "none".
    let rq = supabase.from('re_registrations')
      .select('id, fee_amount, to_term, requested_at, held_at, students(student_name, admission_number, enrollment_no, programs(program_name)), centers(id, center_name, center_code)')
      .eq('status', 'Pending').not('held_at', 'is', null).gt('fee_amount', 0)
    if (centerIds) rq = rq.in('center_id', centerIds)
    const { data: rrRows, error: rrErr } = await rq
    setAllReRegHeld(rrErr ? [] : (rrRows || []))
    // null = add_student_fee_ledger.sql not run — the page then falls back to
    // the old one-total-per-student view instead of an empty statement.
    setLedger(await fetchFeeLedger((students || []).map(s => s.id)))
    setLoading(false)
  }

  // Everything below, the totals too, is of the chosen center.
  const ofCenter = r => centerFilter === 'all' || r.centers?.id === centerFilter
  const data = allData.filter(ofCenter)
  const held = allHeld.filter(ofCenter)
  const reRegHeld = allReRegHeld.filter(ofCenter)
  const centerOptions = [...new Map([...allData, ...allHeld, ...allReRegHeld].filter(r => r.centers)
    .map(r => [r.centers.id, r.centers])).values()]
    .sort((a, b) => a.center_name.localeCompare(b.center_name))

  const filtered = data.filter(s =>
    `${s.student_name} ${s.enrollment_no} ${s.admission_number} ${s.programs?.program_name || ''}`.toLowerCase().includes(search.toLowerCase())
  )

  const totalCollected = data.reduce((sum, s) => sum + Number(s.fee_collected || 0), 0)
  const totalAdmissionHeld = held.reduce((sum, s) => sum + Number(s.fee_held || 0), 0)
  const totalReRegHeld = reRegHeld.reduce((sum, r) => sum + Number(r.fee_amount || 0), 0)
  const totalHeld = totalAdmissionHeld + totalReRegHeld
  const heldCount = held.length + reRegHeld.length
  const fmt = n => `₹${Number(n || 0).toLocaleString('en-IN')}`

  // One line per deduction, newest first — admission, each re-registration and
  // each exam balance stand on their own instead of being merged into one
  // figure. `itemised` is false when the ledger migration hasn't been run, and
  // the table falls back to the running total it always showed.
  const itemised = ledger !== null
  const byId = Object.fromEntries(filtered.map(s => [s.id, s]))
  const entries = itemised
    ? filtered
      .flatMap(s => (ledger[s.id] || []).map(e => ({ ...e, student: byId[e.student_id] || s })))
      .filter(e => inDateRange(e.created_at, range))
      .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    : []
  // Anything collected before the ledger existed is backfilled as one
  // 'opening' line, so this still reconciles with fee_collected.
  const entriesTotal = entries.reduce((sum, e) => sum + Number(e.amount || 0), 0)
  // The same lines, one row per student. Entries are newest first, so students
  // come out by their latest deduction.
  const ranged = !!(range.from || range.to)
  const perStudent = [...entries.reduce((m, e) => {
    const g = m.get(e.student.id) || { student: e.student, lines: [], total: 0 }
    g.lines.push(e); g.total += Number(e.amount || 0)
    return m.set(e.student.id, g)
  }, new Map()).values(),
  // A coupon that covered the whole fee leaves no deduction to list. It has no
  // date either, so these are left out while a date range is chosen.
  ...(itemised && !ranged
    ? filtered.filter(s => couponsOf(s).length > 0 && !(ledger[s.id] || []).length).map(s => ({ student: s, lines: [], total: 0 })) : [])]
    .map(g => {
      // Coupons belong to the admission: with a date range they come only when
      // the admission (or the refund of a coupon applied later) is in it.
      const counted = !ranged || g.lines.some(e => ['admission', 'opening', 'coupon_refund'].includes(e.kind))
      return { ...g, coupons: counted ? couponsOf(g.student) : [], all: g.total + (counted ? admissionCoupon(g.student) : 0) }
    })
  const couponsTotal = perStudent.reduce((t, g) => t + sum(g.coupons), 0)
  const allTotal = perStudent.reduce((t, g) => t + g.all, 0)
  const money = n => (Number(n) < 0 ? `+ ${fmt(-n)}` : `− ${fmt(n)}`)
  const emptyText = search || range.from || range.to ? 'No results found' : 'No fee has been deducted yet.'

  return (
    <div className="p-6">
      <PageHeader title="Payment Summary" subtitle={office
        ? 'Fee deductions across all centers, itemised by kind'
        : itemised
          ? 'Every fee deduction from your wallet, itemised'
          : 'Fee deducted from your wallet for each enrolled student'} />

      {loadError && (
        <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Could not load the payments: {loadError}</p>
      )}

      <div className={`grid grid-cols-2 ${totalHeld > 0 ? 'lg:grid-cols-4' : 'lg:grid-cols-3'} gap-4 mt-4 mb-6`}>
        <StatCard label="Total Fee Deducted" value={fmt(totalCollected)} sub={`${data.length} enrolled student${data.length === 1 ? '' : 's'}`} color="green" icon={IndianRupee} />
        {totalHeld > 0 && (
          <StatCard label="Held — Awaiting Approval" value={fmt(totalHeld)}
            sub={`${heldCount} request${heldCount === 1 ? '' : 's'} not approved yet`} color="amber" icon={IndianRupee} />
        )}
        {!office && (
          <>
            <StatCard label="Enrolled Students" value={data.length} sub="fee collected" color="blue" icon={Users} />
            <StatCard label="Current Wallet Balance" value={fmt(balance)} sub="available to register more" color="gray" icon={Wallet} />
          </>
        )}
        {office && (
          <StatCard label="Centres" value={`${new Set(data.map(s => s.centers?.id).filter(Boolean)).size}`} sub={`${data.length} total students`} color="blue" icon={Users} />
        )}
      </div>

      {heldCount > 0 && (
        <div className="mb-6 rounded-2xl border border-amber-100 bg-amber-50/50 p-4">
          <p className="text-xs font-bold text-amber-800 mb-2">
            Held from the wallet, not approved yet — {fmt(totalHeld)}. It counts in the Wallet Summary's Used Balance;
            it moves into Fee Deducted when the university approves, and comes back to the wallet if it is rejected.
          </p>
          <div className="divide-y divide-amber-100">
            {held.map(s => (
              <div key={s.id} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                <span className="text-gray-800 font-semibold">{s.student_name}
                  <span className="font-normal text-gray-400"> · {s.programs?.program_name || '—'}{withCenter && s.centers?.center_name ? ` · ${s.centers.center_name}` : ''} · {s.status || 'Pending'}</span>
                </span>
                <span className="font-bold text-amber-700 whitespace-nowrap">{fmt(s.fee_held)}</span>
              </div>
            ))}
            {reRegHeld.map(r => (
              <div key={r.id} className="flex items-center justify-between gap-3 py-1.5 text-xs">
                <span className="text-gray-800 font-semibold">{r.students?.student_name || '—'}
                  <span className="font-normal text-gray-400"> · Re-Registration → {r.to_term || '—'}{withCenter && r.centers?.center_name ? ` · ${r.centers.center_name}` : ''} · requested {formatDate(r.requested_at)}</span>
                </span>
                <span className="font-bold text-amber-700 whitespace-nowrap">{fmt(r.fee_amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {itemised && (
        <div className="flex gap-1 mb-4 bg-gray-100 p-1 rounded-xl w-fit">
          {[['all', 'All Deductions'], ['student', 'Student Wise']].map(([k, l]) => (
            <button key={k} onClick={() => setView(k)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${view === k ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'}`}>
              {l}
            </button>
          ))}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-end gap-3">
        <div className="relative w-full max-w-sm">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            className="w-full pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white"
            placeholder="Search by name, admission no, enrollment no..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        {office && (
          <SearchableSelect label="Center" allLabel="All Centers" value={centerFilter} onChange={setCenterFilter}
            options={centerOptions.map(c => ({ id: c.id, label: `${c.center_name}${c.center_code ? ` (${c.center_code})` : ''}` }))} minWidth={240} />
        )}
        {itemised && <DateRange label="From Date" value={range} onChange={setRange} />}
        {/* The open view: one row per deduction, or one per student. */}
        <ExportButtons className="ml-auto" title={`Payment Summary${itemised ? (view === 'student' ? ' — Student Wise' : ' — All Deductions') : ''}`}
          filename={`payment-summary${itemised && view === 'student' ? '-student-wise' : ''}`}
          rows={!itemised ? filtered : view === 'student' ? perStudent : entries}
          meta={[
            ...(centerFilter !== 'all' ? [`Center: ${centerOptions.find(c => c.id === centerFilter)?.center_name || ''}`] : []),
            ...(search.trim() ? [`Search: ${search.trim()}`] : []),
            ...dateRangeText('Deducted', range),
            `Total: ${fmt(itemised ? (view === 'student' ? allTotal : entriesTotal) : filtered.reduce((t, s) => t + Number(s.fee_collected || 0), 0))}`,
          ]}
          columns={[
            ...(itemised && view === 'all' ? [{ header: 'Date', value: e => formatDate(e.created_at) }] : []),
            ...[['Student Name', s => s.student_name], ['Application No', s => s.admission_number], ['Enrollment No', s => s.enrollment_no], ['Program', s => s.programs?.program_name],
              ...(withCenter ? [['Center', s => s.centers?.center_name]] : [])]
              .map(([header, get]) => ({ header, value: r => get(itemised ? r.student : r) || '' })),
            ...(!itemised ? [
              { header: 'Fee Deducted', value: s => Number(s.fee_collected || 0), pdfValue: s => fmt(s.fee_collected) },
            ] : view === 'student' ? [
              { header: 'Deductions', value: g => g.lines.map(e => `${formatDate(e.created_at)} ${LEDGER_KIND_LABEL[e.kind] || e.kind}${e.term ? ` ${e.term}` : ''}: ${Number(e.amount)}`).join('; ') },
              { header: 'Coupon Used', value: g => g.coupons.map(c => `${c.label}${c.code ? ` ${c.code}` : ''}: ${c.amount}`).join('; ') },
              { header: 'Coupon Amount', value: g => sum(g.coupons) || '', pdfValue: g => (g.coupons.length ? fmt(sum(g.coupons)) : '') },
              { header: 'From Wallet', value: g => g.total, pdfValue: g => fmt(g.total) },
              { header: 'Total Deducted (with Admission Coupon)', value: g => g.all, pdfValue: g => fmt(g.all) },
            ] : [
              { header: 'Deducted For', value: e => LEDGER_KIND_LABEL[e.kind] || e.kind },
              { header: 'Term', value: e => e.term || '' },
              // A refund is a minus figure.
              { header: 'Amount', value: e => Number(e.amount || 0), pdfValue: e => fmt(e.amount) },
            ]),
          ]} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : itemised && view === 'student' ? (
        <Table>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Student Name</Th>
              <Th>Enrollment No</Th>
              <Th>Program</Th>
              {withCenter && <Th>Center</Th>}
              <Th>Deductions</Th>
              <Th>Coupon Used</Th>
              <Th>Total Deducted</Th>
            </tr>
          </Thead>
          <Tbody>
            {perStudent.length === 0 ? (
              <Tr><Td colSpan={withCenter ? 8 : 7} className="text-center text-gray-400 py-12">{emptyText}</Td></Tr>
            ) : (
              <>
                {perStudent.map(({ student: s, lines, total, coupons, all }, i) => (
                  <Tr key={s.id}>
                    <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                    <Td>
                      <p className="font-semibold text-gray-900">{s.student_name || '—'}</p>
                      {s.admission_number && <p className="font-mono text-[10px] text-[#933d18] mt-0.5">{s.admission_number}</p>}
                    </Td>
                    <Td>
                      {s.enrollment_no
                        ? <span className="font-mono text-xs font-bold text-emerald-700">{s.enrollment_no}</span>
                        : <span className="text-xs text-gray-300">—</span>}
                    </Td>
                    <Td className="text-gray-500 text-xs min-w-[150px] whitespace-normal break-words">{s.programs?.program_name || '—'}</Td>
                    {withCenter && <Td className="text-xs font-medium text-gray-700">{s.centers?.center_name || '—'}</Td>}
                    <Td>
                      <div className="space-y-1 min-w-[300px]">
                        {!lines.length && <span className="text-xs text-gray-400">No deduction — the coupon covered the fee</span>}
                        {lines.map(e => (
                          <div key={e.id} className="flex items-center justify-between gap-4 text-xs whitespace-nowrap">
                            <span className="text-gray-600">
                              <span className="text-gray-400">{formatDate(e.created_at)}</span> · <b className="text-gray-700">{LEDGER_KIND_LABEL[e.kind] || e.kind}</b>{e.term ? ` ${e.term}` : ''}
                            </span>
                            <span className={`font-bold ${Number(e.amount) < 0 ? 'text-emerald-600' : 'text-gray-800'}`}>{money(e.amount)}</span>
                          </div>
                        ))}
                      </div>
                    </Td>
                    <Td>
                      {coupons.length ? (
                        <div className="space-y-1.5">
                          {coupons.map(c => (
                            <div key={c.label} className="text-xs whitespace-nowrap">
                              <b className="text-emerald-700">{fmt(c.amount)}</b> <span className="text-gray-600">{c.label}</span>
                              {c.code && <p className="font-mono text-[10px] text-gray-400">{c.code}</p>}
                            </div>
                          ))}
                          {coupons.length > 1 && <p className="text-xs font-bold text-gray-700 border-t border-gray-100 pt-1">Total {fmt(sum(coupons))}</p>}
                        </div>
                      ) : <span className="text-xs text-gray-300">—</span>}
                    </Td>
                    <Td>
                      <span className={`text-sm font-black whitespace-nowrap ${all < 0 ? 'text-emerald-600' : all ? 'text-red-600' : 'text-gray-400'}`}>{all ? money(all) : fmt(0)}</span>
                      {all !== total && <p className="text-[10px] text-gray-400 whitespace-nowrap mt-0.5">Wallet {fmt(total)} + Coupon {fmt(all - total)}</p>}
                    </Td>
                  </Tr>
                ))}
                <Tr>
                  <Td colSpan={withCenter ? 6 : 5} className="text-right font-bold text-gray-700">Total Deducted · {perStudent.length} student{perStudent.length === 1 ? '' : 's'}</Td>
                  <Td><span className="text-sm font-black text-emerald-700 whitespace-nowrap">{couponsTotal ? fmt(couponsTotal) : '—'}</span></Td>
                  <Td>
                    <span className="text-sm font-black text-red-700 whitespace-nowrap">{money(allTotal)}</span>
                    {allTotal !== entriesTotal && <p className="text-[10px] text-gray-400 whitespace-nowrap mt-0.5">Wallet {fmt(entriesTotal)} + Coupon {fmt(allTotal - entriesTotal)}</p>}
                  </Td>
                </Tr>
              </>
            )}
          </Tbody>
        </Table>
      ) : itemised ? (
        <Table>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Date</Th>
              <Th>Student Name</Th>
              <Th>Enrollment No</Th>
              <Th>Program</Th>
              {withCenter && <Th>Center</Th>}
              <Th>Deducted For</Th>
              <Th>Amount</Th>
            </tr>
          </Thead>
          <Tbody>
            {entries.length === 0 ? (
              <Tr><Td colSpan={withCenter ? 8 : 7} className="text-center text-gray-400 py-12">
                {emptyText}
              </Td></Tr>
            ) : (
              <>
                {entries.map((e, i) => (
                  <Tr key={e.id}>
                    <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                    <Td className="text-gray-500 text-xs whitespace-nowrap">{formatDate(e.created_at)}</Td>
                    <Td>
                      <p className="font-semibold text-gray-900">{e.student?.student_name || '—'}</p>
                      {e.student?.admission_number && (
                        <p className="font-mono text-[10px] text-[#933d18] mt-0.5">{e.student.admission_number}</p>
                      )}
                    </Td>
                    <Td>
                      {e.student?.enrollment_no
                        ? <span className="font-mono text-xs font-bold text-emerald-700">{e.student.enrollment_no}</span>
                        : <span className="text-xs text-gray-300">—</span>}
                    </Td>
                    <Td className="text-gray-500 text-xs min-w-[150px] whitespace-normal break-words">{e.student?.programs?.program_name || '—'}</Td>
                    {withCenter && (
                      <Td className="text-xs font-medium text-gray-700">{e.student?.centers?.center_name || '—'}</Td>
                    )}
                    <Td>
                      <span className="text-[10px] font-bold px-2 py-1 rounded-lg bg-gray-100 text-gray-700 whitespace-nowrap">
                        {LEDGER_KIND_LABEL[e.kind] || e.kind}
                      </span>
                      {e.term && <span className="text-[11px] text-gray-500 ml-1.5">{e.term}</span>}
                    </Td>
                    <Td>
                      {/* A refund is a negative line: money back in the wallet. */}
                      {Number(e.amount) < 0
                        ? <span className="text-sm font-black text-emerald-600">+ {fmt(-e.amount)}</span>
                        : <span className="text-sm font-black text-red-600">− {fmt(e.amount)}</span>}
                    </Td>
                  </Tr>
                ))}
                <Tr>
                  <Td colSpan={withCenter ? 7 : 6} className="text-right font-bold text-gray-700">Total Deducted</Td>
                  <Td><span className="text-sm font-black text-red-700">{money(entriesTotal)}</span></Td>
                </Tr>
              </>
            )}
          </Tbody>
        </Table>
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
              {withCenter && <Th>Center</Th>}
              <Th>Enrolled On</Th>
              <Th>Fee Deducted</Th>
            </tr>
          </Thead>
          <Tbody>
            {filtered.length === 0 ? (
              <Tr><Td colSpan={withCenter ? 9 : 8} className="text-center text-gray-400 py-12">{search ? 'No results found' : 'No enrolled students yet — no fee has been deducted.'}</Td></Tr>
            ) : (
              <>
                {filtered.map((s, i) => (
                  <Tr key={s.id}>
                    <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                    <Td><p className="font-semibold text-gray-900">{s.student_name}</p></Td>
                    <Td>
                      {s.admission_number
                        ? <span className="font-mono text-xs font-bold text-[#933d18]">{s.admission_number}</span>
                        : <span className="text-xs text-gray-300">—</span>}
                    </Td>
                    <Td>
                      {s.enrollment_no
                        ? <span className="font-mono text-xs font-bold text-emerald-700">{s.enrollment_no}</span>
                        : <span className="text-xs text-gray-300">—</span>}
                    </Td>
                    <Td className="text-gray-500 text-xs min-w-[160px] whitespace-normal break-words">{s.programs?.program_name || '—'}</Td>
                    <Td className="text-gray-500 text-xs">{s.academic_sessions?.session_name || '—'}</Td>
                    {withCenter && (
                      <Td>
                        <p className="text-xs font-medium text-gray-700">{s.centers?.center_name || '—'}</p>
                        {s.centers?.id === myCenterId && (
                          <span className="text-[10px] bg-purple-50 text-purple-600 font-bold px-1.5 py-0.5 rounded-full">Mine</span>
                        )}
                      </Td>
                    )}
                    <Td className="text-gray-400 text-xs">{formatDate(s.created_at)}</Td>
                    <Td>
                      {s.fee_collected != null
                        ? <span className="text-sm font-black text-red-600">− {fmt(s.fee_collected)}</span>
                        : <span className="text-xs text-gray-300">—</span>}
                    </Td>
                  </Tr>
                ))}
                <Tr>
                  <Td colSpan={withCenter ? 8 : 7} className="text-right font-bold text-gray-700">Total Deducted</Td>
                  <Td><span className="text-sm font-black text-red-700">− {fmt(totalCollected)}</span></Td>
                </Tr>
              </>
            )}
          </Tbody>
        </Table>
      )}
    </div>
  )
}
