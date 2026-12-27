import { useCallback, useEffect, useState } from 'react'
import { ArrowLeft, ChevronRight, FileBadge } from 'lucide-react'
import Button from './ui/Button'
import Modal from './ui/Modal'
import DateInput from './ui/DateInput'
import { Labeled, FilePick, Choice, Notice, fieldCls } from './ui/FormBits'
import { formatDate } from '../utils/formatDate'
import {
  fetchCertificateOptions, applyCertificate, uploadFile, rupees, todayLocal, DEFAULT_QR, DEFAULT_UPI,
} from '../utils/certificates'

const BLANK = { mode: 'QR', utr: '', paidBy: '', paidOn: '', remarks: '' }

// Apply Now: the five certificates, and the payment for the chosen one. Used in
// the Students list, the center login and — with `token` — the student portal.
export default function CertificateApply({ student, token, onPendingDocs, onApplied }) {
  const [info, setInfo] = useState(null)
  const [pick, setPick] = useState(null)       // the certificate being applied for
  const [sems, setSems] = useState([])         // Duplicate Marksheet
  const [f, setF] = useState(BLANK)
  const [slip, setSlip] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')

  const studentId = student?.id
  const load = useCallback(() => fetchCertificateOptions({ student: { id: studentId }, token })
    .then(setInfo).catch(e => setErr(e.message)), [studentId, token])
  useEffect(() => { load() }, [load])

  const set = k => e => setF(p => ({ ...p, [k]: e.target.value }))
  const dup = pick?.key === 'DUPLICATE_MARKSHEET'
  const amount = Number(pick?.amount || 0) * (dup ? sems.length : 1)
  const pay = info?.payment || {}

  function open(item) {
    setPick(item); setSems([]); setF(BLANK); setSlip(null); setErr(''); setDone('')
  }

  async function submit() {
    setErr('')
    if (dup && !sems.length) { setErr('Choose the semester whose marksheet is needed.'); return }
    if (amount > 0) {
      if (f.utr.trim().length < 6) { setErr('Enter the UTR / transaction number of the payment.'); return }
      if (!f.paidBy.trim()) { setErr('Enter the name the payment was made from.'); return }
      if (!f.paidOn || f.paidOn > todayLocal()) { setErr('Enter the date of the payment.'); return }
      if (!slip) { setErr('Upload the payment slip.'); return }
    }
    setBusy(true)
    try {
      const url = amount > 0 ? await uploadFile('slip', slip) : null
      await applyCertificate({ student, token }, { ...f, certificate: pick.key, semesters: dup ? sems : null, slip: url })
      setDone(`${pick.label} applied. ${amount > 0 ? 'The Accounts Department will verify the payment, then it is printed.' : 'It has gone to the Accounts Department.'}`)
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
          return (
            <button key={i.key} type="button" disabled={!!i.blocked} onClick={() => open(i)}
              className="w-full flex items-center gap-3 text-left border border-gray-200 rounded-xl px-4 py-3 enabled:hover:border-[#933d18]/50 enabled:hover:bg-orange-50/30 disabled:bg-gray-50 transition-colors">
              <FileBadge size={18} className={`shrink-0 ${i.blocked ? 'text-gray-300' : 'text-[#933d18]'}`} />
              <span className="flex-1 min-w-0">
                <span className={`block text-sm font-bold ${i.blocked ? 'text-gray-500' : 'text-gray-900'}`}>{i.label}</span>
                {i.issued_at
                  ? <span className="block text-[11px] text-emerald-700 mt-0.5">Issued on {formatDate(i.issued_at)}</span>
                  : i.blocked && info.complete && <span className="block text-[11px] text-gray-500 mt-0.5">{i.blocked}</span>}
                {rejected && <span className="block text-[11px] text-red-600 mt-0.5">Last application rejected{a.admin_remarks ? `: ${a.admin_remarks}` : ''}</span>}
              </span>
              {i.amount != null && <span className="text-sm font-bold text-gray-700 whitespace-nowrap">{Number(i.amount) > 0 ? rupees(i.amount) : 'Free'}{i.key === 'DUPLICATE_MARKSHEET' && Number(i.amount) > 0 && <span className="text-[10px] font-semibold text-gray-400"> / semester</span>}</span>}
              {!i.blocked && <ChevronRight size={16} className="text-gray-400 shrink-0" />}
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
        <span className="text-lg font-black text-[#933d18]">{amount > 0 || dup ? rupees(amount) : 'Free'}</span>
      </div>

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

      {amount > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Choice on={f.mode === 'QR'} onClick={() => setF(p => ({ ...p, mode: 'QR' }))} title="QR Code" text="Scan and pay by any UPI app" />
            <Choice on={f.mode === 'BANK'} onClick={() => setF(p => ({ ...p, mode: 'BANK' }))} title="Bank Account" text="Deposit or transfer to the account" />
          </div>
          <div className="grid sm:grid-cols-[180px_1fr] gap-4">
            {f.mode === 'QR' ? (
              <div className="text-center">
                <img src={pay.qr_url || DEFAULT_QR} alt="University UPI QR code" className="w-full max-w-[180px] mx-auto rounded-xl border border-gray-200" />
                <p className="mt-1.5 text-[11px] text-gray-500 break-all">UPI ID: <b className="text-gray-800">{pay.upi_id || (pay.qr_url ? '—' : DEFAULT_UPI)}</b></p>
              </div>
            ) : (
              <div className="bg-gray-50 rounded-xl p-3 text-xs space-y-2 h-fit">
                {bank.length ? bank.map(([l, v]) => <p key={l}><span className="block text-gray-400">{l}</span><b className="text-gray-800 break-all">{v}</b></p>)
                  : <p className="text-gray-500">The university has not added its bank account yet. Pay by QR code.</p>}
              </div>
            )}
            <div className="space-y-3">
              <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">Pay exactly <b>{rupees(amount)}</b>, then fill in the payment details and upload the slip.</p>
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
      {err && <Notice>{err}</Notice>}
      <div className="flex justify-end">
        <Button onClick={submit} disabled={busy}>{busy ? 'Submitting…' : 'Submit Application'}</Button>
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
