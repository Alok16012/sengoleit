import { esc, openWindow, LOGO_URL } from './generateStudentCards'
import { formatDate } from './formatDate'
import { fetchCertificateForm, documentName, rupees } from './certificates'

// The university's application forms, one per certificate of Apply Now, filled
// in from the student's record and the application. `d` is what
// certificate_form() returns; `x` = { semesters, details } is the application's
// own part — on the Apply Now screen, what has been entered so far.

const HEAD_URL = (typeof window !== 'undefined' ? window.location.origin : '') + '/assets/application-form-header.png'

const TRUE = 'I solemnly declare that the particulars furnished above are true and correct to the best of my knowledge and belief'
const NO_ACTION = `${TRUE}, and no disciplinary action is pending against me.`
const REQUEST = 'I hereby request Sengol International University to'

export const FORMS = {
  PROVISIONAL: { title: 'APPLICATION FOR PROVISIONAL CERTIFICATE', name: 'Provisional Certificate' },
  MIGRATION_TC: { title: 'APPLICATION FOR MIGRATION / TRANSFER CERTIFICATE', name: 'Migration/Transfer Certificate' },
  DEGREE: { title: 'APPLICATION FOR DEGREE CERTIFICATE', name: 'Degree Certificate' },
  TRANSCRIPT: {
    title: 'APPLICATION FOR ACADEMIC TRANSCRIPT', name: 'Academic Transcript',
    declaration: `${REQUEST} issue my Official Academic Transcript. I have enclosed self-attested copies of all semester/year marksheets and degree/provisional certificate. ${NO_ACTION}`,
  },
  DUPLICATE_MARKSHEET: {
    title: 'APPLICATION FOR DUPLICATE MARKSHEET', name: 'Duplicate Marksheet',
    declaration: `${REQUEST} issue my Duplicate Marksheet. My original marksheet has been genuinely lost/damaged, and I undertake to surrender the original marksheet to the University immediately if it is found in the future. ${NO_ACTION}`,
  },
  CORRECTION: {
    title: 'APPLICATION FOR CORRECTION IN MARKSHEET / CERTIFICATE', name: 'Correction in Marksheet / Certificate',
    declaration: `${REQUEST} carry out the above correction(s) in my Marksheet / Certificate. I am surrendering the original document along with valid documentary proof. ${TRUE}.`,
  },
}
export const declarationOf = key => FORMS[key].declaration || `${REQUEST} issue my ${FORMS[key].name}. ${NO_ACTION}`

export const PURPOSES = ['Higher Studies', 'ECA (WES/IQAS)', 'Employment / Visa']
export const REASONS = ['Lost', 'Damaged', 'Mutilated']

const ordinal = n => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th')}`
const num = v => Number(String(v ?? '').replace(/[^\d.]/g, '')) || 0
const percent = (got, of) => (num(of) > 0 ? `${((num(got) / num(of)) * 100).toFixed(2)}%` : '')
const both = (a, b) => [...new Set([a, b].map(v => String(v || '').trim()).filter(Boolean))].join(' / ')

function finalExam(d) {
  const n = Number(d.final_semester) || 0
  if (!n) return ''
  return d.semester_year === 'Year' ? `${ordinal(Math.ceil(n / 2))} Year` : `${ordinal(n)} Semester`
}

// A plain date is read at noon, so no time zone moves it to another month.
const monthYear = ts => (ts
  ? new Date(/^\d{4}-\d{2}-\d{2}$/.test(ts) ? `${ts}T12:00:00` : ts).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '')

// The address as typed, without the same place twice: [line 1, line 2].
function addressLines(parts = []) {
  const seen = new Set()
  const clean = parts.map(p => String(p || '').trim()).map(p => {
    const k = p.toLowerCase()
    if (!p || seen.has(k)) return ''
    seen.add(k)
    return p
  })
  return [clean.slice(0, 3), clean.slice(3)].map(l => l.filter(Boolean).join(', '))
}
export const addressText = parts => addressLines(parts).filter(Boolean).join(', ')
export const cityOf = parts => String(parts?.[3] || '').trim()

