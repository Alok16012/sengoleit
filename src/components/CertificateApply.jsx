import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, FileBadge, Printer } from 'lucide-react'
import Button from './ui/Button'
import Modal from './ui/Modal'
import DateInput from './ui/DateInput'
import { Labeled, FilePick, Choice, Notice, fieldCls } from './ui/FormBits'
import { formatDate } from '../utils/formatDate'
import {
  fetchCertificateOptions, fetchCertificateForm, applyCertificate, uploadFile, rupees, todayLocal, DEFAULT_QR, DEFAULT_UPI,
} from '../utils/certificates'
import { formRows, printApplicationForm, DECLARATION } from '../utils/applicationForm'

// The heading bar of the university's paper form.
const Bar = ({ children, right }) => (
  <div className="flex flex-wrap justify-between gap-x-3 bg-[#a06f12] text-white text-xs font-bold tracking-wide px-3 py-2 rounded-lg"><span>{children}</span>{right && <span>{right}</span>}</div>
)

const BLANK = { mode: 'QR', utr: '', paidBy: '', paidOn: '', remarks: '' }

// Apply Now: the five certificates, and the payment for the chosen one. Used in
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
  // Provisional: the application form — the student's details, as on record,
  // and the declaration.
  const [form, setForm] = useState(null)
  const [agreed, setAgreed] = useState(false)

  const studentId = student?.id
  const load = useCallback(() => fetchCertificateOptions({ student: { id: studentId }, token })
    .then(setInfo).catch(e => setErr(e.message)), [studentId, token])
  useEffect(() => { load() }, [load])

  const printForm = () => { setErr(''); printApplicationForm({ student: { id: studentId }, token }).catch(e => setErr(e.message)) }

  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))
  const dup = pick?.key === 'DUPLICATE_MARKSHEET'
  const late = !!pick?.payment_due             // already issued: only its payment is entered
  const asForm = pick?.key === 'PROVISIONAL' && !late
  const fee = Number(pick?.amount || 0) * (dup ? sems.length : 1)
  const couponsFor = key => (info?.coupons || []).filter(c => c.document === key)
  const coupons = pick ? couponsFor(pick.key) : []
  const used = coupons.find(c => c.id === coupon)
  const discount = Math.min(Math.round(Number(used?.amount || 0)), fee)
  const amount = fee - discount
  const pay = info?.payment || {}

  function open(item) {
    setPick(item); setSems([]); setF(BLANK); setSlip(null); setCoupon(''); setErr(''); setDone(''); setAgreed(false); setForm(null)
    if (item.key === 'PROVISIONAL' && !item.payment_due) {
      fetchCertificateForm({ student: { id: studentId }, token }).then(setForm).catch(e => setErr(e.message))
    }
  }

  async function submit() {
    setErr('')
    if (dup && !sems.length) { setErr('Choose the semester whose marksheet is needed.'); return }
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
      await applyCertificate({ student, token }, { ...f, certificate: pick.key, semesters: dup ? sems : null, slip: url, coupon: used?.id })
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
        {(info.items || []).some(i => i.key === 'PROVISIONAL' && i.application && i.application.status !== 'Rejected') && (
          <Button variant="outline" size="sm" onClick={printForm}><Printer size={13} /> Provisional Application Form</Button>
        )}
        {!info.complete && <Notice tone="warn">Certificates can be applied for once the course is complete — every semester's result declared and passed.</Notice>}
        {(info.items || []).map(i => {
          const a = i.application
          const rejected = a?.status === 'Rejected'
          const due = !!i.payment_due
          const off = !!i.blocked && !due
          return (
            <button key={i.key} type="button" disabled={off} onClick={() => open(i)}
              className="w-full flex items-center gap-3 text-left border border-gray-200 rounded-xl px-4 py-3 enabled:hover:border-[#933d18]/50 enabled:hover:bg-orange-50/30 disabled:bg-gray-50 transition-colors">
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
          <p className="text-center text-base font-black text-[#173553]">APPLICATION FOR PROVISIONAL CERTIFICATE</p>
          <Bar>STUDENT AND ACADEMIC DETAILS</Bar>
          {!form ? (!err && <p className="text-sm text-gray-400 text-center py-3">Loading…</p>) : (
            <div className="grid sm:grid-cols-2 gap-x-6 text-sm">
              {formRows(form).map(([l, v], i, all) => (
                <div key={l} className={`flex gap-3 border-b border-gray-100 py-1.5 ${i === all.length - 1 || l === 'Programme / Course' ? 'sm:col-span-2' : ''}`}>
                  <span className="w-44 shrink-0 text-xs text-gray-500 pt-0.5">{l}</span>
                  <span className="font-semibold text-gray-900 break-words min-w-0">{v || <span className="text-gray-300">—</span>}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] text-gray-500">These details come from the student's record. If something is wrong, have it corrected before applying.</p>
          <Bar right={`Provisional Certificate Fee: ${rupees(fee)}`}>PAYMENT DETAILS</Bar>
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
            <span>{DECLARATION}</span>
          </label>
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
