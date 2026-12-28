import { useEffect, useState, useRef } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import Button from '../../components/ui/Button'
import Badge from '../../components/ui/Badge'
import Modal from '../../components/ui/Modal'
import Input from '../../components/ui/Input'
import DateInput from '../../components/ui/DateInput'
import { Wallet, Plus, Upload, RefreshCw, AlertCircle, CheckCircle2, Pencil, TrendingDown, Ticket } from 'lucide-react'
import DateRange from '../../components/ui/DateRange'
import ExportButtons from '../../components/ExportButtons'
import { formatDate } from '../../utils/formatDate'
import { inDateRange, dateRangeText } from '../../utils/dateRange'

export default function BalanceView() {
  const { user } = useAuth()
  const [center, setCenter] = useState(null)
  const [centerErr, setCenterErr] = useState('')
  const [requests, setRequests] = useState([])
  const [statusFilter, setStatusFilter] = useState('all')
  const [range, setRange] = useState({ from: '', to: '' })   // history, by Requested On
  // Super center only: list of its sub-centers + their recharge history, for
  // the "My Centers" oversight section (separate from its own wallet above).
  // This centre's own coupons. A coupon never passes through virtual_balance —
  // it discounts a student's fee directly — so the wallet figures cannot see it
  // without this.
  const [coupons, setCoupons] = useState([])
  const [subCenters, setSubCenters] = useState([])
  const [childRequests, setChildRequests] = useState([])
  // Commission earned by this super centre: what is owed, and what has already
  // been paid into its wallet.
  const [commissions, setCommissions] = useState([])
  const [centerFilter, setCenterFilter] = useState('all')
  // Super center view splits into two tabs: its own Recharge History and its
  // centers' balances. Regular centers only ever see the recharge history.
  const [tab, setTab] = useState('recharge')
  const [loading, setLoading] = useState(true)
  const [modal, setModal] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [existingScreenshotUrl, setExistingScreenshotUrl] = useState(null)
  const [form, setForm] = useState({ amount: '', utr_number: '', payment_date: '', notes: '' })
  const [screenshot, setScreenshot] = useState(null)
  const [screenshotPreview, setScreenshotPreview] = useState(null)
  const [saving, setSaving] = useState(false)
  const [submitErr, setSubmitErr] = useState('')
  const [success, setSuccess] = useState(false)
  const fileRef = useRef()

  useEffect(() => {
    if (!user) return
    supabase.from('centers')
      .select('id, center_name, center_code, virtual_balance, center_type, amount_paid, payment_date, payment_paid_at, utr_number, payment_screenshot_url, payment_status, created_at')
      .eq('email', user.email).maybeSingle()
      .then(async ({ data, error }) => {
        if (error) { setCenterErr(`Center lookup failed: ${error.message}`); setLoading(false); return }
        if (!data) { setCenterErr('No center found linked to your account. Contact admin.'); setLoading(false); return }
        setCenter(data)
        supabase.from('coupons')
          .select('face_value, coupon_type, is_used, used_at, is_disabled, is_rejected')
          .eq('center_id', data.id)
          .then(({ data: cpns }) => setCoupons(cpns || []))
        if (data.center_type === 'super_center') {
          // Super center also has its own wallet + recharge history (fetched
          // below via fetchRequests), plus visibility into its centers' recharges.
          const { data: subs } = await supabase.from('centers')
            .select('id, center_name, center_code, virtual_balance').eq('super_center_id', data.id).order('center_name')
          setSubCenters(subs || [])
          // Commission this super centre has been PAID. Driven by the rates it
          // is paid at, NOT by which centres sit under it — it may earn on a
          // centre that belongs to someone else.
          //
          // Only what has actually been released: a commission the university
          // has recorded but not yet paid is its own business, and showing it
          // here would promise money that is not in the wallet. Filtered in the
          // query, so the unreleased rows never reach the browser at all.
          const { data: comm, error: cErr } = await supabase
            .from('recharge_commissions')
            .select('id, recharge_id, amount, percent, sent_at')
            .eq('super_center_id', data.id)
            .not('sent_at', 'is', null)
            .order('sent_at', { ascending: false })
          if (cErr) setCenterErr(`Could not read your commission: ${cErr.message}`)
          // The recharge each amount came from, so the row can name the centre
          // and the sum it was worked out on. Fetched separately rather than
          // embedded: a wrong embed hint fails the whole query silently.
          const rIds = [...new Set((comm || []).map(c => c.recharge_id).filter(Boolean))]
          let rMap = {}
          if (rIds.length) {
            const { data: rr } = await supabase.from('recharge_requests')
              .select('id, center_id, amount, created_at').in('id', rIds)
            const cIds = [...new Set((rr || []).map(x => x.center_id).filter(Boolean))]
            let nameMap = {}
            if (cIds.length) {
              const { data: cs } = await supabase.from('centers')
                .select('id, center_name, center_code').in('id', cIds)
              nameMap = Object.fromEntries((cs || []).map(c => [c.id, c]))
            }
            rMap = Object.fromEntries((rr || []).map(x => [x.id, { ...x, center: nameMap[x.center_id] || null }]))
          }
          setCommissions((comm || []).map(c => ({ ...c, recharge: rMap[c.recharge_id] || null })))

          const ids = (subs || []).map(s => s.id)
          if (ids.length) {
            const { data: reqs, error: reqErr } = await supabase.from('recharge_requests')
              .select('*, centers(center_name, center_code)').in('center_id', ids).order('created_at', { ascending: false })
            // RLS refuses by returning zero rows and NO error, so this only
            // catches a real failure — but a swallowed one left the page
            // looking merely empty, which is how the missing super-centre
            // read policy went unnoticed.
            if (reqErr) setCenterErr(`Could not read your centers' recharges: ${reqErr.message}`)
            setChildRequests(reqs || [])
          } else {
            setChildRequests([])
          }
        }
        fetchRequests(data.id)
      })
  }, [user])

  async function fetchRequests(centerId) {
    setLoading(true)
    const { data } = await supabase.from('recharge_requests').select('*').eq('center_id', centerId).order('created_at', { ascending: false })
    setRequests(data || [])
    setLoading(false)
  }

  const isSuperCenter = center?.center_type === 'super_center'

  function openModal() {
    setEditingId(null)
    setExistingScreenshotUrl(null)
    setForm({ amount: '', utr_number: '', payment_date: '', notes: '' })
    setScreenshot(null)
    setScreenshotPreview(null)
    setSubmitErr('')
    setModal(true)
  }

  // Edit a recharge that the Account Dept put On Hold, so the center can
  // correct the details (UTR / receipt etc.) and resubmit for verification.
  function openEditModal(r) {
    setEditingId(r.id)
    setExistingScreenshotUrl(r.utr_screenshot_url || null)
    setForm({
      amount: r.amount != null ? String(r.amount) : '',
      utr_number: r.utr_number || '',
      payment_date: r.payment_date || '',
      notes: r.notes || '',
    })
    setScreenshot(null)
    setScreenshotPreview(r.utr_screenshot_url || null)
    setSubmitErr('')
    setModal(true)
  }

  function handleFileChange(e) {
    const file = e.target.files[0]
    if (!file) return
    setScreenshot(file)
    setScreenshotPreview(URL.createObjectURL(file))
  }

  async function handleSubmit() {
    if (!form.amount || !form.utr_number || !form.payment_date) {
      setSubmitErr('Amount, UTR number, and Payment Date are required.')
      return
    }
    if (Number(form.amount) < 5000) {
      setSubmitErr('Minimum deposit amount is ₹5,000.')
      return
    }
    // When editing a held request the existing receipt can be kept; only a
    // brand-new request strictly requires a freshly uploaded screenshot.
    if (!screenshot && !(editingId && existingScreenshotUrl)) {
      setSubmitErr('Payment screenshot is required. Please upload the payment receipt.')
      return
    }
    if (!center) { setSubmitErr('Center not loaded. Refresh the page and try again.'); return }

    setSaving(true)
    setSubmitErr('')

    try {
      let screenshotUrl = editingId ? existingScreenshotUrl : null

      if (screenshot) {
        const fileName = `recharge/${center.id}/${Date.now()}_${screenshot.name}`
        const { data: uploadData, error: upErr } = await supabase.storage.from('documents').upload(fileName, screenshot)
        if (upErr) { setSubmitErr(`Screenshot upload failed: ${upErr.message}`); setSaving(false); return }
        if (uploadData) {
          const { data: urlData } = supabase.storage.from('documents').getPublicUrl(fileName)
          screenshotUrl = urlData.publicUrl
        }
      }

      if (editingId) {
        // Resubmit a held request: update its details and send it back to
        // pending so the Account Dept reviews it again. Clear the old remark.
        const { error: updErr } = await supabase.from('recharge_requests')
          .update({
            amount: Number(form.amount),
            utr_number: form.utr_number,
            payment_date: form.payment_date || null,
            utr_screenshot_url: screenshotUrl,
            notes: form.notes,
            status: 'pending',
            verified_at: null,
            admin_remarks: null,
          })
          .eq('id', editingId)
          .eq('status', 'hold')
        if (updErr) { setSubmitErr(`Failed to resubmit: ${updErr.message}`); setSaving(false); return }
      } else {
        const { error: insErr } = await supabase.from('recharge_requests').insert({
          center_id: center.id,
          amount: Number(form.amount),
          utr_number: form.utr_number,
          payment_date: form.payment_date || null,
          utr_screenshot_url: screenshotUrl,
          notes: form.notes,
          status: 'pending',
        })
        if (insErr) { setSubmitErr(`Failed to submit: ${insErr.message}`); setSaving(false); return }
      }

      setSaving(false)
      setModal(false)
      setEditingId(null)
      setExistingScreenshotUrl(null)
      setSuccess(true)
      setTimeout(() => setSuccess(false), 4000)
      fetchRequests(center.id)
    } catch (err) {
      setSubmitErr(`Unexpected error: ${err.message}`)
      setSaving(false)
    }
  }

  // Own numbers first...
  const ownTotalPending = requests.filter(r => r.status === 'pending').reduce((s, r) => s + Number(r.amount || 0), 0)
  const ownTotalRecharged = requests.filter(r => r.status === 'verified').reduce((s, r) => s + Number(r.amount || 0), 0)

  // ...then, for a super center, add its sub-centers' numbers on top, same as
  // admin's Wallet Summary aggregates "Total Wallet Balance" across centers.
  const childTotalPending = childRequests.filter(r => r.status === 'pending').reduce((s, r) => s + Number(r.amount || 0), 0)
  const childTotalVerified = childRequests.filter(r => r.status === 'verified').reduce((s, r) => s + Number(r.amount || 0), 0)
  const childBalanceSum = subCenters.reduce((s, c) => s + Number(c.virtual_balance || 0), 0)

  const totalPending = isSuperCenter ? ownTotalPending + childTotalPending : ownTotalPending

  // Coupons. A wallet coupon is spending power the centre holds OUTSIDE
  // virtual_balance: redeeming one discounts a student's fee, so the wallet
  // never moves and none of the figures below could see it.
  //
  // Unspent coupons are shown on their own card and deliberately left out of
  // the balances — the money has not been spent yet. A SPENT coupon is added
  // to what the centre has recharged, and since used = recharged − available,
  // and available did not change, the same amount lands in Used Balance too.
  //
  // Only ADMISSION coupons count here. Course Coupons and approval codes are
  // left out of every figure on this page.
  const couponSum = (pred) => coupons
    .filter(c => (c.coupon_type || 'discount').toLowerCase() === 'discount')
    .filter(pred)
    .reduce((s, c) => s + Number(c.face_value || 0), 0)
  const couponUsed = couponSum(c => !!(c.is_used || c.used_at))
  const couponAvailable = couponSum(c => !(c.is_used || c.used_at) && !c.is_disabled && !c.is_rejected)

  // Total recharged (all verified) vs currently available vs used (spent).
  const totalRecharged = (isSuperCenter ? ownTotalRecharged + childTotalVerified : ownTotalRecharged) + couponUsed
  const availableBalance = isSuperCenter
    ? Number(center?.virtual_balance || 0) + childBalanceSum
    : Number(center?.virtual_balance || 0)
  const usedBalance = Math.max(0, totalRecharged - availableBalance)
  const totalRequestsCount = isSuperCenter ? requests.length + childRequests.length : requests.length

  // Status sub-filter for the recharge history table.
  const STATUS_MATCH = {
    all:      () => true,
    pending:  r => r.status === 'pending',
    hold:     r => r.status === 'hold',
    verified: r => r.status === 'verified',
    rejected: r => r.status === 'rejected',
  }
  // The fee the centre paid to be set up. When it was taken as an admission
  // coupon it never reached virtual_balance, so it is kept out of every figure
  // above and appears only as a line in the history, which otherwise read "No
  // recharge requests yet" for a centre that had in fact paid ₹15,000. Built
  // from the centre's own row.
  //
  // When it was put into the wallet there IS a recharge for it, and this line
  // would show the same money a second time — so it is left out.
  const signupAmount = Number(center?.amount_paid || 0)
  const signupInWallet = requests
    .filter(r => r.status === 'verified' && (/^center registration deposit$/i.test(String(r.notes || '').trim())
      || (!!center?.utr_number && r.utr_number === center.utr_number)))
    .reduce((s, r) => s + Number(r.amount || 0), 0)
  const signupPayment = signupAmount > signupInWallet ? {
    id: '__signup__',
    amount: Number(center.amount_paid),
    utr_number: center.utr_number,
    payment_date: center.payment_date,
    utr_screenshot_url: center.payment_screenshot_url,
    notes: 'For new center create',
    created_at: center.payment_paid_at || center.created_at,
    verified_at: center.payment_paid_at,
    status: center.payment_status === 'paid' ? 'verified' : (center.payment_status || 'pending'),
    admin_remarks: signupInWallet > 0
      ? `Paid at registration — ₹${signupInWallet.toLocaleString('en-IN')} of it was added to the wallet.`
      : 'Paid at registration — issued as an admission coupon, not added to the wallet.',
    __signup: true,
  } : null

  // Counted in the tabs like any other line, so the numbers match what the
  // table shows.
  const withSignup = (signupPayment ? [...requests, signupPayment] : requests)
    .filter(r => inDateRange(r.created_at, range))
  const statusCounts = {
    pending:  withSignup.filter(STATUS_MATCH.pending).length,
    hold:     withSignup.filter(STATUS_MATCH.hold).length,
    verified: withSignup.filter(STATUS_MATCH.verified).length,
    rejected: withSignup.filter(STATUS_MATCH.rejected).length,
  }
  // Newest first, same as the recharge list arrives in.
  const filteredRequests = withSignup
    .filter(STATUS_MATCH[statusFilter] || (() => true))
    .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))

  // Sub-centers' recharge history, for the super center's oversight section.
  const filteredChildRequests = childRequests.filter(r => centerFilter === 'all' || r.center_id === centerFilter)

  // Per sub-center verified recharge total, for the "My Centers' Balances"
  // breakdown table below (same columns as admin's Center Balances tab).
  const verifiedByChildCenter = {}
  childRequests.filter(r => r.status === 'verified').forEach(r => {
    verifiedByChildCenter[r.center_id] = (verifiedByChildCenter[r.center_id] || 0) + Number(r.amount || 0)
  })
  const filteredSubCenters = subCenters.filter(sc => centerFilter === 'all' || sc.id === centerFilter)

  return (
    <div className="p-6">
      <PageHeader
        title="Virtual Balance"
        subtitle="Recharge your account to register students"
        action={{ label: <><Plus size={15} /> Request Recharge</>, onClick: openModal }}
      />

      {centerErr && (
        <div className="flex items-start gap-3 bg-red-50 border border-red-200 rounded-xl p-4 mb-4 text-sm text-red-700">
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>{centerErr}</span>
        </div>
      )}

      {success && (
        <div className="flex items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl p-4 mb-4 text-sm text-emerald-700">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>Recharge request submitted successfully! Account department will verify shortly.</span>
        </div>
      )}

      {/* Balance Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-6">
        <div className="bg-gradient-to-br from-[#933d18] to-[#7d3314] rounded-2xl p-4 text-white">
          <div className="flex items-center gap-2 mb-2">
            <Wallet size={16} className="opacity-80" />
            <p className="text-xs font-semibold opacity-80">Available Balance</p>
          </div>
          <p className="text-2xl font-bold">₹{availableBalance.toLocaleString()}</p>
          <p className="text-[11px] opacity-60 mt-1 truncate">
            {center?.center_name}{isSuperCenter ? ' + your centers' : ''}
          </p>
        </div>

        <div className="bg-orange-50 border border-orange-100 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <TrendingDown size={16} className="text-orange-600" />
            <p className="text-xs font-semibold text-orange-700">Used Balance</p>
          </div>
          <p className="text-2xl font-bold text-orange-800">₹{usedBalance.toLocaleString()}</p>
          <p className="text-[11px] text-orange-500 mt-1">Spent so far</p>
        </div>

        {/* Spending power the centre holds outside the wallet. Kept OUT of the
            three figures above until a coupon is actually redeemed — an unused
            coupon is not money spent. */}
        <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Ticket size={16} className="text-emerald-600" />
            <p className="text-xs font-semibold text-emerald-700">Available Admission Coupon</p>
          </div>
          <p className="text-2xl font-bold text-emerald-800">₹{couponAvailable.toLocaleString()}</p>
          <p className="text-[11px] text-emerald-500 mt-1">
            {couponUsed > 0 ? `₹${couponUsed.toLocaleString()} used so far` : 'Not yet used'}
          </p>
        </div>

        <div className="bg-blue-50 border border-blue-100 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Wallet size={16} className="text-blue-500" />
            <p className="text-xs font-semibold text-blue-700">Total Balance</p>
          </div>
          <p className="text-2xl font-bold text-blue-800">₹{totalRecharged.toLocaleString()}</p>
          <p className="text-[11px] text-blue-500 mt-1">
            {couponUsed > 0 ? 'Recharged + admission coupons used' : 'Total recharged'}
          </p>
        </div>

        <div className="bg-amber-50 border border-amber-100 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <RefreshCw size={16} className="text-amber-600" />
            <p className="text-xs font-semibold text-amber-700">Pending Recharges</p>
          </div>
          <p className="text-2xl font-bold text-amber-800">₹{Number(totalPending).toLocaleString()}</p>
          <p className="text-[11px] text-amber-500 mt-1">Awaiting verification</p>
        </div>

        <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <RefreshCw size={16} className="text-gray-400" />
            <p className="text-xs font-semibold text-gray-600">Total Requests</p>
          </div>
          <p className="text-2xl font-bold text-gray-800">{totalRequestsCount}</p>
          <p className="text-[11px] text-gray-400 mt-1">All time requests</p>
        </div>
      </div>

      {/* Super center: switch between its own recharge history and its centers. */}
      {isSuperCenter && (
        <div className="flex flex-wrap gap-1 mb-5 bg-gray-100 p-1 rounded-xl w-fit">
          {/* One tab per table. The counts are the point: a super centre files
              few recharges of its own, so an empty "My Recharge History" is
              normal and used to read as "nothing is here" — while its centres'
              recharges sat unnoticed behind another tab. */}
          {[
            { key: 'recharge', label: 'My Recharge History', n: requests.length },
            { key: 'balances', label: "My Centers' Balances", n: subCenters.length },
            { key: 'childRecharge', label: "My Centers' Recharge History", n: childRequests.length },
            { key: 'commission', label: 'Commission Wallet', n: commissions.length },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
                tab === t.key ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'
              }`}
            >
              {t.label}
              <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                tab === t.key ? 'bg-[#933d18] text-white' : 'bg-gray-200 text-gray-500'}`}>
                {t.n}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Requests Table */}
      {(!isSuperCenter || tab === 'recharge') && (<>
      <h2 className="text-sm font-bold text-gray-700 mb-3">Recharge History</h2>

      <div className="flex flex-wrap items-end gap-3 mb-4">
      <div className="flex flex-wrap gap-1 bg-gray-100 p-1 rounded-xl w-fit">
        {[
          { key: 'all',      label: 'All',      color: 'bg-gray-500' },
          { key: 'pending',  label: 'Pending',  color: 'bg-amber-500' },
          { key: 'hold',     label: 'Hold',     color: 'bg-indigo-500' },
          { key: 'verified', label: 'Verified', color: 'bg-emerald-500' },
          { key: 'rejected', label: 'Rejected', color: 'bg-red-500' },
        ].map(s => (
          <button
            key={s.key}
            onClick={() => setStatusFilter(s.key)}
            className={`relative px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
              statusFilter === s.key ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {s.label}
            {s.key !== 'all' && statusCounts[s.key] > 0 && (
              <span className={`ml-2 text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full ${s.color}`}>{statusCounts[s.key]}</span>
            )}
          </button>
        ))}
      </div>
      <DateRange label="Requested From" value={range} onChange={setRange} />
      <ExportButtons className="ml-auto" title="Recharge History" filename={`recharge-history-${statusFilter}`} rows={filteredRequests}
        meta={[
          `${center?.center_name || ''}${center?.center_code ? ` (${center.center_code})` : ''}`,
          ...(statusFilter !== 'all' ? [`Status: ${statusFilter}`] : []),
          ...dateRangeText('Requested', range),
          `Total: ₹${filteredRequests.reduce((t, r) => t + Number(r.amount || 0), 0).toLocaleString('en-IN')}`,
        ]}
        columns={[
          { header: 'Amount', value: r => Number(r.amount || 0), pdfValue: r => `₹${Number(r.amount || 0).toLocaleString('en-IN')}` },
          { header: 'Type', value: r => (r.__signup ? 'Center registration' : 'Recharge') },
          { header: 'UTR Number', value: r => r.utr_number || '' },
          { header: 'Payment Date', value: r => (r.payment_date ? formatDate(r.payment_date) : '') },
          { header: 'Notes', value: r => r.notes || '' },
          { header: 'Requested On', value: r => (r.created_at ? formatDate(r.created_at) : '') },
          { header: 'Verified On', value: r => (r.verified_at ? formatDate(r.verified_at) : '') },
          { header: 'Status', value: r => r.status || 'Pending' },
          { header: 'Admin Remarks', value: r => r.admin_remarks || '' },
        ]} />
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
      ) : (
        <Table>
          <Thead>
            <tr>
              <Th>#</Th>
              <Th>Amount</Th>
              <Th>UTR Number</Th>
              <Th>Payment Date</Th>
              <Th>Screenshot</Th>
              <Th>Notes</Th>
              <Th>Requested On</Th>
              <Th>Verified On</Th>
              <Th>Status</Th>
              <Th>Admin Remarks</Th>
              <Th>Action</Th>
            </tr>
          </Thead>
          <Tbody>
            {filteredRequests.length === 0 ? (
              <Tr><Td colSpan={11} className="text-center text-gray-400 py-12">No {statusFilter === 'all' ? '' : statusFilter + ' '}recharge requests{range.from || range.to ? ' in these dates' : statusFilter === 'all' ? ' yet' : ''}</Td></Tr>
            ) : filteredRequests.map((r, i) => (
              <Tr key={r.id}>
                <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                <Td>
                  <span className="font-bold text-gray-900">₹{Number(r.amount).toLocaleString()}</span>
                  {/* Said on the row itself, because this amount is the one
                      thing in the table that is NOT in the balance above. */}
                  {r.__signup && (
                    <span className="block text-[10px] font-semibold text-[#933d18] mt-0.5">Center registration</span>
                  )}
                </Td>
                <Td className="font-mono text-sm text-gray-700">{r.utr_number || '—'}</Td>
                <Td className="text-gray-500 text-xs">{formatDate(r.payment_date)}</Td>
                <Td>
                  {r.utr_screenshot_url ? (
                    <a href={r.utr_screenshot_url} target="_blank" rel="noreferrer" className="text-[#933d18] text-xs font-semibold underline">View</a>
                  ) : '—'}
                </Td>
                <Td className="text-gray-500 text-xs">{r.notes || '—'}</Td>
                <Td className="text-gray-400 text-xs">{formatDate(r.created_at)}</Td>
                <Td className="text-gray-400 text-xs">{formatDate(r.verified_at)}</Td>
                <Td><Badge status={r.status?.toLowerCase()}>{r.status || 'Pending'}</Badge></Td>
                <Td className="text-gray-500 text-xs max-w-[200px]">{r.admin_remarks || '—'}</Td>
                <Td>
                  {r.__signup ? (
                    <span className="text-gray-300 text-xs">—</span>
                  ) : r.status === 'hold' ? (
                    <button
                      onClick={() => openEditModal(r)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-[#933d18] bg-[#933d18]/8 border border-[#933d18]/20 px-3 py-1.5 rounded-lg hover:bg-[#933d18]/15 transition-colors"
                    >
                      <Pencil size={12} /> Edit & Resubmit
                    </button>
                  ) : (
                    <span className="text-gray-300 text-xs">—</span>
                  )}
                </Td>
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}
      </>)}

      {/* Super center only: per-center wallet breakdown. */}
      {isSuperCenter && tab === 'balances' && (
        <div>
          <h2 className="text-sm font-bold text-gray-700 mb-3">My Centers' Balances</h2>

          {loading ? (
            <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
          ) : (
            <Table>
              <Thead>
                <tr>
                  <Th>#</Th>
                  <Th>Center Name</Th>
                  <Th>Code</Th>
                  <Th>Total Recharge</Th>
                  <Th>Used Recharge</Th>
                  <Th>Wallet Balance</Th>
                </tr>
              </Thead>
              <Tbody>
                {filteredSubCenters.length === 0 ? (
                  <Tr><Td colSpan={6} className="text-center text-gray-400 py-12">No centers found</Td></Tr>
                ) : filteredSubCenters.map((sc, i) => {
                  const scTotalRecharge = verifiedByChildCenter[sc.id] || 0
                  const scBalance = Number(sc.virtual_balance || 0)
                  const scUsed = Math.max(0, scTotalRecharge - scBalance)
                  return (
                    <Tr key={sc.id}>
                      <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                      <Td><p className="font-semibold text-gray-900">{sc.center_name}</p></Td>
                      <Td className="font-mono text-xs text-gray-500">{sc.center_code || '—'}</Td>
                      <Td><span className="text-sm font-bold text-gray-700">₹{scTotalRecharge.toLocaleString('en-IN')}</span></Td>
                      <Td><span className="text-sm font-bold text-amber-700">₹{scUsed.toLocaleString('en-IN')}</span></Td>
                      <Td>
                        <span className={`text-sm font-black ${scBalance > 0 ? 'text-emerald-700' : 'text-gray-400'}`}>
                          ₹{scBalance.toLocaleString('en-IN')}
                        </span>
                      </Td>
                    </Tr>
                  )
                })}
              </Tbody>
            </Table>
          )}
        </div>
      )}

      {/* Super center only: the recharge activity of its own centers. */}
      {isSuperCenter && tab === 'childRecharge' && (
        <div>
          <h2 className="text-sm font-bold text-gray-700 mb-3">My Centers' Recharge History</h2>

          <div className="mb-3">
            <label className="block text-[11px] font-semibold text-gray-500 uppercase tracking-wide mb-1">Center</label>
            <select value={centerFilter} onChange={e => setCenterFilter(e.target.value)}
              className="rounded-xl border border-gray-200 px-3 py-2 text-sm text-gray-700 focus:outline-none focus:ring-2 focus:ring-[#933d18]/20">
              <option value="all">All Centers</option>
              {subCenters.map(sc => (
                <option key={sc.id} value={sc.id}>{sc.center_name}{sc.center_code ? ` (${sc.center_code})` : ''}</option>
              ))}
            </select>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
          ) : (
            /* Oversight, not verification: a super centre needs to see WHAT
               its centres put in and where it stands. The payment's own
               evidence — UTR, receipt, payment and verification dates — is
               between the centre and the Account Dept, and is left off. */
            <Table>
              <Thead>
                <tr>
                  <Th>#</Th>
                  <Th>Center</Th>
                  <Th>Amount</Th>
                  <Th>Notes</Th>
                  <Th>Requested On</Th>
                  <Th>Status</Th>
                </tr>
              </Thead>
              <Tbody>
                {filteredChildRequests.length === 0 ? (
                  <Tr><Td colSpan={6} className="text-center text-gray-400 py-12">No recharge requests from your centers yet</Td></Tr>
                ) : filteredChildRequests.map((r, i) => (
                  <Tr key={r.id}>
                    <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                    <Td>
                      <p className="font-semibold text-gray-900 text-sm">{r.centers?.center_name || '—'}</p>
                      {r.centers?.center_code && <span className="text-[10px] text-gray-400 font-mono">{r.centers.center_code}</span>}
                    </Td>
                    <Td><span className="font-bold text-gray-900">₹{Number(r.amount).toLocaleString()}</span></Td>
                    <Td className="text-gray-500 text-xs">{r.notes || '—'}</Td>
                    <Td className="text-gray-400 text-xs">{formatDate(r.created_at)}</Td>
                    <Td><Badge status={r.status?.toLowerCase()}>{r.status || 'Pending'}</Badge></Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </div>
      )}

      {/* Super center only: what it has earned in commission, and whether the
          university has paid it into the wallet yet. Read-only — generating and
          paying are the admin's, so there is nothing to click here. */}
      {isSuperCenter && tab === 'commission' && (() => {
        const total = commissions.reduce((s, c) => s + Number(c.amount || 0), 0)
        return (
        <div>
          <h2 className="text-sm font-bold text-gray-700 mb-3">Commission Wallet</h2>

          {/* One figure, because there is only one thing to say: what has been
              paid. Anything still unreleased is not shown at all. */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5 max-w-2xl">
            <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-4">
              <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-700">Commission Received</p>
              <p className="text-2xl font-black text-emerald-800 mt-1">₹{total.toLocaleString('en-IN')}</p>
              <p className="text-[11px] text-emerald-600 mt-1">Already added to your balance</p>
            </div>
            <div className="bg-gray-50 border border-gray-100 rounded-2xl p-4">
              <p className="text-[11px] font-bold uppercase tracking-widest text-gray-500">Payments</p>
              <p className="text-2xl font-black text-gray-800 mt-1">{commissions.length}</p>
              <p className="text-[11px] text-gray-400 mt-1">Credited to this account</p>
            </div>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
          ) : (
            <Table>
              <Thead>
                <tr>
                  <Th>#</Th>
                  <Th>Center</Th>
                  <Th>Recharge</Th>
                  <Th>Rate</Th>
                  <Th>Commission</Th>
                  <Th>Received On</Th>
                </tr>
              </Thead>
              <Tbody>
                {commissions.length === 0 ? (
                  <Tr><Td colSpan={6} className="text-center text-gray-400 py-12">
                    <p className="text-gray-500 font-semibold">No commission received yet.</p>
                    <p className="text-xs mt-1">A payment appears here once the university releases it into your balance.</p>
                  </Td></Tr>
                ) : commissions.map((c, i) => (
                  <Tr key={c.id}>
                    <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                    <Td>
                      <p className="font-semibold text-gray-900 text-sm">{c.recharge?.center?.center_name || '—'}</p>
                      {c.recharge?.center?.center_code && (
                        <span className="text-[10px] text-gray-400 font-mono">{c.recharge.center.center_code}</span>
                      )}
                    </Td>
                    <Td className="text-gray-600 text-sm">
                      ₹{Number(c.recharge?.amount || 0).toLocaleString('en-IN')}
                      <span className="block text-[10px] text-gray-400">{formatDate(c.recharge?.created_at)}</span>
                    </Td>
                    <Td className="text-gray-500 text-xs">{Number(c.percent)}%</Td>
                    <Td><span className="font-bold text-emerald-700">₹{Number(c.amount).toLocaleString('en-IN')}</span></Td>
                    <Td className="text-gray-500 text-xs">{formatDate(c.sent_at)}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          )}
        </div>
        )
      })()}

      {/* Recharge Modal */}
      <Modal isOpen={modal} onClose={() => setModal(false)} title={editingId ? 'Edit & Resubmit Recharge' : 'Request Recharge'}>
        <div className="space-y-4">
          <div>
            <Input
              label="Amount (₹) *"
              type="number"
              min="5000"
              placeholder="E.g. 5000"
              value={form.amount}
              onChange={e => setForm(f => ({ ...f, amount: e.target.value }))}
            />
            <p className="text-xs text-gray-400 mt-1">Minimum deposit amount is ₹5,000</p>
          </div>
          <Input
            label="UTR / Transaction Number *"
            placeholder="E.g. UTR123456789"
            value={form.utr_number}
            onChange={e => setForm(f => ({ ...f, utr_number: e.target.value }))}
          />
          <DateInput
            label="Payment Date *"
            value={form.payment_date}
            onChange={e => setForm(f => ({ ...f, payment_date: e.target.value }))}
          />
          <div>
            <p className="text-xs font-semibold text-gray-600 mb-1">Payment Screenshot *</p>
            <div
              className="border-2 border-dashed border-gray-200 rounded-xl p-4 text-center cursor-pointer hover:border-[#933d18]/40 transition-colors"
              onClick={() => fileRef.current?.click()}
            >
              {screenshotPreview ? (
                <img src={screenshotPreview} alt="preview" className="max-h-32 mx-auto rounded-lg object-contain" />
              ) : (
                <div className="py-4">
                  <Upload size={24} className="mx-auto text-gray-300 mb-2" />
                  <p className="text-sm text-gray-400">Click to upload payment screenshot</p>
                  <p className="text-xs text-gray-300 mt-1">PNG, JPG up to 5MB</p>
                </div>
              )}
            </div>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleFileChange} />
          </div>
          <div>
            <label className="text-xs font-semibold text-gray-600 mb-1 block">Notes (optional)</label>
            <textarea
              className="w-full border border-gray-200 rounded-xl p-3 text-sm focus:outline-none focus:border-[#933d18] resize-none"
              rows={2}
              placeholder="Any additional info..."
              value={form.notes}
              onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
            />
          </div>
          <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 text-xs text-amber-700">
            After submitting, the Account Department will verify your payment and credit the balance to your account.
          </div>
          {submitErr && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl p-3 text-xs text-red-700">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <span>{submitErr}</span>
            </div>
          )}
          <div className="flex gap-3 pt-1">
            <Button onClick={handleSubmit} disabled={saving}>{saving ? 'Submitting...' : editingId ? 'Resubmit Request' : 'Submit Request'}</Button>
            <Button variant="outline" onClick={() => setModal(false)}>Cancel</Button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
