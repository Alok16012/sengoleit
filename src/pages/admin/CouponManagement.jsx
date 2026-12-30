import { useEffect, useState, Fragment } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import PageHeader from '../../components/ui/PageHeader'
import ExportButtons from '../../components/ExportButtons'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import Modal from '../../components/ui/Modal'
import Button from '../../components/ui/Button'
import { formatDate, approvalPaymentDate } from '../../utils/formatDate'
import { Ticket, Wallet, Sparkles, Eye, EyeOff, ChevronDown, ChevronRight, BadgeCheck, Tag, Copy, Search, Power, PowerOff, Pencil, Trash2, Clock, GraduationCap, UserPlus, Plus, FileBadge } from 'lucide-react'
import CommissionWallet from '../../components/admin/CommissionWallet'
import { DocumentCouponForm, DocumentCouponTable } from '../../components/admin/DocumentCoupons'
import { certLabel } from '../../utils/certificates'
import { fetchAllRows } from '../../utils/fetchAllRows'
import { useAuth } from '../../context/AuthContext'
import { fetchCouponUsers, fetchCodeCenters, couponKey, codeCenter } from '../../utils/couponUsers'
import CodeCenter from '../../components/CodeCenter'
import { previewLateCoupon, applyLateCoupon } from '../../utils/applyLateCoupon'
import { programLabel } from '../../utils/programLabel'

function StatCard({ label, value, color = 'gray' }) {
  const colors = {
    green: 'bg-emerald-50 border-emerald-100 text-emerald-700',
    amber: 'bg-amber-50 border-amber-100 text-amber-700',
    blue: 'bg-blue-50 border-blue-100 text-blue-700',
    gray: 'bg-gray-50 border-gray-100 text-gray-700',
  }
  return (
    <div className={`rounded-2xl border p-5 ${colors[color]}`}>
      <p className="text-xs font-bold uppercase tracking-widest opacity-60 mb-1">{label}</p>
      <p className="text-2xl font-black">{value}</p>
    </div>
  )
}

const STATUS_FILTERS = ['All', 'Unused', 'Used']

// Same limit as admin_create_approval_codes().
const MAX_APPROVAL_CODES = 100