// The numbered lines: { l: label, v: value, input: true when the applicant
// enters it, cont: a second line of the one before, tall: room for two lines }.
export function formRows(key, d, { semesters, details } = {}) {
  const x = details || {}
  const [a1, a2] = addressLines(d.address)
  const person = [
    [`Name of the Student${key === 'PROVISIONAL' ? ' (in BLOCK Letters)' : ''}`, key === 'PROVISIONAL' ? String(d.student_name || '').toUpperCase() : d.student_name],
    ['Enrollment No. / Registration No.', both(d.enrollment_no, d.registration_no)],
    ["Father's Name", d.fathers_name],
    ["Mother's Name", d.mothers_name],
    ['Programme / Course Name', d.program],
    ['Specialization / Branch (if any)', d.specialization],
    ['Faculty / Department', d.department],
    ['Academic Session', d.session],
  ]
  const contact = [
    ['Student Mobile No. & WhatsApp No.', both(d.mobile, d.whatsapp)],
    ['Student Email ID', d.email],
  ]
  let middle
  if (key === 'DUPLICATE_MARKSHEET') {
    const chosen = (semesters || []).slice().sort((p, q) => p - q)
    const res = chosen.map(n => (d.semesters || []).find(r => Number(r.semester) === Number(n))).filter(Boolean)
    const each = f => res.map(r => (res.length > 1 ? `Sem ${r.semester}: ${f(r)}` : f(r))).join(', ')
    middle = [
      ['Marksheet Required for (Year / Semester)', chosen.length ? `Semester ${chosen.join(', ')}` : '', { input: true }],
      ['Month and Year of Examination', each(r => monthYear(r.held_on))],
      ['SGPA / CGPA / Percentage Obtained', each(r => percent(r.obtained, r.maximum))],
      ['Reason for Applying (Lost / Damaged / Mutilated)', x.reason, { input: true }],
      ['FIR / Police Report No. & Date (if lost)', x.fir, { input: true }],
    ]
  } else if (key === 'CORRECTION') {
    middle = [
      ['Document Type & Year / Semester', x.doc_type ? documentName(x) : '', { input: true }],
      ['Original Marksheet / Certificate No.', x.original_no, { input: true }],
    ]
  } else {
    middle = [
      ['Final Examination (Year / Semester)', finalExam(d)],
      ['Month and Year of Passing', monthYear(d.passed_on)],
      [`${key === 'TRANSCRIPT' ? 'Overall ' : ''}CGPA / Percentage Obtained`, percent(d.obtained, d.maximum)],
    ]
  }
  const address = [
    ['Correspondence Address (Line 1)', a1],
    ['Address (Line 2) & PIN Code', a2, { cont: true }],
    ['Postal Address', x.postal_address, { input: true, tall: true }],
  ]
  return [...person, ...middle, ...contact, ...address].map(([l, v, o]) => ({ l, v: String(v || '').trim(), ...o }))
}

const MODE = { QR: 'UPI / QR', BANK: 'Bank' }

