import { useEffect, useState } from 'react'
import { Sparkles, Copy, Pencil, Trash2 } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import Button from '../ui/Button'
import { Labeled, Notice, fieldCls } from '../ui/FormBits'
import { CERTIFICATES, certLabel, isMissing, rupees } from '../../utils/certificates'
import { formatDate } from '../../utils/formatDate'
import { useAuth } from '../../context/AuthContext'

// Coupon Management → Others: discount coupons a center uses in Apply Now, each
// for one certificate (add_certificate_coupons_and_late_payment.sql).

export function DocumentCouponForm({ centers, onCreated, onClose }) {
  const [f, setF] = useState({ superId: '', center: '', document: '', amount: '', qty: '1' })
  const [fees, setFees] = useState({})
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [made, setMade] = useState(null)
  const set = k => e => { setF(p => ({ ...p, [k]: e.target.value, ...(k === 'superId' ? { center: '' } : {}) })); setErr('') }

  // Only shown beside the names; the database checks the discount against it.
  useEffect(() => {
    supabase.from('other_fees').select('key, amount').then(({ data }) => setFees(Object.fromEntries((data || []).map(x => [x.key, Number(x.amount) || 0]))))
  }, [])

  const amount = Number(f.amount), qty = Number(f.qty), fee = fees[f.document]
  const center = centers.find(c => c.id === f.center)

  async function create() {
    const bad = !f.center ? 'Choose the center.'
      : !f.document ? 'Choose the document.'
        : !(Number.isInteger(amount) && amount >= 1) ? 'Enter the discount in whole rupees.'
          : fee && amount > fee ? `The discount cannot be more than the fee of this document (${rupees(fee)}).`
            : !(Number.isInteger(qty) && qty >= 1 && qty <= 500) ? 'Quantity must be between 1 and 500.' : ''
    if (bad) { setErr(bad); return }
    setBusy(true); setErr('')
    const { data, error } = await supabase.rpc('admin_create_document_coupons', { p_center_id: f.center, p_document: f.document, p_face_value: amount, p_quantity: qty })
    setBusy(false)
    if (error) {
      setErr(isMissing(error) ? 'This needs a database update — run add_certificate_coupons_and_late_payment.sql in Supabase → SQL Editor.' : error.message)
      return
    }
    setMade(data || [])
    onCreated()
  }

  if (made) {
    return (
      <div className="max-w-xl space-y-4">
        <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-5">
          <p className="text-[11px] font-bold uppercase tracking-widest text-gray-500 text-center">{made.length} Coupon{made.length === 1 ? '' : 's'} Created</p>
          <p className="text-sm text-gray-600 text-center mt-1">{rupees(amount)} off each · {certLabel(f.document)} · {center?.center_name}</p>
          <div className="mt-3 max-h-56 overflow-y-auto space-y-1.5">
            {made.map(r => (
              <div key={r.id} className="flex items-center justify-between gap-2 bg-white border border-emerald-100 rounded-lg px-3 py-2">
                <span className="font-mono font-bold text-gray-900 tracking-wide">{r.coupon_code}</span>
                <button onClick={() => navigator.clipboard?.writeText(r.coupon_code)} title="Copy code" className="text-gray-400 hover:text-emerald-700"><Copy size={14} /></button>
              </div>
            ))}
          </div>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" className="flex-1 justify-center" onClick={() => { setMade(null); setF(p => ({ ...p, document: '', amount: '', qty: '1' })) }}>Generate More</Button>
          <Button className="flex-1 justify-center" onClick={onClose}>Back to List</Button>
        </div>
      </div>
    )
  }

  const code = c => (c.center_code ? ` (${c.center_code})` : '')
  return (
    <div className="max-w-xl space-y-4 bg-white border border-gray-200 rounded-2xl p-5">
      <Labeled label="Super Center">
        <select className={fieldCls} value={f.superId} onChange={set('superId')}>
          <option value="">All Super Centers</option>
          {centers.filter(c => c.center_type === 'super_center').map(c => <option key={c.id} value={c.id}>{c.center_name}{code(c)}</option>)}
        </select>
      </Labeled>
      <Labeled label="Center" required>
        <select className={fieldCls} value={f.center} onChange={set('center')}>
          <option value="">Select a center…</option>
          {centers.filter(c => !f.superId || c.super_center_id === f.superId || c.id === f.superId).map(c => (
            <option key={c.id} value={c.id}>{c.center_name}{code(c)}{c.center_type === 'super_center' ? ' — Super Center' : ''}</option>
          ))}
        </select>
      </Labeled>
      <Labeled label="Document" required>
        <select className={fieldCls} value={f.document} onChange={set('document')}>
          <option value="">Select a document…</option>
          {CERTIFICATES.map(([k, l]) => <option key={k} value={k}>{l}{fees[k] ? ` — fee ${rupees(fees[k])}${k === 'DUPLICATE_MARKSHEET' ? ' / semester' : ''}` : ''}</option>)}
        </select>
      </Labeled>
      <div className="grid grid-cols-2 gap-3">
        <Labeled label="Discount (₹)" required><input type="number" min="1" className={fieldCls} value={f.amount} onChange={set('amount')} placeholder="E.g. 500" /></Labeled>
        <Labeled label="Quantity" required><input type="number" min="1" max="500" className={fieldCls} value={f.qty} onChange={set('qty')} /></Labeled>
      </div>
      <p className="text-xs text-gray-500">
        One coupon takes the discount off one application of this document, in Apply Now of the center login. It is not shown on the student portal.
        {fee > 0 && amount > 0 && amount <= fee && <> The center then pays <b>{rupees(fee - amount)}</b> instead of {rupees(fee)}{f.document === 'DUPLICATE_MARKSHEET' ? ' for one semester' : ''}.</>}
      </p>
      {err && <Notice>{err}</Notice>}
      <div className="flex gap-3">
        <Button className="flex-1 justify-center" onClick={create} disabled={busy}><Sparkles size={14} /> {busy ? 'Generating…' : 'Generate Coupons'}</Button>
        <Button variant="outline" className="flex-1 justify-center" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  )
}

