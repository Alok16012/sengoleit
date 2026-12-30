import { formatDate, formatDateLong } from './formatDate'

// The Ph.D documents of the Research Dept: what each is called, what the
// Master Panel asks for, and the wording it prints.
//
// `name` is the stored key — reference series, issued numbers and Payment
// Conditions are saved under it — so a document is renamed with `label` only.
//
// ref = the reference series (prefix + next number) under the label the
// document uses; ref2 a second series; date the date of issue. noNextRef hides
// the Next Reference preview for that document; noFormat its Format box (it
// always prints the standard wording).
export const PHD_DOCS = [
  { name: 'Hall Ticket', noFormat: true, fields: [
    { k: 'testDate', label: 'Entrance (Exam) Date' },
    { k: 'testDate2', label: '2nd Sitting Date', optional: true },
    { k: 'examTime', label: 'Exam Time', placeholder: '10.00 a.m. to 01.00 p.m.' },
    { k: 'reportTime', label: 'Reporting Time', placeholder: '09.00 a.m.' },
    { k: 'examCentre', label: 'Examination Centre', placeholder: 'Centre name and full address' },
  ] },
  { name: 'Entrance Certificate', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' },
    { k: 'testDate', label: 'Entrance Test' }, { k: 'testDate2', label: '2nd Sitting Test Date', optional: true }] },
  { name: 'Offer Letter', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] },
  // Its date is asked for each candidate, when the number is generated.
  { name: 'Enrollment Certificate', label: 'Certificate of Provisional Ph.D. Registration', refLabel: 'Provisional Registration No', noNextRef: true, fields: [{ k: 'ref' },
    { k: 'afterDays', label: 'Days after Offer Letter', optional: true, placeholder: 'e.g. 15' }] },
  { name: 'Course Work Completion Marksheet', refLabel: 'S.no', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] },
  { name: 'Allocation of Guide / Supervisor', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] },
  { name: 'Admission Confirmation and Research Proposal', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] },
  { name: 'Thesis Submission Letter', fields: [{ k: 'date', label: 'Date of Issue' }] },
  { name: 'Final Viva - Voce Intimation Letter', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] },
  { name: 'Notification', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] },
  { name: 'Provisional Certificate', refLabel: 'Registration No', ref2Label: 'S.no', fields: [{ k: 'ref' }, { k: 'ref2' }] },
  { name: 'Title of Thesis', label: 'Ph.D. Degree Certificate', refLabel: 'Provisional Registration No', ref2Label: 'S.no', fields: [{ k: 'ref' }, { k: 'ref2' }] },
  { name: 'Compliance Certificate', fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] },
]
// Matched loosely: a name saved in the Master Panel may differ in case or spacing.
const norm = n => String(n || '').trim().replace(/\s+/g, ' ').toLowerCase()
const known = name => PHD_DOCS.find(d => norm(d.name) === norm(name))
// A letter added by name only gets the common pair.
export const docSpec = name => known(name) || { name, fields: [{ k: 'ref' }, { k: 'date', label: 'Date of Issue' }] }
// What a document is CALLED on screen and in print.
export const phdDocLabel = name => known(name)?.label
  || (norm(name) === 'enrollment / id card' ? 'Registration / ID Card' : name)

// Issued from "Further Documents", after the registration number.
export const LATER_PHD_DOCS = PHD_DOCS.slice(3).map(d => d.name)

// What a document still needs before it is complete.
export const missingFields = (name, entry) => {
  const spec = docSpec(name)
  const empty = v => String(v ?? '').trim() === ''
  return spec.fields.filter(f => !f.optional && empty(entry?.[f.k === 'ref' ? 'prefix' : f.k === 'ref2' ? 'prefix2' : f.k]))
    .map(f => f.k === 'ref' ? (spec.refLabel || 'Ref No') : f.k === 'ref2' ? (spec.ref2Label || 'S.no') : f.label)
}

// ── Wording ────────────────────────────────────────────────────────────────
// Written as plain text, the same text the Master Panel's Format box shows:
//   # Heading          the document's title
//   **bold**
//   {Name}             filled in for the candidate (PRINT_FIELDS below)
//   Label | value      a row of the details table
//   1. item            a numbered list
//   an empty line      starts a new paragraph
//   {Signature}        where the Registrar signs; at the end when left out
const UNI = 'Sengol International University'
const DETAILS = `Name of the Scholar | **{Name}**
Father's Name | {Father's Name}
Provisional Registration No. | {Registration No}
Programme | {Programme}
Subject / Specialization | {Specialization}
Session | {Session}`

