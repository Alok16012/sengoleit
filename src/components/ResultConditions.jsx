import { useEffect, useState } from 'react'
import RowActions from './ui/RowActions'
import { supabase } from '../lib/supabase'
import Button from './ui/Button'
import { Plus, Trash2 } from 'lucide-react'
import { DEFAULT_RULES, fetchResultRules, slabLabel } from '../utils/resultConditions'

// Exam Section → Result Condition. Only the rule: wait N days after the form
// is entered, or pay the fast-track charge of a slab. The Result tab follows
// it — a result is not declared before then, and an early one asks for the
// charge at the moment it is saved.
const inputCls = 'px-2.5 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-[#933d18] w-full disabled:bg-gray-50 disabled:text-gray-600'

export default function ResultConditions({ canEdit }) {
  const [missing, setMissing] = useState(false)   // add_result_conditions.sql not run
  const [saved, setSaved] = useState(null)        // what the database holds
  const [draft, setDraft] = useState(null)
  const [open, setOpen] = useState(false)         // Edit pressed
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let alive = true
    fetchResultRules().then(r => {
      if (!alive) return
      setMissing(!r)
      const v = r || DEFAULT_RULES
      const own = { standard_days: v.standard_days, fee_base: v.fee_base, slabs: v.slabs || [] }
      setSaved(own); setDraft(own)
    })
    return () => { alive = false }
  }, [])

  // ── Rules ────────────────────────────────────────────────────────────────
  const setSlab = (i, k, v) => setDraft(d => ({ ...d, slabs: d.slabs.map((s, j) => j === i ? { ...s, [k]: v } : s) }))
  async function saveRules() {
    const days = Number(draft.standard_days)
    if (String(draft.standard_days).trim() === '' || !Number.isInteger(days) || days < 0) return alert('Enter the number of days (0 = the same day).')
    const slabs = draft.slabs.map(s => ({
      from: Number(s.from) || 0, to: Number(s.to) || 0,
      multiplier: Number(s.multiplier) || 0, extra: Number(s.extra) || 0,
    }))
      // A row with no charge at all would make an early result free.
      .filter(s => s.multiplier || s.extra)
      .sort((a, b) => b.from - a.from)
    if (slabs.some(s => s.from > s.to)) return alert('In every slab, "From day" must not be after "To day".')
    // A slab on or after the free day is kept but never charged (slabFor), so
    // the days can be brought down to 0 and put back without losing it.
    setSaving(true)
    const row = { id: 1, standard_days: days, fee_base: draft.fee_base, slabs, updated_at: new Date().toISOString() }
    // Read the row back: "saved" is only said of what the database now holds.
    const { data, error } = await supabase.from('result_rules').upsert(row).select('standard_days, fee_base, slabs').maybeSingle()
    setSaving(false)
    if (error || !data) return alert('Could not save: ' + (error?.message || 'the database did not take the change.'))
    const own = { standard_days: data.standard_days, fee_base: data.fee_base, slabs: data.slabs || [] }
    setSaved(own); setDraft(own); setOpen(false)
    alert(`Result condition saved: ${own.standard_days === 0 ? 'the same day (0 days)' : `${own.standard_days} day${own.standard_days === 1 ? '' : 's'}`}.`)
  }

  // From this day on the result is free, whatever a slab says.
  const freeFrom = Number(draft?.standard_days) || 0

  const editable = canEdit && open
  const changed = open && JSON.stringify(draft) !== JSON.stringify(saved)
  const cancel = () => { setDraft(saved); setOpen(false) }

  if (!draft) return <p className="text-center text-gray-400 py-12 text-sm">Loading…</p>

  return (
    <div className="space-y-5">
      {missing && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Result Condition needs a database update — run <b>add_result_conditions.sql</b> in Supabase → SQL Editor. Until then no condition is applied.
        </div>
      )}

      {/* Rule */}
      <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-gray-900">Result Condition</p>
            {changed && <p className="text-xs font-semibold text-amber-700 mt-0.5">Not saved yet — press Save, or the old condition stays.</p>}
          </div>
          {canEdit && <RowActions editing={open} busy={saving} disabled={missing} onEdit={() => setOpen(true)} onSave={saveRules} onCancel={cancel} />}
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Result after (days from form submission)</label>
            <input type="number" min="0" value={draft.standard_days} disabled={!editable}
              onChange={e => setDraft(d => ({ ...d, standard_days: e.target.value }))} className={`${inputCls} w-28`} />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Fast-track charge is a multiple of</label>
            <select value={draft.fee_base} disabled={!editable} onChange={e => setDraft(d => ({ ...d, fee_base: e.target.value }))} className={`${inputCls} bg-white w-48`}>
              <option value="semester">Semester fee</option>
              <option value="course">Full course fee</option>
            </select>
          </div>
          <p className="text-xs text-gray-500 flex-1 min-w-[220px]">
            {freeFrom === 0
              ? <>The result can be declared <b>the same day</b> the form is submitted, at no charge. No slab is charged.</>
              : <>From day <b>{freeFrom}</b> after the form was submitted the result is declared at no charge. Earlier, it needs the fast-track charge of its slab:
                <b> charge = multiplier × fee + extra</b>.</>}
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[11px] uppercase tracking-wide text-gray-400 text-left">
                <th className="py-1.5 pr-3 font-bold">Result wanted on day — from</th>
                <th className="py-1.5 pr-3 font-bold">to</th>
                <th className="py-1.5 pr-3 font-bold">Multiplier (× fee)</th>
                <th className="py-1.5 pr-3 font-bold">Extra (₹)</th>
                <th className="py-1.5 pr-3 font-bold">Charge</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {draft.slabs.map((s, i) => (
                <tr key={i} className="border-t border-gray-100">
                  <td className="py-2 pr-3 w-32"><input type="number" min="0" value={s.from} disabled={!editable} onChange={e => setSlab(i, 'from', e.target.value)} className={inputCls} /></td>
                  <td className="py-2 pr-3 w-32"><input type="number" min="0" value={s.to} disabled={!editable} onChange={e => setSlab(i, 'to', e.target.value)} className={inputCls} /></td>
                  <td className="py-2 pr-3 w-36"><input type="number" min="0" step="0.5" value={s.multiplier} disabled={!editable} onChange={e => setSlab(i, 'multiplier', e.target.value)} className={inputCls} /></td>
                  <td className="py-2 pr-3 w-36"><input type="number" min="0" value={s.extra} disabled={!editable} onChange={e => setSlab(i, 'extra', e.target.value)} className={inputCls} /></td>
                  <td className="py-2 pr-3 text-xs text-gray-600">{slabLabel({ multiplier: Number(s.multiplier), extra: Number(s.extra) }, draft)}
                    {Number(s.from) >= freeFrom
                      ? <p className="text-amber-700">Not charged — free from day {freeFrom}</p>
                      : Number(s.to) >= freeFrom && <p className="text-amber-700">Charged up to day {freeFrom - 1} — free from day {freeFrom}</p>}
                  </td>
                  <td className="py-2 text-right">
                    {editable && <button onClick={() => setDraft(d => ({ ...d, slabs: d.slabs.filter((_, j) => j !== i) }))} title="Remove slab" className="text-gray-300 hover:text-red-500"><Trash2 size={15} /></button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {editable && (
          <div className="flex justify-between gap-2">
            <Button variant="secondary" size="sm" onClick={() => setDraft(d => ({ ...d, slabs: [...d.slabs, { from: 0, to: 0, multiplier: 1, extra: 0 }] }))}>
              <Plus size={14} /> Add slab
            </Button>
          </div>
        )}
      </div>

    </div>
  )
}