export function applicationFormHTML(d) {
  const a = d.application || {}
  const key = FORMS[a.certificate] ? a.certificate : 'PROVISIONAL'
  const form = FORMS[key]
  const x = a.details || {}
  const paid = Number(a.amount) > 0
  const off = a.id ? Number(a.fee) - Number(a.amount) : 0   // a discount coupon
  const on = (v, cls = '') => `<span class="fill ${cls}"><span data-fit>${esc(v || '')}</span></span>`
  const box = (l, ticked) => `<span class="box"><i>${ticked ? '✓' : ''}</i>${esc(l)}</span>`
  let n = 0
  return `
  <div class="page k-${key}"><div class="edge"></div><div class="edge in"></div>
    <img class="mark" src="${LOGO_URL}" alt=""/>
    <img class="head" src="${HEAD_URL}" alt="Sengol International University"/>
    <h1><span>${form.title}</span></h1>
    <div class="bar mid">STUDENT AND ACADEMIC DETAILS</div>
    <div class="rows">${formRows(key, d, a).map(r => `<div class="row${r.tall ? ' tall' : ''}"><span class="n">${r.cont ? '' : `${++n}.`}</span><span class="l">${esc(r.l)}</span><span class="c">:</span>${r.tall ? `<span class="fill two"><span data-fith>${esc(r.v)}</span></span>` : on(r.v)}</div>`).join('')}</div>
    ${key === 'TRANSCRIPT' ? `<div class="bar">TRANSCRIPT DETAILS</div>
    <div class="body"><div class="line sets"><span>No. of Transcript Sets Required:</span><span class="fill" style="flex:0 0 11mm">${esc(x.sets || '')}</span><span style="margin-left:2mm">Purpose:</span>${PURPOSES.map(p => box(p, x.purpose === p)).join('')}</div></div>` : ''}
    ${key === 'CORRECTION' ? `<div class="bar">CORRECTION REQUIRED</div>
    <table><tr><th style="width:12mm">S.No.</th><th>Particulars (Name / Father / Marks etc.)</th><th>Incorrect Entry (Printed)</th><th>Correct Entry (Required)</th></tr>
      ${[0, 1, 2].map(i => { const c = x.corrections?.[i] || {}; return `<tr><td class="s">${i + 1}.</td>${[c.particular, c.wrong, c.right].map(v => `<td><span data-fit>${esc(v || '')}</span></td>`).join('')}</tr>` }).join('')}
    </table>` : ''}
    <div class="bar"><span>PAYMENT DETAILS</span><span>${form.name} Fee : ${off > 0 ? `${rupees(a.fee)} − ${rupees(off)} = ${rupees(a.amount)}` : a.fee != null ? rupees(a.fee) : ''}</span></div>
    <div class="body pay">
      <div class="line"><span>Receipt / Transaction No.:</span>${on(a.utr_number, 'x2')}<span>Date:</span>${on(a.paid_on ? formatDate(a.paid_on) : '')}</div>
      <div class="line"><span>Amount Paid:</span>${on(a.id ? rupees(a.amount) : '', 'x2')}<span>Payment Mode:</span>${on(paid ? MODE[a.payment_mode] : a.id ? 'No payment due' : '')}</div>
    </div>
    <div class="bar">STUDENT DECLARATION</div>
    <div class="body">
      <p>${declarationOf(key)}</p>
      <div class="line sign"><span>Date:</span>${on(a.created_at ? formatDate(a.created_at) : '')}<span>Place:</span>${on(x.place, 'x15')}<span>Signature of the Student:</span>${on('', 'x2')}</div>
    </div>
    <div class="bar">FOR OFFICE USE ONLY</div>
    <div class="body office">
      <div class="line"><span>Documents Verified:</span>${box('Yes')}${box('No')}<span style="margin-left:14mm">No Dues Status:</span>${box('Cleared')}${box('Pending')}</div>
      <div class="line"><span>${key === 'CORRECTION' ? 'Corrected Marksheet / Certificate' : form.name} No.:</span>${on('')}<span>Date of Issue: ___ / ___ / 20____</span></div>
      <div class="line"><span>Remarks:</span>${on('')}</div>
    </div>
    <div class="auth">Authorized Signatory</div>
  </div>`
}