export const STANDARD_FORMATS = {
  // The ticket's own table stays; this is the note printed under it.
  'Hall Ticket': `**Note:**
**The Photo ID Proof along with the Hall-ticket shall be submitted at the time of reporting at the Examination Centre**`,

  'Offer Letter': `# Ph.D. ADMISSION OFFER LETTER

Name of the Candidate : **{Name}**

**Dear Applicant,**
**Congratulations!**

We are pleased to inform you that you have been provisionally selected for admission to the Ph.D. Programme at ${UNI} based on your performance in the Entrance Test and/or Interview. Your admission is offered subject to the following terms and conditions:

You are requested to confirm your acceptance of this Admission Offer by depositing the prescribed fee within the stipulated time. Payment of the fee may be made through Online Transfer / Demand Draft in favour of "${UNI}", payable at Singtam, Sikkim. Candidates paying through Demand Draft must mention their Name and Application/Enrollment Number on the reverse side of the Demand Draft.

At the time of registration, you are required to produce the following original documents:

1. Admission Offer Letter.
2. Original and self-attested copies of 10th, 12th, Graduation and Master's Degree mark sheets and certificates (NET/JRF/SET/GATE/M.Phil./SLET Certificate, if applicable).
3. Transfer Certificate/Migration Certificate from the last institution attended.
4. Migration Certificate (if the qualifying degree is from another University).
5. No Objection Certificate (NOC) from the Employer/Department, if applicable.

Please note that this admission is purely provisional and is subject to verification of all original documents and fulfilment of the University's eligibility criteria and Ph.D. Regulations.

The University reserves the right to cancel the admission at any stage if any information or document submitted by the candidate is found to be false or misleading.

Your acceptance of this offer shall be deemed as your agreement to abide by the Statutes, Ordinances, Rules, Regulations and decisions of ${UNI}. If you have any queries, please feel free to contact us.

Yours faithfully,

{Signature}

**Note:** Candidates are advised to keep sufficient self-attested copies of all original certificates before submitting them for verification. Original documents will be returned after verification.`,

  'Entrance Certificate': `# Ph.D. ENTRANCE CLEARANCE CERTIFICATE

Name of the Candidate: **{Name}**

**Dear Scholar,**

We are pleased to inform you that, based on your performance in the **Ph.D. Entrance Test** conducted on **{Exam Date}**, you have successfully qualified for admission to the **Ph.D. Programme** of the University.

You are hereby provisionally offered admission, subject to the completion of all admission formalities. To confirm your admission, kindly submit the duly filled application form along with the prescribed documents and applicable fees within **30 days** from the date of issuance of this certificate.

After successful enrolment, you will be required to attend the prescribed **Coursework** as an essential component of the Ph.D. Programme, in accordance with the University regulations.

We congratulate you on your achievement and wish you success in your research journey.

**With best wishes,**

{Signature}`,

  'Enrollment Certificate': `# CERTIFICATE OF PROVISIONAL Ph.D. REGISTRATION

This is to certify that Mr./Ms. **{Name}** is enrolled with ${UNI} as a research scholar in the Doctor of Philosophy (Ph.D.) programme under the Department of {Department}.

Provisional Registration No.: **{Registration No}**

The scholar is required to attend the prescribed coursework classes according to the schedule notified by the University.

{Signature}`,

  'Allocation of Guide / Supervisor': `# ALLOCATION OF GUIDE / SUPERVISOR

${DETAILS}

On the recommendation of the Research Advisory Committee, **{Guide}** has been allocated as the **Research Guide / Supervisor** of the above-named scholar for the Ph.D. Programme.

The scholar shall carry out the research work under the guidance and supervision of the allocated Guide, maintain regular contact, and submit the six-monthly progress reports through the Guide as required by the Ph.D. Regulations of the University.

Any change of Guide / Supervisor shall be made only with the approval of the University.

{Signature}`,

  'Admission Confirmation and Research Proposal': `# ADMISSION CONFIRMATION AND RESEARCH PROPOSAL

${DETAILS}

With reference to your application and the completion of the admission formalities, we are pleased to confirm your admission to the **Ph.D. Programme** of ${UNI}.

You are now required to prepare and submit your **Research Proposal (Synopsis)** in the prescribed format, in consultation with your Research Supervisor, for presentation before the Research Advisory Committee (RAC). The proposal should state the proposed title, objectives, review of literature, research methodology and expected outcome of the research.

The Research Proposal is to be submitted on or before **{Last Date}**. The research work shall formally commence on approval of the proposal by the Committee.

We wish you all success in your research.

{Signature}`,

  'Course Work Completion Marksheet': `# COURSE WORK COMPLETION MARKSHEET

${DETAILS}

This is to certify that the above-named scholar has completed the Ph.D. Course Work prescribed by the University and has secured the following marks:

{Marks Table}

Minimum pass marks in each paper are as per the Ph.D. Regulations of the University. On successful completion of the Course Work the scholar is eligible to proceed with the research work.

{Signature}`,

  'Thesis Submission Letter': `# THESIS SUBMISSION LETTER

${DETAILS}
Title of the Thesis | **{Thesis Title}**

This is to acknowledge that the above-named scholar has submitted the Ph.D. Thesis to the University for evaluation, along with the plagiarism report, the soft copy and the certificate of the Research Guide, as required by the Ph.D. Regulations.

The thesis will now be sent to the examiners appointed by the University. The scholar will be informed of the date of the Final Viva-Voce examination in due course.

{Signature}`,

  'Final Viva - Voce Intimation Letter': `# FINAL VIVA - VOCE INTIMATION LETTER

${DETAILS}
Title of the Thesis | **{Thesis Title}**

We are pleased to inform you that the evaluation reports of your Ph.D. Thesis have been received and found satisfactory. Your **Final Viva-Voce Examination** has accordingly been scheduled as under:

Date | **{Viva Date}**
Time | **{Viva Time}**
Venue | **{Viva Venue}**

You are requested to be present at the venue at least 30 minutes before the scheduled time, with this letter, your identity card and a copy of your thesis, and to prepare a presentation of your research work.

{Signature}`,

  'Notification': `# NOTIFICATION

On the basis of the reports of the examiners and the recommendation of the Board of the Final Viva-Voce Examination, it is hereby notified that the scholar named below has **successfully completed** all the requirements for the award of the degree of **Doctor of Philosophy (Ph.D.)** of ${UNI}.

${DETAILS}
Title of the Thesis | **{Thesis Title}**
Research Guide | **{Guide}**

The degree shall be conferred on the scholar at the ensuing Convocation of the University. This notification is issued with the approval of the competent authority.

{Signature}`,

  'Provisional Certificate': `# PROVISIONAL CERTIFICATE

${DETAILS}
Registration No. | **{Ref No}**
S.No. | **{S No}**
Title of the Thesis | **{Thesis Title}**

This is to certify that the above-named scholar has fulfilled all the requirements prescribed for the degree of **Doctor of Philosophy (Ph.D.)** of ${UNI} and has been found eligible for its award.

The degree will be formally conferred at the next Convocation of the University. This Provisional Certificate is valid until the Degree Certificate is issued.

{Signature}`,

  'Title of Thesis': `# Ph.D. DEGREE CERTIFICATE

Name of the Scholar | **{Name}**
Father's Name | {Father's Name}
Provisional Registration No. | **{Ref No}**
S.No. | **{S No}**
Subject / Specialization | {Specialization}
Title of the Thesis | **{Thesis Title}**

This is to certify that the above-named scholar has fulfilled all the requirements of the Ph.D. Regulations of the University and has been awarded the degree of **Doctor of Philosophy (Ph.D.)** of ${UNI}.

{Signature}`,

  'Compliance Certificate': `# COMPLIANCE CERTIFICATE

${DETAILS}

This is to certify that the above-named scholar has complied with all the requirements of the Ph.D. Regulations of ${UNI}, including the Course Work, the minimum period of research, the pre-submission seminar, the publication requirements and the plagiarism check of the thesis as per the UGC norms.

The scholar is accordingly permitted to submit the Ph.D. Thesis to the University for evaluation.

{Signature}`,
}
export const standardFormat = name => STANDARD_FORMATS[known(name)?.name]
  || `# ${String(name || '').toUpperCase()}\n\n${DETAILS}\n\n{Signature}`

