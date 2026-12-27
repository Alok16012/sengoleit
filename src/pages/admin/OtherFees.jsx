import { useEffect, useState } from 'react'
import { Check, Pencil, Trash2, X } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { Notice, fieldCls } from '../../components/ui/FormBits'
import { CERTIFICATES, certLabel, errorText } from '../../utils/certificates'
import { formatDate } from '../../utils/formatDate'
import { useAuth } from '../../context/AuthContext'

const th = 'font-semibold px-3 py-2.5 whitespace-nowrap'
const dash = <span className="text-gray-300">—</span>

// Fee Management → Other Fee: what each certificate costs, one row at a time
// like the Examination Calendar. Where to pay it (the QR code) is on the
// student's and center's Apply Now form only.
export default function OtherFees() {
  const { may } = useAuth()
  const canEdit = may('fee_management.manage')
  const [fees, setFees] = useState(null)   // { key: { amount, updated_at } } — null amount is not set
  const [edit, setEdit] = useState(null)   // { key, amount }
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)

  useEffect(() => {
    supabase.from('other_fees').select('key, amount, updated_at').then(({ data, error }) => {
      if (error) setMsg({ tone: 'warn', text: errorText(error) })
      setFees(Object.fromEntries((data || []).map(r => [r.key, r])))
    })
  }, [])

  async function store(key, amount) {
    setMsg(null); setBusy(true)
    try {
      const { data, error } = await supabase.from('other_fees')
        .update({ amount, updated_at: new Date().toISOString() }).eq('key', key).select('key, amount, updated_at')
      if (error) throw error
      if (!data?.length) throw new Error('Not saved — your login may not change fees.')
      setFees(p => ({ ...p, [key]: data[0] }))
      setEdit(null)
      setMsg({ tone: 'ok', text: `${certLabel(key)}: ${amount == null ? 'fee removed.' : 'fee saved.'}` })
    } catch (e) { setMsg({ tone: 'error', text: errorText(e) }) }
    setBusy(false)
  }

  function save() {
    const v = String(edit.amount).trim()
    if (v === '' || !(Number(v) >= 0)) { setMsg({ tone: 'error', text: `${certLabel(edit.key)}: enter an amount (0 to give it free).` }); return }
    store(edit.key, Number(v))
  }

  function remove(key) {
    if (confirm(`Remove the ${certLabel(key)} fee? No one can apply for it until a fee is set again.`)) store(key, null)
  }

  if (!fees) return <p className="text-center text-gray-400 text-sm py-20">Loading...</p>

  return (
    <div className="space-y-4">
      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-3 border-b border-gray-100">
          <h3 className="font-bold text-gray-800">Certificate Fees</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 text-gray-500 text-left">
                <th className={th}>Certificate</th>
                <th className={th}>Fee</th>
                <th className={th}>Charged</th>
                <th className={th}>Last Updated</th>
                {canEdit && <th className={th}>Action</th>}
              </tr>
            </thead>
            <tbody>
              {CERTIFICATES.map(([k, l]) => {
                const isSet = fees[k]?.amount != null
                const editing = edit?.key === k
                return (
                  <tr key={k} className={`border-t border-gray-50 ${editing ? 'bg-[#933d18]/5' : ''}`}>
                    <td className="px-3 py-2.5 font-semibold text-gray-700 whitespace-nowrap">{l}</td>
                    <td className="px-3 py-2.5 text-gray-600">
                      {editing
                        ? <input type="number" min="0" autoFocus className={`${fieldCls} max-w-[140px]`} value={edit.amount} placeholder="Amount (₹)"
                          onChange={e => setEdit({ key: k, amount: e.target.value })}
                          onKeyDown={e => { if (e.key === 'Enter' && !busy) save(); if (e.key === 'Escape') setEdit(null) }} />
                        : !isSet ? dash : Number(fees[k].amount) === 0 ? 'Free' : `₹${Number(fees[k].amount).toLocaleString('en-IN')}`}
                    </td>
                    <td className="px-3 py-2.5 text-gray-600 whitespace-nowrap">{k === 'DUPLICATE_MARKSHEET' ? 'Per semester' : 'Per certificate'}</td>
                    <td className="px-3 py-2.5 text-gray-600">{isSet && fees[k].updated_at ? formatDate(fees[k].updated_at) : dash}</td>
                    {canEdit && (
                      <td className="px-3 py-2.5">
                        {editing ? (
                          <div className="flex items-center gap-1">
                            <button onClick={save} disabled={busy}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 px-2.5 py-1.5 rounded-lg disabled:opacity-40">
                              <Check size={12} /> {busy ? 'Saving…' : 'Save'}
                            </button>
                            <button onClick={() => { setEdit(null); setMsg(null) }} disabled={busy} title="Cancel"
                              className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 disabled:opacity-40">
                              <X size={14} />
                            </button>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1">
                            <button onClick={() => { setMsg(null); setEdit({ key: k, amount: isSet ? String(Number(fees[k].amount)) : '' }) }} disabled={!!edit || busy} title="Edit"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg disabled:opacity-40">
                              <Pencil size={12} /> Edit
                            </button>
                            <button onClick={() => remove(k)} disabled={!isSet || !!edit || busy} title="Remove fee"
                              className="p-1.5 rounded-lg text-gray-300 hover:text-red-500 hover:bg-red-50 disabled:opacity-40">
                              <Trash2 size={14} />
                            </button>
                          </div>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="px-5 py-3 text-[11px] text-gray-400 border-t border-gray-50">
          A certificate can be applied for only once its fee is set · Enter 0 to give it free.
        </p>
      </div>
    </div>
  )
}
