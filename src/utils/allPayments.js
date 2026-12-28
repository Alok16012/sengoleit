import { paymentDateFromTxn, localDay } from './formatDate'
import { certTitle } from './certificates'

// Every payment the Account Dept has approved, as one kind of row:
//   { id, type, center, code, superCenter, amount, ref, date, slip, note, repeat }
//
// `repeat` marks money that another row already carries, so a total over all
// the kinds counts it once:
//   • a center registered with an approval code — the code's own row has it
//   • the "Center registration deposit" recharge — the registration fee, put
//     into the center's wallet when its application was approved
export const PAYMENT_TYPES = ['Recharge', 'Approval Code', 'Center Application', 'Other Certificate']
const DEPOSIT = /^center registration deposit$/i
const num = (v) => Number(v) || 0

export function approvedPayments({ recharges = [], codes = [], centers = [], certificates = [] }) {
  const codeRows = codes.filter(c => (c.is_activated || c.is_used || c.used_at) && !c.is_rejected && num(c.face_value) > 0)
  const paidCodes = new Set(codeRows.map(c => String(c.coupon_code || '').toUpperCase()).filter(Boolean))
  const appRows = centers.filter(c => c.approval_status === 'approved' && num(c.amount_paid) > 0)
  const paidCenters = new Set(appRows.map(c => c.id))

  return [
    ...recharges.filter(r => r.status === 'verified').map(r => ({
      id: `r${r.id}`, type: 'Recharge',
      center: r.centers?.center_name, code: r.centers?.center_code, superCenter: r.centers?.super_center?.center_name,
      amount: num(r.amount), ref: r.utr_number || r.payment_txn_id, note: r.notes,
      date: r.payment_date || localDay(r.created_at), slip: r.utr_screenshot_url,
      repeat: DEPOSIT.test(String(r.notes || '').trim()) && paidCenters.has(r.center_id),
    })),
    ...codeRows.map(c => ({
      id: `c${c.id}`, type: 'Approval Code',
      center: c.centers?.center_name, code: c.centers?.center_code, superCenter: c.centers?.super_center?.center_name,
      amount: num(c.face_value), ref: c.payment_txn_id, note: c.coupon_code ? `Code ${c.coupon_code}` : '',
      date: localDay(paymentDateFromTxn(c.payment_txn_id)) || c.centers?.payment_date || localDay(c.created_at),
      slip: c.payment_slip_url, repeat: false,
    })),
    ...appRows.map(c => ({
      id: `a${c.id}`, type: 'Center Application',
      center: c.center_name, code: c.center_code, superCenter: c.super_center?.center_name,
      amount: num(c.amount_paid), ref: c.utr_number, note: c.center_type === 'super_center' ? 'Super center registration' : 'Center registration',
      date: c.payment_date || localDay(c.created_at), slip: c.payment_screenshot_url,
      repeat: paidCodes.has(String(c.utr_number || '').toUpperCase()),
    })),
    // The amount after the discount; one a coupon paid in full brought no money.
    ...certificates.filter(a => a.status === 'Approved' && num(a.amount) > 0).map(a => ({
      id: `o${a.id}`, type: 'Other Certificate',
      center: a.centers?.center_name, code: a.centers?.center_code, superCenter: a.centers?.super_center?.center_name,
      amount: num(a.amount), ref: a.utr_number,
      note: [certTitle(a), a.students?.student_name, a.students?.enrollment_no].filter(Boolean).join(' · '),
      date: a.paid_on || localDay(a.created_at), slip: a.slip_url, repeat: false,
    })),
  ].map(p => ({ ...p, date: String(p.date || '').slice(0, 10) }))
    .sort((a, b) => b.date.localeCompare(a.date))
}

// What a center has put in till today: verified recharges, and its registration
// fee where that is not already one of them.
export function totalRecharge(center, recharges = []) {
  const mine = recharges.filter(r => r.center_id === center.id && r.status === 'verified')
  const sum = (list) => list.reduce((a, r) => a + num(r.amount), 0)
  const fee = center.approval_status === 'approved'
    ? num(center.amount_paid) || (center.payment_status === 'paid' ? num(center.payment_amount) : 0) : 0
  const deposited = sum(mine.filter(r => DEPOSIT.test(String(r.notes || '').trim())))
  return Math.round(sum(mine) + Math.max(fee - deposited, 0))
}