const HEAD = ['Code', 'Center', 'Document', 'Discount', 'Generated', 'Status', 'Action']

export function DocumentCouponTable({ rows, empty, usedCell, onEdit, onDelete }) {
  const { may } = useAuth()
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="bg-[#933d18] text-left">
          {HEAD.map(h => <th key={h} className="px-5 py-3 text-xs font-semibold text-white uppercase tracking-wide">{h}</th>)}
        </tr>
      </thead>
      <tbody>
        {rows.length === 0 ? <tr><td colSpan={HEAD.length} className="px-4 py-12 text-center text-gray-400">{empty}</td></tr> : rows.map((c, i) => (
          <tr key={c.id} className={`border-b border-gray-50 hover:bg-gray-50 transition-colors ${i % 2 ? 'bg-gray-50/50' : ''}`}>
            <td className="px-5 py-3.5">
              <div className="flex items-center gap-2">
                <span className="font-mono text-sm font-bold text-gray-800 tracking-wide">{c.coupon_code}</span>
                <button onClick={() => navigator.clipboard?.writeText(c.coupon_code)} title="Copy code" className="text-gray-300 hover:text-[#933d18]"><Copy size={13} /></button>
              </div>
            </td>
            <td className="px-5 py-3.5">
              <p className="font-semibold text-gray-900">{c.centers?.center_name || '—'}</p>
              <span className="text-[10px] text-gray-400 font-mono">{c.centers?.center_code || ''}</span>
            </td>
            <td className="px-5 py-3.5 text-gray-700">{certLabel(c.document)}</td>
            <td className="px-5 py-3.5 font-bold text-gray-900">{rupees(c.face_value)}</td>
            <td className="px-5 py-3.5 text-gray-400 text-xs">{formatDate(c.created_at)}</td>
            <td className="px-5 py-3.5">{c.is_used ? usedCell(c) : <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700">● Unused</span>}</td>
            <td className="px-5 py-3.5">
              {c.is_used ? <span className="text-xs text-gray-300">—</span> : (
                <div className="flex items-center gap-2">
                  {may('coupons.edit') && <button onClick={() => onEdit(c)} className="inline-flex items-center gap-1 text-xs font-bold text-[#933d18] bg-[#933d18]/5 hover:bg-[#933d18]/10 px-2.5 py-1.5 rounded-lg"><Pencil size={13} /> Edit</button>}
                  {may('coupons.delete') && <button onClick={() => onDelete(c)} className="inline-flex items-center gap-1 text-xs font-bold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-lg"><Trash2 size={13} /> Delete</button>}
                </div>
              )}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
