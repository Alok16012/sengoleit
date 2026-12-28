import { supabase } from '../lib/supabase'
import { fetchAllRows } from './fetchAllRows'

// Which student a coupon went to: a coupon of the Others tab from the
// certificate application it was used in (office only), the rest from the
// student. The link lives on the student row —
// students.coupon_code (Admission Coupon) and students.course_coupon_code —
// not on the coupon, so look it up from there. Returns
// { [CODE]: { name, enrollment } }; {} when it cannot be read.
export async function fetchCouponUsers(centerId) {
  const { data, error } = await fetchAllRows(() => {
    let q = supabase.from('students')
      .select('id, student_name, enrollment_no, admission_number, coupon_code, course_coupon_code')
      .or('coupon_code.not.is.null,course_coupon_code.not.is.null')
      .order('id')
    if (centerId) q = q.eq('center_id', centerId)
    return q
  })
  if (error) return {}
  const map = {}
  if (!centerId) {
    const { data: apps } = await fetchAllRows(() => supabase.from('certificate_applications')
      .select('id, coupon_code, students(student_name, enrollment_no)').not('coupon_code', 'is', null).neq('status', 'Rejected').order('id'))
    for (const a of apps || []) map[String(a.coupon_code).toUpperCase()] = { name: a.students?.student_name || '', enrollment: a.students?.enrollment_no || '' }
  }
  for (const s of data || []) {
    const who = { name: s.student_name, enrollment: s.enrollment_no || s.admission_number || '' }
    if (s.coupon_code) map[String(s.coupon_code).toUpperCase()] = who
    if (s.course_coupon_code) map[String(s.course_coupon_code).toUpperCase()] = who
  }
  return map
}

// Which center an approval code was used for: the center keeps the code as its
// payment reference. Same shape as fetchCouponUsers(), the center code standing
// in for the enrollment number.
export async function fetchCodeCenters(superCenterId) {
  const { data, error } = await fetchAllRows(() => {
    let q = supabase.from('centers')
      .select('id, center_name, center_code, utr_number, created_at')
      .not('utr_number', 'is', null)
      .order('created_at').order('id')
    if (superCenterId) q = q.eq('super_center_id', superCenterId)
    return q
  })
  if (error) return {}
  const map = {}
  for (const c of data || []) {
    const code = String(c.utr_number).trim().toUpperCase()
    // One code opens one center: the first it was used for.
    if (code && !map[code]) map[code] = { name: c.center_name, enrollment: c.center_code || '' }
  }
  return map
}

// The student each of the center's own certificate coupons was used for
// (add_all_certificate_forms.sql). Same shape as fetchCouponUsers().
export async function fetchDocumentCouponUsers() {
  const { data, error } = await supabase.rpc('center_document_coupon_uses')
  if (error) return {}
  return Object.fromEntries((data || []).map(r => [String(r.coupon_code).toUpperCase(), { name: r.student_name || '', enrollment: r.enrollment_no || '' }]))
}

export const couponKey = c => String(c?.coupon_code || c?.id?.slice(0, 8) || '').toUpperCase()

// The center of an approval code: { name, enrollment } of the one it opened, or
// { enrollment, reserved } — the center code set aside when the approval code
// was generated (add_approval_code_center_code.sql). null when there is neither.
export function codeCenter(c, usedBy) {
  const reserved = c?.reserved_center_code || ''
  if (c?.is_used || c?.used_at) {
    const who = usedBy?.[couponKey(c)]
    return who ? { ...who, enrollment: who.enrollment || reserved } : null
  }
  return reserved ? { name: '', enrollment: reserved, reserved: true } : null
}