// Facts the database does not hold: asked when the document is issued, and a
// rule to fill in by hand when left blank.
const EXTRAS = [
  { field: 'Last Date', k: 'lastDate', ask: 'Last date to submit the Research Proposal', w: 150 },
  { field: 'Thesis Title', k: 'title', ask: 'Title of the Thesis', w: 260 },
  { field: 'Guide', k: 'guide', ask: "Guide / Supervisor's name", w: 220 },
  { field: 'Viva Date', k: 'vivaDate', ask: 'Viva-Voce date', w: 160 },
  { field: 'Viva Time', k: 'vivaTime', ask: 'Viva-Voce time', w: 160 },
  { field: 'Viva Venue', k: 'vivaVenue', ask: 'Viva-Voce venue', w: 260 },
]
const FACTS = {
  'Name': s => s.student_name,
  "Father's Name": s => s.fathers_name,
  'Registration No': s => s.enrollment_no,
  'Application No': s => s.admission_number,
  'Programme': s => s.programs?.program_name || s.program_name || 'Ph.D.',
  'Stream': s => s.stream,
  'Specialization': s => s.specialization || s.departments?.name,
  // The entry form's "Department of"; a candidate entered before it had the box
  // prints the specialization, as it always did.
  'Department': s => s.department_of || s.specialization || s.departments?.name,
  'Session': s => s.academic_sessions?.session_name || s.session_name || s.academic_year,
}
const LETTER_FACTS = {
  'Ref No': o => o.refNo, 'S No': o => o.ref2, 'Date of Issue': o => o.date,
  'Exam Date': o => o.testDate, 'Exam Time': o => o.examTime, 'Reporting Time': o => o.reportTime, 'Exam Centre': o => o.examCentre,
}
const BLOCK_FIELDS = ['Signature', 'Marks Table']
export const PRINT_FIELDS = [...Object.keys(FACTS), ...Object.keys(LETTER_FACTS), ...EXTRAS.map(e => e.field), ...BLOCK_FIELDS]
const fieldsIn = text => [...String(text || '').matchAll(/\{([^{}\n]+)\}/g)].map(m => m[1].trim())
export const unknownFields = text => [...new Set(fieldsIn(text).filter(f => !PRINT_FIELDS.includes(f)))]
export const extrasIn = text => EXTRAS.filter(e => fieldsIn(text).includes(e.field))

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const has = v => String(v ?? '').trim() !== ''
const rule = (w = 150) => `<span style="display:inline-block;min-width:${w}px;border-bottom:1px solid #000;">&nbsp;</span>`

