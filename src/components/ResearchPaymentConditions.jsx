import { useState } from 'react'
import { supabase } from '../lib/supabase'
import RowActions from './ui/RowActions'
import { phdDocLabel } from '../utils/phdDocs'

// Research Dept → Payment Condition. For each document the candidate is
// issued, the least fee they must have paid first. 0 = no condition.
// The registration certificate's condition covers the ID card too.
const rowLabel = d => (d === 'Enrollment Certificate' ? `${phdDocLabel(d)} / ID Card` : phdDocLabel(d))

export default function ResearchPaymentConditions({ docs, rules, missing, canEdit, onSaved }) {
  const [edit, setEdit] = useState(null)      // { doc, value }
  const [saving, setSaving] = useState(null)  // the document being written

  async function write(doc, amount) {
    setSaving(doc)
    const { error } = await supabase.from('research_payment_rules')
      .upsert({ doc, min_fee: amount, updated_at: new Date().toISOString() }, { onConflict: 'doc' })
    setSaving(null)
    if (error) return alert('Could not save: ' + error.message)
    onSaved({ ...rules, [doc]: amount })
    setEdit(null)
  }
  function save() {
    const n = Number(edit.value)
    if (String(edit.value).trim() === '' || !Number.isFinite(n) || n < 0) return alert('Enter the amount (0 = no condition).')
    write(edit.doc, n)
  }

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4 max-w-3xl">
      {missing && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Payment Condition needs a database update — run <b>add_research_payment_rules.sql</b> in Supabase → SQL Editor. Until then no condition is applied.
        </div>
      )}
      <div>
        <p className="text-sm font-bold text-gray-900">Payment Condition</p>
        <p className="text-xs text-gray-500 mt-0.5">The least fee a candidate must have paid before each document is issued. 0 means no condition. A document already issued can always be printed again.</p>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-gray-400 text-left">
            <th className="py-1.5 font-bold">Document</th>
            <th className="py-1.5 font-bold w-48">Minimum fee paid (₹)</th>
            {canEdit && <th className="py-1.5 font-bold w-36 text-right">Action</th>}
          </tr>
        </thead>
        <tbody>
          {docs.map(d => {
            const amount = Number(rules[d]) || 0, editing = edit?.doc === d
            return (
              <tr key={d} className="border-t border-gray-100">
                <td className="py-2.5 pr-3 font-semibold text-gray-800">{rowLabel(d)}</td>
                <td className="py-2 pr-3">
                  {editing ? (
                    <input type="number" min="0" autoFocus value={edit.value} aria-label={`Minimum fee for ${rowLabel(d)}`}
                      onChange={e => setEdit({ doc: d, value: e.target.value })} onKeyDown={e => e.key === 'Enter' && save()}
                      className="w-full px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-[#933d18]" />
                  ) : amount ? <span className="font-bold text-gray-900">₹{amount.toLocaleString('en-IN')}</span> : <span className="text-gray-400">No condition</span>}
                </td>
                {canEdit && (
                  <td className="py-2 text-right">
                    <RowActions editing={editing} busy={saving === d} disabled={missing || (saving && saving !== d)}
                      onEdit={() => setEdit({ doc: d, value: String(amount) })} onSave={save} onCancel={() => setEdit(null)}
                      onDelete={amount ? () => confirm(`Remove the payment condition (₹${amount.toLocaleString('en-IN')}) of ${rowLabel(d)}?`) && write(d, 0) : null}
                      deleteTitle="Remove this condition" />
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
