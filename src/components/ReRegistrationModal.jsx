import { useEffect, useMemo, useState } from 'react'
import { X, RefreshCw, Wallet, CheckCircle2, AlertTriangle } from 'lucide-react'
import Button from './ui/Button'
import { supabase } from '../lib/supabase'
import { formatDate } from '../utils/formatDate'
import {
  nextTerm, termChoices, loadReRegBasis, planReRegistration,
  requestReRegistration, approveReRegistration, rejectReRegistration,
} from '../utils/reRegistration'

const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN')}`

// Re-Registration for one student, into the next term or through several.
//   mode="request" — the centre raises it, and the fee leaves its wallet here
//   mode="review"  — the admin approves (crediting the held fee to the student)
//                    or rejects it (returning the fee to the centre)
export default function ReRegistrationModal({ student, request, mode, onClose, onDone }) {
  const [basis, setBasis] = useState(null)      // course fee + issue dates
  const [wallet, setWallet] = useState(null)    // the centre's balance
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  const term = nextTerm(student)
  // Only the terms that have started; the first one that has not is named below.
  const terms = termChoices(student, basis)
  const choices = terms.filter(c => !c.opensOn)
  const later = basis ? terms.find(c => c.opensOn) : null
  const notOpen = !request && !term.atEnd && !!basis && !choices.length
  const [toN, setToN] = useState(() => (request ? parseInt(request.to_term, 10) : term.current + 1) || term.current + 1)
  const isDecided = !!request && request.status !== 'Pending'
  const alreadyHeld = !!request?.held_at
  const centerId = student.center_id || student.centers?.id || request?.center_id

  useEffect(() => {
    let alive = true
    loadReRegBasis(student)
      .then(b => { if (alive) setBasis(b) })
      .catch(() => { if (alive) setErr('The course fee could not be read. Close this and try again.') })
    if (centerId) {
      supabase.from('centers').select('virtual_balance').eq('id', centerId).maybeSingle()
        .then(({ data }) => { if (alive && data) setWallet(Math.round(Number(data.virtual_balance) || 0)) })
    }
    return () => { alive = false }
  }, [student, centerId])

  const plan = useMemo(() => (basis ? planReRegistration(student, basis, toN) : null), [student, basis, toN])

  // What a request holds, or will: money already out of the wallet is shown as
  // it stands, and so is a decided one — that transaction is done.
  const held = request ? Number(request.fee_amount || 0) : 0
  const short = mode === 'request' && !request && plan && wallet != null && wallet < plan.pay

  async function submit() {
    setBusy(true); setErr('')
    const res = mode === 'request'
      ? await requestReRegistration({ student, toN, quoted: plan.pay, remarks })
      : await approveReRegistration(request)
    setBusy(false)
    if (res?.error) { setErr(res.error.message || 'Could not complete this.'); return }
    onDone?.()
  }

  async function reject() {
    if (!confirm('Reject this re-registration request?')) return
    setBusy(true); setErr('')
    const { error } = await rejectReRegistration(request, remarks)
    setBusy(false)
    if (error) { setErr(error.message); return }
    onDone?.()
  }

  const num = 'px-2 py-2 text-right whitespace-nowrap'

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div className="flex items-center gap-2">
            <RefreshCw size={17} className="text-[#933d18]" />
            <div>
              <h3 className="font-bold text-gray-900 leading-tight">Re-Registration</h3>
              <p className="text-xs text-gray-400">{student.student_name}</p>
            </div>
          </div>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-700"><X size={18} /></button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {term.atEnd && !request ? (
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-800">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>This student is already in the final {term.unit.toLowerCase()} ({term.currentLabel}) of the programme — there is nothing to re-register into.</span>
            </div>
          ) : notOpen ? (
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-800">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>The {later.label} has not started yet. Re-registration for it opens on {formatDate(later.opensOn)}.</span>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="bg-gray-50 rounded-xl p-3">
                  <p className="text-[11px] text-gray-400">Current</p>
                  <p className="text-sm font-bold text-gray-800">{request?.from_term || term.currentLabel}</p>
                </div>
                <div className="bg-[#933d18]/5 rounded-xl p-3">
                  <p className="text-[11px] text-gray-400">Re-register up to</p>
                  {request || choices.length < 2 ? (
                    <p className="text-sm font-bold text-[#933d18]">{request?.to_term || term.nextLabel}</p>
                  ) : (
                    <select value={toN} onChange={e => { setToN(Number(e.target.value)); setErr('') }} disabled={busy}
                      className="w-full bg-white border border-[#933d18]/20 rounded-lg px-2 py-1 text-sm font-bold text-[#933d18] focus:outline-none focus:ring-2 focus:ring-[#933d18]/30">
                      {choices.map(c => <option key={c.n} value={c.n}>{c.label}</option>)}
                    </select>
                  )}
                </div>
                <div className={`rounded-xl p-3 ${short ? 'bg-red-50' : 'bg-gray-50'}`}>
                  <p className="text-[11px] text-gray-400 flex items-center gap-1"><Wallet size={11} /> Center wallet balance</p>
                  <p className={`text-sm font-bold ${short ? 'text-red-700' : 'text-gray-800'}`}>{wallet == null ? '—' : money(wallet)}</p>
                </div>
              </div>

              {!request && later && (
                <p className="text-[11px] text-gray-500">The {later.label} has not started yet — it can be chosen from {formatDate(later.opensOn)}.</p>
              )}

              {isDecided ? (
                <p className="text-sm bg-gray-50 rounded-xl p-3">
                  <span className="text-gray-500">{request.status === 'Approved' ? 'Collected for this re-registration: ' : 'Returned to the centre: '}</span>
                  <span className="font-black text-[#933d18]">{money(held)}</span>
                </p>
              ) : !plan ? (
                <p className="text-sm text-gray-400">Calculating…</p>
              ) : (
                <>
                  <div className="border border-gray-100 rounded-xl overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead className="bg-gray-50 text-gray-500">
                        <tr>
                          <th className="px-2 py-2 text-left font-bold">Semester</th>
                          <th className="px-2 py-2 text-left font-bold whitespace-nowrap">Admit Card Issue Date</th>
                          <th className={`${num} font-bold`}>Total Fee</th>
                          <th className={`${num} font-bold`}>Already Paid</th>
                          <th className={`${num} font-bold`}>Deduct Now</th>
                          <th className={`${num} font-bold`}>Remaining</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100">
                        {plan.rows.map(r => (
                          <tr key={r.sem}>
                            <td className="px-2 py-2 font-semibold text-gray-800 whitespace-nowrap">Semester {r.sem}</td>
                            <td className="px-2 py-2 whitespace-nowrap">
                              {r.issueDate ? formatDate(r.issueDate) : <span className="text-gray-400">Not set</span>}
                              <span className={`ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded ${r.issued ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>{r.pct}%</span>
                            </td>
                            <td className={num}>{money(r.fee)}</td>
                            <td className={`${num} text-gray-500`}>{money(r.already)}</td>
                            <td className={`${num} font-bold text-[#933d18]`}>{money(r.pay)}</td>
                            <td className={`${num} text-gray-500`}>{money(r.remaining)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot className="bg-gray-50 font-bold text-gray-800">
                        <tr>
                          <td className="px-2 py-2" colSpan={2}>Total</td>
                          <td className={num}>{money(plan.fee)}</td>
                          <td className={num}>{money(plan.already)}</td>
                          <td className={`${num} text-[#933d18]`}>{money(plan.pay)}</td>
                          <td className={num}>{money(plan.remaining)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <p className="text-[11px] text-gray-500 leading-relaxed">
                    Admit Card Issue Date has come: 100% of that semester's fee. Not come yet, or not set: 50%, and the remaining fee is collected when that semester's admit card is generated.
                    {plan.sharingPct > 0 && ` Fees shown are after the centre's ${plan.sharingPct}% share.`}
                  </p>
                  {request ? (
                    <div className="bg-[#933d18]/5 rounded-xl p-3 text-sm">
                      <span className="text-gray-600">{alreadyHeld ? 'Already held from the centre\'s wallet: ' : 'To be taken from the centre\'s wallet: '}</span>
                      <span className="font-black text-[#933d18]">{money(held)}</span>
                      {held !== plan.pay && (
                        <p className="text-[11px] text-amber-700 mt-1">
                          Worked out today it is {money(plan.pay)}. {held < plan.pay
                            ? 'The difference stays due and is collected when the admit card is generated.'
                            : 'Anything the student does not owe goes back to the centre\'s wallet on approval.'}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between bg-[#933d18]/5 rounded-xl p-3">
                      <span className="text-sm font-semibold text-gray-700">Total Deduction Amount</span>
                      <span className="text-lg font-black text-[#933d18]">{money(plan.pay)}</span>
                    </div>
                  )}
                  {plan.noFee && !request && (
                    <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                      <span>The course fee of this program is not set in Fee Management, or it could not be read. Re-registration cannot be sent without it.</span>
                    </div>
                  )}
                  {short && (
                    <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
                      <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                      <span>The center's wallet is short by {money(plan.pay - wallet)}. Recharge it, or choose fewer semesters.</span>
                    </div>
                  )}
                </>
              )}

              {request && (
                <p className="text-xs text-gray-500">
                  Requested on {formatDate(request.requested_at)}
                  {request.remarks ? ` · "${request.remarks}"` : ''}
                </p>
              )}

              {mode === 'request' && !request && (
                <div>
                  <label className="block text-[11px] font-semibold text-gray-500 mb-1">Remarks (optional)</label>
                  <input value={remarks} onChange={e => setRemarks(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#933d18]/30"
                    placeholder="Anything the university should know" />
                  <p className="text-[11px] text-gray-400 mt-2">
                    The amount leaves the center's wallet as soon as the request is sent. It comes straight back if the university rejects it.
                  </p>
                </div>
              )}
            </>
          )}

          {err && (
            <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-700">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" /><span>{err}</span>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-4 border-t border-gray-100">
          <Button variant="secondary" size="md" onClick={onClose}>Cancel</Button>
          {mode === 'review' && request && (
            <Button variant="secondary" size="md" onClick={reject} disabled={busy}>Reject</Button>
          )}
          {!(term.atEnd && !request) && !notOpen && (
            <Button variant="primary" size="md" onClick={submit} disabled={busy || short || (mode === 'request' && (!plan || plan.noFee))}>
              <CheckCircle2 size={14} />
              {busy ? 'Working…'
                : mode !== 'review' ? 'Send Request'
                : alreadyHeld ? 'Approve' : 'Approve & Hold Fee'}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
