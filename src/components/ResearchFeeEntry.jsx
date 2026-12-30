import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import RowActions from './ui/RowActions'
import { isPhdStudent } from '../utils/isPhdStudent'
import { programLabel } from '../utils/programLabel'

// Research Dept → Fee Entry. The Ph.D fee a centre pays the university, set
// here instead of Fee Management × Center Sharing %. Per programme, for every
// session (the fallback) or for one session. Never less than `minFee` — the
// highest Payment Condition amount, i.e. what all the documents need paid.
export default function ResearchFeeEntry({ sessions, minFee, canEdit }) {
  const [programs, setPrograms] = useState([])
  const [rows, setRows] = useState(null)        // [{ id, program_id, session_id, fee }]
  const [missing, setMissing] = useState(false)
  const [sessionId, setSessionId] = useState('all')
  const [edit, setEdit] = useState(null)      // { id: programme, value }
  const [saving, setSaving] = useState(null)  // the programme being written

  useEffect(() => {
    supabase.from('programs').select('id, program_name, phd_school, programme_types(programme_type_name)').order('program_name').order('phd_school')
      .then(({ data }) => setPrograms((data || []).filter(p => isPhdStudent({ programs: p }))))
    supabase.from('research_fees').select('id, program_id, session_id, fee').then(({ data, error }) => {
      setMissing(!!error)
      setRows(data || [])
    })
  }, [])

  const keyOf = (pid, sid) => `${pid}:${sid === 'all' ? 'all' : sid}`
  const stored = (pid, sid) => (rows || []).find(r => r.id === keyOf(pid, sid))
  const fallback = pid => stored(pid, 'all')

  async function save(p) {
    const fee = Math.round(Number(edit.value))
    if (String(edit.value).trim() === '' || !Number.isFinite(fee) || fee < 0) return alert(`Enter a valid fee for ${programLabel(p)}.`)
    if (fee < minFee) {
      return alert(`${programLabel(p)}: ₹${fee.toLocaleString('en-IN')} is less than ₹${minFee.toLocaleString('en-IN')} — the highest amount in Payment Condition, which every document needs paid.\n\nSet a fee of at least ₹${minFee.toLocaleString('en-IN')}.`)
    }
    const row = { id: keyOf(p.id, sessionId), program_id: p.id, session_id: sessionId === 'all' ? null : sessionId, fee, updated_at: new Date().toISOString() }
    setSaving(p.id)
    const { error } = await supabase.from('research_fees').upsert(row, { onConflict: 'id' })
    setSaving(null)
    if (error) return alert('Could not save: ' + error.message)
    setRows(prev => [...(prev || []).filter(r => r.id !== row.id), row])
    setEdit(null)
  }
  async function remove(p) {
    const r = stored(p.id, sessionId), fb = sessionId !== 'all' && fallback(p.id)
    if (!confirm(`Delete the fee of ${programLabel(p)} (₹${Math.round(Number(r.fee)).toLocaleString('en-IN')})?\n\n${fb ? `The all-sessions fee, ₹${Math.round(Number(fb.fee)).toLocaleString('en-IN')}, will apply instead.` : 'The fee will then come from Fee Management.'}`)) return
    setSaving(p.id)
    const { error } = await supabase.from('research_fees').delete().eq('id', r.id)
    setSaving(null)
    if (error) return alert('Could not delete: ' + error.message)
    setRows(prev => (prev || []).filter(x => x.id !== r.id))
  }

  if (rows == null) return <p className="text-center text-gray-400 py-12 text-sm">Loading…</p>

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4 max-w-3xl">
      {missing && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Fee Entry needs a database update — run <b>add_research_fees.sql</b> in Supabase → SQL Editor. Until then the Ph.D fee comes from Fee Management.
        </div>
      )}
      <div>
        <p className="text-sm font-bold text-gray-900">Fee Entry — Ph.D</p>
        <p className="text-xs text-gray-500 mt-0.5">
          The whole Ph.D fee the centre pays the university. It replaces Fee Management and the centre's sharing for these
          programmes. It cannot be less than <b>₹{minFee.toLocaleString('en-IN')}</b>, the highest amount in Payment Condition.
          A programme without a fee here uses the all-sessions fee (or Fee Management if none).
        </p>
      </div>
      <div>
        <label className="block text-[11px] font-semibold text-gray-500 mb-1">Session</label>
        <select value={sessionId} onChange={e => { setSessionId(e.target.value); setEdit(null) }}
          className="px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white w-72 focus:outline-none focus:border-[#933d18]">
          <option value="all">All Sessions (fallback)</option>
          {sessions.map(s => <option key={s.id} value={s.id}>{s.session_name}</option>)}
        </select>
      </div>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[11px] uppercase tracking-wide text-gray-400 text-left">
            <th className="py-1.5 font-bold">Programme</th>
            <th className="py-1.5 font-bold w-56">Fee (₹)</th>
            {canEdit && <th className="py-1.5 font-bold w-36 text-right">Action</th>}
          </tr>
        </thead>
        <tbody>
          {programs.length === 0 && (
            <tr><td colSpan={3} className="py-6 text-center text-gray-400">No Ph.D programme found.</td></tr>
          )}
          {programs.map(p => {
            const own = stored(p.id, sessionId), fb = sessionId !== 'all' ? fallback(p.id) : null
            const editing = edit?.id === p.id
            const low = editing && String(edit.value).trim() !== '' && Number(edit.value) < minFee
            return (
              <tr key={p.id} className="border-t border-gray-100">
                <td className="py-2.5 pr-3 font-semibold text-gray-800">{programLabel(p)}</td>
                <td className="py-2 pr-3">
                  {editing ? (
                    <>
                      <input type="number" min={minFee} autoFocus value={edit.value} aria-label={`Fee for ${programLabel(p)}`}
                        onChange={e => setEdit({ id: p.id, value: e.target.value })} onKeyDown={e => e.key === 'Enter' && save(p)}
                        className={`w-full px-2.5 py-1.5 border rounded-lg text-sm focus:outline-none focus:border-[#933d18] ${low ? 'border-red-300 bg-red-50' : 'border-gray-200'}`} />
                      {low && <p className="text-[10px] text-red-600 mt-0.5">At least ₹{minFee.toLocaleString('en-IN')}</p>}
                    </>
                  ) : own ? <span className="font-bold text-gray-900">₹{Math.round(Number(own.fee)).toLocaleString('en-IN')}</span>
                    : <span className="text-gray-400">{fb ? `All sessions: ₹${Math.round(Number(fb.fee)).toLocaleString('en-IN')}` : 'From Fee Management'}</span>}
                </td>
                {canEdit && (
                  <td className="py-2 text-right">
                    <RowActions editing={editing} busy={saving === p.id} disabled={missing} editLabel={own ? 'Edit' : 'Set fee'}
                      onEdit={() => setEdit({ id: p.id, value: own ? String(Math.round(Number(own.fee))) : '' })}
                      onSave={() => save(p)} onCancel={() => setEdit(null)} onDelete={own ? () => remove(p) : null} deleteTitle="Delete this fee" />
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
