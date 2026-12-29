import { useState } from 'react'
import { Eye, RotateCcw, Search, Settings2 } from 'lucide-react'
import RowActions from './ui/RowActions'
import { formatDate } from '../utils/formatDate'
import { buildRef as reference, migratePrefix } from '../utils/letterSettings'
import { printPhdDoc } from '../utils/generateStudentCards'
import { PHD_DOCS, docSpec, letterPrintOptions, missingFields, phdDocLabel, PRINT_FIELDS, standardFormat, unknownFields } from '../utils/phdDocs'

// Research Dept → Master Panel: for each session and Ph.D document, its number
// series, dates and the wording printed in the PDF. A saved document is locked
// until Edit is pressed. sel = { session ('' = all sessions), doc }.
const inp = 'w-full px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#933d18]/30 bg-white disabled:bg-gray-50 disabled:text-gray-600'
const box = 'px-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#933d18]/30 bg-white'
const DATES = ['date', 'testDate', 'testDate2']
const today = () => new Date().toISOString().slice(0, 10)

// A made-up candidate for the preview, so it never looks like an issued letter.
const SAMPLE = {
  student_name: 'Name of the Candidate', fathers_name: 'Name of the Father', gender: '', enrollment_no: 'REGISTRATION-NO', admission_number: 'APPLICATION-NO',
  specialization: 'Subject', stream: 'Stream', programs: { program_name: 'Ph.D.' },
}