export default function CouponManagement() {
  const { may, mayTab } = useAuth()
  const navigate = useNavigate()
  const [coupons, setCoupons] = useState([])
  const [centers, setCenters] = useState([])
  const [programs, setPrograms] = useState([])
  const [loading, setLoading] = useState(true)
  const [statusFilter, setStatusFilter] = useState('All')
  const [centerFilter, setCenterFilter] = useState('')
  // Super Center / Center scope filter, applied across every coupon tab.
  const [superFilter, setSuperFilter] = useState('all')
  const [fetchErr, setFetchErr] = useState(null)
  const [hiddenCenters, setHiddenCenters] = useState({})

  const toggleCenter = (key) =>
    setHiddenCenters(prev => ({ ...prev, [key]: !prev[key] }))

  // Coupon generation modal state
  const [genCenter, setGenCenter] = useState(null)
  const [genRate, setGenRate] = useState('')
  // How many coupons to mint. It used to be derived as wallet ÷ rate, with the
  // rate as the only input — an admin who read that field as "how many" minted
  // 1000 coupons of Rs 25 instead of 25 coupons of Rs 1000.
  const [genQty, setGenQty] = useState('')
  const [genSaving, setGenSaving] = useState(false)

  // Direct single-code generation (Approval Code / Discounted Coupon).
  // directType is null when closed, else 'approval' | 'discount'.
  // Opens on "All Coupons" (null), or on the first tab this login may open.
  const [directType, setDirectType] = useState(() =>
    mayTab('coupons', 'all') ? null
      : (['approval', 'discount', 'course', 'other', 'pending', 'wallet', 'commission'].find(k => mayTab('coupons', k)) ?? null))
  const [directCenterId, setDirectCenterId] = useState('')
  const [directAmount, setDirectAmount] = useState('')
  const [directQty, setDirectQty] = useState('1')        // approval codes only
  const [directSaving, setDirectSaving] = useState(false)
  const [directResult, setDirectResult] = useState(null) // { codes: [], type, amount, centerName }
  // Course Coupon generation — cascading Super Center -> Center -> Course,
  // then Amount and Quantity (several at once, unlike the single-code flow
  // above). Free coupons, not wallet-funded — mirrors generateDirectCode.
  const [courseGenSuper, setCourseGenSuper] = useState('')
  const [courseGenCenter, setCourseGenCenter] = useState('')
  const [courseGenProgram, setCourseGenProgram] = useState('')
  const [courseGenAmount, setCourseGenAmount] = useState('')
  const [courseGenQty, setCourseGenQty] = useState('')
  const [courseGenSaving, setCourseGenSaving] = useState(false)
  const [courseGenResult, setCourseGenResult] = useState(null) // { codes: [{id, coupon_code}], amount, qty, centerName, programName }
  const [viewStatus, setViewStatus] = useState('All')    // status tab inside the type panel
  const [genMode, setGenMode] = useState(false)          // inline generate form inside the panel
  // Coupon code → the student (enrollment + name) it was used for; approval
  // code → the center (code + name).
  const [usedBy, setUsedBy] = useState({})
  const usedCell = c => (
    <div>
      <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-gray-100 text-gray-500">Used</span>
      {usedBy[couponKey(c)] && (
        <div className="mt-1.5">
          <p className="font-mono text-[11px] font-bold text-gray-800">{usedBy[couponKey(c)].enrollment || '—'}</p>
          <p className="text-[10px] text-gray-500">{usedBy[couponKey(c)].name}</p>
        </div>
      )}
    </div>
  )
  // Apply an unused Admission / Course Coupon to a student after entry.
  const [applyFor, setApplyFor] = useState(null)
  const [applyEnroll, setApplyEnroll] = useState('')
  const [applyPreview, setApplyPreview] = useState(null)
  const [applyBusy, setApplyBusy] = useState(false)
  function closeApply() { setApplyFor(null); setApplyEnroll(''); setApplyPreview(null) }
  async function checkApply() {
    setApplyBusy(true); setApplyPreview(null)
    const r = await previewLateCoupon(applyFor, applyEnroll)
    setApplyBusy(false)
    setApplyPreview(r)
  }
  async function confirmApply() {
    const p = applyPreview
    if (!p?.student) return
    setApplyBusy(true)
    const { data, error } = await applyLateCoupon(applyFor, p)
    setApplyBusy(false)
    if (error) { alert('Could not apply: ' + error.message); return }
    const now = new Date().toISOString()
    // A replaced coupon is free again.
    const freed = p.replaces ? String(p.replaces.code).toUpperCase() : null
    const isFreed = x => freed && x.coupon_type === 'course' && String(x.coupon_code || '').toUpperCase() === freed
    setCoupons(prev => prev.map(x => x.id === applyFor.id ? { ...x, is_used: true, used_at: now }
      : isFreed(x) ? { ...x, is_used: false, used_at: null, application_id: null } : x))
    setUsedBy(prev => ({ ...prev, [couponKey(applyFor)]: { name: p.student.student_name, enrollment: p.student.enrollment_no } }))
    const refund = Number(data?.refund || 0)
    alert(`Coupon applied to ${p.student.student_name}.` + (freed ? ` Old coupon ${freed} is unused again.` : '') + (refund > 0 ? ` ₹${refund.toLocaleString('en-IN')} returned to the centre wallet.` : ''))
    closeApply()
  }
  const reservedFor = code => coupons.find(x => x.coupon_code === code)?.reserved_center_code || ''
  const applyBtn = c => may('coupons.apply') && (
    <button onClick={() => setApplyFor(c)} title="Apply this coupon to a student"
      className="inline-flex items-center gap-1 text-xs font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 px-2.5 py-1.5 rounded-lg transition-colors">
      <UserPlus size={13} /> Apply
    </button>
  )
  const [panelQ, setPanelQ] = useState('')               // search within the type panel
  // Edit-amount modal for an unused approval code (admin only).
  const [editCode, setEditCode] = useState(null)
  const [editAmount, setEditAmount] = useState('')
  const [editSaving, setEditSaving] = useState(false)

  // Pending tab state
  const [pendingSubTab, setPendingSubTab] = useState('generate')  // 'generate' | 'unused' | 'used'
  const [pendingCoupons, setPendingCoupons] = useState([])
  const [pendingLoading, setPendingLoading] = useState(false)

  function resetCourseGen() {
    setCourseGenSuper(''); setCourseGenCenter(''); setCourseGenProgram('')
    setCourseGenAmount(''); setCourseGenQty(''); setCourseGenResult(null)
  }
  function openDirect(type) {
    setDirectType(type)
    // Approval codes belong to super centers; a center picked on another tab would hide them all.
    if (type === 'approval') setCenterFilter('')
    setDirectCenterId('')
    setDirectAmount('')
    setDirectQty('1')
    setDirectResult(null)
    setViewStatus('All')
    setGenMode(false)
    setPanelQ('')
    resetCourseGen()
  }
  function closeDirect() {
    setDirectType(null)
    setDirectCenterId('')
    setDirectAmount('')
    setDirectQty('1')
    setDirectResult(null)
    setViewStatus('All')
    setGenMode(false)
    setPanelQ('')
    resetCourseGen()
  }

  // Admin activates / deactivates an approval code (centers can only view now).
  async function toggleActivate(c) {
    const next = !c.is_activated
    const payload = next
      ? { is_activated: true, activated_at: new Date().toISOString() }
      : { is_activated: false }
    const { error } = await supabase.rpc('admin_toggle_coupon', {
      p_id: c.id,
      p_is_activated: next,
      p_activated_at: payload.activated_at || null,
    })
    if (error) { alert('Could not update: ' + error.message); return }
    setCoupons(prev => prev.map(x => x.id === c.id ? { ...x, is_activated: next } : x))
  }

  // Edit an unused approval code's amount. Edit modal state holds the row + value.
  async function saveEditCode() {
    const amount = Math.round(Number(editAmount) || 0)
    if (!editCode || amount < 1) { alert('Enter a valid amount (₹1 or more).'); return }
    setEditSaving(true)
    const { error } = await supabase.rpc('admin_update_coupon', {
      p_id: editCode.id,
      p_face_value: amount,
    })
    setEditSaving(false)
    if (error) { alert('Could not update: ' + error.message); return }
    setCoupons(prev => prev.map(x => x.id === editCode.id ? { ...x, face_value: amount } : x))
    setEditCode(null); setEditAmount('')
  }

  // Delete an unused approval code outright. Uses SECURITY DEFINER RPC so
  // the delete bypasses RLS without a service-role key in the browser.
  async function deleteCode(c) {
    if (!confirm(`Delete ${c.coupon_type === 'approval' ? 'approval code' : 'coupon'} ${c.coupon_code || c.id?.slice(0, 8).toUpperCase()}?${c.reserved_center_code ? ` Its center code ${c.reserved_center_code} becomes free for the next center.` : ''} This cannot be undone.`)) return
    const { error } = await supabase.rpc('admin_delete_coupon', { p_id: c.id })
    if (error) { alert('Could not delete: ' + error.message); return }
    setCoupons(prev => prev.filter(x => x.id !== c.id))
  }

  // Course Coupon — several at once, free (no coupon wallet), tied to one
  // course at one center. Mirrors generateDirectCode but with a quantity.
  async function generateCourseCoupons() {
    const amount = Math.round(Number(courseGenAmount) || 0)
    const qty = Math.max(Math.round(Number(courseGenQty) || 0), 0)
    if (!courseGenCenter || !courseGenProgram || amount < 1 || qty < 1) return
    setCourseGenSaving(true)
    const { data, error } = await supabase.rpc('admin_create_course_coupons', {
      p_center_id: courseGenCenter,
      p_program_id: courseGenProgram,
      p_face_value: amount,
      p_quantity: qty,
    })
    setCourseGenSaving(false)
    if (error) {
      const missing = /admin_create_course_coupons|PGRST202|42883|schema cache/i.test(error.message || '')
      alert(missing
        ? 'Course coupons need a database update — nothing was created.\n\nPlease run add_course_coupon.sql in Supabase.'
        : 'Error generating course coupons: ' + error.message)
      return
    }
    const center = centers.find(c => c.id === courseGenCenter)
    const program = programs.find(p => p.id === courseGenProgram)
    setCourseGenResult({
      codes: data || [],
      amount, qty,
      centerName: center?.center_name || '',
      programName: programLabel(program),
    })
    await fetchData()
  }

  async function generateDirectCode() {
    const amount = Math.round(Number(directAmount) || 0)
    const isApproval = directType === 'approval'
    const qty = isApproval ? Math.round(Number(directQty) || 0) : 1
    if (!directCenterId || amount < 1 || qty < 1 || qty > MAX_APPROVAL_CODES) return
    setDirectSaving(true)
    // Use SECURITY DEFINER RPC so the admin INSERT bypasses RLS without
    // ever loading a service-role key into the browser.
    const { data, error } = isApproval
      ? await supabase.rpc('admin_create_approval_codes', { p_center_id: directCenterId, p_face_value: amount, p_quantity: qty })
      : await supabase.rpc('admin_create_single_coupon', { p_center_id: directCenterId, p_face_value: amount, p_coupon_type: directType })
    setDirectSaving(false)
    if (error) {
      alert(/admin_create_approval_codes|PGRST202|42883|schema cache/i.test(error.message || '')
        ? 'Approval codes need a database update — nothing was created.\n\nPlease run add_approval_code_batch.sql in Supabase.'
        : 'Error generating code: ' + error.message)
      return
    }
    const center = centers.find(c => c.id === directCenterId)
    setDirectResult({
      codes: (data || []).map(r => r.coupon_code),
      type: directType,
      amount,
      centerName: center?.center_name || '',
    })
    await fetchData()
  }

  async function fetchData() {
    setLoading(true)

    // Fetch coupons defensively. A missing column (e.g. created_at) or a bad
    // embedded join would otherwise error and blank the whole list. Try the
    // richest query first, then degrade until one works.
    const attempts = [
      () => supabase.from('coupons').select('*, centers(center_name, center_code, center_type, super_center_id, payment_date, super_center:super_center_id(center_name, center_code))').order('created_at', { ascending: false }),
      () => supabase.from('coupons').select('*').order('created_at', { ascending: false }),
      () => supabase.from('coupons').select('*, centers(center_name, center_code, center_type, super_center_id, payment_date, super_center:super_center_id(center_name, center_code))'),
      () => supabase.from('coupons').select('*'),
    ]
    let cpData = null, cpErr = null
    for (const run of attempts) {
      const r = await run()
      if (!r.error) { cpData = r.data; cpErr = null; break }
      cpErr = r.error
    }
    if (cpErr) console.error('coupons fetch failed:', cpErr)
    setCoupons(cpData || [])
    setFetchErr(cpErr ? `Unable to load coupons: ${cpErr.message}` : null)

    const ctrs = await supabase
      .from('centers')
      .select('id, center_name, center_code, center_type, super_center_id, coupon_wallet_balance')
      .order('center_name')
    if (ctrs.error) console.error('centers fetch failed:', ctrs.error)
    setCenters(ctrs.data || [])

    const progs = await supabase.from('programs').select('id, program_name, phd_school').order('program_name').order('phd_school')
    if (progs.error) console.error('programs fetch failed:', progs.error)
    setPrograms(progs.data || [])
    setLoading(false)
  }

  useEffect(() => { fetchData(); Promise.all([fetchCouponUsers(), fetchCodeCenters()]).then(([s, c]) => setUsedBy({ ...c, ...s })) }, [])

  // Every coupon the Pending tab works from. Fetched RAW — the sub-tab used to
  // be applied here, which made each sub-tab's count meaningless: the list was
  // already narrowed to the open tab, so "Used" counted the used rows inside a
  // list that had just excluded them and always read 0.
  //
  // Paged rather than capped at 200: past that a centre's coupons simply were
  // not in the list, which read as the centre having none.
  async function fetchPending() {
    setPendingLoading(true)
    try {
      const { data, error } = await fetchAllRows(() => supabase
        .from('coupons')
        .select('*, centers(center_name, center_code, center_type, super_center_id)')
        .is('application_id', null)
        .order('created_at', { ascending: false })
        .order('id'))
      if (error) console.error('pending fetch error:', error)
      setPendingCoupons(data || [])
    } catch (e) {
      console.error('pending fetch error:', e)
    }
    setPendingLoading(false)
  }

  // Only when the tab is opened. Switching sub-tab no longer refetches — it is
  // the same set of rows, sliced differently.
  useEffect(() => {
    if (directType === 'pending') fetchPending()
  }, [directType])

  // Super Center / Center scope, applied to every tab. A coupon's owning super
  // center = the center itself if it IS a super center (approval codes), else its
  // parent super_center_id (discount coupons under a sub-center).
  function scopeMatch(c) {
    if (superFilter !== 'all') {
      const scId = c.centers?.center_type === 'super_center' ? c.center_id : c.centers?.super_center_id
      if (scId !== superFilter) return false
    }
    if (centerFilter && c.center_id !== centerFilter) return false
    return true
  }
  // What each Pending sub-tab means, in one place — the tab counts and the
  // table used to carry their own copies of these tests and drift apart.
  const PENDING_MATCH = {
    generate: c => !(c.is_used || c.used_at) && !c.is_rejected,
    unused:   c => !(c.is_used || c.used_at) && !c.is_rejected && c.coupon_type === 'discount',
    used:     c => !!(c.is_used || c.used_at) && c.coupon_type === 'discount',
  }

  // Same scope test for a plain center row (used by the Coupon Wallet tab).
  function centerScopeMatch(ctr) {
    if (superFilter !== 'all') {
      const scId = ctr.center_type === 'super_center' ? ctr.id : ctr.super_center_id
      if (scId !== superFilter) return false
    }
    if (centerFilter && ctr.id !== centerFilter) return false
    return true
  }

  // The Pending tab's rows, narrowed by the page's Super Center / Center
  // dropdowns like every other tab already was.
  const pendingInScope = pendingCoupons.filter(scopeMatch)
  const pendingRows = pendingInScope.filter(PENDING_MATCH[pendingSubTab] || (() => true))

  const filtered = coupons.filter(c => {
    const isUsed = !!(c.is_used || c.used_at)
    if (statusFilter === 'Used' && !isUsed) return false
    if (statusFilter === 'Unused' && isUsed) return false
    if (!scopeMatch(c)) return false
    return true
  })

  // Top summary cards honor the Super Center / Center filter, and — when a
  // specific coupon-type panel (Approval / Discounted) is open — that type too,
  // so the numbers match the list below instead of always showing global totals.
  const typeScope = (directType === 'approval' || directType === 'discount') ? directType : null
  const scopedCoupons = coupons.filter(c => scopeMatch(c) && (!typeScope || c.coupon_type === typeScope))
  const totalCount = scopedCoupons.length
  const totalUsed = scopedCoupons.filter(c => !!(c.is_used || c.used_at)).length
  const totalUnused = totalCount - totalUsed

  // Per-center used/unused counts (used in group headers & wallet cards).
  const statsByCenter = coupons.reduce((acc, c) => {
    const k = c.center_id || 'none'
    if (!acc[k]) acc[k] = { used: 0, unused: 0 }
    if (c.is_used || c.used_at) acc[k].used++; else acc[k].unused++
    return acc
  }, {})

  // Program name lookup — built from the separately-fetched programs list
  // rather than relying on a join succeeding on the coupons query.
  const programNameById = Object.fromEntries(programs.map(p => [p.id, programLabel(p)]))

  // The type panel (Approval Code / Discounted Coupon / Course Coupon) — codes of one type with a status tab.
  const panelCoupons = directType ? coupons.filter(c => c.coupon_type === directType && scopeMatch(c)) : []
  const isApprovalPanel = directType === 'approval'
  const directQtyNum = Math.max(Math.round(Number(directQty) || 0), 0)
  // Status matchers shared by the panel tabs + the list filter.
  //  Used     = code consumed to create a center
  //  Unused   = approval: verified/approved & available; discount: any not-used
  //  To Verify= awaiting Account-Dept verification
  //  Reject   = rejected; Hold = on hold (needs is_hold column, empty until then)
  const PANEL_MATCH = {
    All:         () => true,
    Used:        c => !!(c.is_used || c.used_at),
    // Approval: admin-generated available codes with NO online payment. Any paid code
    // lives under To Verify (through verification), not here.
    Unused:      c => !(c.is_used || c.used_at) && (isApprovalPanel ? (!c.is_rejected && !c.is_hold && !c.payment_txn_id) : true),
    // To Verify = any code paid online (payment_txn_id). It stays here through
    // verification — status flips from Accounts to Approved once verified.
    'To Verify': c => !(c.is_used || c.used_at) && !c.is_rejected && !!c.payment_txn_id,
    Reject:      c => !!c.is_rejected,
    Hold:        c => !!c.is_hold,
  }
  const panelUsed = panelCoupons.filter(PANEL_MATCH.Used).length
  const panelUnused = panelCoupons.filter(PANEL_MATCH.Unused).length
  // Top summary cards: when an Approval / Discounted panel is open, mirror THAT
  // panel's own tab counts so the cards exactly match the status bar below
  // (All / Used / Unused). Otherwise fall back to the scoped totals.
  const isTypePanel = directType === 'approval' || directType === 'discount' || directType === 'course' || directType === 'other'
  const cardTotal  = isTypePanel ? panelCoupons.length : totalCount
  const cardUsed   = isTypePanel ? panelUsed   : totalUsed
  const cardUnused = isTypePanel ? panelUnused : totalUnused
  const panelList = panelCoupons.filter(c => {
    if (!(PANEL_MATCH[viewStatus] || (() => true))(c)) return false
    if (panelQ) {
      const who = usedBy[couponKey(c)]
      const hay = `${c.id || ''} ${c.coupon_code || ''} ${c.centers?.center_name || ''} ${c.centers?.center_code || ''} ${who?.enrollment || ''} ${who?.name || ''} ${c.reserved_center_code || ''} ${c.document ? certLabel(c.document) : ''}`.toLowerCase()
      if (!hay.includes(panelQ.toLowerCase())) return false
    }
    return true
  })
  // To Verify / Reject / Hold tabs show the center's online Payment Date instead of Generated On.
  const showPanelPaymentDate = isApprovalPanel && (viewStatus === 'To Verify' || viewStatus === 'Reject' || viewStatus === 'Hold')
  // Tab definitions — approval codes get the full 6-state bar; discount keeps the simple set.
  const panelTabs = isApprovalPanel
    ? [
        { k: 'All',       on: 'bg-white text-gray-800 shadow-sm',   badgeOn: 'bg-gray-800 text-white' },
        { k: 'Used',      on: 'bg-white text-gray-600 shadow-sm',   badgeOn: 'bg-gray-500 text-white' },
        { k: 'Unused',    on: 'bg-white text-emerald-700 shadow-sm', badgeOn: 'bg-emerald-600 text-white' },
        { k: 'To Verify', on: 'bg-white text-amber-700 shadow-sm',  badgeOn: 'bg-amber-500 text-white' },
        { k: 'Reject',    on: 'bg-white text-red-700 shadow-sm',    badgeOn: 'bg-red-500 text-white' },
        { k: 'Hold',      on: 'bg-white text-orange-700 shadow-sm', badgeOn: 'bg-orange-500 text-white' },
      ].map(t => ({ ...t, n: panelCoupons.filter(PANEL_MATCH[t.k]).length }))
    : [
        { k: 'All',    n: panelCoupons.length, on: 'bg-white text-gray-800 shadow-sm',   badgeOn: 'bg-gray-800 text-white' },
        { k: 'Unused', n: panelUnused,          on: 'bg-white text-emerald-700 shadow-sm', badgeOn: 'bg-emerald-600 text-white' },
        { k: 'Used',   n: panelUsed,            on: 'bg-white text-gray-600 shadow-sm',   badgeOn: 'bg-gray-500 text-white' },
      ]

  // Group the visible coupons by their center so each center's list can be
  // collapsed (hidden) / expanded (unhidden) independently.
  const groups = Object.values(
    filtered.reduce((acc, c) => {
      const key = c.center_id || 'none'
      if (!acc[key]) acc[key] = { key, center: c.centers, items: [] }
      acc[key].items.push(c)
      return acc
    }, {})
  ).sort((a, b) => (a.center?.center_name || '').localeCompare(b.center?.center_name || ''))

  const allHidden = groups.length > 0 && groups.every(g => hiddenCenters[g.key])
  const toggleAll = () => {
    if (allHidden) setHiddenCenters({})
    else setHiddenCenters(Object.fromEntries(groups.map(g => [g.key, true])))
  }

  // Centers that have money deposited in their coupon wallet but not yet minted.
  const walletCenters = centers.filter(c => Number(c.coupon_wallet_balance || 0) > 0 && centerScopeMatch(c))
  const totalWallet = centers.filter(centerScopeMatch).reduce((sum, c) => sum + Number(c.coupon_wallet_balance || 0), 0)

  const genBalance = Math.round(Number(genCenter?.coupon_wallet_balance || 0))
  const genRateNum = Math.round(Number(genRate) || 0)
  const genQtyNum = Math.max(Math.round(Number(genQty) || 0), 0)
  // How many the wallet could cover at this rate — offered as a shortcut, not
  // applied on its own.
  const genMaxQty = genRateNum > 0 ? Math.floor(genBalance / genRateNum) : 0
  const genCount = genQtyNum
  const genMinted = genCount * genRateNum
  const genRemaining = genBalance - genMinted
  const genOverBudget = genMinted > genBalance
  // A rupee ceiling does not bound the ROW count: ₹1 × 25,000 costs the same as
  // 25 × ₹1,000 and would insert twenty-five thousand rows. Matches the limit
  // inside mint_coupon_batch.
  const GEN_MAX_ROWS = 2000
  const genOverRows = genCount > GEN_MAX_ROWS

  async function generateCoupons() {
    if (!genCenter || genCount < 1 || genRateNum < 1 || genOverBudget || genOverRows) return
    // A slip in either box is expensive and irreversible, so the numbers are
    // read back in words before anything is minted.
    if (!confirm(
      `Generate ${genCount} coupon${genCount > 1 ? 's' : ''} of ₹${genRateNum.toLocaleString('en-IN')} each` +
      ` for ${genCenter.center_name}?\n\n` +
      `Total: ₹${genMinted.toLocaleString('en-IN')} of the ₹${genBalance.toLocaleString('en-IN')} coupon wallet.\n` +
      `Remaining after: ₹${genRemaining.toLocaleString('en-IN')}.`
    )) return

    setGenSaving(true)
    // One transaction. This used to insert the coupons, then write the wallet
    // as a second statement from a balance read when the page last loaded — so
    // a failed debit left real coupons beside a full wallet, and the same money
    // could be minted again. mint_coupon_batch locks the wallet, debits it and
    // inserts the rows together, and re-checks the amount server-side.
    const { data, error } = await supabase.rpc('mint_coupon_batch', {
      p_center: genCenter.id,
      p_count: genCount,
      p_value: genRateNum,
      p_type: 'discount',
    })
    setGenSaving(false)

    if (error) {
      const missing = /mint_coupon_batch|PGRST202|42883|schema cache/i.test(error.message || '')
      alert(missing
        ? 'Coupon minting needs a database update — nothing was created.\n\nPlease run add_mint_coupon_batch.sql in Supabase.'
        : 'Nothing was created:\n\n' + error.message)
      await fetchData()
      return
    }

    const r = Array.isArray(data) ? data[0] : data
    setGenCenter(null)
    setGenRate('')
    setGenQty('')
    await fetchData()
    alert(
      `${r?.minted ?? genCount} coupons created at ₹${genRateNum.toLocaleString('en-IN')} each.\n` +
      `₹${Math.round(Number(r?.wallet_after ?? 0)).toLocaleString('en-IN')} left in the coupon wallet.`
    )
  }

  return (
    <div className="p-6">
      <PageHeader title="Coupon Management" subtitle="View and manage all admission & wallet coupons" />

      {fetchErr && (
        <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-bold text-red-700">Unable to load coupons</p>
          <p className="text-xs text-red-600 mt-1 font-mono break-all">{fetchErr}</p>
          <p className="text-xs text-red-600/80 mt-2">
            If this looks like "permission denied" / RLS, then Row Level Security is blocking reads on the <span className="font-bold">coupons</span> table.
            Run <span className="font-mono">enable_coupons_read.sql</span> in the Supabase SQL Editor.
          </p>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mt-4 mb-6">
        <StatCard label="Total Coupons" value={cardTotal} color="blue" />
        <StatCard label="Used" value={cardUsed} color="gray" />
        <StatCard label="Unused / Available" value={cardUnused} color="green" />
        <StatCard label="Wallet Balance" value={`₹${totalWallet.toLocaleString('en-IN')}`} color="amber" />
      </div>

      {/* Section tabs — switch the page body inline (no popup) */}
      <div className="flex flex-wrap gap-2 mb-6">
        {[
          { k: null, label: 'All Coupons', icon: Ticket },
          { k: 'approval', label: 'Approval Codes', icon: BadgeCheck },
          { k: 'discount', label: 'Admission Coupon', icon: Tag },
          { k: 'course', label: 'Course Coupons', icon: GraduationCap },
          { k: 'other', label: 'Others', icon: FileBadge },
          { k: 'pending', label: 'Pending', icon: Clock },
          { k: 'wallet', label: 'Coupon Wallet', icon: Wallet },
          { k: 'commission', label: 'Commission Wallet', icon: Wallet },
        ].filter(t => mayTab('coupons', t.k ?? 'all')).map(t => {
          const active = directType === t.k
          return (
            <button key={t.label} onClick={() => {
              if (t.k === 'wallet' || t.k === 'commission') {
                setDirectType(t.k)
              } else if (t.k === 'pending') {
                setDirectType('pending')
                setPendingSubTab('generate')
              } else if (t.k === null) {
                closeDirect()
              } else {
                openDirect(t.k)
              }
            }}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors ${
                active ? 'bg-white text-[#933d18] border border-gray-200 shadow-sm' : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
              }`}>
              <t.icon size={15} /> {t.label}
            </button>
          )
        })}
      </div>

      {/* Super Center / Center scope — applies to every tab above. */}
      <div className="flex flex-wrap gap-3 mb-6 items-end">
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Super Center</label>
          <select
            value={superFilter}
            onChange={e => { setSuperFilter(e.target.value); setCenterFilter('') }}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold text-gray-700 bg-white min-w-[200px] focus:outline-none focus:ring-2 focus:ring-[#933d18]/20"
          >
            <option value="all">All Super Centers</option>
            {centers.filter(c => c.center_type === 'super_center').map(s => (
              <option key={s.id} value={s.id}>{s.center_name}</option>
            ))}
          </select>
        </div>
        {directType !== 'approval' && (
        <div>
          <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Center</label>
          <select
            value={centerFilter}
            onChange={e => setCenterFilter(e.target.value)}
            className="border border-gray-200 rounded-lg px-3 py-2 text-sm font-semibold text-gray-700 bg-white min-w-[200px] focus:outline-none focus:ring-2 focus:ring-[#933d18]/20"
          >
            <option value="">All Centers</option>
            {centers
              .filter(c => c.center_type === 'center' && (superFilter === 'all' || c.super_center_id === superFilter))
              .map(c => (
                <option key={c.id} value={c.id}>{c.center_name}</option>
              ))}
          </select>
        </div>
        )}
      </div>

      {/* ─────────── PENDING (Generate / Unused / Used) ─────────── */}
      {directType === 'pending' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <Clock size={16} className="text-[#933d18]" />
            <h2 className="text-sm font-black text-gray-700 uppercase tracking-widest">Pending Coupons</h2>
          </div>
          <div className="flex gap-2 mb-4">
            {[
              { k: 'generate', label: 'Generate' },
              { k: 'unused', label: 'Unused' },
              { k: 'used', label: 'Used' },
            ].map(t => {
              const isActive = pendingSubTab === t.k
              // Counted off the SAME scoped set the table draws from, so the
              // number beside a tab is the number of rows it opens. The Super
              // Center / Center dropdowns were skipped here entirely, so the
              // counts stayed global while the filters said otherwise.
              const count = pendingInScope.filter(PENDING_MATCH[t.k]).length
              return (
                <button key={t.k} onClick={() => setPendingSubTab(t.k)}
                  className={`px-4 py-2 rounded-xl text-sm font-bold transition-colors ${
                    isActive ? 'bg-white text-[#933d18] border border-gray-200 shadow-sm' : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                  }`}>
                  {t.label} <span className="ml-1 text-xs opacity-60">({count})</span>
                </button>
              )
            })}
          </div>
          {pendingLoading ? (
            <p className="text-sm text-gray-400 py-8 text-center">Loading…</p>
          ) : pendingRows.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">No coupons in this category.</p>
          ) : (
            <div className="border border-gray-100 rounded-xl overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50">
                    <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Code</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Center</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Kind</th>
                    <th className="px-4 py-2.5 text-right text-xs font-semibold text-gray-500">Face Value</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Generated On</th>
                    <th className="px-4 py-2.5 text-left text-xs font-semibold text-gray-500">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {pendingRows.map((c, i) => {
                    const isUsed = !!(c.is_used || c.used_at)
                    return (
                      <tr key={c.id} className={`border-t ${i % 2 ? 'bg-gray-50/50' : ''}`}>
                        <Td className="font-mono text-xs">{c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '—'}</Td>
                        <Td>
                          <p className="font-semibold text-gray-900">{c.centers?.center_name || '—'}</p>
                          {c.centers?.center_code && <p className="text-xs text-gray-400">{c.centers.center_code}</p>}
                        </Td>
                        <Td>
                          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${c.coupon_type === 'approval' ? 'bg-indigo-50 text-indigo-700' : 'bg-emerald-50 text-emerald-700'}`}>
                            {c.coupon_type === 'approval' ? 'Approval' : c.coupon_type === 'other' ? certLabel(c.document) : 'Discount'}
                          </span>
                        </Td>
                        <Td className="text-right font-bold">₹{Number(c.face_value || 0).toLocaleString('en-IN')}</Td>
                        <Td className="text-xs text-gray-400">{formatDate(c.created_at)}</Td>
                        <Td>
                          {isUsed ? (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">Used</span>
                          ) : c.is_rejected ? (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-50 text-red-700">Rejected</span>
                          ) : (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">Pending</span>
                          )}
                        </Td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ─────────── COUPON WALLET (deposited money waiting to be minted) ─────────── */}
      {directType === 'wallet' && (
        <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 mb-6">
          <div className="flex items-center gap-2 mb-4">
            <Wallet size={16} className="text-[#933d18]" />
            <h2 className="text-sm font-black text-gray-700 uppercase tracking-widest">Coupon Wallets — Mint Coupons</h2>
          </div>
          {walletCenters.length === 0 ? (
            <p className="text-sm text-gray-400 py-4 text-center">No center currently has a balance in its coupon wallet.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {walletCenters.map(c => (
                <div key={c.id} className="rounded-xl border border-amber-100 bg-amber-50/50 p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-bold text-gray-900 truncate">{c.center_name}</p>
                    {c.center_code && <p className="text-xs text-gray-400 font-mono">{c.center_code}</p>}
                    <p className="text-lg font-black text-amber-700 mt-1">₹{Number(c.coupon_wallet_balance).toLocaleString('en-IN')}</p>
                    <div className="flex items-center gap-1.5 mt-1.5">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700">{statsByCenter[c.id]?.unused || 0} unused</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-500">{statsByCenter[c.id]?.used || 0} used</span>
                    </div>
                  </div>
                  {may('coupons.generate') && (
                  <Button size="sm" onClick={() => { setGenCenter(c); setGenRate('') }} className="shrink-0">
                    <Sparkles size={13} /> Generate
                  </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ─────────── COMMISSION WALLET ─────────── */}
      {directType === 'commission' && (
        <CommissionWallet
          superCenterId={superFilter === 'all' ? '' : superFilter}
          centerId={centerFilter || ''} />
      )}

      {/* ─────────── OVERVIEW (All Coupons) ─────────── */}
      {!directType && (<>
      {/* Filters */}
      <div className="flex items-center gap-3 mb-5 flex-wrap">
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
          {STATUS_FILTERS.map(s => (
            <button key={s} onClick={() => setStatusFilter(s)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                statusFilter === s ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'
              }`}>
              {s}
            </button>
          ))}
        </div>
        {groups.length > 0 && (
          <button
            onClick={toggleAll}
            className="ml-auto flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-semibold border border-gray-200 text-gray-600 hover:text-[#933d18] hover:border-[#933d18]/30 transition-all bg-white"
          >
            {allHidden ? <Eye size={14} /> : <EyeOff size={14} />}
            {allHidden ? 'Show All' : 'Hide All'}
          </button>
        )}
        <span className="text-xs text-gray-400">{filtered.length} coupons</span>
        <ExportButtons className="ml-auto" title="All Coupons" rows={filtered} filename="coupons"
          meta={[`${filtered.length} coupons`]}
          columns={[
            { header: 'Coupon Code', value: c => c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '' },
            { header: 'Center', value: c => c.centers?.center_name || '' },
            { header: 'Center Code', value: c => c.centers?.center_code || '' },
            { header: 'Type', value: c => (c.centers?.center_type === 'super_center' ? 'Super Center' : 'Center') },
            { header: 'Kind', value: c => (c.coupon_type === 'approval' ? 'Approval Code' : c.coupon_type === 'other' ? certLabel(c.document) : 'Discount') },
            { header: 'Face Value', value: c => Number(c.face_value || 0),
              pdfValue: c => `₹${Number(c.face_value || 0).toLocaleString('en-IN')}` },
            { header: 'Generated On', value: c => (c.created_at ? formatDate(c.created_at) : '') },
            { header: 'Used On', value: c => (c.used_at ? formatDate(c.used_at) : '') },
            { header: 'Status', value: c => ((c.is_used || c.used_at) ? 'Used' : 'Available') },
          ]} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Coupon ID</Th>
              <Th>Center</Th>
              <Th>Type</Th>
              <Th>Face Value</Th>
              <Th>Application ID</Th>
              <Th>Generated On</Th>
              <Th>Used On</Th>
              <Th>Status</Th>
            </tr>
          </Thead>
          <Tbody>
            {groups.length === 0 ? (
              <Tr><Td colSpan={9} className="text-center text-gray-400 py-12">No coupons found</Td></Tr>
            ) : groups.map((g) => {
              const hidden = !!hiddenCenters[g.key]
              const usedInGroup = g.items.filter(c => !!(c.is_used || c.used_at)).length
              const unusedInGroup = g.items.length - usedInGroup
              return (
                <Fragment key={g.key}>
                  {/* Per-center group header — click to hide / unhide its coupons */}
                  <Tr className="bg-gray-50/70">
                    <Td colSpan={9} className="py-2.5">
                      <button
                        onClick={() => toggleCenter(g.key)}
                        className="w-full flex items-center gap-2 text-left group"
                      >
                        {hidden ? <ChevronRight size={15} className="text-gray-400" /> : <ChevronDown size={15} className="text-gray-400" />}
                        <span className="font-bold text-gray-900">{g.center?.center_name || 'Unassigned'}</span>
                        {g.center?.center_code && <span className="text-xs text-gray-400 font-mono">{g.center.center_code}</span>}
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-white border border-gray-200 text-gray-500">
                          {g.items.length} coupon{g.items.length > 1 ? 's' : ''}
                        </span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">{unusedInGroup} unused</span>
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">{usedInGroup} used</span>
                        <span className="ml-auto flex items-center gap-1 text-xs font-semibold text-gray-400 group-hover:text-[#933d18] transition-colors">
                          {hidden ? <><Eye size={13} /> Show</> : <><EyeOff size={13} /> Hide</>}
                        </span>
                      </button>
                    </Td>
                  </Tr>
                  {!hidden && g.items.map((c, i) => {
                    const isUsed = !!(c.is_used || c.used_at)
                    return (
                      <Tr key={c.id}>
                        <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                        <Td className="font-mono text-xs text-gray-700">{c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '—'}</Td>
                        <Td>
                          <p className="font-semibold text-gray-900">{c.centers?.center_name || '—'}</p>
                          {c.centers?.center_code && <p className="text-xs text-gray-400">{c.centers.center_code}</p>}
                        </Td>
                        <Td>
                          <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                            c.centers?.center_type === 'super_center' ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700'
                          }`}>
                            {c.centers?.center_type === 'super_center' ? 'Super Center' : 'Center'}
                          </span>
                        </Td>
                        <Td>
                          <span className="font-bold text-gray-900">₹{Number(c.face_value || 0).toLocaleString('en-IN')}</span>
                          <span className={`block mt-0.5 text-[10px] font-bold uppercase tracking-wide ${
                            c.coupon_type === 'approval' ? 'text-indigo-600' : 'text-emerald-600'
                          }`}>
                            {c.coupon_type === 'approval' ? 'Approval Code' : c.coupon_type === 'other' ? certLabel(c.document) : 'Discount'}
                          </span>
                        </Td>
                        <Td className="font-mono text-xs text-gray-400">{c.application_id?.slice(0, 8) || '—'}</Td>
                        <Td className="text-gray-400 text-xs">{formatDate(c.created_at)}</Td>
                        <Td className="text-gray-400 text-xs">{formatDate(c.used_at)}</Td>
                        <Td>
                          {isUsed ? (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-gray-100 text-gray-500">Used</span>
                          ) : (
                            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700">Available</span>
                          )}
                        </Td>
                      </Tr>
                    )
                  })}
                </Fragment>
              )
            })}
          </Tbody>
        </Table>
      )}
      </>)}

      {/* Generate coupons modal */}
      <Modal isOpen={!!genCenter} onClose={() => { setGenCenter(null); setGenRate(''); setGenQty('') }} title="Generate Coupons">
        {genCenter && (
          <div className="space-y-4">
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
              <p className="font-bold text-gray-900">{genCenter.center_name}</p>
              {genCenter.center_code && <p className="text-xs text-gray-400 font-mono">{genCenter.center_code}</p>}
              <div className="flex items-center justify-between mt-2">
                <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Wallet Balance</span>
                <span className="text-lg font-black text-amber-700">₹{genBalance.toLocaleString('en-IN')}</span>
              </div>
            </div>

            {/* Two boxes, both typed in. The count used to be derived from the
                rate alone, which reads as one number doing two jobs. */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">How many coupons</label>
                <input
                  type="number"
                  min="1"
                  autoFocus
                  placeholder="E.g. 25"
                  value={genQty}
                  onChange={e => setGenQty(e.target.value)}
                  className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white"
                />
                {genMaxQty > 0 && (
                  <button type="button" onClick={() => setGenQty(String(genMaxQty))}
                    className="mt-1 text-[11px] font-bold text-[#933d18] hover:underline">
                    Use all {genMaxQty}
                  </button>
                )}
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Value of each (₹)</label>
                <input
                  type="number"
                  min="1"
                  placeholder="E.g. 1000"
                  value={genRate}
                  onChange={e => setGenRate(e.target.value)}
                  className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white"
                />
              </div>
            </div>

            <div className={`rounded-xl border px-4 py-3 ${(genOverBudget || genOverRows) ? 'border-red-200 bg-red-50' : 'border-emerald-100 bg-emerald-50'}`}>
              <p className={`text-[11px] font-bold uppercase ${(genOverBudget || genOverRows) ? 'text-red-700' : 'text-emerald-700'}`}>
                {genOverRows ? 'Too many coupons' : genOverBudget ? 'More than the wallet holds' : 'Total to mint'}
              </p>
              {genRateNum > 0 && genCount > 0 ? (
                <>
                  <p className={`text-sm mt-0.5 ${(genOverBudget || genOverRows) ? 'text-red-800' : 'text-emerald-800'}`}>
                    {genCount} × ₹{genRateNum.toLocaleString('en-IN')} ={' '}
                    <span className="text-xl font-black">₹{genMinted.toLocaleString('en-IN')}</span>
                  </p>
                  <p className={`text-[11px] mt-1 ${(genOverBudget || genOverRows) ? 'text-red-600/90' : 'text-emerald-600/80'}`}>
                    {genOverRows
                      ? `A batch is limited to ${GEN_MAX_ROWS.toLocaleString('en-IN')} coupons — split it into smaller batches.`
                      : genOverBudget
                        ? `The coupon wallet has only ₹${genBalance.toLocaleString('en-IN')} — reduce the count or the value.`
                        : `₹${genRemaining.toLocaleString('en-IN')} stays in the wallet.`}
                  </p>
                </>
              ) : (
                <p className="text-xs text-emerald-600/80 mt-0.5">Fill in both boxes to see the total.</p>
              )}
            </div>

            <div className="flex gap-3">
              {may('coupons.generate') && (
              <Button
                onClick={generateCoupons}
                disabled={genSaving || genCount < 1 || genRateNum < 1 || genOverBudget || genOverRows}
                className="flex-1 justify-center"
              >
                <Sparkles size={14} /> {genSaving ? 'Generating...'
                  : genCount > 0 && genRateNum > 0
                    ? `Generate ${genCount} × ₹${genRateNum.toLocaleString('en-IN')}`
                    : 'Generate Coupons'}
              </Button>
              )}
              <Button variant="outline" onClick={() => { setGenCenter(null); setGenRate(''); setGenQty('') }} className="flex-1 justify-center">Cancel</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Apply an unused Admission / Course Coupon to a student after entry. */}
      <Modal isOpen={!!applyFor} onClose={closeApply} title={applyFor?.coupon_type === 'course' ? 'Apply Course Coupon' : 'Apply Admission Coupon'}>
        {applyFor && (
          <div className="space-y-4">
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-4 flex items-center justify-between">
              <div>
                <p className="font-mono font-bold text-gray-900">{applyFor.coupon_code || applyFor.id?.slice(0, 8).toUpperCase()}</p>
                <p className="text-xs text-gray-400 mt-0.5">{applyFor.centers?.center_name || '—'}{applyFor.program_id && programNameById[applyFor.program_id] ? ` · ${programNameById[applyFor.program_id]}` : ''}</p>
              </div>
              <p className="font-bold text-gray-900">₹{Number(applyFor.face_value || 0).toLocaleString('en-IN')}</p>
            </div>
            <div>
              <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Student Enrollment / Application No.</label>
              <div className="mt-1 flex gap-2">
                <input autoFocus value={applyEnroll}
                  onChange={e => { setApplyEnroll(e.target.value); setApplyPreview(null) }}
                  onKeyDown={e => { if (e.key === 'Enter' && applyEnroll.trim()) checkApply() }}
                  placeholder="e.g. EN25PGDCA0013"
                  className="flex-1 border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-mono uppercase focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white" />
                <Button variant="outline" onClick={checkApply} disabled={applyBusy || !applyEnroll.trim()}>
                  {applyBusy && !applyPreview ? 'Checking...' : 'Check'}
                </Button>
              </div>
            </div>
            {applyPreview?.error && (
              <p className="text-sm text-red-600 bg-red-50 rounded-xl px-3 py-2.5">{applyPreview.error}</p>
            )}
            {applyPreview?.student && (() => {
              const p = applyPreview
              const rs = n => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`
              return (
                <div className="rounded-xl border border-gray-100 p-4 space-y-2 text-sm">
                  <div>
                    <p className="font-bold text-gray-900">{p.student.student_name}</p>
                    <p className="text-xs text-gray-500">{p.student.enrollment_no || '—'} · {p.student.programs?.program_name || '—'} · {p.term.currentLabel}</p>
                  </div>
                  {p.replaces && (
                    <div className="rounded-lg bg-amber-50 text-amber-800 px-3 py-2 text-xs">
                      Replaces Course Coupon <b className="font-mono">{p.replaces.code}</b> ({rs(p.replaces.amount)}) — it becomes Unused again.
                      {p.amount < p.replaces.amount && (
                        <p className="mt-1 font-bold text-red-700">The new coupon is smaller: the centre will owe {rs(p.replaces.amount - p.amount)} more for this student.</p>
                      )}
                    </div>
                  )}
                  <div className="flex justify-between"><span className="text-gray-500">{p.held ? 'Fee held so far' : 'Fee collected so far'}</span><span className="font-semibold">{rs(p.collected)}</span></div>
                  {p.nextDueBefore != null && (
                    <div className="flex justify-between"><span className="text-gray-500">Due for {p.term.nextLabel}</span>
                      <span className="font-semibold"><s className="text-gray-400 mr-2">{rs(p.nextDueBefore)}</s>{rs(p.nextDueAfter)}</span></div>
                  )}
                  <div className="flex justify-between"><span className="text-gray-500">Total course due</span>
                    <span className="font-semibold"><s className="text-gray-400 mr-2">{rs(p.totalDueBefore)}</s>{rs(p.totalDueAfter)}</span></div>
                  <div className={`flex justify-between rounded-lg px-3 py-2 ${p.refund > 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-50 text-gray-500'}`}>
                    <span>Back to centre wallet</span><span className="font-bold">{rs(p.refund)}</span>
                  </div>
                </div>
              )
            })()}
            <div className="flex gap-3">
              <Button onClick={confirmApply} disabled={applyBusy || !applyPreview?.student} className="flex-1 justify-center">
                {applyBusy && applyPreview ? 'Applying...' : applyPreview?.replaces ? 'Replace Coupon' : 'Apply Coupon'}
              </Button>
              <Button variant="outline" onClick={closeApply} className="flex-1 justify-center">Cancel</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Edit amount for an unused approval code (admin only). */}
      <Modal isOpen={!!editCode} onClose={() => { setEditCode(null); setEditAmount('') }} title={editCode?.coupon_type === 'approval' ? 'Edit Approval Code' : 'Edit Coupon'}>
        {editCode && (
          <div className="space-y-4">
            <div className="rounded-xl border border-gray-100 bg-gray-50 p-4">
              <p className="font-mono font-bold text-gray-900">{editCode.coupon_code || editCode.id?.slice(0, 8).toUpperCase()}</p>
              <p className="text-xs text-gray-400 mt-0.5">{editCode.centers?.center_name || '—'}</p>
            </div>
            <div>
              <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Amount (₹)</label>
              <input
                type="number"
                min="1"
                autoFocus
                value={editAmount}
                onChange={e => setEditAmount(e.target.value)}
                className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white"
              />
            </div>
            <div className="flex gap-3">
              {may('coupons.edit') && (
              <Button onClick={saveEditCode} disabled={editSaving} className="flex-1 justify-center">
                {editSaving ? 'Saving...' : 'Save Changes'}
              </Button>
              )}
              <Button variant="outline" onClick={() => { setEditCode(null); setEditAmount('') }} className="flex-1 justify-center">Cancel</Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Type panel — Approval Codes / Discounted Coupons: inline (no popup).
          Named explicitly rather than "anything but wallet": that let the
          Commission Wallet tab render this coupon list underneath itself, so a
          tab about wallet payouts carried a Generate New button and an empty
          coupon table that had nothing to do with it. */}
      {isTypePanel && (
          <div className="space-y-4">
            {/* Top bar: status tabs + Generate button */}
            {!genMode && (
              <>
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex gap-1.5 bg-gray-100/70 p-1.5 rounded-2xl flex-wrap">
                    {panelTabs.map(t => (
                      <button key={t.k} onClick={() => setViewStatus(t.k)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all ${
                          viewStatus === t.k ? t.on : 'text-gray-500 hover:text-gray-700'
                        }`}>
                        {t.k}
                        <span className={`text-[11px] px-1.5 py-0.5 rounded-full ${viewStatus === t.k ? t.badgeOn : 'bg-gray-200 text-gray-500'}`}>{t.n}</span>
                      </button>
                    ))}
                  </div>
                  {/* Exports the panel exactly as filtered — the coupon kind,
                      the status pill and the panel search all already apply. */}
                  <ExportButtons className="ml-auto"
                    title={directType === 'approval' ? `Approval Codes — ${viewStatus}` : directType === 'course' ? `Course Coupons — ${viewStatus}` : directType === 'other' ? `Other Document Coupons — ${viewStatus}` : `Discount Coupons — ${viewStatus}`}
                    filename={`${directType === 'approval' ? 'approval-codes' : directType === 'course' ? 'course-coupons' : directType === 'other' ? 'other-document-coupons' : 'discount-coupons'}_${String(viewStatus).toLowerCase()}`}
                    rows={panelList}
                    meta={[`Status: ${viewStatus}`, ...(panelQ ? [`Search: ${panelQ}`] : [])]}
                    columns={[
                      { header: 'Coupon Code', value: c => c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '' },
                      ...(isApprovalPanel ? [] : [{ header: 'Center', value: c => (c.centers?.center_type === 'super_center' ? '' : c.centers?.center_name || '') }]),
                      { header: isApprovalPanel ? 'Super Center Code' : 'Center Code', value: c => c.centers?.center_code || '' },
                      { header: 'Super Center', value: c => (c.centers?.center_type === 'super_center'
                        ? c.centers?.center_name || '' : c.centers?.super_center?.center_name || '') },
                      ...(isApprovalPanel ? [] : [{ header: 'Type', value: c => (c.centers?.center_type === 'super_center' ? 'Super Center' : 'Center') }]),
                      ...(directType === 'course' ? [{ header: 'Course', value: c => programNameById[c.program_id] || '' }] : []),
                      ...(directType === 'other' ? [{ header: 'Document', value: c => certLabel(c.document) }] : []),
                      { header: 'Amount', value: c => Number(c.face_value || 0),
                        pdfValue: c => `₹${Number(c.face_value || 0).toLocaleString('en-IN')}` },
                      ...(isApprovalPanel ? [
                        { header: 'Used For Center', value: c => { const w = codeCenter(c, usedBy); return w?.reserved ? 'Reserved' : w?.name || '' } },
                        { header: 'Center Code', value: c => codeCenter(c, usedBy)?.enrollment || '' },
                      ] : []),
                      { header: 'Transaction ID', value: c => c.payment_txn_id || '' },
                      { header: showPanelPaymentDate ? 'Payment Date' : 'Generated On',
                        value: c => showPanelPaymentDate ? approvalPaymentDate(c) : (c.created_at ? formatDate(c.created_at) : '') },
                      { header: 'Status', value: c => {
                        const used = !!(c.is_used || c.used_at)
                        if (used) return 'Used'
                        if (c.is_rejected) return 'Rejected'
                        if (c.payment_txn_id && !c.is_activated) return 'Awaiting Accounts'
                        return c.is_activated ? 'Activated' : 'Unused'
                      } },
                    ]} />
                  {may('coupons.generate') && (
                  <Button onClick={() => { setGenMode(true); setDirectResult(null); setDirectCenterId(''); setDirectAmount(''); setDirectQty('1') }}>
                    <Sparkles size={14} /> Generate New
                  </Button>
                  )}
                </div>
                <div className="relative">
                  <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input value={panelQ} onChange={e => setPanelQ(e.target.value)}
                    placeholder={`Search ${directType === 'approval' ? 'approval codes' : 'coupons'} by code or ${directType === 'approval' ? 'super center' : 'center'}…`}
                    className="w-full pl-10 pr-3 py-2.5 border border-gray-200 rounded-xl text-sm bg-gray-50 focus:bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 transition-colors" />
                </div>
              </>
            )}

            {/* Inline generate form / result */}
            {genMode ? (
              directType === 'other' ? (
                <DocumentCouponForm centers={centers} onCreated={fetchData} onClose={() => setGenMode(false)} />
              ) : directType === 'course' ? (
                /* Course Coupon — Super Center -> Center -> Course -> Amount -> Quantity */
                courseGenResult ? (
                  <>
                    <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-5">
                      <p className="text-[11px] font-bold uppercase tracking-widest text-gray-500 text-center">
                        {courseGenResult.qty} Course Coupon{courseGenResult.qty > 1 ? 's' : ''} Created
                      </p>
                      <p className="text-sm text-gray-600 text-center mt-1">
                        ₹{courseGenResult.amount.toLocaleString('en-IN')} each · {courseGenResult.centerName} · {courseGenResult.programName}
                      </p>
                      <div className="mt-3 max-h-56 overflow-y-auto space-y-1.5">
                        {courseGenResult.codes.map(r => (
                          <div key={r.id} className="flex items-center justify-between gap-2 bg-white border border-emerald-100 rounded-lg px-3 py-2">
                            <span className="font-mono font-bold text-gray-900 tracking-wide">{r.coupon_code}</span>
                            <button onClick={() => navigator.clipboard?.writeText(r.coupon_code)} title="Copy code"
                              className="text-gray-400 hover:text-emerald-700 transition-colors"><Copy size={14} /></button>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div className="flex gap-3">
                      {may('coupons.generate') && (
                      <Button onClick={resetCourseGen} variant="outline" className="flex-1 justify-center">
                        Generate More
                      </Button>
                      )}
                      <Button onClick={() => { setGenMode(false); resetCourseGen() }} className="flex-1 justify-center">Back to List</Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Super Center</label>
                      <select value={courseGenSuper} onChange={e => { setCourseGenSuper(e.target.value); setCourseGenCenter('') }}
                        className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white">
                        <option value="">All Super Centers…</option>
                        {centers.filter(c => c.center_type === 'super_center').map(c => (
                          <option key={c.id} value={c.id}>{c.center_name}{c.center_code ? ` (${c.center_code})` : ''}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Center</label>
                      <select value={courseGenCenter} onChange={e => setCourseGenCenter(e.target.value)}
                        className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white">
                        <option value="">Select a center…</option>
                        {centers.filter(c => !courseGenSuper || c.super_center_id === courseGenSuper || c.id === courseGenSuper).map(c => (
                          <option key={c.id} value={c.id}>
                            {c.center_name}{c.center_code ? ` (${c.center_code})` : ''}{c.center_type === 'super_center' ? ' — Super Center' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Course</label>
                      <select value={courseGenProgram} onChange={e => setCourseGenProgram(e.target.value)}
                        className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white">
                        <option value="">Select a course…</option>
                        {programs.map(p => <option key={p.id} value={p.id}>{programLabel(p)}</option>)}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Amount (₹)</label>
                        <input type="number" min="1" placeholder="E.g. 2000" value={courseGenAmount} onChange={e => setCourseGenAmount(e.target.value)}
                          className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white" />
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Quantity</label>
                        <input type="number" min="1" placeholder="E.g. 10" value={courseGenQty} onChange={e => setCourseGenQty(e.target.value)}
                          className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white" />
                      </div>
                    </div>
                    <p className="text-xs text-gray-500">
                      {Math.max(Math.round(Number(courseGenQty) || 0), 0)} coupon{Math.round(Number(courseGenQty) || 0) === 1 ? '' : 's'} of
                      ₹{(Math.round(Number(courseGenAmount) || 0)).toLocaleString('en-IN')} each will be created for this course at the selected
                      center. At admission, one cuts the course fee itself by that amount before the admission coupon applies.
                    </p>
                    <div className="flex gap-3">
                      {may('coupons.generate') && (
                      <Button onClick={generateCourseCoupons}
                        disabled={courseGenSaving || !courseGenCenter || !courseGenProgram
                          || Math.round(Number(courseGenAmount) || 0) < 1 || Math.round(Number(courseGenQty) || 0) < 1}
                        className="flex-1 justify-center">
                        <Sparkles size={14} /> {courseGenSaving ? 'Generating…' : 'Generate Coupons'}
                      </Button>
                      )}
                      <Button variant="outline" onClick={() => { setGenMode(false); resetCourseGen() }} className="flex-1 justify-center">Cancel</Button>
                    </div>
                  </>
                )
              ) : directResult ? (
                <>
                  <div className={`rounded-xl border p-5 text-center ${
                    directResult.type === 'approval' ? 'border-indigo-100 bg-indigo-50' : 'border-emerald-100 bg-emerald-50'
                  }`}>
                    <p className="text-[11px] font-bold uppercase tracking-widest text-gray-500">
                      {directResult.codes.length > 1 ? `${directResult.codes.length} Approval Codes Created` : directResult.type === 'approval' ? 'Approval Code' : 'Coupon Code'}
                    </p>
                    {directResult.codes.length > 1 ? (
                      <>
                        <div className="mt-3 max-h-56 overflow-y-auto space-y-1.5">
                          {directResult.codes.map(code => (
                            <div key={code} className="flex items-center justify-between gap-2 bg-white border border-indigo-100 rounded-lg px-3 py-2">
                              <span className="font-mono font-bold text-gray-900 tracking-wide">{code}
                                {reservedFor(code) && <span className="ml-2 text-[11px] font-semibold text-amber-700">{reservedFor(code)}</span>}
                              </span>
                              <button onClick={() => navigator.clipboard?.writeText(code)} title="Copy code"
                                className="text-gray-400 hover:text-[#933d18] transition-colors"><Copy size={14} /></button>
                            </div>
                          ))}
                        </div>
                        <button onClick={() => navigator.clipboard?.writeText(directResult.codes.join('\n'))}
                          className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[#933d18] hover:underline"><Copy size={13} /> Copy all codes</button>
                      </>
                    ) : (
                    <div className="flex items-center justify-center gap-2 mt-2">
                      <span className="text-2xl font-black font-mono text-gray-900 tracking-wider">{directResult.codes[0] || '—'}</span>
                      <button onClick={() => navigator.clipboard?.writeText(directResult.codes[0] || '')} title="Copy code"
                        className="text-gray-400 hover:text-[#933d18] transition-colors">
                        <Copy size={16} />
                      </button>
                    </div>
                    )}
                    {directResult.codes.length === 1 && reservedFor(directResult.codes[0]) && (
                      <p className="text-xs font-semibold text-amber-700 mt-1.5">Center code {reservedFor(directResult.codes[0])} is reserved for it</p>
                    )}
                    <p className="text-sm text-gray-600 mt-2">₹{directResult.amount.toLocaleString('en-IN')}{directResult.codes.length > 1 ? ' each' : ''} · {directResult.centerName}</p>
                  </div>
                  <div className="flex gap-3">
                    {may('coupons.generate') && (
                    <Button onClick={() => { setDirectResult(null); setDirectCenterId(''); setDirectAmount(''); setDirectQty('1') }} variant="outline" className="flex-1 justify-center">
                      Generate Another
                    </Button>
                    )}
                    <Button onClick={() => { setGenMode(false); setDirectResult(null) }} className="flex-1 justify-center">Back to List</Button>
                  </div>
                </>
              ) : (
                <>
                  <div>
                    <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">{isApprovalPanel ? 'Super Center' : 'Center / Super Center'}</label>
                    <select value={directCenterId} onChange={e => setDirectCenterId(e.target.value)}
                      className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white">
                      <option value="">Select a {isApprovalPanel ? 'super center' : 'center'}…</option>
                      {centers.filter(c => !isApprovalPanel || c.center_type === 'super_center').map(c => (
                        <option key={c.id} value={c.id}>
                          {c.center_name}{c.center_code ? ` (${c.center_code})` : ''}{!isApprovalPanel && c.center_type === 'super_center' ? ' — Super Center' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className={isApprovalPanel ? 'grid grid-cols-2 gap-3' : ''}>
                    <div>
                      <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Amount (₹)</label>
                      <input type="number" min="1" placeholder="E.g. 500 or 1000" value={directAmount} onChange={e => setDirectAmount(e.target.value)}
                        className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white" />
                    </div>
                    {isApprovalPanel && (
                    <div>
                      <label className="text-[11px] font-bold text-gray-500 uppercase tracking-wide">Quantity</label>
                      <input type="number" min="1" max={MAX_APPROVAL_CODES} placeholder="E.g. 10" value={directQty} onChange={e => setDirectQty(e.target.value)}
                        className="mt-1 w-full border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10 bg-white" />
                    </div>
                    )}
                  </div>
                  <p className="text-xs text-gray-500">
                    {isApprovalPanel
                      ? `${directQtyNum} approval code${directQtyNum === 1 ? '' : 's'} of ₹${Math.round(Number(directAmount) || 0).toLocaleString('en-IN')} each will be created for the selected super center (up to ${MAX_APPROVAL_CODES} at once). Each code opens one center, and its center code is reserved now.`
                      : 'A single admission coupon will be created for the selected center with this amount.'}
                  </p>
                  <div className="flex gap-3">
                    {may('coupons.generate') && (
                    <Button onClick={generateDirectCode} disabled={directSaving || !directCenterId || Math.round(Number(directAmount) || 0) < 1 || (isApprovalPanel && (directQtyNum < 1 || directQtyNum > MAX_APPROVAL_CODES))} className="flex-1 justify-center">
                      <Sparkles size={14} /> {directSaving ? 'Generating…' : isApprovalPanel && directQtyNum > 1 ? `Generate ${directQtyNum} Codes` : 'Generate Code'}
                    </Button>
                    )}
                    <Button variant="outline" onClick={() => setGenMode(false)} className="flex-1 justify-center">Cancel</Button>
                  </div>
                </>
              )
            ) : (
              /* List of codes for this type */
              <div className="border border-gray-100 rounded-2xl overflow-x-auto shadow-sm">
                {isApprovalPanel && viewStatus === 'Unused' ? (
                /* Unused approval codes — compact column set (Code / Center / Amount / Generated / Status), same as the super center view. */
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#933d18] text-left">
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Code</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Super Center</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Amount</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Used For Center</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Generated</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Status</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide text-center">Action</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide text-center">Edit &amp; Delete</th>
                    </tr>
                  </thead>
                  <tbody>
                    {panelList.length === 0 ? (
                      <tr><td colSpan={8} className="px-4 py-12 text-center text-gray-400">
                        No unused approval codes {panelQ ? 'match your search.' : 'yet.'}
                      </td></tr>
                    ) : panelList.map((c, i) => {
                      // Paid online AND verified by the Account Dept → approved. It's
                      // read-only here (no toggle / edit / delete); only the status shows.
                      const approvedPaid = !!c.payment_txn_id && c.is_activated
                      return (
                      <tr key={c.id} className={`border-b border-gray-50 hover:bg-gray-50 transition-colors ${i % 2 ? 'bg-gray-50/50' : ''}`}>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-sm font-bold text-gray-800 tracking-wide">{c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '—'}</span>
                            <button onClick={() => navigator.clipboard?.writeText(c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '')} title="Copy code"
                              className="text-gray-300 hover:text-[#933d18] transition-colors"><Copy size={13} /></button>
                          </div>
                        </td>
                        <td className="px-5 py-3.5">
                          <p className="font-semibold text-gray-900 text-sm">{c.centers?.center_name || '—'}</p>
                          {c.centers?.center_code && <span className="text-[10px] text-gray-400 font-mono">{c.centers.center_code}</span>}
                        </td>
                        <td className="px-5 py-3.5 font-bold text-gray-900 text-sm">₹{Number(c.face_value || 0).toLocaleString('en-IN')}</td>
                        <td className="px-5 py-3.5"><CodeCenter coupon={c} usedBy={usedBy} /></td>
                        <td className="px-5 py-3.5 text-gray-400 text-xs">{formatDate(c.created_at)}</td>
                        <td className="px-5 py-3.5">
                          {/* Approved (paid + verified) is read-only; otherwise status mirrors the action. */}
                          {approvedPaid ? (
                            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">● Approved</span>
                          ) : c.is_activated ? (
                            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-red-50 text-red-700">● Deactivate</span>
                          ) : (
                            <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">● Activate</span>
                          )}
                        </td>
                        <td className="px-5 py-3.5 text-center">
                          {/* Button = the action performed on click. Approved codes have no action. */}
                          {approvedPaid ? (
                            <span className="text-xs text-gray-300">—</span>
                          ) : c.is_activated ? may('coupons.toggle') && (
                            <button onClick={() => toggleActivate(c)}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg transition-colors">
                              <PowerOff size={13} /> Deactivate
                            </button>
                          ) : may('coupons.toggle') && (
                            <button onClick={() => toggleActivate(c)}
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg transition-colors">
                              <Power size={13} /> Activate
                            </button>
                          )}
                        </td>
                        <td className="px-5 py-3.5">
                          {approvedPaid ? (
                            <div className="text-center"><span className="text-xs text-gray-300">—</span></div>
                          ) : (
                            <div className="flex items-center justify-center gap-2">
                              {may('coupons.edit') && (
                              <button onClick={() => { setEditCode(c); setEditAmount(String(Math.round(Number(c.face_value || 0)))) }}
                                title="Edit amount"
                                className="inline-flex items-center gap-1 text-xs font-bold text-[#933d18] bg-[#933d18]/5 hover:bg-[#933d18]/10 px-2.5 py-1.5 rounded-lg transition-colors">
                                <Pencil size={13} /> Edit
                              </button>
                              )}
                              {may('coupons.delete') && (
                              <button onClick={() => deleteCode(c)}
                                title="Delete code"
                                className="inline-flex items-center gap-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-lg transition-colors">
                                <Trash2 size={13} /> Delete
                              </button>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                      )
                    })}
                  </tbody>
                </table>
                ) : isApprovalPanel ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#933d18] text-left">
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">#</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Super Center</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Amount</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Coupon Code</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Used For Center</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Transaction ID</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">{showPanelPaymentDate ? 'Payment Date' : 'Generated On'}</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Status</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide text-center">Actions</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide text-center">Edit &amp; Delete</th>
                    </tr>
                  </thead>
                  <tbody>
                    {panelList.length === 0 ? (
                      <tr><td colSpan={10} className="px-4 py-12 text-center text-gray-400">
                        No {viewStatus !== 'All' ? viewStatus.toLowerCase() + ' ' : ''}approval codes {panelQ ? 'match your search.' : 'yet.'}
                      </td></tr>
                    ) : panelList.map((c, i) => {
                      const used = !!(c.is_used || c.used_at)
                      // Paid online and waiting on the Account Department to verify —
                      // it sits with Accounts, so no activate/deactivate here.
                      const pendingAccounts = !!c.payment_txn_id && !c.is_activated && !c.is_rejected && !used
                      // Paid AND verified by the Account Dept → approved and read-only.
                      const approvedPaid = !!c.payment_txn_id && c.is_activated && !used
                      return (
                        <tr key={c.id} className={`border-b border-gray-50 hover:bg-gray-50 transition-colors ${i % 2 ? 'bg-gray-50/50' : ''}`}>
                          <td className="px-5 py-3.5 text-gray-400 text-xs">{i + 1}</td>
                          <td className="px-5 py-3.5">
                            <p className="font-medium text-gray-700 text-sm">{c.centers?.center_name || '—'}</p>
                            {c.centers?.center_code && <span className="text-[10px] text-gray-400 font-mono">{c.centers.center_code}</span>}
                          </td>
                          <td className="px-5 py-3.5 font-bold text-gray-900 text-sm">₹{Number(c.face_value || 0).toLocaleString('en-IN')}</td>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-bold text-gray-800 tracking-wide">{c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '—'}</span>
                              <button onClick={() => navigator.clipboard?.writeText(c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '')} title="Copy code"
                                className="text-gray-300 hover:text-[#933d18] transition-colors"><Copy size={13} /></button>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <CodeCenter coupon={c} usedBy={usedBy} />
                          </td>
                          <td className="px-5 py-3.5 font-mono text-xs text-gray-700">{c.payment_txn_id || '—'}</td>
                          <td className="px-5 py-3.5 text-gray-400 text-xs">{showPanelPaymentDate ? approvalPaymentDate(c) : formatDate(c.created_at)}</td>
                          <td className="px-5 py-3.5">
                            {used ? (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-gray-100 text-gray-500">Used</span>
                            ) : pendingAccounts ? (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700">● Accounts</span>
                            ) : approvedPaid ? (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">● Approved</span>
                            ) : c.is_activated ? (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-red-50 text-red-700">● Deactivate</span>
                            ) : (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">● Activate</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-center">
                            {approvedPaid && !c.is_rejected && !c.is_hold && !c.is_disabled && may('centers.add') ? (
                              <button onClick={() => navigate('/admin/centers/new', { state: { approvalCode: c.coupon_code } })}
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg transition-colors">
                                <Plus size={13} /> Create Center
                              </button>
                            ) : used || pendingAccounts || approvedPaid ? (
                              <span className="text-xs text-gray-300">—</span>
                            ) : c.is_activated ? may('coupons.toggle') && (
                              <button onClick={() => toggleActivate(c)}
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg transition-colors">
                                <PowerOff size={13} /> Deactivate
                              </button>
                            ) : may('coupons.toggle') && (
                              <button onClick={() => toggleActivate(c)}
                                className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg transition-colors">
                                <Power size={13} /> Activate
                              </button>
                            )}
                          </td>
                          <td className="px-5 py-3.5">
                            {/* Only admin-generated codes (no online payment, not used) can be edited/deleted. */}
                            {!c.payment_txn_id && !used && !c.is_rejected ? (
                              <div className="flex items-center justify-center gap-2">
                                {may('coupons.edit') && (
                                <button onClick={() => { setEditCode(c); setEditAmount(String(Math.round(Number(c.face_value || 0)))) }}
                                  title="Edit amount"
                                  className="inline-flex items-center gap-1 text-xs font-bold text-[#933d18] bg-[#933d18]/5 hover:bg-[#933d18]/10 px-2.5 py-1.5 rounded-lg transition-colors">
                                  <Pencil size={13} /> Edit
                                </button>
                                )}
                                {may('coupons.delete') && (
                                <button onClick={() => deleteCode(c)}
                                  title="Delete code"
                                  className="inline-flex items-center gap-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-lg transition-colors">
                                  <Trash2 size={13} /> Delete
                                </button>
                                )}
                              </div>
                            ) : (
                              <div className="text-center"><span className="text-xs text-gray-300">—</span></div>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                ) : directType === 'other' ? (
                <DocumentCouponTable rows={panelList} usedCell={usedCell} onDelete={deleteCode}
                  onEdit={c => { setEditCode(c); setEditAmount(String(Math.round(Number(c.face_value || 0)))) }}
                  empty={`No ${viewStatus !== 'All' ? viewStatus.toLowerCase() + ' ' : ''}coupons ${panelQ ? 'match your search.' : 'yet.'}`} />
                ) : directType === 'course' ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#933d18] text-left">
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Code</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Center</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Course</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Amount</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Generated</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Status</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {panelList.length === 0 ? (
                      <tr><td colSpan={7} className="px-4 py-12 text-center text-gray-400">
                        No {viewStatus !== 'All' ? viewStatus.toLowerCase() + ' ' : ''}course coupons {panelQ ? 'match your search.' : 'yet.'}
                      </td></tr>
                    ) : panelList.map((c, i) => {
                      const used = !!(c.is_used || c.used_at)
                      return (
                        <tr key={c.id} className={`border-b border-gray-50 hover:bg-gray-50 transition-colors ${i % 2 ? 'bg-gray-50/50' : ''}`}>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-bold text-gray-800 tracking-wide">{c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '—'}</span>
                              <button onClick={() => navigator.clipboard?.writeText(c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '')} title="Copy code"
                                className="text-gray-300 hover:text-[#933d18] transition-colors"><Copy size={13} /></button>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-gray-900 text-sm">{c.centers?.center_name || '—'}</p>
                            {c.centers?.center_type === 'super_center'
                              ? <span className="text-[10px] font-bold text-purple-600">Super Center</span>
                              : c.centers?.center_code && <span className="text-[10px] text-gray-400 font-mono">{c.centers.center_code}</span>}
                          </td>
                          <td className="px-5 py-3.5 text-gray-700 text-sm">{programNameById[c.program_id] || '—'}</td>
                          <td className="px-5 py-3.5 font-bold text-gray-900 text-sm">₹{Number(c.face_value || 0).toLocaleString('en-IN')}</td>
                          <td className="px-5 py-3.5 text-gray-400 text-xs">{formatDate(c.created_at)}</td>
                          <td className="px-5 py-3.5">
                            {used ? (
                              usedCell(c)
                            ) : (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">● Unused</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-center">
                            {used ? (
                              <span className="text-xs text-gray-300">—</span>
                            ) : (
                              <div className="flex items-center justify-center gap-2">
                                {applyBtn(c)}
                                {may('coupons.edit') && (
                                <button onClick={() => { setEditCode(c); setEditAmount(String(Math.round(Number(c.face_value || 0)))) }}
                                  title="Edit amount"
                                  className="inline-flex items-center gap-1 text-xs font-bold text-[#933d18] bg-[#933d18]/5 hover:bg-[#933d18]/10 px-2.5 py-1.5 rounded-lg transition-colors">
                                  <Pencil size={13} /> Edit
                                </button>
                                )}
                                {may('coupons.delete') && (
                                <button onClick={() => deleteCode(c)}
                                  title="Delete code"
                                  className="inline-flex items-center gap-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-lg transition-colors">
                                  <Trash2 size={13} /> Delete
                                </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#933d18] text-left">
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Code</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Center</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Amount</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Generated</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">Status</th>
                      <th className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {panelList.length === 0 ? (
                      <tr><td colSpan={6} className="px-4 py-12 text-center text-gray-400">
                        No {viewStatus !== 'All' ? viewStatus.toLowerCase() + ' ' : ''}admission coupons {panelQ ? 'match your search.' : 'yet.'}
                      </td></tr>
                    ) : panelList.map((c, i) => {
                      const used = !!(c.is_used || c.used_at)
                      return (
                        <tr key={c.id} className={`border-b border-gray-50 hover:bg-gray-50 transition-colors ${i % 2 ? 'bg-gray-50/50' : ''}`}>
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-sm font-bold text-gray-800 tracking-wide">{c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '—'}</span>
                              <button onClick={() => navigator.clipboard?.writeText(c.coupon_code || c.id?.slice(0, 8).toUpperCase() || '')} title="Copy code"
                                className="text-gray-300 hover:text-[#933d18] transition-colors"><Copy size={13} /></button>
                            </div>
                          </td>
                          <td className="px-5 py-3.5">
                            <p className="font-semibold text-gray-900 text-sm">{c.centers?.center_name || '—'}</p>
                            {c.centers?.center_type === 'super_center'
                              ? <span className="text-[10px] font-bold text-purple-600">Super Center</span>
                              : c.centers?.center_code && <span className="text-[10px] text-gray-400 font-mono">{c.centers.center_code}</span>}
                          </td>
                          <td className="px-5 py-3.5 font-bold text-gray-900 text-sm">₹{Number(c.face_value || 0).toLocaleString('en-IN')}</td>
                          <td className="px-5 py-3.5 text-gray-400 text-xs">{formatDate(c.created_at)}</td>
                          <td className="px-5 py-3.5">
                            {used ? (
                              usedCell(c)
                            ) : c.is_activated ? (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700">● Activated</span>
                            ) : (
                              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">● Unused</span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-center">
                            {used ? (
                              <span className="text-xs text-gray-300">—</span>
                            ) : (
                              <div className="flex items-center justify-center gap-2">
                                {applyBtn(c)}
                                {may('coupons.toggle') && (c.is_activated ? (
                                  <button onClick={() => toggleActivate(c)}
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-3 py-1.5 rounded-lg transition-colors">
                                    <PowerOff size={13} /> Deactivate
                                  </button>
                                ) : (
                                  <button onClick={() => toggleActivate(c)}
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-3 py-1.5 rounded-lg transition-colors">
                                    <Power size={13} /> Activate
                                  </button>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                )}
              </div>
            )}
          </div>
      )}
    </div>
  )
}