export function openApplicationForm(d) {
  const title = FORMS[d.application?.certificate]?.title || FORMS.PROVISIONAL.title
  openWindow(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
  <title>${esc(`${title} — ${d.student_name || ''}`)}</title>
  <style>
    @page { size: A4 portrait; margin: 0; }
    * { box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    html, body { margin:0; padding:0; background:#e5e7eb; }
    .page { --row:6.5mm; position:relative; width:210mm; height:297mm; margin:0 auto 12mm; background:#fff; overflow:hidden; padding:14mm 11.6mm 0;
      font-family:Arial,Helvetica,sans-serif; font-size:10.6pt; color:#111; box-shadow:0 4px 20px rgba(0,0,0,.18); }
    .k-DUPLICATE_MARKSHEET { --row:6mm; } .k-TRANSCRIPT { --row:6mm; } .k-CORRECTION { --row:6mm; }
    .page > * { position:relative; }
    .page > .edge { position:absolute; inset:9.7mm 6.8mm; border:.8mm solid #3a2200; }
    .page > .edge.in { inset:11.7mm 8.8mm; border:.25mm solid #3a2200; }
    .page > .mark { position:absolute; left:50%; top:47%; width:128mm; transform:translate(-50%,-50%); opacity:.09; }
    .head { display:block; width:100%; }
    h1 { font-family:'Franklin Gothic Heavy','Arial Black',Arial,sans-serif; font-size:14pt; line-height:1.15; font-weight:900; text-align:center; margin:1.6mm 0 1.6mm; white-space:nowrap; color:#000; }
    h1 span { border-bottom:.4mm solid #000; }
    .k-CORRECTION h1 { font-size:12.4pt; } .k-MIGRATION_TC h1 { font-size:13pt; }
    .bar { background:#3a2200; color:#fff; font-weight:700; font-size:11.6pt; line-height:5.4mm; height:5.4mm; padding:0 6.4mm; display:flex; justify-content:space-between; white-space:nowrap; }
    .bar.mid { justify-content:center; }
    .rows { padding:1mm 6mm 1.6mm; }
    .row { display:flex; align-items:flex-end; height:var(--row); }
    .row .n { width:7mm; flex-shrink:0; line-height:4.6mm; }
    .row .l { width:67mm; flex-shrink:0; line-height:4.6mm; white-space:nowrap; }
    .k-DUPLICATE_MARKSHEET .row .l { width:84mm; }
    .row .c { width:4mm; flex-shrink:0; line-height:4.6mm; }
    .row.tall { height:10mm; align-items:stretch; padding-top:1mm; }
    .row.tall > .n, .row.tall > .l, .row.tall > .c { line-height:5mm; }
    .fill { flex:1; min-width:0; height:5mm; line-height:4.8mm; border-bottom:.25mm solid #444; overflow:hidden; white-space:nowrap; padding:0 1mm; font-weight:700; }
    .fill.x15 { flex:1.4; } .fill.x2 { flex:2; }
    .fill.two { height:9mm; white-space:normal; line-height:1.18; }
    .fill.two > span { display:block; max-height:8.6mm; }
    .body { padding:1mm 7mm 1.6mm; }
    .body p { margin:0; line-height:4.7mm; font-size:10.2pt; text-align:justify; }
    .line { display:flex; align-items:flex-end; gap:2mm; height:7mm; }
    .line > span:not(.fill) { white-space:nowrap; line-height:4.6mm; }
    .line.sets { font-size:9.6pt; gap:1.4mm; }
    .office .line { height:6.2mm; }
    .line.sign { height:9mm; }
    .box { display:inline-flex; align-items:center; gap:1.2mm; margin-left:1.6mm; }
    .box i { width:3.6mm; height:3.6mm; border:.3mm solid #111; border-radius:.7mm; font-style:normal; font-size:9pt; line-height:3mm; text-align:center; font-weight:700; }
    table { width:100%; border-collapse:collapse; table-layout:fixed; margin-bottom:1.8mm; font-size:9.4pt; }
    th { background:#dcdcdc; font-size:8.2pt; height:5.6mm; white-space:nowrap; } th, td { border:.25mm solid #222; padding:0 .8mm; text-align:center; }
    td { height:5.6mm; font-weight:700; white-space:nowrap; overflow:hidden; } td.s { text-align:center; }
    .page > .auth { position:absolute; right:24mm; bottom:14.4mm; font-size:10.6pt; }
    @media print { html, body { background:#fff; } .no-print { display:none !important; } .page { margin:0; box-shadow:none; } }
  </style></head>
<body>
  <div class="no-print" style="text-align:center;padding:14px 0 8px;font-family:Arial,sans-serif;">
    <button onclick="window.print()" style="background:#3a2200;color:#fff;border:none;padding:10px 34px;border-radius:6px;font-size:13px;font-weight:700;cursor:pointer;">🖨 Print / Save PDF</button>
  </div>
  ${applicationFormHTML(d)}
<script>
  // A long course name or address is made smaller until it fits its place.
  function shrink(e, over) {
    var size = parseFloat(getComputedStyle(e).fontSize), least = size * 0.5
    while (over() && size > least) { size -= 0.5; e.style.fontSize = size + 'px' }
  }
  function fit() {
    document.querySelectorAll('[data-fit]').forEach(function (e) { shrink(e, function () { return e.offsetWidth > e.parentNode.clientWidth - 8 }) })
    document.querySelectorAll('[data-fith]').forEach(function (e) { shrink(e, function () { return e.scrollHeight > e.clientHeight + 1 }) })
  }
  fit(); window.addEventListener('load', fit)
</script>
</body></html>`)
}

// Fetches and opens it; `who` is { student } or { student, token }. Without an
// application id it is the latest one of that certificate.
export async function printApplicationForm(who, certificate, applicationId) {
  const d = await fetchCertificateForm(who, certificate, applicationId)
  if (!d?.application) throw new Error('No application found.')
  openApplicationForm(d)
}