export default function ResearchMasterPanel({ letters, sessions, canEdit, sel, onSel, onSave, onRemove, browserOnly }) {
  const [view, setView] = useState('entry')            // 'entry' | 'done'
  const [search, setSearch] = useState('')
  const [doneSession, setDoneSession] = useState('all')
  const [draft, setDraft] = useState(null)             // the open entry's unsaved values
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)

  const sessionName = id => sessions.find(s => s.id === id)?.session_name || '—'
  const exact = (session, name) => letters.find(l => l.name === name && (l.session || '') === session)
  const { session, doc } = sel
  const own = exact(session, doc)
  const spec = docSpec(doc)
  const docNames = [...new Set([...PHD_DOCS.map(d => d.name), ...letters.map(l => l.name)])].filter(Boolean)
  // Only sessions matching the search box, plus the one selected.
  const shownSessions = sessions.filter(s => s.id === session || s.session_name.toLowerCase().includes(search.trim().toLowerCase()))

  // A new entry starts from the All Sessions one, when there is one.
  const start = own || { name: doc, prefix: '', nextNum: 1, prefix2: '', nextNum2: 1, date: today(), testDate: '', examTime: '', reportTime: '', examCentre: '', ...exact('', doc), session, format: '' }
  const entry = draft || start
  const open = canEdit && (editing || !own)
  const set = patch => setDraft({ ...entry, ...patch })
  // The wording this session falls back to, and the one on screen.
  const base = (session && exact('', doc)?.format) || standardFormat(doc)
  const wording = entry.format || base
  const unknown = unknownFields(wording)

  const reset = () => { setDraft(null); setEditing(false) }
  function go(next, edit = false) {
    if (draft && !confirm('The changes you made here are not saved. Leave without saving?')) return
    reset(); onSel({ ...sel, ...next }); setEditing(edit); setView('entry')
  }
  async function save() {
    const days = String(entry.afterDays ?? '').trim()
    if (days !== '' && (!Number.isInteger(Number(days)) || Number(days) < 0)) return alert('Enter the days as a whole number (0 or more).')
    if (unknown.length) return alert(`These fields in the Format are not known: ${unknown.map(f => `{${f}}`).join(', ')}\n\nChoose one from “Insert field”.`)
    const same = String(entry.format || '').trim() === base.trim()
    setSaving(true)
    const ok = await onSave({ ...entry, session, name: doc, format: same ? '' : String(entry.format || '').trim() })
    setSaving(false)
    if (ok) reset()
  }
  async function remove(l) {
    if (await onRemove(l)) reset()
  }
  function preview() {
    printPhdDoc({ ...SAMPLE, academic_sessions: { session_name: session ? sessionName(session) : 'Session' } }, doc, {
      ...letterPrintOptions({ ...entry, date: entry.date || today() }),
      refNo: spec.fields.some(f => f.k === 'ref') ? reference(entry.prefix, entry.nextNum) : undefined,
      ref2: reference(entry.prefix2, entry.nextNum2 ?? 1),
      format: wording,
    })
  }
  function insert(field) {
    const el = document.getElementById('phd-format')
    const at = el?.selectionStart ?? wording.length, end = el?.selectionEnd ?? at
    set({ format: `${wording.slice(0, at)}{${field}}${wording.slice(end)}` })
  }

  const req = <span className="text-red-500">*</span>
  const opt = <span className="font-normal text-gray-400"> — optional</span>
  // Name, box and note each keep their own line across the row, so a long name
  // or a warning under one box does not push it out of line with the others.
  const label = 'grid grid-rows-subgrid row-span-3 gap-y-0 content-start mb-3 text-[11px] font-semibold text-gray-600'
  const nameLine = 'self-end mb-1.5'
  const series = (text, pk, nk) => {
    const empty = !String(entry[pk] || '').trim(), digits = /\d$/.test(String(entry[pk] || '').trim())
    return [
      <label key={pk} className={label}><span className={nameLine}>{text} (prefix) {req}</span>
        <input value={entry[pk] || ''} disabled={!open} onChange={e => set({ [pk]: e.target.value })} placeholder="SIU/DR/AL/26/"
          className={`${inp} font-normal ${open && (digits || empty) ? 'border-amber-400 bg-amber-50' : ''}`} />
        <span>
          {empty && <span className="block text-[10px] font-normal text-amber-700 mt-1">No prefix — the letter cannot be numbered</span>}
          {digits && open && pk === 'prefix' && (
            <button type="button" onClick={() => { const f = migratePrefix(entry); set({ prefix: f.prefix, nextNum: f.nextNum }) }}
              className="text-[10px] font-semibold text-[#933d18] underline">
              Fix → {String(entry.prefix || '').replace(/\d+$/, '')}{reference('', migratePrefix(entry).nextNum)}
            </button>
          )}
        </span>
      </label>,
      <label key={nk} className={label}><span className={nameLine}>Next No.</span>
        <input type="number" min="0" value={entry[nk] ?? 1} disabled={!open} onChange={e => set({ [nk]: e.target.value })} className={`${inp} font-normal`} />
      </label>,
      !spec.noNextRef && <div key={`${nk}-r`} className={label}>
        <p className={nameLine}>Next Reference</p>
        <p className="px-3 py-2 rounded-xl bg-white border border-dashed border-gray-200 font-mono text-sm font-bold text-[#933d18] truncate">{reference(entry[pk], entry[nk] ?? 1)}</p>
      </div>,
    ]
  }

  // One document in a table: its numbers, dates and buttons.
  const docRow = (name, l, sessionId, withSession) => {
    const sp = docSpec(name), has = k => sp.fields.some(f => f.k === k)
    const missing = l ? missingFields(name, l) : []
    const shared = !l && sessionId ? exact('', name) : null
    const here = !withSession && name === doc
    const details = l && [
      l.testDate && has('testDate') && `Exam/Test: ${formatDate(l.testDate)}`, l.testDate2 && has('testDate2') && `2nd: ${formatDate(l.testDate2)}`,
      has('examTime') && l.examTime, has('reportTime') && l.reportTime && `Reporting ${l.reportTime}`, has('examCentre') && l.examCentre,
      has('afterDays') && String(l.afterDays ?? '') !== '' && `${l.afterDays} days after Offer Letter`, l.format && 'Own format',
    ].filter(Boolean).join(' · ')
    return (
      <tr key={`${sessionId || 'all'}-${name}`} className={`border-t border-gray-100 ${here ? 'bg-[#933d18]/5' : ''}`}>
        {withSession && <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{sessionId ? sessionName(sessionId) : <span className="text-gray-400 italic">All sessions</span>}</td>}
        <td className="px-3 py-2">
          <button type="button" onClick={() => go({ session: sessionId, doc: name })} className="font-semibold text-gray-800 text-left hover:text-[#933d18]">{phdDocLabel(name)}</button>
        </td>
        <td className="px-3 py-2 font-mono text-xs text-[#933d18] whitespace-nowrap">
          {l && has('ref') && String(l.prefix || '').trim() ? <p>{reference(l.prefix, l.nextNum)}</p> : null}
          {l && has('ref2') && String(l.prefix2 || '').trim() ? <p>{sp.ref2Label || 'S.no'}: {reference(l.prefix2, l.nextNum2 ?? 1)}</p> : null}
          {(!l || (!String(l.prefix || '').trim() && !String(l.prefix2 || '').trim()) || !has('ref')) && <span className="text-gray-300">—</span>}
        </td>
        <td className="px-3 py-2 text-gray-600 whitespace-nowrap">{l && has('date') && l.date ? formatDate(l.date) : name === 'Enrollment Certificate' ? <span className="text-xs text-gray-400">Asked when generated</span> : '—'}</td>
        <td className="px-3 py-2 text-xs text-gray-500">{details || '—'}</td>
        {!withSession && (
          <td className="px-3 py-2 whitespace-nowrap">
            {!l ? <span className="text-xs font-semibold text-gray-400">{shared ? 'Uses All Sessions' : 'Not set'}</span>
              : missing.length ? <span title={`Still needed: ${missing.join(', ')}`} className="text-xs font-semibold text-amber-700 bg-amber-50 px-2 py-1 rounded-lg">Incomplete</span>
                : <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-1 rounded-lg">✓ Complete</span>}
          </td>
        )}
        <td className="px-3 py-2 text-right">
          {canEdit && <RowActions disabled={saving} editLabel={l ? 'Edit' : 'Set up'} onEdit={() => go({ session: sessionId, doc: name }, true)}
            onDelete={l ? () => remove(l) : null} deleteTitle={`Delete the ${phdDocLabel(name)} settings`} />}
        </td>
      </tr>
    )
  }
  const table = (rows, withSession) => (
    <div className="border border-gray-100 rounded-xl overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="bg-gray-50 text-[11px] uppercase tracking-wider text-gray-500 text-left">
            {[withSession && 'Session', 'Document', 'Next Number', 'Date of Issue', 'Details', !withSession && 'Status'].filter(Boolean).map(h => <th key={h} className="font-semibold px-3 py-2">{h}</th>)}
            <th className="font-semibold px-3 py-2 text-right">Action</th>
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
    </div>
  )

  const complete = letters.filter(l => missingFields(l.name, l).length === 0)
  const completeSessions = [...new Set(complete.map(l => l.session || ''))]
  const shownComplete = complete.filter(l => doneSession === 'all' || (l.session || '') === doneSession)
    .sort((x, y) => sessionName(x.session).localeCompare(sessionName(y.session)) || docNames.indexOf(x.name) - docNames.indexOf(y.name))
  const doneHere = docNames.filter(n => { const l = exact(session, n); return l && missingFields(n, l).length === 0 }).length

  return (
    <div className="bg-white border border-gray-200 rounded-2xl p-5 space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2">
          <Settings2 size={16} className="text-[#933d18]" />
          <p className="text-sm font-bold text-gray-900">Master Panel — Ph.D Documents</p>
        </div>
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl">
          {[['entry', 'Entry'], ['done', `Complete (${complete.length})`]].map(([k, text]) => (
            <button key={k} type="button" onClick={() => setView(k)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${view === k ? 'bg-white text-[#933d18] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>{text}</button>
          ))}
        </div>
      </div>

      {view === 'entry' ? (
        <>
          <div className="flex items-end gap-3 flex-wrap">
            <label className="text-[11px] font-semibold text-gray-500">Search Session
              <span className="relative block mt-1">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Type a session…" className={`${box} pl-8 w-40 font-normal`} />
              </span>
            </label>
            <label className="text-[11px] font-semibold text-gray-500">Session
              <select value={session} onChange={e => go({ session: e.target.value })} className={`${box} block mt-1 w-52 font-normal text-gray-900`}>
                <option value="">All Sessions (fallback)</option>
                {shownSessions.map(x => <option key={x.id} value={x.id}>{x.session_name}</option>)}
              </select>
            </label>
            <label className="text-[11px] font-semibold text-gray-500">Name of Document
              <select value={doc} onChange={e => go({ doc: e.target.value })} className={`${box} block mt-1 w-96 max-w-full font-normal text-gray-900`}>
                {docNames.map(n => { const l = exact(session, n); return <option key={n} value={n}>{phdDocLabel(n)}{l && !missingFields(n, l).length ? ' ✓' : ''}</option> })}
              </select>
            </label>
          </div>

          <div className={`border rounded-xl p-4 ${open && own ? 'border-emerald-300 bg-emerald-50/20' : 'border-gray-200 bg-gray-50/40'}`}>
            <div className="flex items-start justify-between gap-3 mb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400">{session ? sessionName(session) : 'All Sessions'} — {phdDocLabel(doc)}</p>
                {!session && <p className="text-[11px] text-gray-500 mt-0.5">Used for any session without its own entry.</p>}
                {draft && <p className="text-xs font-semibold text-amber-700 mt-1">Not saved yet — press Save.</p>}
                {!draft && own && missingFields(doc, own).length > 0 && <p className="text-xs font-semibold text-amber-700 mt-1">Still needed: {missingFields(doc, own).join(', ')}</p>}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button type="button" onClick={preview} className="inline-flex items-center gap-1 text-xs font-semibold text-[#933d18] bg-[#933d18]/8 hover:bg-[#933d18]/15 px-2.5 py-1.5 rounded-lg whitespace-nowrap">
                  <Eye size={12} /> Preview PDF
                </button>
                {canEdit && <RowActions editing={open} busy={saving} onSave={save} onCancel={own || draft ? reset : null}
                  onEdit={() => setEditing(true)} onDelete={own ? () => remove(own) : null} deleteTitle={`Delete the ${phdDocLabel(doc)} settings`} />}
              </div>
            </div>
            <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-x-3 gap-y-0">
              {spec.fields.flatMap(f => {
                if (f.k === 'ref') return series(spec.refLabel || 'Ref No', 'prefix', 'nextNum')
                if (f.k === 'ref2') return series(spec.ref2Label || 'S.no', 'prefix2', 'nextNum2')
                return (
                  <label key={f.k} className={`${label} ${f.k === 'examCentre' ? 'sm:col-span-2' : ''}`}><span className={nameLine}>{f.label} {f.optional ? opt : req}</span>
                    <input type={DATES.includes(f.k) ? 'date' : f.k === 'afterDays' ? 'number' : 'text'} min={f.k === 'afterDays' ? 0 : undefined} value={entry[f.k] ?? ''} disabled={!open}
                      onChange={e => set({ [f.k]: e.target.value })} placeholder={f.placeholder || ''} className={`${inp} font-normal`} />
                  </label>
                )
              })}
            </div>
            {doc === 'Enrollment Certificate' && (
              <p className="text-[11px] text-gray-500">The Date of Issue is asked in Candidates when the Registration / ID Card is generated. The days are counted from the Offer Letter’s Date of Issue of the same session; it cannot be generated before they are over. Empty = no waiting.</p>
            )}
            {entry.testDate2 && spec.fields.some(f => f.k === 'testDate2') && (
              <p className="text-[11px] text-gray-500">Two sittings set — issuing this letter will ask which sitting the candidate gets.</p>
            )}

            {!spec.noFormat && (
              <div className="mt-4 pt-4 border-t border-gray-200">
                <div className="flex items-end justify-between gap-3 flex-wrap mb-1.5">
                  <label htmlFor="phd-format" className="text-[11px] font-semibold text-gray-600">
                    Format <span className="font-normal text-gray-400">— what is printed in the PDF</span>
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {open && (
                      <select value="" onChange={e => insert(e.target.value)} aria-label="Insert field" className="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white">
                        <option value="">Insert field…</option>
                        {PRINT_FIELDS.map(f => <option key={f} value={f}>{`{${f}}`}</option>)}
                      </select>
                    )}
                    {open && wording.trim() !== base.trim() && (
                      <button type="button" onClick={() => set({ format: '' })} className="inline-flex items-center gap-1 text-xs font-semibold text-gray-600 bg-gray-100 hover:bg-gray-200 px-2.5 py-1.5 rounded-lg">
                        <RotateCcw size={12} /> Standard format
                      </button>
                    )}
                  </div>
                </div>
                <textarea id="phd-format" rows={14} value={wording} disabled={!open}
                  onChange={e => set({ format: e.target.value })} className={`${inp} leading-relaxed`} />
                {unknown.length > 0 && <p className="text-xs font-semibold text-red-600 mt-1">Not a known field: {unknown.map(f => `{${f}}`).join(', ')}</p>}
              </div>
            )}
          </div>

          <div>
            <p className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider mb-2">Completed for {session ? sessionName(session) : 'All Sessions'} — {doneHere} of {docNames.length}</p>
            {table(docNames.map(n => docRow(n, exact(session, n), session)))}
          </div>
        </>
      ) : (
        <>
          <div className="flex items-end gap-3 flex-wrap">
            <label className="text-[11px] font-semibold text-gray-500">Session
              <select value={doneSession} onChange={e => setDoneSession(e.target.value)} className={`${box} block mt-1 min-w-40 font-normal text-gray-900`}>
                <option value="all">All sessions</option>
                {completeSessions.map(s => <option key={s || 'any'} value={s}>{s ? sessionName(s) : 'All Sessions (fallback)'}</option>)}
              </select>
            </label>
            <p className="text-xs text-gray-400 pb-2">{shownComplete.length} of {complete.length}</p>
          </div>
          {shownComplete.length ? table(shownComplete.map(l => docRow(l.name, l, l.session || '', true)), true)
            : <p className="py-8 text-center text-gray-400 text-sm">Nothing complete yet — set documents up in the Entry tab.</p>}
        </>
      )}

      {browserOnly && (
        <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
          These settings are saved in this browser only. Run <span className="font-mono">add_letter_settings.sql</span> in
          Supabase → SQL Editor to share them across all admins.
        </p>
      )}
    </div>
  )
}
