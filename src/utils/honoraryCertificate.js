import { esc, openWindow, qrSvg, BRAND, GOLD, LOGO_URL, SIGNATURE_URL, UNI_NAME, UNI_ESTD, UNI_ADDRESS } from './generateStudentCards'
import { formatDate } from './formatDate'

export const HONORARY_TITLE = 'Doctor of Philosophy (Honoris Causa)'

// "27th day of December, 2026", from a yyyy-mm-dd date.
function dayInWords(d) {
  const [y, m, day] = String(d || '').split('-').map(Number)
  if (!y || !m || !day) return ''
  const suffix = day % 100 >= 11 && day % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] || 'th')
  return `${day}${suffix} day of ${new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long' })}, ${y}`
}

// The Honorary Ph.D. certificate, A4 landscape. It draws its own border and
// masthead, so it prints on plain paper — not on the certificate stationery.
// `photo` is a link the print window can open (the stored one is private).
export function honoraryCertificateHTML(p, photo) {
  const qr = [p.full_name, p.certificate_no, p.award_title, p.field, formatDate(p.awarded_on)].filter(Boolean).join(' | ')
  const why = String(p.contribution || '').trim().replace(/\.+$/, '')
  return `
  <div class="page">
    <div class="edge"></div><div class="edge in"></div>
    <img class="mark" src="${LOGO_URL}" alt=""/>
    <div class="no">Certificate No.: <b>${esc(p.certificate_no || '')}</b></div>
    <div class="qr">${qrSvg(qr)}</div>
    ${photo ? `<img class="photo" src="${esc(photo)}" alt=""/>` : ''}
    <div class="body">
      <img class="logo" src="${LOGO_URL}" alt=""/>
      <div class="uni">${UNI_NAME}</div>
      <div class="estd">${UNI_ESTD}</div>
      <div class="head"><span>Honorary Degree</span></div>
      <div class="line">The University is pleased to confer upon</div>
      <div class="name"><span data-fit>${esc(p.full_name || '')}</span></div>
      <div class="line">the honorary degree of</div>
      <div class="award"><span data-fit>${esc(p.award_title || HONORARY_TITLE)}</span></div>
      <div class="line">in the field of <b>${esc(p.field || '')}</b></div>
      <div class="why" data-fith>in recognition of ${why ? esc(why) : 'distinguished contribution to the field'}.</div>
    </div>
    <div class="given">Given on this ${dayInWords(p.awarded_on)}, at ${esc(UNI_ADDRESS.split(',')[0])}, Sikkim.</div>
    <div class="sign l"><img src="${SIGNATURE_URL}" alt=""/><i></i>Registrar</div>
    <div class="sign r"><i></i>Vice-Chancellor</div>
  </div>`
}

export function openHonoraryCertificate(p, photo) {
  openWindow(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"/>
  <title>${esc(`Honorary Ph.D. — ${p.full_name || ''}`)}</title>
  <style>
    @page { size: A4 landscape; margin: 0; }
    * { box-sizing:border-box; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
    html, body { margin:0; padding:0; background:#e5e7eb; }
    .page { position:relative; width:297mm; height:210mm; margin:0 auto 12mm; background:#fffdf8; overflow:hidden; text-align:center;
      font-family:Georgia,'Times New Roman',serif; color:#2b2320; box-shadow:0 4px 20px rgba(0,0,0,.18); }
    .edge { position:absolute; inset:7mm; border:1.4mm solid ${BRAND}; }
    .edge.in { inset:10mm; border:.5mm solid ${GOLD}; }
    .mark { position:absolute; left:50%; top:52%; width:112mm; transform:translate(-50%,-50%); opacity:.05; }
    .no { position:absolute; left:17mm; top:16mm; font-size:10.5pt; }
    .qr { position:absolute; left:17mm; top:23mm; width:25.6mm; height:25.6mm; }
    .qr svg { width:100%; height:100%; display:block; }
    .photo { position:absolute; right:17mm; top:16mm; width:28mm; height:35mm; object-fit:cover; border:.5mm solid ${BRAND}; background:#fff; }
    .body { position:absolute; left:18mm; right:18mm; top:14mm; }
    .logo { height:23mm; display:block; margin:0 auto 1.5mm; }
    .uni { font-size:25pt; font-weight:700; color:${BRAND}; letter-spacing:.03em; line-height:1.1; padding:0 32mm; }
    .estd { font-size:8pt; color:#5b4c45; margin:1.5mm auto 0; width:165mm; line-height:1.35; }
    .head { margin:5mm 0 4.5mm; }
    .head span { display:inline-block; font-size:14pt; font-weight:700; letter-spacing:.16em; text-transform:uppercase; color:${BRAND};
      padding:1.2mm 8mm; border-top:.4mm solid ${GOLD}; border-bottom:.4mm solid ${GOLD}; }
    .line { font-size:14pt; font-style:italic; line-height:1.4; }
    .line b { font-style:normal; }
    .name { font-size:29pt; font-weight:700; margin:1.5mm 0; line-height:1.2; }
    .award { font-size:21pt; font-weight:700; color:${BRAND}; margin:1.5mm 0; line-height:1.2; }
    .name span, .award span { white-space:nowrap; }
    .why { font-size:13pt; font-style:italic; line-height:1.45; width:225mm; margin:1.5mm auto 0; max-height:20mm; }
    .given { position:absolute; left:18mm; right:18mm; bottom:39mm; font-size:12pt; }
    .sign { position:absolute; bottom:16mm; width:62mm; font-size:12pt; font-weight:700; }
    .sign.l { left:24mm; } .sign.r { right:24mm; }
    .sign img { height:13mm; display:block; margin:0 auto; }
    .sign i { display:block; border-top:.3mm solid #2b2320; margin-bottom:1.2mm; }
    @media print { html, body { background:#fff; } .no-print { display:none !important; } .page { margin:0; box-shadow:none; } }
  </style></head>
<body>
  <div class="no-print" style="text-align:center;padding:14px 0 8px;font-family:Arial,sans-serif;">
    <button onclick="window.print()" style="background:${BRAND};color:#fff;border:none;padding:10px 34px;border-radius:6px;font-size:13px;font-weight:700;cursor:pointer;">🖨 Print</button>
    <div style="font-size:11px;color:#555;margin-top:8px;">Print on plain A4 paper, landscape, at 100% scale, margins None, headers and footers off.</div>
  </div>
  ${honoraryCertificateHTML(p, photo)}
<script>
  // A long name or citation is made smaller until it fits its place.
  function shrink(el, over) {
    var size = parseFloat(getComputedStyle(el).fontSize), least = size * 0.45
    while (over() && size > least) { size -= 0.5; el.style.fontSize = size + 'px' }
  }
  function fit() {
    document.querySelectorAll('[data-fit]').forEach(function (e) { shrink(e, function () { return e.offsetWidth > e.parentNode.clientWidth }) })
    document.querySelectorAll('[data-fith]').forEach(function (e) { shrink(e, function () { return e.scrollHeight > e.clientHeight + 1 }) })
  }
  fit(); window.addEventListener('load', fit)
</script>
</body></html>`)
}
