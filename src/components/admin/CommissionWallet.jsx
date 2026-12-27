import { useState, useEffect, useCallback, useMemo } from 'react'
import { supabase } from '../../lib/supabase'
import RecordCommissionModal from './RecordCommissionModal'
import { useAuth } from '../../context/AuthContext'

const fmt = n => '₹' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 })

// A timestamp's LOCAL calendar day as 'YYYY-MM-DD' — the same day the row
// prints with toLocaleDateString, so the date filter and the Date column
// always agree.
const localDay = (iso) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  const p = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

// The "real" admission price a student paid: payment_amount (if set, includes letter
// fee) else base_fee.  Returns null if neither is set.
function realAdmissionPrice(app) {
  const hasPayment = app.payment_amount != null && Number(app.payment_amount) > 0
  const hasBase = app.base_fee != null && Number(app.base_fee) > 0
  if (hasPayment) return Number(app.payment_amount)
  if (hasBase) return Number(app.base_fee)
  return null
}

// Is this recharge the center's registration fee? Approving a center into its
// Wallet records the fee as a recharge too, so the same money would earn twice.
// The database decides it the same way (fix_registration_commission_once.sql).
function isRegistrationDeposit(r, center) {
  if (!(Number(center?.amount_paid) > 0)) return false
  if (String(r.notes || '').trim().toLowerCase() === 'center registration deposit') return true
  const utr = String(r.utr_number || '').trim().toUpperCase()
  return Number(r.amount) === Number(center.amount_paid) && utr.length >= 6 && utr !== 'NOT FOUND'
    && utr === String(center.utr_number || '').trim().toUpperCase()
}

