import { supabase } from '../lib/supabase'
import { formatDate } from './formatDate'
import { fetchAllRows } from './fetchAllRows'

// Certificate applications (Apply Now) and Pending Documents. Who may apply and
// what for is decided in the database (add_certificates_and_pending_documents.sql);
// this only asks and sends.
//
// `token` is the student portal's session token — the portal has no login of
// its own; a center or the office passes the student's id instead.

export const CERTIFICATES = [
  ['PROVISIONAL', 'Provisional Certificate'],
  ['MIGRATION_TC', 'Migration / Transfer Certificate'],
  ['DEGREE', 'Degree Certificate'],
  ['TRANSCRIPT', 'Transcript Certificate'],
  ['DUPLICATE_MARKSHEET', 'Duplicate Marksheet'],
  ['CORRECTION', 'Correction in Marksheet / Certificate'],
]
export const certLabel = (key) => CERTIFICATES.find(([k]) => k === key)?.[1] || key
// "Marksheet Sem 2" — the document a correction is for.
const DOCUMENTS = { MARKSHEET: 'Marksheet', PROVISIONAL: 'Provisional Certificate', MIGRATION: 'Migration Certificate', DEGREE: 'Degree Certificate' }
export const documentName = (x) => `${DOCUMENTS[x.doc_type] || x.doc_type}${Number(x.semester) > 0 ? ` Sem ${x.semester}` : ''}`
export const certTitle = (a) => (a.certificate === 'CORRECTION' && a.details?.doc_type ? `Correction — ${documentName(a.details)}`
  : `${certLabel(a.certificate)}${a.semesters?.length ? ` — Sem ${a.semesters.join(', ')}` : ''}`)
// What was entered on its application form besides the payment, line by line.
export function detailLines({ details: x }) {
  if (!x) return []
  return [
    x.sets && `${x.sets} set${x.sets > 1 ? 's' : ''} · ${x.purpose}`,
    x.reason && `${x.reason}${x.fir ? ` · FIR ${x.fir}` : ''}`,
    x.original_no && `Original No. ${x.original_no}`,
    ...(x.corrections || []).map(c => `${c.particular}: ${c.wrong} → ${c.right}`),
    x.postal_address && `Postal Address: ${x.postal_address}`,
  ].filter(Boolean)
}

// Its payment was entered after the certificate had been issued: only the
// payment is verified, nothing is printed.
export const paidAfterIssue = (a) => !!a?.first_printed_at && a.first_printed_at < a.created_at

// The documents a student can send in later: [students column, label].
export const PENDING_DOCS = [
  ['photo_url', 'Photo'], ['signature_url', 'Signature'],
  ['aadhar_url', 'Aadhar (front)'], ['aadhar_back_url', 'Aadhar (back)'],
  ['declaration_url', 'Declaration'],
  ['tenth_marksheet_url', '10th Marksheet'], ['twelfth_marksheet_url', '12th Marksheet'],
  ['tc_url', 'Transfer Certificate (TC)'], ['migration_url', 'Migration Certificate'],
]
// What a student still has to send: [column, label, hardOnly]. A document is
// pending when there is no scan of it and none is waiting with the Document
// Dept., or when the last one sent was rejected. The TC / Migration is also
// pending until its hard copy is received — either of the two will do.
// `info` is what pending_doc_list() returns, newest first.
const HARD_COPY_DOCS = ['tc_url', 'migration_url']
export function docsStillPending(info) {
  const hardDone = info.sent.some(p => HARD_COPY_DOCS.includes(p.document) && p.hard_received_at && p.status !== 'Rejected')
  return PENDING_DOCS.flatMap(([k, l]) => {
    const last = info.sent.find(p => p.document === k)
    if (last?.status === 'Pending') return []
    const have = last?.status !== 'Rejected' && (info.on_record.includes(k) || last?.status === 'Received')
    if (HARD_COPY_DOCS.includes(k)) return hardDone ? [] : [[k, l, have]]
    return have ? [] : [[k, l, false]]
  })
}
export const pendingDocLabel = (key) => PENDING_DOCS.find(([k]) => k === key)?.[1] || key

// The university's UPI QR, the same one its website shows. Used until another
// is uploaded in Fee Management → Other Fee.
export const DEFAULT_QR = '/assets/university-upi-qr.png'
export const DEFAULT_UPI = 'sengol.internationaluniversity@icici'

export const rupees = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

export const MIGRATION_NEEDED = 'This needs a database update — run add_certificates_and_pending_documents.sql in Supabase → SQL Editor.'
export const isMissing = (e) => /PGRST20[25]|42P01|42883|schema cache|does not exist/i.test(`${e?.code || ''} ${e?.message || ''}`)
export const errorText = (e) => (isMissing(e) ? MIGRATION_NEEDED : (e?.message || String(e)))

async function call(fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw new Error(errorText(error))
  return data
}

const who = ({ student, token }) => (token ? { p_token: token } : { p_student: student.id })

