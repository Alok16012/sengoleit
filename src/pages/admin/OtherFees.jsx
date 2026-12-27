import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import Button from '../../components/ui/Button'
import { Labeled, Notice, fieldCls } from '../../components/ui/FormBits'
import { CERTIFICATES, errorText } from '../../utils/certificates'
import { useAuth } from '../../context/AuthContext'

// Fee Management → Other Fee: what each certificate costs. Where to pay it (the
// QR code) is on the student's and center's Apply Now form only.
export default function OtherFees() {
  const { may } = useAuth()
  const canEdit = may('fee_management.manage')
  const [fees, setFees] = useState(null)   // { key: 'amount' } — '' is not set
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    supabase.from('other_fees').select('key, amount').then(({ data, error }) => {
      if (error) setMsg({ tone: 'warn', text: errorText(error) })
      setFees(Object.fromEntries((data || []).map(r => [r.key, r.amount == null ? '' : String(Number(r.amount))])))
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
      const now = new Date().toISOString()
      const out = await Promise.all(
        CERTIFICATES.map(([k]) => supabase.from('other_fees')
          .update({ amount: String(fees[k] ?? '').trim() === '' ? null : Number(fees[k]), updated_at: now }).eq('key', k).select('key')))
      const error = out.find(r => r.error)?.error
      if (error) throw error
      if (out.some(r => !r.data?.length)) throw new Error('Not saved — your login may not change fees.')
      setMsg({ tone: 'ok', text: 'Saved.' })
    } catch (e) { setMsg({ tone: 'error', text: errorText(e) }) }
    setBusy(false)
  }

  if (!fees) return <p className="text-center text-gray-400 text-sm py-20">Loading...</p>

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
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      {canEdit && <div className="flex justify-end"><Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button></div>}
    </div>
  )
}
