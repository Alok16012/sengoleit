import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, FileBadge, Printer } from 'lucide-react'
import Button from './ui/Button'
import Modal from './ui/Modal'
import DateInput from './ui/DateInput'
import { Labeled, FilePick, Choice, Notice, fieldCls } from './ui/FormBits'
import { formatDate } from '../utils/formatDate'
import {
  fetchCertificateOptions, fetchCertificateForm, applyCertificate, documentName, uploadFile, rupees, todayLocal, DEFAULT_QR, DEFAULT_UPI,
} from '../utils/certificates'
import { FORMS, PURPOSES, REASONS, formRows, addressText, cityOf, declarationOf, printApplicationForm } from '../utils/applicationForm'

// The heading bar of the university's paper form.
const Bar = ({ children, right }) => (
  <div className="flex flex-wrap justify-between gap-x-3 bg-[#3a2200] text-white text-xs font-bold tracking-wide px-3 py-2 rounded-lg"><span>{children}</span>{right && <span>{right}</span>}</div>
)

const NO_DETAILS = { postal_address: '', place: '', sets: '1', purpose: '', reason: '', fir: '', doc: '', original_no: '', corrections: [{}, {}, {}] }
const docId = d => `${d.doc_type}:${d.semester}`

const BLANK = { mode: 'QR', utr: '', paidBy: '', paidOn: '', remarks: '' }