// "the Department of {Department}" reads "the School of Science" for a name
// that already says what it is.
const NAMED_WHOLE = /^(school|department|faculty|institute|cent(re|er))\b/i
function inline(text, s, o) {
  if (NAMED_WHOLE.test(String(FACTS.Department(s) || '').trim())) text = text.replace(/\bDepartment of (\*\*)?\{\s*Department\s*\}/gi, '$1{Department}')
  return text.split(/(\{[^{}\n]+\})/).map(part => {
    const f = part.match(/^\{(.+)\}$/)?.[1].trim()
    if (f && FACTS[f]) return has(FACTS[f](s)) ? esc(FACTS[f](s)) : '—'
    if (f && LETTER_FACTS[f]) return has(LETTER_FACTS[f](o)) ? esc(LETTER_FACTS[f](o)) : rule()
    const x = f && EXTRAS.find(e => e.field === f)
    if (x) return has(o.extra?.[x.k]) ? esc(String(o.extra[x.k]).trim()) : rule(x.w)
    return esc(part)
  }).join('').replace(/\*\*([\s\S]+?)\*\*/g, '<strong>$1</strong>')
}

function marksTable() {
  const papers = ['Research Methodology', 'Research and Publication Ethics', 'Review of Literature / Subject Specific Paper']
  const cell = 'border:1px solid #000;padding:6px 8px;font-size:12px;color:#000;'
  return `<table style="border-collapse:collapse;width:100%;margin:0 0 14px;">
    <tr><th style="${cell}width:40px;">S.No.</th><th style="${cell}text-align:left;">Paper</th><th style="${cell}width:90px;">Max. Marks</th><th style="${cell}width:110px;">Marks Obtained</th><th style="${cell}width:70px;">Result</th></tr>
    ${papers.map((p, i) => `<tr><td style="${cell}text-align:center;">${i + 1}</td><td style="${cell}">${p}</td><td style="${cell}text-align:center;">100</td><td style="${cell}"></td><td style="${cell}"></td></tr>`).join('')}
    <tr><td style="${cell}" colspan="2"><strong>Total</strong></td><td style="${cell}text-align:center;"><strong>300</strong></td><td style="${cell}"></td><td style="${cell}"></td></tr>
  </table>`
}

