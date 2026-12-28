import { esc, openWindow } from './generateStudentCards'
import { formatDate } from './formatDate'
import { fetchCertificateForm, rupees } from './certificates'

// "Application for Provisional Certificate" — the university's own form, filled
// in from the student's record. `d` is what certificate_form() returns.

const HEAD_URL = (typeof window !== 'undefined' ? window.location.origin : '') + '/assets/application-form-head.png'

const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`

function finalExam(d) {
  const n = Number(d.final_semester) || 0
  if (!n) return ''
  return d.semester_year === 'Year' ? `${ordinal(Math.ceil(n / 2))} Year` : `${ordinal(n)} Semester`
}

const monthYear = ts => (ts ? new Date(ts).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '')

// Landmark, town, city… as typed, without the same place twice in a row of commas.
function addressText(parts = []) {
  const seen = new Set()
  return parts.map(p => String(p || '').trim()).filter(p => {
    const k = p.toLowerCase()
    if (!p || seen.has(k)) return false
    seen.add(k)
    return true
  }).join(', ')
}

// The 14 lines of the form: [label, value].
export const formRows = d => [
  ['Name of the Student', d.student_name],
  ['Enrollment No.', d.enrollment_no],
  ["Father's Name", d.fathers_name],
  ["Mother's Name", d.mothers_name],
  ['Programme / Course', d.program],
  ['Specialization', d.specialization],
  ['Faculty / Department', d.department],
  ['Academic Session', d.session],
  ['Final Examination (Year / Sem.)', finalExam(d)],
  ['Month and Year of Passing', monthYear(d.passed_on)],
  ['CGPA / Percentage', Number(d.maximum) > 0 ? `${((Number(d.obtained) / Number(d.maximum)) * 100).toFixed(2)}%` : ''],
  ['Mobile No.', d.mobile],
  ['Email ID', d.email],
  ['Correspondence Address', addressText(d.address)],
].map(([l, v]) => [l, String(v || '').trim()])

export const DECLARATION = 'I request the University to issue my Provisional Certificate. I declare that the information provided above is true and correct to the best of my knowledge.'

const MODE = { QR: 'UPI / QR', BANK: 'Bank' }

export function applicationFormHTML(d) {
  const a = d.application || {}
  const paid = Number(a.amount) > 0
  const on = (v, cls = '') => `<span class="fill ${cls}"><span data-fit>${esc(v || '')}</span></span>`
  return `
  <div class="page"><div class="edge"></div><div class="edge in"></div>
    <img class="head" src="${HEAD_URL}" alt="Sengol International University"/>
    <h1>APPLICATION FOR PROVISIONAL CERTIFICATE</h1>
    <div class="bar mid">STUDENT AND ACADEMIC DETAILS</div>
    <div class="rows">${formRows(d).map(([l, v], i) => `<div class="row"><span class="l">${i + 1}. ${esc(l)}</span>${on(v)}</div>`).join('')}</div>
    <div class="bar"><span>PAYMENT DETAILS</span><span>Provisional Certificate Fee: ${a.fee != null ? rupees(a.fee) : ''}</span></div>
    <div class="body">
      <div class="line"><span>Receipt / Transaction No.:</span>${on(a.utr_number, 'x2')}<span>Date:</span>${on(a.paid_on ? formatDate(a.paid_on) : '')}</div>
      <div class="line"><span>Amount Paid:</span>${on(a.id ? rupees(a.amount) : '', 'x2')}<span>Payment Mode:</span>${on(paid ? MODE[a.payment_mode] : a.id ? 'No payment due' : '')}</div>
    </div>
    <div class="bar">STUDENT DECLARATION</div>
    <div class="body">
      <p>${DECLARATION}</p>
      <div class="line"><span>Date:</span>${on(a.created_at ? formatDate(a.created_at) : '')}<span>Signature of Student :</span>${on('', 'x2')}</div>
    </div>
    <div class="bar">FOR OFFICE USE ONLY</div>
    <div class="body">
      <div class="line"><span>Documents Verified: Yes / No</span><span class="gap">No Dues Status: Cleared / Pending</span></div>
      <div class="line"><span>Remarks:</span>${on('')}</div>
      <div class="line"><span>Dealing Assistant:</span>${on('')}<span>Authorized Signatory:</span>${on('')}</div>
    </div>
  </div>`
}

export function openApplicationForm(d) {
  openWindow(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
  <title>${esc(`Application for Provisional Certificate — ${d.student_name || ''}`)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    html, body { margin:0; padding:0; background:#e5e7eb; }
    .page { position:relative; width:210mm; height:297mm; margin:0 auto 12mm; background:#fff; overflow:hidden; padding:14mm 11.6mm 0;
      font-family:Arial,Helvetica,sans-serif; font-size:11.3pt; color:#173553; box-shadow:0 4px 20px rgba(0,0,0,.18); }
    .edge { position:absolute; inset:9.7mm 6.8mm; border:.8mm solid #a06f12; }
    .edge.in { inset:11.7mm 8.8mm; border:.25mm solid #a06f12; }
    .head { display:block; width:100%; }
    h1 { font-family:'Franklin Gothic Heavy','Arial Black',Arial,sans-serif; font-size:15.5pt; font-weight:900; text-align:center; margin:3.2mm 0 3mm; letter-spacing:0; white-space:nowrap; }
    .bar { background:#a06f12; color:#fff; font-weight:700; font-size:13.5pt; line-height:7.6mm; height:7.6mm; padding:0 3.4mm; display:flex; justify-content:space-between; }
    .bar.mid { justify-content:center; }
    .rows { padding:2.4mm 12mm 3.6mm 9mm; }
    .row { display:flex; align-items:flex-end; height:7.05mm; }
    .row .l { width:65mm; flex-shrink:0; line-height:5mm; }
    .fill { flex:1; min-width:0; height:5.6mm; line-height:5.2mm; border-bottom:.25mm solid #5e7388; overflow:hidden; white-space:nowrap; padding:0 1mm; font-weight:700; color:#111; }
    .fill.x2 { flex:2; }
    .body { padding:1.8mm 9mm 2.8mm; }
    .body p { margin:0; line-height:7mm; }
    .line { display:flex; align-items:flex-end; gap:2mm; height:8.4mm; }
    .line > span:not(.fill) { white-space:nowrap; line-height:5mm; }
    .gap { margin-left:12mm; }
    @media print { html, body { background:#fff; } .no-print { display:none !important; } .page { margin:0; box-shadow:none; } }
  </style></head>
<body>
  <div class="no-print" style="text-align:center;padding:14px 0 8px;font-family:Arial,sans-serif;">
    <button onclick="window.print()" style="background:#a06f12;color:#fff;border:none;padding:10px 34px;border-radius:6px;font-size:13px;font-weight:700;cursor:pointer;">🖨 Print / Save PDF</button>
  </div>
  ${applicationFormHTML(d)}
<script>
  // A long course name or address is made smaller until it fits its line.
  function fit() {
    document.querySelectorAll('[data-fit]').forEach(function (e) {
      var size = parseFloat(getComputedStyle(e).fontSize), least = size * 0.5, room = e.parentNode.clientWidth - 8
      while (e.offsetWidth > room && size > least) { size -= 0.5; e.style.fontSize = size + 'px' }
    })
  }
  fit(); window.addEventListener('load', fit)
</script>
</body></html>`)
}

// Fetches and opens it; `who` is { student } or { student, token }.
export async function printApplicationForm(who, applicationId) {
  openApplicationForm(await fetchCertificateForm(who, applicationId))
}
