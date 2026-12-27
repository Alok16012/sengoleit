import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import Button from '../../components/ui/Button'
import { Labeled, FilePick, Notice, fieldCls } from '../../components/ui/FormBits'
import { CERTIFICATES, DEFAULT_QR, DEFAULT_UPI, errorText, uploadFile } from '../../utils/certificates'
import { useAuth } from '../../context/AuthContext'

const BANK = [['account_name', 'Account Name'], ['account_no', 'Account Number'], ['ifsc', 'IFSC Code'], ['bank_name', 'Bank Name'], ['branch', 'Branch']]

// Fee Management → Other Fee: what each certificate costs, and where the
// student or center pays it (shown on the Apply Now form).
export default function OtherFees() {
  const { may } = useAuth()
  const canEdit = may('fee_management.manage')
  const [fees, setFees] = useState(null)   // { key: 'amount' } — '' is not set
  const [pay, setPay] = useState({})
  const [qr, setQr] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    Promise.all([supabase.from('other_fees').select('key, amount'), supabase.from('other_fee_payment').select('*').maybeSingle()])
      .then(([f, p]) => {
        const error = f.error || p.error
        if (error) setMsg({ tone: 'warn', text: errorText(error) })
        setFees(Object.fromEntries((f.data || []).map(r => [r.key, r.amount == null ? '' : String(Number(r.amount))])))
        setPay(p.data || {})
      })
  }, [])

  async function save() {
    setMsg(null)
    for (const [k, l] of CERTIFICATES) {
      const v = String(fees[k] ?? '').trim()
      if (v !== '' && !(Number(v) >= 0)) { setMsg({ tone: 'error', text: `${l}: enter an amount.` }); return }
    }
    setBusy(true)
    try {
      const qr_url = qr ? await uploadFile('slip', qr) : (pay.qr_url || null)
      const clean = Object.fromEntries(['upi_id', ...BANK.map(([k]) => k)].map(k => [k, String(pay[k] || '').trim() || null]))
      const now = new Date().toISOString()
      const out = await Promise.all([
        ...CERTIFICATES.map(([k]) => supabase.from('other_fees')
          .update({ amount: String(fees[k] ?? '').trim() === '' ? null : Number(fees[k]), updated_at: now }).eq('key', k).select('key')),
        supabase.from('other_fee_payment').update({ ...clean, qr_url, updated_at: now }).eq('id', true).select('id'),
      ])
      const error = out.find(r => r.error)?.error
      if (error) throw error
      if (out.some(r => !r.data?.length)) throw new Error('Not saved — your login may not change fees.')
      setPay({ ...pay, ...clean, qr_url }); setQr(null)
      setMsg({ tone: 'ok', text: 'Saved.' })
    } catch (e) { setMsg({ tone: 'error', text: errorText(e) }) }
    setBusy(false)
  }

  if (!fees) return <p className="text-center text-gray-400 text-sm py-20">Loading...</p>
  const put = k => e => { const v = e.target.value; setPay(p => ({ ...p, [k]: v })) }

  return (
    <div className="max-w-5xl space-y-5">
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-5">
        <h3 className="text-sm font-bold text-gray-900">Certificate Fees</h3>
        <p className="text-xs text-gray-500 mt-0.5 mb-4">A certificate can be applied for only once its fee is set. Enter 0 to give it free.</p>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {CERTIFICATES.map(([k, l]) => (
            <Labeled key={k} label={k === 'DUPLICATE_MARKSHEET' ? `${l} (₹, per semester)` : `${l} (₹)`}>
              <input type="number" min="0" className={fieldCls} disabled={!canEdit} value={fees[k] ?? ''} placeholder="Not set"
                onChange={e => { const v = e.target.value; setFees(p => ({ ...p, [k]: v })) }} />
            </Labeled>
          ))}
        </div>
      </div>
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-5">
        <h3 className="text-sm font-bold text-gray-900">Where to Pay</h3>
        <p className="text-xs text-gray-500 mt-0.5 mb-4">Shown to the student or center on the Apply Now form.</p>
        <div className="grid sm:grid-cols-[200px_1fr] gap-6">
          <div>
            <img src={pay.qr_url || DEFAULT_QR} alt="UPI QR code" className="w-full max-w-[200px] rounded-xl border border-gray-200" />
            {canEdit && <div className="mt-3"><FilePick file={qr} onPick={setQr} text="Change QR code" /></div>}
          </div>
          <div className="grid sm:grid-cols-2 gap-4 h-fit">
            <div className="sm:col-span-2"><Labeled label="UPI ID"><input className={fieldCls} disabled={!canEdit} value={pay.upi_id || ''} placeholder={DEFAULT_UPI} onChange={put('upi_id')} /></Labeled></div>
            {BANK.map(([k, l]) => <Labeled key={k} label={l}><input className={fieldCls} disabled={!canEdit} value={pay[k] || ''} onChange={put(k)} /></Labeled>)}
          </div>
        </div>
      </div>
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {canEdit && <div className="flex justify-end"><Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>}
    </div>
  )
}