// Sizes of each letter: s font size, lh line height (a list = one per paragraph), gap after a paragraph,
// title [size, space above, space below], sign the space above the signature.
const LAYOUT = {
  'Offer Letter': { s: 12.5, lh: 1.5, gap: 9, title: [16, 0, 14], sign: 6 },
  'Entrance Certificate': { s: 13, lh: 1.6, gap: 14, title: [15.5, 54, 26], sign: 30 },
  // As on the University's own certificate.
  'Enrollment Certificate': { s: 18.7, lh: [2.3, 2.3, 1.72], gap: 57, title: [18.7, 44, 53], titleItalic: true, sign: 166, align: 'left' },
  'Hall Ticket': { s: 13, lh: 1.45, gap: 6, title: [14, 0, 6], align: 'left' },
}
const COMMON = { s: 12.5, lh: 1.55, gap: 10, title: [15.5, 6, 16], sign: 26 }

// The body of a letter as HTML. `signature` is the Registrar's block; left out
// (the Hall Ticket prints its own) nothing is added.
export function renderFormat(name, text, s, o, signature) {
  const L = LAYOUT[known(name)?.name] || COMMON
  const body = has(text) ? text : standardFormat(name)
  let signed = false, paragraphs = 0
  const lineHeight = i => (Array.isArray(L.lh) ? L.lh[Math.min(i, L.lh.length - 1)] : L.lh)
  const html = body.replace(/\r/g, '').split(/\n[ \t]*\n+/).map(b => b.replace(/^\n+|\s+$/g, '')).filter(has).map(block => {
    const lines = block.split('\n').map(x => x.trim()).filter(Boolean)
    if (lines[0].startsWith('#')) {
      return `<div style="text-align:center;margin:${L.title[1]}px 0 ${L.title[2]}px;"><span style="font-size:${L.title[0]}px;font-weight:700;color:#000;text-decoration:underline;${L.titleItalic ? 'font-style:italic;' : ''}">${lines.map(x => inline(x.replace(/^#+\s*/, ''), s, o)).join('<br/>')}</span></div>`
    }
    if (block.trim() === '{Signature}') {
      if (!signature) return ''
      signed = true
      return `<div style="margin-top:${L.sign}px;">${signature}</div>`
    }
    if (block.trim() === '{Marks Table}') return marksTable()
    if (lines.every(x => x.includes(' | '))) {
      const td = `font-size:${L.s}px;color:#000;padding:3px 0;vertical-align:top;`
      return `<table style="border-collapse:collapse;margin:0 0 14px;">${lines.map(x => {
        const at = x.indexOf(' | ')
        return `<tr><td style="width:190px;font-weight:700;${td}">${inline(x.slice(0, at), s, o)}</td><td style="${td}">: &nbsp;${inline(x.slice(at + 3), s, o)}</td></tr>`
      }).join('')}</table>`
    }
    if (lines.every(x => /^\d+[.)]\s/.test(x))) {
      return `<ol style="font-size:${L.s}px;color:#000;line-height:${lineHeight(9)};margin:0 0 ${L.gap}px 22px;padding:0;">${lines.map(x => `<li style="margin-bottom:4px;">${inline(x.replace(/^\d+[.)]\s+/, ''), s, o)}</li>`).join('')}</ol>`
    }
    // Anything after the signature is a footnote.
    const small = signed
    return `<p style="font-size:${small ? 11 : L.s}px;color:#000;line-height:${small ? 1.45 : lineHeight(paragraphs++)};margin:${small ? 12 : 0}px 0 ${L.gap}px;text-align:${L.align || 'justify'};">${lines.map(x => inline(x, s, o)).join('<br/>')}</p>`
  }).join('')
  return html + (signature && !signed ? `<div style="margin-top:${L.sign ?? 26}px;">${signature}</div>` : '')
}

// ── Saved settings ─────────────────────────────────────────────────────────
// The wording a session prints: its own, else the All Sessions one, else ''
// (= the standard wording).
export const savedFormat = (letters, session, name) => {
  const of = key => letters.find(l => l.name === name && (l.session || '') === key)?.format || ''
  return of(session || '') || of('')
}

// The dates and wording of a letter, for the print functions. The entrance exam
// runs twice for one session; `sitting` says which date the candidate got.
export function letterPrintOptions(letter, sitting = 1) {
  const testDate = sitting === 2 ? letter.testDate2 : letter.testDate
  return {
    date: letter.date ? formatDate(letter.date) : undefined,
    // Reads inside a sentence, so spell the month: 15-June-2026.
    testDate: testDate ? formatDateLong(testDate) : undefined,
    examTime: letter.examTime || undefined,
    reportTime: letter.reportTime || undefined,
    examCentre: letter.examCentre || undefined,
  }
}