// Apply Now: the certificates, and for the chosen one the university's
// application form with its payment. Used in
// the Students list, the center login and — with `token` — the student portal.
export default function CertificateApply({ student, token, onPendingDocs, onApplied }) {
  const [info, setInfo] = useState(null)
  const [pick, setPick] = useState(null)       // the certificate being applied for
  const [sems, setSems] = useState([])         // Duplicate Marksheet
  const [f, setF] = useState(BLANK)
  const [slip, setSlip] = useState(null)
  const [coupon, setCoupon] = useState('')     // center login: a discount coupon of this certificate
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  // The application form: the student's details as on record, what the
  // applicant enters, and the declaration.
  const [form, setForm] = useState(null)
  const [det, setDet] = useState(NO_DETAILS)
  const [agreed, setAgreed] = useState(false)

  const studentId = student?.id
  const load = useCallback(() => fetchCertificateOptions({ student: { id: studentId }, token })
    .then(setInfo).catch(e => setErr(e.message)), [studentId, token])
  useEffect(() => { load() }, [load])

  const printForm = key => { setErr(''); printApplicationForm({ student: { id: studentId }, token }, key).catch(e => setErr(e.message)) }
  const put = (k, v) => { setDet(p => ({ ...p, [k]: v })); setErr('') }

  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))
  const dup = pick?.key === 'DUPLICATE_MARKSHEET'
  const late = !!pick?.payment_due             // already issued: only its payment is entered
  const asForm = !!pick && !late
  const fixing = pick?.key === 'CORRECTION'
  const doc = fixing ? (info?.documents || []).find(d => docId(d) === det.doc) : null
  // Only what this certificate's form asks for.
  const details = !asForm ? null : {
    postal_address: det.postal_address.trim(), place: det.place.trim(),
    ...(pick.key === 'TRANSCRIPT' ? { sets: det.sets, purpose: det.purpose } : {}),
    ...(dup ? { reason: det.reason, ...(det.reason === 'Lost' ? { fir: det.fir.trim() } : {}) } : {}),
    ...(fixing ? {
      doc_type: doc?.doc_type, semester: doc?.semester, original_no: det.original_no.trim(),
      corrections: det.corrections.map(c => ({ particular: (c.particular || '').trim(), wrong: (c.wrong || '').trim(), right: (c.right || '').trim() }))
        .filter(c => c.particular || c.wrong || c.right),
    } : {}),
  }
  const fee = Number(pick?.amount || 0) * (dup ? sems.length : 1)
  const couponsFor = key => (info?.coupons || []).filter(c => c.document === key)
  const coupons = pick ? couponsFor(pick.key) : []
  const used = coupons.find(c => c.id === coupon)
  const discount = Math.min(Math.round(Number(used?.amount || 0)), fee)
  const amount = fee - discount
  const pay = info?.payment || {}

  function open(item) {
    setPick(item); setSems([]); setF(BLANK); setSlip(null); setCoupon(''); setErr(''); setDone(''); setAgreed(false); setForm(null); setDet(NO_DETAILS)
    if (!item.payment_due) {
      fetchCertificateForm({ student: { id: studentId }, token }, item.key)
        .then(d => { setForm(d); setDet(p => (p.place ? p : { ...p, place: cityOf(d?.address) })) }).catch(e => setErr(e.message))
    }
  }

  async function submit() {
    setErr('')
    if (dup && !sems.length) { setErr('Choose the semester whose marksheet is needed.'); return }
    if (asForm) {
      if (dup && !det.reason) { setErr('Choose the reason for applying.'); return }
      if (dup && det.reason === 'Lost' && !details.fir) { setErr('Enter the FIR / police report number and date.'); return }
      if (pick.key === 'TRANSCRIPT' && !/^[1-9]\d?$/.test(det.sets)) { setErr('Enter how many transcript sets are required.'); return }
      if (pick.key === 'TRANSCRIPT' && !det.purpose) { setErr('Choose the purpose of the transcript.'); return }
      if (fixing && !doc) { setErr('Choose the marksheet or certificate to be corrected.'); return }
      if (fixing && (!details.corrections.length || details.corrections.some(c => !c.particular || !c.wrong || !c.right))) {
        setErr('Fill in what is to be corrected: the particular, the entry printed and the correct entry.'); return
      }
      if (!details.postal_address) { setErr('Enter the postal address.'); return }
      if (!details.place) { setErr('Enter the place.'); return }
    }
    if (asForm && !agreed) { setErr('Tick the student declaration.'); return }
    if (amount > 0) {
      if (f.utr.trim().length < 6) { setErr('Enter the UTR / transaction number of the payment.'); return }
      if (!f.paidBy.trim()) { setErr('Enter the name the payment was made from.'); return }
      if (!f.paidOn || f.paidOn > todayLocal()) { setErr('Enter the date of the payment.'); return }
      if (!slip) { setErr('Upload the payment slip.'); return }
    }
    setBusy(true)
    try {
      const url = amount > 0 ? await uploadFile('slip', slip) : null
      await applyCertificate({ student, token }, { ...f, certificate: pick.key, semesters: dup ? sems : null, slip: url, coupon: used?.id, details })
      setDone(late ? `Payment detail of the ${pick.label} sent. The Accounts Department will verify it.` : `${pick.label} applied. ${amount > 0 ? 'The Accounts Department will verify the payment, then it is printed.' : 'It has gone to the Accounts Department.'}`)
      setPick(null)
      await load()
      onApplied?.()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  if (!info) return err ? <Notice>{err}</Notice> : <p className="text-sm text-gray-400 py-6 text-center">Loading…</p>

  if (!pick) {
    return (
      <div className="space-y-2">
        {done && <Notice tone="ok">{done}</Notice>}
        {!info.complete && <Notice tone="warn">Certificates can be applied for once the course is complete — every semester's result declared and passed.</Notice>}
        {(info.items || []).map(i => {
          const a = i.application
          const rejected = a?.status === 'Rejected'
          const due = !!i.payment_due
          const off = !!i.blocked && !due
          return (
            <div key={i.key} className="flex items-stretch gap-2">
            <button type="button" disabled={off} onClick={() => open(i)}
              className="flex-1 min-w-0 flex items-center gap-3 text-left border border-gray-200 rounded-xl px-4 py-3 enabled:hover:border-[#933d18]/50 enabled:hover:bg-orange-50/30 disabled:bg-gray-50 transition-colors">
              <FileBadge size={18} className={`shrink-0 ${off ? 'text-gray-300' : 'text-[#933d18]'}`} />
              <span className="flex-1 min-w-0">
                <span className={`block text-sm font-bold ${off ? 'text-gray-500' : 'text-gray-900'}`}>{i.label}</span>
                {i.issued_at
                  ? <span className="block text-[11px] text-emerald-700 mt-0.5">Issued on {formatDate(i.issued_at)}{!due && !rejected && a?.status ? (a.status === 'Pending' ? ' · Payment waiting for verification' : ' · Payment verified') : ''}</span>
                  : i.blocked && info.complete && <span className="block text-[11px] text-gray-500 mt-0.5">{i.blocked}</span>}
                {!off && couponsFor(i.key).length > 0 && <span className="block text-[11px] font-semibold text-emerald-700 mt-0.5">{couponsFor(i.key).length} discount coupon{couponsFor(i.key).length > 1 ? 's' : ''} available</span>}
                {rejected && <span className="block text-[11px] text-red-600 mt-0.5">{due ? 'Payment detail rejected' : 'Last application rejected'}{a.admin_remarks ? `: ${a.admin_remarks}` : ''}</span>}
              </span>
              {due && <span className="text-[11px] font-bold text-[#933d18] border border-[#933d18]/30 bg-white rounded-lg px-2.5 py-1 whitespace-nowrap">Enter Payment Detail</span>}
              {i.amount != null && <span className="text-sm font-bold text-gray-700 whitespace-nowrap">{Number(i.amount) > 0 ? rupees(i.amount) : 'Free'}{i.key === 'DUPLICATE_MARKSHEET' && Number(i.amount) > 0 && <span className="text-[10px] font-semibold text-gray-400"> / semester</span>}</span>}
              {!off && <ChevronRight size={16} className="text-gray-400 shrink-0" />}
            </button>
            {a && !rejected && (
              <button type="button" onClick={() => printForm(i.key)} title={`Print the application form — ${i.label}`}
                className="shrink-0 flex flex-col items-center justify-center gap-0.5 px-3 border border-gray-200 rounded-xl text-[10px] font-semibold text-[#933d18] hover:bg-orange-50/40"><Printer size={15} /> Form</button>
            )}
            </div>
          )
        })}
        {onPendingDocs && info.complete && (info.items || []).some(i => i.key === 'MIGRATION_TC' && /hard copy/i.test(i.blocked || '')) && (
          <Button variant="outline" size="sm" onClick={onPendingDocs}>Send it from Pending Documents</Button>
        )}
        {err && <Notice>{err}</Notice>}
      </div>
    )
  }

  const bank = [['Account Name', pay.account_name], ['Account No', pay.account_no], ['IFSC', pay.ifsc], ['Bank', pay.bank_name], ['Branch', pay.branch]].filter(([, v]) => v)

  return (
    <div className="space-y-4">
      <button type="button" onClick={() => { setPick(null); setErr('') }} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-[#933d18]"><ArrowLeft size={13} /> All certificates</button>
      <div className="flex items-center justify-between bg-[#933d18]/5 rounded-xl px-4 py-3">
        <span className="text-sm font-bold text-gray-800">{pick.label}</span>
        <span className="text-right">
          {discount > 0 && <span className="block text-[11px] text-gray-500"><s>{rupees(fee)}</s> − {rupees(discount)} coupon</span>}
          <span className="text-lg font-black text-[#933d18]">{amount > 0 || dup || discount > 0 ? rupees(amount) : 'Free'}</span>
        </span>
      </div>

      {asForm && (
        <>
          <p className="text-center text-base font-black text-gray-900">{FORMS[pick.key].title}</p>
          <Bar>STUDENT AND ACADEMIC DETAILS</Bar>
          {!form ? (!err && <p className="text-sm text-gray-400 text-center py-3">Loading…</p>) : (
            <div className="grid sm:grid-cols-2 gap-x-6 text-sm">
              {formRows(pick.key, form, { semesters: sems, details }).filter(r => !r.input).map(({ l, v }) => (
                <div key={l} className={`flex gap-3 border-b border-gray-100 py-1.5 ${/^Programme|Address/.test(l) ? 'sm:col-span-2' : ''}`}>
                  <span className="w-44 shrink-0 text-xs text-gray-500 pt-0.5">{l}</span>
                  <span className="font-semibold text-gray-900 break-words min-w-0">{v || <span className="text-gray-300">—</span>}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] text-gray-500">These details come from the student's record. If something is wrong, have it corrected before applying.</p>
        </>
      )}

      {dup && (
        <div>
          <p className="text-[11px] font-semibold text-gray-500 mb-1.5">Which semester's marksheet? <span className="text-red-500">*</span></p>
          <div className="flex flex-wrap gap-2">
            {(info.marksheets || []).map(n => (
              <label key={n} className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${sems.includes(n) ? 'border-[#933d18] bg-[#933d18]/5 text-[#933d18]' : 'border-gray-200 text-gray-600'}`}>
                <input type="checkbox" className="accent-[#933d18]" checked={sems.includes(n)}
                  onChange={() => setSems(p => (p.includes(n) ? p.filter(x => x !== n) : [...p, n]))} />
                Semester {n}
              </label>
            ))}
          </div>
        </div>
      )}

      {asForm && (
        <>
          {dup && (
            <div className="grid sm:grid-cols-2 gap-3">
              <Labeled label="Reason for Applying" required>
                <select className={fieldCls} value={det.reason} onChange={e => put('reason', e.target.value)}>
                  <option value="">Choose…</option>{REASONS.map(r => <option key={r}>{r}</option>)}
                </select>
              </Labeled>
              {det.reason === 'Lost' && <Labeled label="FIR / Police Report No. & Date" required><input className={fieldCls} value={det.fir} onChange={e => put('fir', e.target.value)} /></Labeled>}
            </div>
          )}
          {pick.key === 'TRANSCRIPT' && (
            <>
              <Bar>TRANSCRIPT DETAILS</Bar>
              <div className="grid sm:grid-cols-2 gap-3">
                <Labeled label="No. of Transcript Sets Required" required><input type="number" min="1" max="99" className={fieldCls} value={det.sets} onChange={e => put('sets', e.target.value)} /></Labeled>
                <Labeled label="Purpose" required>
                  <select className={fieldCls} value={det.purpose} onChange={e => put('purpose', e.target.value)}>
                    <option value="">Choose…</option>{PURPOSES.map(p => <option key={p}>{p}</option>)}
                  </select>
                </Labeled>
              </div>
            </>
          )}
          {fixing && (
            <>
              <Bar>CORRECTION REQUIRED</Bar>
              <div className="grid sm:grid-cols-2 gap-3">
                <Labeled label="Document to be Corrected" required>
                  <select className={fieldCls} value={det.doc} onChange={e => {
                    const d = (info.documents || []).find(x => docId(x) === e.target.value)
                    setDet(p => ({ ...p, doc: e.target.value, original_no: d?.no || '' })); setErr('')
                  }}>
                    <option value="">Choose…</option>{(info.documents || []).map(d => <option key={docId(d)} value={docId(d)}>{documentName(d)}</option>)}
                  </select>
                </Labeled>
                <Labeled label="Original Marksheet / Certificate No."><input className={fieldCls} value={det.original_no} onChange={e => put('original_no', e.target.value)} /></Labeled>
              </div>
              {det.corrections.map((c, i) => (
                <div key={i} className="grid sm:grid-cols-3 gap-2">
                  {[['particular', 'Particular (Name / Father / Marks…)'], ['wrong', 'Incorrect entry (printed)'], ['right', 'Correct entry (required)']].map(([k, l]) => (
                    <input key={k} className={fieldCls} aria-label={`${l} ${i + 1}`} placeholder={`${i + 1}. ${l}`} value={c[k] || ''}
                      onChange={e => put('corrections', det.corrections.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} />
                  ))}
                </div>
              ))}
            </>
          )}
          <Labeled label="Postal Address (with PIN Code)" required>
            <textarea rows={3} maxLength={300} className={fieldCls} value={det.postal_address} onChange={e => put('postal_address', e.target.value)}
              placeholder="House / street, village or city, post office, district, state, PIN code" />
          </Labeled>
          {form && addressText(form.address) && (
            <button type="button" onClick={() => put('postal_address', addressText(form.address))} className="block !mt-1 text-xs font-semibold text-[#933d18] hover:underline">Same as the correspondence address</button>
          )}
          <Bar right={`${FORMS[pick.key].name} Fee: ${discount > 0 ? `${rupees(fee)} − ${rupees(discount)} coupon = ${rupees(amount)}` : rupees(fee)}`}>PAYMENT DETAILS</Bar>
        </>
      )}

      {coupons.length > 0 && (
        <Labeled label="Discount Coupon">
          <select className={fieldCls} value={coupon} onChange={e => setCoupon(e.target.value)}>
            <option value="">Do not use a coupon</option>
            {coupons.map(c => <option key={c.id} value={c.id}>{c.code} — {rupees(c.amount)} off</option>)}
          </select>
        </Labeled>
      )}
      {discount > 0 && amount === 0 && !(dup && !sems.length) && <Notice tone="ok">The coupon covers the whole fee. No payment is needed.</Notice>}

      {amount > 0 && (
        <>
          {bank.length > 0 && <div className="grid grid-cols-2 gap-2">
            <Choice on={f.mode === 'QR'} onClick={() => setF(p => ({ ...p, mode: 'QR' }))} title="QR Code" text="Scan and pay by any UPI app" />
            <Choice on={f.mode === 'BANK'} onClick={() => setF(p => ({ ...p, mode: 'BANK' }))} title="Bank Account" text="Deposit or transfer to the account" />
          </div>}
          <p className="text-sm font-bold text-gray-900">Where to Pay</p>
          <div className="grid sm:grid-cols-[180px_1fr] gap-4">
            {f.mode === 'QR' ? (
              <div className="text-center">
                <img src={pay.qr_url || DEFAULT_QR} alt="University UPI QR code" className="w-full max-w-[180px] mx-auto rounded-xl border border-gray-200" />
                <p className="mt-1.5 text-[11px] text-gray-500 break-all">UPI ID: <b className="text-gray-800">{pay.upi_id || (pay.qr_url ? '—' : DEFAULT_UPI)}</b></p>
              </div>
            ) : (
              <div className="bg-gray-50 rounded-xl p-3 text-xs space-y-2 h-fit">
                {bank.map(([l, v]) => <p key={l}><span className="block text-gray-400">{l}</span><b className="text-gray-800 break-all">{v}</b></p>)}
              </div>
            )}
            <div className="space-y-3">
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">{late
                ? <>This certificate was issued on {formatDate(pick.issued_at)}. Fill in the payment of <b>{rupees(amount)}</b> made for it and upload the slip. If it has not been paid yet, pay it here first.</>
                : <>Pay exactly <b>{rupees(amount)}</b>, then fill in the payment details and upload the slip.</>}</p>
              <Labeled label="UTR / Transaction No." required><input className={fieldCls} value={f.utr} onChange={set('utr')} placeholder="From the UPI app or bank slip" /></Labeled>
              <div className="grid grid-cols-2 gap-3">
                <Labeled label="Paid By (Name)" required><input className={fieldCls} value={f.paidBy} onChange={set('paidBy')} /></Labeled>
                <Labeled label="Payment Date" required><DateInput value={f.paidOn} onChange={set('paidOn')} /></Labeled>
              </div>
              <Labeled label="Payment Slip" required><FilePick file={slip} onPick={setSlip} /></Labeled>
            </div>
          </div>
        </>
      )}
      <Labeled label="Remarks (optional)"><input className={fieldCls} value={f.remarks} onChange={set('remarks')} /></Labeled>
      {asForm && (
        <>
          <Bar>STUDENT DECLARATION</Bar>
          <label className="flex items-start gap-2 text-sm text-gray-700 cursor-pointer">
            <input type="checkbox" className="accent-[#933d18] mt-1" checked={agreed} onChange={e => { setAgreed(e.target.checked); setErr('') }} />
            <span>{declarationOf(pick.key)}</span>
          </label>
          <div className="max-w-xs"><Labeled label="Place" required><input className={fieldCls} value={det.place} maxLength={80} onChange={e => put('place', e.target.value)} /></Labeled></div>
        </>
      )}
      {err && <Notice>{err}</Notice>}
      <div className="flex justify-end">
        <Button onClick={submit} disabled={busy}>{busy ? 'Submitting…' : late ? 'Submit Payment Detail' : 'Submit Application'}</Button>
      </div>
    </div>
  )
}

export function CertificateApplyModal({ student, onClose, onPendingDocs }) {
  return (
    <Modal isOpen onClose={onClose} title={`Apply Now — ${student.student_name}`} size="lg">
      <CertificateApply student={student} onPendingDocs={onPendingDocs} />
    </Modal>
  )
}