export const fetchCertificateOptions = (w) => call('certificate_options', who(w))
// What a certificate's application form carries (add_all_certificate_forms.sql).
export const fetchCertificateForm = (w, certificate, application) => call('certificate_form', {
  ...who(w), p_certificate: certificate, ...(application ? { p_application: application } : {}),
})
export const applyCertificate = (w, f) => call('certificate_apply', {
  ...who(w), p_certificate: f.certificate, p_semesters: f.semesters?.length ? f.semesters : null,
  p_mode: f.mode || null, p_utr: f.utr || null, p_paid_by: f.paidBy || null, p_paid_on: f.paidOn || null,
  p_slip: f.slip || null, p_remarks: f.remarks || null,
  ...(f.coupon ? { p_coupon: f.coupon } : {}), ...(f.details ? { p_details: f.details } : {}),
})
// Every application, newest first (admin and Account Dept. staff).
export const fetchApplications = () => fetchAllRows(() => supabase.from('certificate_applications')
  .select('*, students(student_name, enrollment_no, mobile_no, programs(program_name)), centers(center_name, center_code, super_center:super_center_id(center_name, center_code))')
  .order('created_at', { ascending: false }).order('id'))
export const decideCertificate = (id, approve, remarks) => call('certificate_decide', { p_id: id, p_approve: approve, p_remarks: remarks || null })
export const recordCertificatePrints = (ids, job) => call('certificate_record_prints', { p_ids: ids, p_job: job || null })

export const fetchPendingDocs = (w) => call('pending_doc_list', who(w))
export const submitPendingDoc = (w, f) => call('pending_doc_submit', {
  ...who(w), p_document: f.document, p_scan_url: f.scan, p_hard: !!f.hard, p_delivery: f.delivery || null,
  p_docket: f.docket || null, p_given_to: f.givenTo || null, p_given_on: f.givenOn || null, p_remarks: f.remarks || null,
  p_courier: f.courier || null, p_posted_on: f.postedOn || null, p_to_address: f.toAddress || null, p_location: f.location || null,
})
export const receivePendingDoc = (f) => call('pending_doc_receive', {
  p_id: f.id || null, p_student: f.student || null, p_document: f.document || null,
  p_scan: !!f.scan, p_scan_url: f.scanUrl || null, p_hard: !!f.hard, p_via: f.via || null,
  p_receiver: f.receiver || null, p_received_on: f.receivedOn || null, p_remarks: f.remarks || null,
})
export const rejectPendingDoc = (id, remarks) => call('pending_doc_reject', { p_id: id, p_remarks: remarks })

// Payment slips go to the public bucket like every other payment slip; scans
// of a student's papers to the private one. The portal may only add files to
// these two folders.
const FOLDERS = { slip: ['documents', 'certificate-slips'], doc: ['student-docs', 'pending-docs'], honorary: ['student-docs', 'honorary-phd'] }
const TYPES = ['jpg', 'jpeg', 'png', 'webp', 'pdf']
export async function uploadFile(kind, file) {
  const [bucket, folder] = FOLDERS[kind]
  const ext = String(file.name.split('.').pop() || '').toLowerCase()
  if (!TYPES.includes(ext)) throw new Error('Upload a photo (JPG, PNG) or a PDF.')
  if (file.size > 10 * 1024 * 1024) throw new Error('The file is larger than 10 MB. Upload a smaller one.')
  const path = `${folder}/${Date.now()}_${crypto.randomUUID().slice(0, 8)}.${ext}`
  const { error } = await supabase.storage.from(bucket).upload(path, file)
  if (error) throw new Error('Upload failed: ' + error.message)
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl
}

export const todayLocal = () => {
  const t = new Date()
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

// How the hard copy was sent, in a line.
export function sentText(p) {
  if (!p.with_hard_copy) return 'Scan'
  if (p.delivery === 'POST') {
    return ['Scan and hard copy', `by post, docket ${p.docket_no}`, p.courier_name,
      p.posted_on && `posted on ${formatDate(p.posted_on)}`, p.to_address && `to ${p.to_address}`].filter(Boolean).join(' · ')
  }
  if (p.delivery === 'HAND') return `Scan and hard copy · in hand to ${p.given_to} on ${formatDate(p.given_on)}${p.given_location ? ` at ${p.given_location}` : ''}`
  return 'Hard copy'
}
// What of it has been received.
export function receivedText(p) {
  const out = []
  if (p.scan_received_at) out.push('Scan received')
  if (p.hard_received_at) out.push(`Hard copy received ${p.received_via === 'COURIER' ? 'by courier' : 'in hand'} by ${p.receiver_name} on ${formatDate(p.received_on)}`)
  else if (p.with_hard_copy && p.status === 'Pending') out.push('Hard copy awaited')
  return out.join(' · ')
}

// Why what is ticked cannot be submitted, or ''.
export const receiveError = (v, via) => (!v.scan && !v.hard ? 'Tick what was received — scan or hard copy.'
  : v.hard && via && !v.via ? 'Choose In Hand or By Courier.'
    : v.hard && (!v.receiver.trim() || !v.receivedOn) ? 'Enter the receiver\'s name and the date.' : '')
