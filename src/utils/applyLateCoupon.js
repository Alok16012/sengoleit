import { supabase } from '../lib/supabase'
import { computeSemesterFeeStatus } from './courseFee'
import { nextTerm } from './reRegistration'
import { fetchFeeLedger } from './feeLedger'
import { isPhdProgram } from './generateStudentCards'

// Admin applies an unused Admission / Course Coupon to a student whose centre
// forgot it at entry. See add_admin_apply_coupon.sql.
//
// The preview works out, from the fee structure, what the coupon changes:
//   * dues go down by the coupon's value (every fee screen reads the discount
//     off the student row), and
//   * whatever the centre was charged extra because the coupon was missing goes
//     back to the centre wallet automatically (`refund`, see below).
//
// A student who already has a Course Coupon gets it REPLACED: the old one is
// freed and only the difference counts. See add_replace_course_coupon.sql.

const STUDENT_COLS = 'id, student_name, enrollment_no, status, entry_type, center_id, programme_id, session_id, semester_year, fee_collected, fee_held, coupon_discount, coupon_code, course_coupon_discount, course_coupon_code, fee_sharing_pct, programs(program_name, duration, semester_year), centers(center_name, center_code)'

const isCourse = c => c?.coupon_type === 'course'

async function feeStatus(st, extra) {
  return computeSemesterFeeStatus({
    programme_id: st.programme_id,
    session_id: st.session_id,
    duration: Number(st.programs?.duration) || 1,
    fee_collected: st.fee_collected,
    coupon_discount: Number(st.coupon_discount || 0) + (extra.admission || 0),
    course_coupon_discount: Number(st.course_coupon_discount || 0) + (extra.course || 0),
    center_id: st.center_id,
    sharing_pct: st.fee_sharing_pct,
  })
}

async function dues(st, extra) {
  const { sems } = await feeStatus(st, extra)
  return n => (n <= 0 ? 0 : (sems.find(s => s.sem === n)?.dueFee ?? sems[sems.length - 1]?.dueFee ?? 0))
}

export async function previewLateCoupon(coupon, enrollment) {
  const code = String(enrollment || '').trim().replace(/[^A-Za-z0-9/_-]/g, '')
  if (!code) return { error: 'Enter the enrollment / application number.' }
  let { data: rows, error } = await supabase.from('students').select(STUDENT_COLS)
    .or(`enrollment_no.ilike.${code},admission_number.ilike.${code}`).limit(2)
  if (error) return { error: error.message }
  if (!rows?.length) return { error: `No student found with ${code}.` }
  if (rows.length > 1) return { error: `More than one student matches ${code}.` }
  const st = rows[0]

  const amount = Math.round(Number(coupon.face_value) || 0)
  const course = isCourse(coupon)
  if (coupon.center_id && st.center_id !== coupon.center_id)
    return { error: `${st.student_name} is at ${st.centers?.center_name || 'another centre'}; this coupon belongs to ${coupon.centers?.center_name || 'a different centre'}.` }
  if (course && coupon.program_id && coupon.program_id !== st.programme_id)
    return { error: `This Course Coupon is for a different course than ${st.programs?.program_name || 'the student\'s'}.` }
  if (!course && Number(st.coupon_discount || 0) > 0)
    return { error: `${st.student_name} already has an Admission Coupon (${st.coupon_code || '—'}).` }
  // The Course Coupon this one takes the place of, if any.
  const oldAmount = course ? Math.round(Number(st.course_coupon_discount) || 0) : 0
  if (oldAmount > 0 && !st.course_coupon_code)
    return { error: `${st.student_name} has a ₹${oldAmount} course discount with no coupon code on record, so it cannot be replaced.` }
  const replaces = oldAmount > 0 ? { code: st.course_coupon_code, amount: oldAmount } : null
  // How much more the student is discounted by; negative for a smaller coupon.
  const gain = amount - oldAmount

  const before = await dues(st, {})
  const after = await dues(st, course ? { course: gain } : { admission: gain })
  const t = nextTerm(st)
  const perYear = t.unit === 'Year' ? 2 : 1
  const lastSem = Number(st.programs?.duration) || 1
  const nextSem = Math.min((t.current + 1) * perYear, lastSem)
  // Before approval the money is a hold. admin_apply_late_coupon only returns
  // collected fees, so a hold counts here for a replacement alone.
  const approved = st.status === 'Approved'
  const collected = Number(approved || !replaces ? st.fee_collected : st.fee_held) || 0
  // The coupon first comes off what is still to be paid. Only what the centre
  // has paid beyond the WHOLE course's new fee is excess, and goes back.
  const over = due => Math.max(collected - due, 0)
  const beyondCourse = Math.max(over(after(lastSem)) - over(before(lastSem)), 0)

  // What was charged EXTRA because this coupon was missing — it goes back now.
  // Read from what was actually taken (the fee ledger), not re-derived: the
  // admission hold covers every semester due by then, which for an old session
  // is more than the first one.
  //   * Once the Exam Section has collected a semester's balance, the student
  //     has paid that semester's fee less the coupons exactly, so the whole
  //     difference was charged.
  //   * Until then only the admission hold felt it: half the fee after the
  //     Course Coupon, less the Admission Coupon. A Course Coupon therefore
  //     changes it by half its value, an Admission Coupon by all of it.
  // Re-registration takes a step between semesters and does not change. Ph.D
  // is paid document by document, so only beyondCourse applies there.
  const ledger = (await fetchFeeLedger([st.id]))?.[st.id] || []
  const net = (...kinds) => ledger.filter(l => kinds.includes(l.kind)).reduce((sum, l) => sum + Number(l.amount || 0), 0)
  // Money from before the ledger existed cannot be told apart — then judge by
  // whether the current term is paid up.
  const unknown = approved && (!ledger.length || net('opening') > 0)
  const settled = approved && (net('exam_balance', 'admit_card_refund') > 0
    || (unknown && collected > 0 && collected + 1 >= before(Math.min(t.current * perYear, lastSem))))
  const holdPaid = approved && !unknown ? Math.max(net('admission', 'coupon_refund'), 0) : collected
  const extraCharged = isPhdProgram(st.programs?.program_name) ? 0
    : settled ? gain
    : Math.min(course ? Math.floor(gain / 2) : gain, holdPaid)
  const refund = Math.max(Math.min(gain, collected, Math.max(extraCharged, beyondCourse)), 0)
  const left = collected - refund

  return {
    student: st,
    amount,
    replaces,
    held: !approved && !!replaces,
    refund,
    collected,
    term: t,
    totalDueBefore: Math.max(before(lastSem) - collected, 0),
    totalDueAfter: Math.max(after(lastSem) - left, 0),
    nextDueBefore: t.atEnd ? null : Math.max(before(nextSem) - collected, 0),
    nextDueAfter: t.atEnd ? null : Math.max(after(nextSem) - left, 0),
  }
}

export async function applyLateCoupon(coupon, preview) {
  if (preview.replaces) {
    return supabase.rpc('admin_replace_course_coupon', {
      p_student: preview.student.id,
      p_coupon: coupon.id,
      p_old_code: preview.replaces.code,
      p_refund: preview.refund,
    })
  }
  const { data, error } = await supabase.rpc('admin_apply_late_coupon', {
    p_student: preview.student.id,
    p_coupon: coupon.id,
    p_refund: preview.refund,
  })
  if (error && /admin_apply_late_coupon/.test(error.message || ''))
    return { error: { message: 'Run add_admin_apply_coupon.sql in Supabase first.' } }
  return { data, error }
}