// `superCenterId` and `centerId` come from the page's own filters, which sit
// above every tab. This used to carry a second super-centre dropdown of its
// own, so the screen asked the same question twice and the two could disagree
// — and the Center filter reached nothing here at all, so picking a centre
// left rows from a different one on screen.
export default function CommissionWallet({ superCenterId = '', centerId = '' }) {
  const { may } = useAuth()
  const [centers, setCenters] = useState([])
  const [ledger, setLedger] = useState([])
  const [recharges, setRecharges] = useState([])
  const [rates, setRates] = useState([])          // center_commissions
  const [paidRows, setPaidRows] = useState([])    // recharge_commissions + coupon
  const [rechargeErr, setRechargeErr] = useState('')
  const [genBusy, setGenBusy] = useState(null)                // recharge id while minting
  const [sentBusy, setSentBusy] = useState(null)              // recharge id while marking sent
  const [loading, setLoading] = useState(true)
  // null = not chosen yet, so the default can follow the data. Landing on an
  // empty Ledger History while 11 recharges waited behind another tab read as
  // "nothing is here".
  const [tab, setTab] = useState(null)                        // 'history' | 'recharges' | 'record'
  const [recordModal, setRecordModal] = useState(null)         // { superCenter } or null
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')

  const fetchAll = useCallback(async () => {
    setLoading(true)
    // Every centre, not just the super ones: a ledger row names the CENTRE the
    // commission came from, and looking that up in a super-centre-only list
    // found nothing and printed a slice of its uuid instead.
    const { data: ctr } = await supabase
      .from('centers')
      // amount_paid is the fee the centre paid to be created — the first money
      // it ever hands over, and commission is earned on it like any recharge.
      .select('id, center_name, center_code, center_type, commission_balance, base_fee, amount_paid, utr_number, payment_date, created_at')
      .order('center_name')

    const { data: led } = await supabase
      .from('commission_ledger')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500)

    // Every recharge, in one read — filtered per super centre below. Fetching
    // per selection would need a second effect, and the volume here is small.
    const { data: rr, error: rrErr } = await supabase
      .from('recharge_requests')
      .select('id, center_id, amount, notes, utr_number, created_at, status')
      .order('created_at', { ascending: false })
      .limit(1000)

    // Who earns on which centre, and what has already been paid out. Both are
    // separate reads rather than PostgREST embeds: a wrong embed hint fails the
    // WHOLE query, and the tab would then read as "no recharges" — not as an
    // error.
    const { data: rates, error: rateErr } = await supabase
      .from('center_commissions').select('center_id, super_center_id, percent')
    // source / center_id arrive with add_registration_commission.sql; retry
    // without them so the tab still works on a database that has not run it.
    let { data: paid } = await supabase
      .from('recharge_commissions').select('id, recharge_id, center_id, source, super_center_id, coupon_id, percent, amount, sent_at')
    if (!paid) {
      ;({ data: paid } = await supabase
        .from('recharge_commissions').select('id, recharge_id, super_center_id, coupon_id, percent, amount, sent_at'))
    }

    const couponIds = [...new Set((paid || []).map(p => p.coupon_id).filter(Boolean))]
    let couponMap = {}
    if (couponIds.length) {
      const { data: cps } = await supabase
        .from('coupons').select('id, coupon_code, face_value, is_used, is_disabled').in('id', couponIds)
      couponMap = Object.fromEntries((cps || []).map(c => [c.id, c]))
    }

    setCenters(ctr || [])
    setLedger(led || [])
    // A missing table (migration not run) fails these reads; say so rather than
    // showing an empty tab.
    setRechargeErr(rrErr?.message || rateErr?.message || '')
    setRecharges(rr || [])
    setRates(rates || [])
    setPaidRows((paid || []).map(p => ({ ...p, coupon: couponMap[p.coupon_id] || null })))
    setLoading(false)
  }, [])

  useEffect(() => { fetchAll() }, [fetchAll])

  // Derived, not held: the page filter is the single source of truth for which
  // super centre is in view.
  const selectedSC = useMemo(
    () => centers.find(c => c.id === superCenterId && c.center_type === 'super_center') || null,
    [centers, superCenterId]
  )

  const scLedger = useMemo(() => {
    if (!selectedSC) return []
    let rows = ledger.filter(r => r.super_center_id === selectedSC.id)
    if (centerId) rows = rows.filter(r => r.center_id === centerId)
    // A RANGE, not two exact-day matches. Both filters used startsWith, so
    // From meant "only this day", To meant "only that day", and setting both
    // to different dates could never match anything.
    //
    // Compared on the LOCAL day, which is the day the row displays. created_at
    // is UTC, so slicing its first ten characters puts an entry made after
    // 5:30pm IST on the previous date and drops it from its own day's range.
    if (startDate) rows = rows.filter(r => localDay(r.created_at) >= startDate)
    if (endDate)   rows = rows.filter(r => localDay(r.created_at) <= endDate)
    return rows
  }, [ledger, selectedSC, centerId, startDate, endDate])

  const totalCommission = useMemo(() => scLedger.reduce((s, r) => s + Number(r.amount || 0), 0), [scLedger])
  const currentBalance = Number(selectedSC?.commission_balance || 0)

  // The centres this super centre is paid on. Empty is one of the two reasons
  // the Center Recharges tab looks blank, so it is named rather than inferred.
  const myRates = useMemo(
    () => (selectedSC ? rates.filter(r => r.super_center_id === selectedSC.id) : []),
    [rates, selectedSC]
  )

  // The recharges this super centre EARNS on. Not "its own centres" — a centre
  // sits under one super centre but may pay two, so the list is driven by the
  // commission rates, and a centre under someone else still shows here if this
  // super centre is paid on it.
  const scRecharges = useMemo(() => {
    if (!selectedSC) return []
    const rateFor = new Map(
      rates.filter(r => r.super_center_id === selectedSC.id).map(r => [r.center_id, Number(r.percent)])
    )
    const centerById = new Map(centers.map(c => [c.id, c]))
    const build = (row) => ({
      ...row,
      center: centerById.get(row.center_id),
      pct: rateFor.get(row.center_id) || 0,
      commission: Math.round((Number(row.amount) || 0) * (rateFor.get(row.center_id) || 0) / 100),
      // Everyone this money owes, so the confirm can name them.
      owedTo: rates.filter(x => x.center_id === row.center_id),
    })

    const allRechargeRows = recharges
      .filter(r => rateFor.has(r.center_id))
      .map(r => ({
        ...build(r),
        kind: 'recharge',
        paid: paidRows.find(p => p.recharge_id === r.id && p.super_center_id === selectedSC.id) || null,
        isFee: isRegistrationDeposit(r, centerById.get(r.center_id)),
      }))

    // The fee a centre paid to be created earns the same rate. It is not a
    // recharge_requests row — it was taken as an admission coupon, never a
    // wallet top-up — so it is built from the centre itself and matched on
    // (centre, super centre) rather than on a recharge id.
    const registrationRows = centers
      .filter(c => rateFor.has(c.id) && Number(c.amount_paid || 0) > 0)
      .map(c => ({
        ...build({
          id: `reg-${c.id}`,
          center_id: c.id,
          amount: Number(c.amount_paid),
          notes: 'Center registration fee',
          created_at: c.payment_date || c.created_at,
          status: 'verified',
        }),
        kind: 'registration',
        paid: paidRows.find(p =>
          p.source === 'registration' && p.center_id === c.id && p.super_center_id === selectedSC.id)
          // or it was made on the recharge that put the same fee in the wallet
          || allRechargeRows.find(r => r.isFee && r.center_id === c.id && r.paid)?.paid || null,
      }))

    // The registration fee is one row, not two. Its recharge is listed only
    // where commission had already been made on both, so the second can be seen
    // and taken back.
    const rechargeRows = allRechargeRows
      .filter(r => !r.isFee || (r.paid && !registrationRows.some(g => g.paid?.id === r.paid.id)))
      .map(r => ({ ...r, duplicate: r.isFee }))

    return [...registrationRows, ...rechargeRows]
      .filter(r => !centerId || r.center_id === centerId)
      .sort((a, b) => new Date(b.created_at || 0) - new Date(a.created_at || 0))
  }, [recharges, centers, rates, paidRows, selectedSC, centerId])

  // Until a tab is picked, land on the one with something to act on. The
  // ledger only fills AFTER a commission is generated, so a fresh super centre
  // always opened on an empty table with the work hidden behind another tab.
  const activeTab = tab || (scLedger.length === 0 && scRecharges.length > 0 ? 'recharges' : 'history')

  // Paying it. The amount lands in the super centre's Available Balance — the
  // same wallet it spends to register students — inside one locked
  // transaction, so nothing else that touched the balance is lost. Undo takes
  // it back, refusing if the wallet has since been spent below it.
  //
  // There is no Active/Deactive here any more: that pair belonged to the
  // coupon, and commission is not paid by coupon now. Paying by coupon AND
  // crediting the wallet would hand the same money over twice.
  async function markSent(row) {
    const p = row.paid
    if (!p) return
    const undo = !!p.sent_at
    if (!confirm(undo
      ? `Deactivate ${fmt(p.amount)} for ${selectedSC.center_name}?\n\n`
        + `It comes back out of their wallet — they will not be able to spend it.`
      : `Activate ${fmt(p.amount)} for ${selectedSC.center_name}?\n\n`
        + `It goes into their Available Balance and they can spend it.`
    )) return
    setSentBusy(row.id)
    const { data, error } = await supabase.rpc('commission_set_sent', { p_id: p.id, p_sent: !undo })
    setSentBusy(null)
    if (error) {
      const missing = /commission_set_sent|PGRST202|42883|schema cache/i.test(error.message || '')
      alert(missing
        ? 'This needs a database update — nothing was changed.\n\nPlease run add_commission_payout.sql in Supabase.'
        : 'Nothing was changed:\n\n' + error.message)
      return
    }
    const g = Array.isArray(data) ? data[0] : data
    await fetchAll()
    alert(`${undo ? 'Deactivated' : 'Activated'} ${fmt(g?.amount)}.\n`
      + `${selectedSC.center_name}'s wallet: ${fmt(g?.wallet_before)} → ${fmt(g?.wallet_after)}.`)
  }

  async function generateCoupon(row) {
    // Pin the tab: generating fills the ledger, and the derived default above
    // would then hand the view to Ledger History mid-run — walking the user off
    // the table they are working through.
    setTab('recharges')
    // One click pays EVERY super centre that earns on this centre, not only the
    // one on screen — the commission is owed to all of them, and minting them
    // separately would be a way to forget one.
    const others = row.owedTo.filter(o => o.super_center_id !== selectedSC.id)
    const nameOf = id => centers.find(c => c.id === id)?.center_name || 'another super center'
    const isReg = row.kind === 'registration'
    const what = isReg ? 'registration fee' : 'recharge'
    if (!confirm(
      `Generate the commission on ${row.center?.center_name || 'this center'}'s ${what} of ${fmt(row.amount)}?\n\n` +
      `${selectedSC.center_name}: ${row.pct}% = ${fmt(row.commission)}\n` +
      others.map(o => `${nameOf(o.super_center_id)}: ${o.percent}% = ${fmt(Math.round((Number(row.amount) || 0) * Number(o.percent) / 100))}`).join('\n') +
      (others.length ? '\n\nAll of the above are recorded — the commission is owed to each.' : '') +
      `\n\nThis records what is OWED. Nothing reaches a wallet until you send it.`
    )) return
    setGenBusy(row.id)
    // A registration fee has no recharge row behind it, so it goes through its
    // own function, keyed on the centre.
    const { data, error } = isReg
      ? await supabase.rpc('generate_registration_commission', { p_center: row.center_id })
      : await supabase.rpc('generate_commission_payables', { p_recharge: row.id })
    setGenBusy(null)
    if (error) {
      const missing = /generate_commission_payables|generate_registration_commission|PGRST202|42883|schema cache/i.test(error.message || '')
      alert(missing
        ? `This needs a database update — nothing was created.\n\nPlease run ${isReg ? 'add_registration_commission.sql' : 'add_commission_payout.sql'} in Supabase.`
        : 'Nothing was created:\n\n' + error.message)
      await fetchAll()
      return
    }
    await fetchAll()
    const made = Array.isArray(data) ? data : data ? [data] : []
    alert(made.length
      ? made.map(g => `${g.super_center_name}: ${fmt(g.amount)} owed (${g.percent}%)`).join('\n')
        + '\n\nHit Activate to put it in their wallet — until then they cannot spend it.'
      : 'Nothing was generated.')
  }

  return (
    <div className="space-y-4">
      {loading ? (
        <p className="text-gray-400 text-sm py-8 text-center">Loading…</p>
      ) : !selectedSC ? (
        <p className="text-gray-400 text-sm">
          Pick one super center in the <strong className="text-gray-500">Super Center</strong> filter above
          to view its commission wallet.
        </p>
      ) : (
        <>
          {/* A missing table is a setup problem, not a tab problem — it used to
              be reported only inside Center Recharges, so anyone standing on
              Ledger History saw three zeroes and no reason for them. */}
          {rechargeErr && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-3 text-sm">
              Commission data could not be read: {rechargeErr}
              {/does not exist|relation|schema cache|column/i.test(rechargeErr) &&
                <> — run <strong>add_commission_recipients.sql</strong> in Supabase.</>}
            </div>
          )}

          {/* ---- Summary cards ---- */}
          <div className="grid grid-cols-3 gap-4 max-w-2xl">
            <div className="bg-white border rounded-lg p-4 shadow-sm">
              <p className="text-xs text-gray-500 uppercase tracking-wide">Total Commission</p>
              <p className="text-2xl font-black text-green-700">{fmt(totalCommission)}</p>
            </div>
            <div className="bg-white border rounded-lg p-4 shadow-sm">
              <p className="text-xs text-gray-500 uppercase tracking-wide">Balance (withdrawn)</p>
              <p className="text-2xl font-black text-gray-700">{fmt(currentBalance)}</p>
            </div>
            <div className="bg-white border rounded-lg p-4 shadow-sm">
              <p className="text-xs text-gray-500 uppercase tracking-wide">Outstanding</p>
              <p className="text-2xl font-black text-blue-700">{fmt(totalCommission - currentBalance)}</p>
            </div>
          </div>

          {/* ---- Tab switcher ---- */}
          <div className="flex gap-2 border-b">
            <button
              onClick={() => setTab('history')}
              className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${activeTab === 'history' ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >Ledger History</button>
            <button
              onClick={() => setTab('recharges')}
              className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${activeTab === 'recharges' ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >Center Recharges ({scRecharges.length})</button>
            {may('coupons.commission') && (
            <button
              onClick={() => setTab('record')}
              className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${activeTab === 'record' ? 'border-blue-600 text-blue-700' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >Record New Commission</button>
            )}
          </div>

          {/* ---- History tab ---- */}
          {activeTab === 'history' && (
            <div className="bg-white border rounded-lg shadow-sm overflow-hidden">
              {/* Filters */}
              <div className="flex items-end gap-3 p-3 bg-gray-50 border-b flex-wrap">
                <div>
                  <label className="block text-xs font-semibold text-gray-500">From</label>
                  <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
                    className="border rounded px-2 py-1 text-sm" />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500">To</label>
                  <input type="date" value={endDate} onChange={e => setEndDate(e.target.value)}
                    className="border rounded px-2 py-1 text-sm" />
                </div>
                {(startDate || endDate) && (
                  <button onClick={() => { setStartDate(''); setEndDate('') }}
                    className="text-xs text-blue-600 hover:underline mb-1">Clear filters</button>
                )}
                <div className="ml-auto text-sm text-gray-600">
                  {/* A backwards range matches nothing, which otherwise reads
                      as "there is no data" rather than "the dates are swapped". */}
                  {startDate && endDate && startDate > endDate ? (
                    <span className="text-amber-700 font-semibold">From is after To — swap the dates.</span>
                  ) : (
                    <>Showing <span className="font-bold">{scLedger.length}</span> entries</>
                  )}
                </div>
              </div>

              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left px-3 py-2">Date</th>
                    <th className="text-left px-3 py-2">Type</th>
                    <th className="text-left px-3 py-2">Center</th>
                    <th className="text-right px-3 py-2">Charged</th>
                    <th className="text-right px-3 py-2">Base Fee</th>
                    <th className="text-right px-3 py-2">Commission</th>
                    <th className="text-left px-3 py-2">Note</th>
                  </tr>
                </thead>
                <tbody>
                  {scLedger.length === 0 ? (
                    // The ledger is a record of what has been GENERATED, so it
                    // is empty until someone generates. Saying only "no
                    // transactions" left the next step off the screen.
                    <tr><td colSpan="7" className="text-center text-gray-400 py-8">
                      <p className="text-gray-500 font-semibold">Nothing generated yet.</p>
                      {scRecharges.length > 0 ? (
                        <p className="text-xs mt-1">
                          {scRecharges.length} recharge{scRecharges.length > 1 ? 's are' : ' is'} waiting —
                          open <button onClick={() => setTab('recharges')}
                            className="text-blue-600 font-semibold hover:underline">Center Recharges</button> and
                          generate the commission.
                        </p>
                      ) : (
                        <p className="text-xs mt-1">Commission appears here once it is generated from a recharge.</p>
                      )}
                    </td></tr>
                  ) : scLedger.map(r => {
                    const center = centers.find(c => c.id === r.center_id)
                    return (
                      <tr key={r.id} className="border-t hover:bg-gray-50">
                        <td className="px-3 py-2 whitespace-nowrap">{r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : '-'}</td>
                        <td className="px-3 py-2"><span className="inline-block px-2 py-0.5 rounded text-xs font-semibold bg-blue-100 text-blue-800">{r.kind}</span></td>
                        <td className="px-3 py-2">{center ? `${center.center_name} (${center.center_code})` : r.center_id?.slice(0, 8) || '-'}</td>
                        <td className="px-3 py-2 text-right">{fmt(r.charged_amount)}</td>
                        <td className="px-3 py-2 text-right">{fmt(r.base_fee)}</td>
                        <td className="px-3 py-2 text-right font-bold text-green-700">+{fmt(r.amount)}</td>
                        <td className="px-3 py-2 text-xs text-gray-500">{r.note || '-'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* ---- Center recharges tab ---- */}
          {/* The same list the super centre sees in its own Wallet Summary,
              with the commission columns added: what it works out to, the
              coupon it was paid out as, and whether that coupon is still
              unused. Generate is disabled once a coupon exists, but the
              database enforces one-per-recharge regardless. */}
          {activeTab === 'recharges' && rechargeErr && (
            <div className="bg-amber-50 border border-amber-200 text-amber-800 rounded-lg px-4 py-3 text-sm">
              Could not read the recharges: {rechargeErr}
              {/commission_coupon_id|column/i.test(rechargeErr) && <> — run <strong>add_commission_coupon.sql</strong> in Supabase.</>}
            </div>
          )}
          {activeTab === 'recharges' && !rechargeErr && (
            <div className="bg-white border rounded-lg shadow-sm overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="text-left px-3 py-2">#</th>
                    <th className="text-left px-3 py-2">Center</th>
                    <th className="text-right px-3 py-2">Amount</th>
                    <th className="text-left px-3 py-2">Notes</th>
                    <th className="text-left px-3 py-2">Requested On</th>
                    <th className="text-left px-3 py-2">Recharge</th>
                    <th className="text-right px-3 py-2">Commission</th>
                    <th className="text-center px-3 py-2">Generate</th>
                    <th className="text-left px-3 py-2">Coupon No</th>
                    <th className="text-left px-3 py-2">Payout</th>
                    <th className="text-center px-3 py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {scRecharges.length === 0 ? (
                    // "Nothing here" has two quite different causes and the old
                    // message covered both, so an unset rate looked like an
                    // empty ledger. The list is driven by RATES, not by which
                    // super centre a centre sits under.
                    <tr><td colSpan="11" className="text-center text-gray-400 py-8">
                      {centerId ? (() => {
                        // "Either no rate, or no recharge" made the user guess
                        // between two very different problems — one is a setting
                        // that was lost, the other is nothing to do. Both facts
                        // are already loaded, so say which it is.
                        const cName = centers.find(c => c.id === centerId)?.center_name || 'this center'
                        const rate = myRates.find(r => r.center_id === centerId)
                        const theirRecharges = recharges.filter(r => r.center_id === centerId)
                        return (
                          <>
                            <p className="text-gray-500 font-semibold">Nothing for {cName}.</p>
                            {!rate ? (
                              <p className="text-xs mt-1">
                                <strong>{selectedSC.center_name} has no commission rate on {cName}</strong>
                                {theirRecharges.length > 0 && <> — even though {cName} has {theirRecharges.length} recharge{theirRecharges.length > 1 ? 's' : ''}</>}.
                                {' '}Set it in <strong>Centers → Commission</strong> on {cName}
                                {' '}(the Commission % on the center's own edit form sets the same rate).
                              </p>
                            ) : (
                              <p className="text-xs mt-1">
                                The rate is set — <strong>{Number(rate.percent)}%</strong> — but {cName} has not made
                                a recharge yet, and commission is earned on recharges.
                              </p>
                            )}
                            <p className="text-xs mt-1 text-gray-400">
                              Clear the <strong>Center</strong> filter above to see them all.
                            </p>
                          </>
                        )
                      })() : myRates.length === 0 ? (
                        <>
                          <p className="text-gray-500 font-semibold">No commission rate is set for {selectedSC.center_name}.</p>
                          <p className="text-xs mt-1">
                            Open <strong>Centers</strong>, click the <strong>Commission</strong> cell on a center,
                            and add {selectedSC.center_name} with a percentage. Its recharges then appear here.
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-gray-500 font-semibold">No recharges yet.</p>
                          <p className="text-xs mt-1">
                            {selectedSC.center_name} earns on {myRates.length} center{myRates.length > 1 ? 's' : ''},
                            but {myRates.length > 1 ? 'none of them has' : 'it has not'} made a recharge.
                          </p>
                        </>
                      )}
                    </td></tr>
                  ) : scRecharges.map((r, i) => {
                    const done = !!r.paid
                    const verified = r.status === 'verified'
                    return (
                      <tr key={r.id} className="border-t hover:bg-gray-50">
                        <td className="px-3 py-2 text-gray-400 text-xs">{i + 1}</td>
                        <td className="px-3 py-2">
                          <p className="font-semibold text-gray-900">{r.center?.center_name || '—'}</p>
                          {r.center?.center_code && <span className="text-[10px] text-gray-400 font-mono">{r.center.center_code}</span>}
                        </td>
                        <td className="px-3 py-2 text-right font-bold">
                          {fmt(r.amount)}
                          {/* Said on the row: this one is not a recharge, and
                              it never went through the centre's wallet. */}
                          {r.kind === 'registration' && (
                            <span className="block text-[10px] font-bold text-[#933d18]">Registration</span>
                          )}
                          {r.duplicate && (
                            <span className="block text-[10px] font-bold text-red-600">Same fee as Registration</span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-xs text-gray-500">{r.notes || '—'}</td>
                        <td className="px-3 py-2 text-xs text-gray-500 whitespace-nowrap">
                          {r.created_at ? new Date(r.created_at).toLocaleDateString('en-IN') : '—'}
                        </td>
                        <td className="px-3 py-2">
                          <span className={`inline-block px-2 py-0.5 rounded text-xs font-semibold ${
                            verified ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
                            {r.status || 'pending'}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-right">
                          <span className="font-bold text-green-700">{fmt(r.commission)}</span>
                          <span className="block text-[10px] text-gray-400">{r.pct}%</span>
                        </td>
                        <td className="px-3 py-2 text-center">
                          {may('coupons.commission') && (
                          <button
                            onClick={() => generateCoupon(r)}
                            disabled={done || !verified || r.commission < 1 || genBusy === r.id}
                            title={done ? `Already generated — ${r.paid?.coupon?.coupon_code || ''}`
                              : !verified ? 'Only a verified recharge earns commission'
                              : r.commission < 1 ? 'No commission % set for this center' : 'Generate commission coupons'}
                            className="px-3 py-1 rounded text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:bg-gray-200 disabled:text-gray-400 disabled:cursor-not-allowed"
                          >{genBusy === r.id ? '…' : done ? 'Done' : 'Generate'}</button>
                          )}
                        </td>
                        {/* The coupon this commission was originally minted as,
                            with its face value, so which coupon is worth what
                            can be read straight off the row. Commission is paid
                            into the wallet now, so rows generated since have
                            none — those show a dash rather than a blank. */}
                        <td className="px-3 py-2 whitespace-nowrap">
                          {r.paid?.coupon?.coupon_code ? (
                            <>
                              <span className="font-mono text-xs font-semibold text-gray-800">{r.paid.coupon.coupon_code}</span>
                              <span className="block text-[10px] text-gray-400">
                                {fmt(r.paid.coupon.face_value)}
                                {r.paid.coupon.is_disabled && ' · off'}
                              </span>
                            </>
                          ) : <span className="text-gray-300 text-xs">—</span>}
                        </td>
                        <td className="px-3 py-2">
                          {!done ? <span className="text-xs text-gray-400">Not generated</span>
                            : r.paid?.sent_at
                              ? <>
                                  <span className="inline-block px-2 py-0.5 rounded text-xs font-semibold bg-green-100 text-green-800">Active</span>
                                  <span className="block text-[10px] text-gray-400 mt-0.5">
                                    in wallet since {new Date(r.paid.sent_at).toLocaleDateString('en-IN')}
                                  </span>
                                </>
                              : <>
                                  <span className="inline-block px-2 py-0.5 rounded text-xs font-semibold bg-amber-100 text-amber-800">Deactive</span>
                                  <span className="block text-[10px] text-gray-400 mt-0.5">not in their wallet</span>
                                </>}
                        </td>
                        {/* Active/Deactive IS the money moving. Commission is
                            paid as a wallet balance now, so there is no way to
                            have it sitting there and unusable — activating
                            credits it, deactivating takes it back out. One
                            switch, and what it says is what is true. */}
                        <td className="px-3 py-2 text-center">
                          {!done || (r.duplicate && !r.paid?.sent_at) ? <span className="text-gray-300 text-xs">—</span> : may('coupons.commission') && (
                            <button onClick={() => markSent(r)} disabled={sentBusy === r.id}
                              title={r.paid?.sent_at
                                ? `Take ${fmt(r.paid?.amount)} back out — they can no longer spend it`
                                : `Put ${fmt(r.paid?.amount)} into ${selectedSC.center_name}'s wallet so they can spend it`}
                              className={`px-2.5 py-1 rounded text-xs font-semibold disabled:opacity-40 ${
                                r.paid?.sent_at
                                  ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                                  : 'bg-green-600 text-white hover:bg-green-700'}`}>
                              {sentBusy === r.id ? '…' : r.paid?.sent_at ? 'Deactivate' : 'Activate'}
                            </button>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* ---- Record tab ---- */}
          {activeTab === 'record' && (
            <div>
              {recordModal ? (
                <RecordCommissionModal
                  superCenter={selectedSC}
                  onClose={() => setRecordModal(null)}
                  onSaved={() => { setRecordModal(null); fetchAll() }}
                />
              ) : may('coupons.commission') && (
                <button
                  onClick={() => setRecordModal(selectedSC)}
                  className="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 font-semibold"
                >Record Commission Transaction</button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
