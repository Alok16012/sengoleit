import { useEffect, useState, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import PageHeader from '../../components/ui/PageHeader'
import ExportButtons from '../../components/ExportButtons'
import Button from '../../components/ui/Button'
import { Plus, Minus, Trash2, Save, GraduationCap, Pencil, List, Eye, Download, X, ChevronDown, Search, ChevronRight, Building2, Check, CalendarClock, FileBadge } from 'lucide-react'
import { validityState, validityLabel, todayISO } from '../../utils/feeValidity'
import { generateFeePDF } from '../../utils/generateFeePDF'
import { isCharged } from '../../utils/feeItems'
import FeeCalculator from '../../components/admin/FeeCalculator'
import { fetchAllRows } from '../../utils/fetchAllRows'
import CenterCourses from './CenterCourses'
import OtherFees from './OtherFees'
import { useAuth } from '../../context/AuthContext'
import { programLabel } from '../../utils/programLabel'

// category types:
//  'entry'     = one-time (Prospectus etc.)
//  'divide'    = enter TOTAL, per-sem = total ÷ sems  (University Fee)
//  'multiply'  = enter PER-SEM, charged every sem (Exam, Form etc.)
//  'multiply2' = enter PER-SEM, charged from Sem 2 onwards (Re-Registration etc.)

const DEFAULTS = [
  { label: 'Prospectus Fee',       category: 'entry',     amount: 0 },
  { label: 'Enrollment Fee',       category: 'entry',     amount: 0 },
  { label: 'University Fee',       category: 'divide',    amount: 0 },
  { label: 'Form Fee',             category: 'multiply',  amount: 0 },
  { label: 'Exam Fee',             category: 'multiply',  amount: 0 },
  { label: 'Re-Registration Fee',  category: 'multiply2', amount: 0 },
]

let _k = 0
const uid   = () => ++_k
const keyed = arr => arr.map(i => ({ ...i, _key: uid() }))
const fmt   = n => (n % 1 === 0 ? n.toLocaleString() : n.toFixed(2))

/* ─────────────────────────────────────────
   helpers to compute totals from fee_items
───────────────────────────────────────── */
function calcTotals(feeItems, totalSems) {
  const sems = totalSems || 1
  let entryTotal = 0, divideTotal = 0, multiplyPerSem = 0, multiply2PerSem = 0
  ;(feeItems || []).forEach(i => {
    const a = parseFloat(i.amount) || 0
    if (i.category === 'entry')     entryTotal      += a
    if (i.category === 'divide')    divideTotal     += a
    if (i.category === 'multiply')  multiplyPerSem  += a
    if (i.category === 'multiply2') multiply2PerSem += a
  })
  const dividePerSem = divideTotal / sems
  const perSem1      = dividePerSem + multiplyPerSem                    // Sem 1 recurring
  const perSem       = dividePerSem + multiplyPerSem + multiply2PerSem  // Sem 2+ recurring
  const grandTotal   = entryTotal + divideTotal + multiplyPerSem * sems + multiply2PerSem * Math.max(sems - 1, 0)
  return { entryTotal, divideTotal, dividePerSem, multiplyPerSem, multiply2PerSem, perSem1, perSem, grandTotal }
}

/* ═══════════════════════════════════════
   MAIN COMPONENT
═══════════════════════════════════════ */
export default function FeeManagement() {
  const { may } = useAuth()
  // Active tab lives in the URL (?tab=…) so the browser Back button navigates
  // within Fee Management (tab → tab, center detail → list) instead of jumping
  // out to the previous page. 'master' is the default and stays param-free.
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') || 'master'
  // Where the editor was opened from, so saving can hand the admin straight
  // back instead of leaving them to press Back after every structure.
  const [returnTab, setReturnTab] = useState('master')
  const setTab = (t) => {
    if (t === 'editor' && tab !== 'editor') setReturnTab(tab)
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      if (t && t !== 'master') next.set('tab', t); else next.delete('tab')
      next.delete('center')   // a top-level tab switch always returns to the list
      return next
    })
  }
  // Short-lived confirmation shown after the editor hands back to the list.
  const [flash, setFlash] = useState('')
  // Programmes ticked in the Fee Master list, to give them all one fee at once.
  const [picked, setPicked] = useState(new Set())
  // Editor: search every course at once, without walking Department → Type.
  const [progSearch, setProgSearch] = useState('')
  // Courses that already have a fee are noise when you are adding one, so they
  // are out of the list by default — but still reachable, because changing an
  // existing fee for several courses at once is the other half of this screen.
  const [hideWithFee, setHideWithFee] = useState(true)
  const togglePicked = (pid) => setPicked(prev => {
    const next = new Set(prev)
    next.has(pid) ? next.delete(pid) : next.add(pid)
    return next
  })
  // Bulk validity window — set "this fee applies till this date" on the ticked
  // courses, or on everything the filters are currently showing.
  const [validityOpen, setValidityOpen]   = useState(false)
  const [bulkFrom, setBulkFrom]           = useState('')
  const [bulkTo, setBulkTo]               = useState('')
  const [bulkScope, setBulkScope]         = useState('picked')   // 'picked' | 'filtered'
  const [savingValidity, setSavingValidity] = useState(false)
  const [masterList, setMasterList] = useState([])
  const [masterLoading, setMasterLoading] = useState(true)
  const [masterSearch, setMasterSearch] = useState('')
  const [masterDept, setMasterDept] = useState('all')
  const [masterType, setMasterType] = useState('all')
  const [masterSession, setMasterSession] = useState('all')
  const [masterStatus, setMasterStatus] = useState('all')   // 'all' | 'done' | 'pending'
  const [viewStruct, setViewStruct] = useState(null)
  // Multiple-select delete for the Done tab
  const [doneSelected, setDoneSelected] = useState(new Set())
  const [bulkDoneDeleting, setBulkDoneDeleting] = useState(false)
  const toggleDoneSelected = (programId) => setDoneSelected(prev => {
    const next = new Set(prev)
    next.has(programId) ? next.delete(programId) : next.add(programId)
    return next
  })

  // editor state
  const [programs, setPrograms]             = useState([])
  const [departments, setDepartments]       = useState([])
  const [programmeTypes, setProgrammeTypes] = useState([])
  const [sessions, setSessions]             = useState([])
  const [centers, setCenters]               = useState([])   // for the Fee Calculator only
  const [deptId, setDeptId]                 = useState('')
  const [typeId, setTypeId]                 = useState('')
  const [selectedProgIds, setSelectedProgIds] = useState(new Set())
  const [selectedSessIds, setSelectedSessIds] = useState(new Set())
  const [totalSems, setTotalSems]           = useState(4)
  // The window this fee may be offered in. Blank = no limit, which is what
  // every fee created before this existed carries.
  const [validFrom, setValidFrom]           = useState('')
  const [validTo, setValidTo]               = useState('')
  const [isEditMode, setIsEditMode]         = useState(false)
  const [items, setItems]                   = useState([])
  const [loading, setLoading]               = useState(false)
  const [saving, setSaving]                 = useState(false)
  const [saved, setSaved]                   = useState(false)

  useEffect(() => {
    fetchMaster()
    supabase.from('departments').select('id, name').order('name')
      .then(({ data }) => setDepartments(data || []))
    supabase.from('programme_types').select('id, programme_type_name').order('programme_type_name')
      .then(({ data }) => setProgrammeTypes(data || []))
    supabase.from('programs').select('id, program_name, phd_school, department_id, programme_type_id, duration, semester_year').order('program_name').order('phd_school')
      .then(({ data }) => setPrograms(data || []))
    supabase.from('academic_sessions').select('id, session_name').or('status.eq.Active,status.is.null').order('start_date', { ascending: true, nullsFirst: false }).order('session_name')
      .then(({ data }) => setSessions(data || []))
    // Only for the Fee Calculator, which fills its percentage from the centre's
    // own fee_sharing rather than having it typed in from memory.
    supabase.from('centers').select('id, center_name, center_code, fee_sharing')
      .in('center_type', ['center', 'super_center']).order('center_name')
      .then(({ data }) => setCenters(data || []))
  }, [])

  async function fetchMaster() {
    setMasterLoading(true)
    // Every structure, not just the newest 1000 — a course whose fee is older
    // than that used to read as "No fee yet" here.
    const { data } = await fetchAllRows(() => supabase
      .from('fee_structures')
      .select('id, total_semesters, program_id, session_id, valid_from, valid_to, programs(program_name, phd_school), academic_sessions(session_name), fee_items(label, category, amount, sort_order)')
      .order('created_at', { ascending: false })
      .order('id'))
    setMasterList(data || [])
    setMasterLoading(false)
  }

  async function handleDeleteStruct(id) {
    if (!confirm('Delete this fee structure? This cannot be undone.')) return
    await supabase.from('fee_structures').delete().eq('id', id)
    fetchMaster()
  }

  // Delete the fee structure(s) for a whole course (all its sessions).
  async function handleDeleteProgramFees(programId, count) {
    const extra = count > 1 ? ` (all ${count} sessions)` : ''
    if (!confirm(`Delete fee for this course${extra}? This cannot be undone.`)) return
    await supabase.from('fee_structures').delete().eq('program_id', programId)
    setDoneSelected(prev => { const n = new Set(prev); n.delete(programId); return n })
    fetchMaster()
  }

  // Bulk-delete all selected Done-tab programs.
  async function handleBulkDeleteDone(feeRows) {
    const selectedRows = feeRows.filter(r => doneSelected.has(r.program_id))
    if (!selectedRows.length) return
    const programIds = selectedRows.map(r => r.program_id)
    const names = selectedRows.map(r => programLabel(r.programs) || 'Unknown').join(', ')
    // Count center_courses entries that will cascade-delete
    const allStructIds = selectedRows.flatMap(r => (r.__sessions || [r]).map(s => s.id).filter(Boolean))
    const { count } = await supabase.from('center_courses')
      .select('id', { count: 'exact', head: true }).in('fee_structure_id', allStructIds)
    if (!confirm(
      `Delete fee structures for ${selectedRows.length} course${selectedRows.length > 1 ? 's' : ''}?\n${names}\n\n` +
      (count ? `This also withdraws the course from ${count} centre allotment${count > 1 ? 's' : ''}.\n\n` : '') +
      `This cannot be undone.`
    )) return
    setBulkDoneDeleting(true)
    for (const pid of programIds) {
      await supabase.from('fee_structures').delete().eq('program_id', pid)
    }
    setBulkDoneDeleting(false)
    setDoneSelected(new Set())
    await fetchMaster()
    setFlash(`Deleted fee structures for ${selectedRows.length} course${selectedRows.length > 1 ? 's' : ''}.`)
    setTimeout(() => setFlash(''), 4000)
  }

  // Auto-allot a newly created fee structure to every center that already
  // offers this program (for any of its other sessions) — so a session added in
  // Fee Master reaches those centers automatically, without re-adding it per
  // center by hand. Allotted courses have no approval step any more, and
  // 'pending' rows are invisible to the center portal and to admission, so it
  // goes in live like a hand-added one.
  async function autoAllotToProgramCenters(programId, newStructureId) {
    const { data: progStructs } = await supabase.from('fee_structures')
      .select('id').eq('program_id', programId)
    const otherIds = (progStructs || []).map(r => r.id).filter(id => id !== newStructureId)
    if (!otherIds.length) return
    const { data: existingCC } = await supabase.from('center_courses')
      .select('center_id').in('fee_structure_id', otherIds)
    const centerIds = [...new Set((existingCC || []).map(r => r.center_id))]
    if (!centerIds.length) return
    // Don't double-insert if the new structure is somehow already allotted.
    const { data: onNew } = await supabase.from('center_courses')
      .select('center_id').eq('fee_structure_id', newStructureId)
    const have = new Set((onNew || []).map(r => r.center_id))
    const now = new Date().toISOString()
    const rows = centerIds.filter(cid => !have.has(cid))
      .map(cid => ({ center_id: cid, fee_structure_id: newStructureId, status: 'approved', approved_at: now }))
    if (rows.length) await supabase.from('center_courses').insert(rows)
  }

  // Quick-add a fee structure for another session of the same program by
  // copying the representative structure's fee items — no full edit needed.
  const [addingSessFor, setAddingSessFor] = useState(null) // program_id while inserting
  const [removingSessFor, setRemovingSessFor] = useState(null) // program_id while deleting
  async function addSessionFee(struct, sessionId) {
    setAddingSessFor(struct.program_id)
    const { data: fs, error } = await supabase.from('fee_structures')
      .insert({ program_id: struct.program_id, session_id: sessionId, total_semesters: struct.total_semesters })
      .select('id').single()
    if (error || !fs) {
      alert('Could not add session: ' + (error?.message || 'unknown error'))
      setAddingSessFor(null)
      return
    }
    const items = (struct.fee_items || []).map((i, idx) => ({
      fee_structure_id: fs.id, label: i.label, category: i.category,
      amount: i.amount, sort_order: i.sort_order ?? idx,
    }))
    if (items.length) await supabase.from('fee_items').insert(items)
    await autoAllotToProgramCenters(struct.program_id, fs.id)
    await fetchMaster()
    setAddingSessFor(null)
  }

  // A `date` column arrives as 'YYYY-MM-DD', which is exactly what <input
  // type="date"> wants; anything else (or null) becomes blank = no limit.
  const day = (v) => (v ? String(v).slice(0, 10) : '')

  // Stamp a validity window onto the given fee structures. Structures, not
  // programmes: with a Session filter on, a row stands for that session alone,
  // and writing to the programme would silently stamp the sessions the filter
  // is hiding. Blank dates clear the window — that is how a fee is re-opened.
  async function applyValidity(structureIds) {
    const ids = [...new Set(structureIds)].filter(Boolean)
    if (!ids.length) return
    if (bulkFrom && bulkTo && bulkFrom > bulkTo) {
      alert('The "valid from" date is after the "valid to" date.')
      return
    }
    setSavingValidity(true)
    const patch = { valid_from: bulkFrom || null, valid_to: bulkTo || null }
    // Hundreds of ids in one .in() blow past the URL length limit, so go in
    // batches — the same trap the centre course lookup hit.
    let failure = null
    for (let i = 0; i < ids.length; i += 100) {
      const { error } = await supabase.from('fee_structures')
        .update(patch).in('id', ids.slice(i, i + 100))
      if (error) { failure = error; break }
    }
    setSavingValidity(false)
    if (failure) { alert('Validity could not be saved: ' + (failure.message || 'unknown error')); return }
    setValidityOpen(false)
    await fetchMaster()
    const what = bulkTo ? `valid till ${bulkTo}` : bulkFrom ? `valid from ${bulkFrom}` : 'no date limit'
    setFlash(`${ids.length} fee structure${ids.length > 1 ? 's' : ''} — ${what}.`)
    setTimeout(() => setFlash(''), 4000)
  }

  // A Fee Master row collapses a course's sessions, so its validity is the best
  // of them: still offerable while ANY session is, and 'expired' only once
  // every one of them has lapsed.
  function rowValidity(list) {
    const states = list.map(s => validityState(s))
    for (const best of ['active', 'open', 'scheduled']) {
      if (states.includes(best)) return best
    }
    return 'expired'
  }

  // Two structures carry the same fee when they run over the same number of
  // semesters and their items match one for one.
  function sameFee(a, b) {
    if ((a.total_semesters || 0) !== (b.total_semesters || 0)) return false
    const norm = s => [...(s.fee_items || [])]
      .map(i => `${(i.label || '').trim()}|${i.category}|${Number(i.amount) || 0}`)
      .sort().join('~')
    return norm(a) === norm(b)
  }

  // Delete the fee structures for the sessions that were unticked.
  //
  // center_courses.fee_structure_id is ON DELETE CASCADE, so this quietly
  // withdraws the course from every centre it was allotted to. That count is
  // read FIRST and named in the confirmation — it is the part that is easy to
  // not think about and impossible to undo.
  async function removeSessionFees(structs) {
    const ids = structs.map(s => s.id).filter(Boolean)
    if (!ids.length) return
    const names = structs.map(s => s.academic_sessions?.session_name || 'All Sessions')

    const { count } = await supabase.from('center_courses')
      .select('id', { count: 'exact', head: true }).in('fee_structure_id', ids)

    if (!confirm(
      `Remove the fee for ${names.join(', ')}?\n\n` +
      (count ? `This also withdraws the course from ${count} centre allotment${count > 1 ? 's' : ''}.\n\n` : '') +
      `This cannot be undone.`
    )) return

    setRemovingSessFor(structs[0]?.program_id || 'x')
    const { error } = await supabase.from('fee_structures').delete().in('id', ids)
    setRemovingSessFor(null)
    if (error) { alert('Nothing was removed:\n\n' + error.message); return }
    await fetchMaster()
    setFlash(`Removed ${names.length} session fee${names.length > 1 ? 's' : ''}.`)
    setTimeout(() => setFlash(''), 4000)
  }

  function openEditor(struct = null) {
    if (struct) {
      const prog = programs.find(p => p.id === struct.program_id)
      setDeptId(prog?.department_id || '')
      setTypeId(prog?.programme_type_id || '')
      setSelectedProgIds(new Set([struct.program_id]))
      // A Fee Master row collapses ALL of a course's sessions into one line, so
      // Edit has to open on what that line shows — three session chips, three
      // sessions selected — not just the newest one it happens to summarise.
      //
      // Only the sessions whose fee actually matches, though: the editor holds
      // ONE set of items and saving writes it to every selected session, so
      // carrying a session that was priced differently would silently overwrite
      // it. Those stay out, and the user edits them from their own row.
      const all = struct.__sessions?.length ? struct.__sessions : [struct]
      const sessIds = all.filter(s => sameFee(s, struct))
        .map(s => s.session_id).filter(Boolean)
      setSelectedSessIds(new Set(
        sessIds.length ? sessIds : struct.session_id ? [struct.session_id] : []
      ))
      setTotalSems(struct.total_semesters || 4)
      setValidFrom(day(struct.valid_from)); setValidTo(day(struct.valid_to))
      setIsEditMode(true)
      const sorted = [...(struct.fee_items || [])].sort((a, b) => a.sort_order - b.sort_order)
      setItems(sorted.map(i => ({ ...i, _key: uid() })))
      setSaved(true)
    } else {
      setDeptId(''); setTypeId('')
      setSelectedProgIds(new Set()); setSelectedSessIds(new Set())
      setTotalSems(4); setIsEditMode(false); setItems(keyed(DEFAULTS)); setSaved(false)
      setValidFrom(''); setValidTo('')
    }
    setTab('editor')
  }

  // Open the editor with SEVERAL programmes selected, so one fee applies to all
  // of them — 30 MBA specialisations share a fee, and entering it 30 times was
  // the whole complaint. The editor already multiplies programmes × sessions;
  // this just gets the list there from the Fee Master.
  function openEditorForPrograms(ids) {
    const list = [...ids]
    if (!list.length) return
    const picks = list.map(id => programs.find(p => p.id === id)).filter(Boolean)
    // Only carry the department / type across when every pick shares one,
    // otherwise leave them blank so the editor's programme list stays complete.
    const same = (key) => picks.every(p => p[key] === picks[0]?.[key]) ? (picks[0]?.[key] || '') : ''
    setDeptId(same('department_id'))
    setTypeId(same('programme_type_id'))
    setSelectedProgIds(new Set(list))
    setSelectedSessIds(new Set())
    setTotalSems(picks[0]?.duration || 4)
    setIsEditMode(false)
    setItems(keyed(DEFAULTS))
    setSaved(false)
    setValidFrom(''); setValidTo('')
    setPicked(new Set())
    setTab('editor')
  }

  // Open a fresh editor pre-selected for a program that has no fee structure yet.
  function openEditorForProgram(pid) {
    const prog = programs.find(p => p.id === pid)
    setDeptId(prog?.department_id || '')
    setTypeId(prog?.programme_type_id || '')
    setSelectedProgIds(new Set([pid]))
    // Every session ticked to begin with; untick the ones this course is not
    // offered in. Opening with NONE ticked was how the session-less rows got
    // made: handleSave reads an empty selection as [null] and writes a single
    // structure that belongs to no session, which is what put "All Sessions"
    // on nearly every course in the Fee Master.
    setSelectedSessIds(new Set(sessions.map(s => s.id)))
    // `duration` is already stored in semesters (per the program form), so use it
    // directly — no ×2 (that double-counted Year-based programs, e.g. a 6-semester
    // Ph.D showed 12).
    setTotalSems(prog?.duration || 4)
    setIsEditMode(false)
    setItems(keyed(DEFAULTS))
    setSaved(false)
    setValidFrom(''); setValidTo('')
    setTab('editor')
  }

  // Auto-load when exactly 1 program is selected (fresh, not edit mode)
  useEffect(() => {
    if (tab !== 'editor' || isEditMode) return
    if (selectedProgIds.size !== 1) return
    const pid = [...selectedProgIds][0]
    const sid = selectedSessIds.size === 1 ? [...selectedSessIds][0] : null
    const prog = programs.find(p => p.id === pid)
    const autoSems = prog?.duration || 4   // duration is in semesters; no ×2
    setTotalSems(autoSems)
    loadSingle(pid, sid, autoSems)
  }, [selectedProgIds, selectedSessIds])

  async function loadSingle(pid, sid, defaultSems = 4) {
    setLoading(true); setSaved(false)
    let q = supabase.from('fee_structures')
      .select('*, fee_items(id, label, category, amount, sort_order)')
      .eq('program_id', pid)
    q = sid ? q.eq('session_id', sid) : q.is('session_id', null)
    const { data } = await q.maybeSingle()
    if (data) {
      setTotalSems(data.total_semesters || defaultSems)
      setValidFrom(day(data.valid_from)); setValidTo(day(data.valid_to))
      const sorted = [...(data.fee_items || [])].sort((a, b) => a.sort_order - b.sort_order)
      setItems(sorted.map(i => ({ ...i, _key: uid() })))
      setSaved(true)
    } else {
      setTotalSems(defaultSems); setItems(keyed(DEFAULTS))
      setValidFrom(''); setValidTo('')
    }
    setLoading(false)
  }

  const add = cat => setItems(p => [...p, { label: '', category: cat, amount: 0, _key: uid() }])
  const upd = (key, field, val) => setItems(p => p.map(i => i._key === key ? { ...i, [field]: val } : i))
  const del = key => setItems(p => p.filter(i => i._key !== key))

  async function handleSave() {
    if (selectedProgIds.size === 0) return
    setSaving(true); setSaved(false)

    const progList = [...selectedProgIds]
    const sessList = selectedSessIds.size > 0 ? [...selectedSessIds] : [null]
    const valid = items.filter(i => i.label.trim())

    // A write that the database refuses used to be swallowed here, and the
    // editor still said "Saved" — so a fee that never landed looked saved.
    // The first failure stops the run and is shown.
    let failure = null

    for (const pid of progList) {
      for (const rawSid of sessList) {
        // Upsert fee_structure
        let q = supabase.from('fee_structures').select('id').eq('program_id', pid)
        q = rawSid ? q.eq('session_id', rawSid) : q.is('session_id', null)
        const { data: existing, error: findErr } = await q.maybeSingle()
        if (findErr) { failure = findErr; break }

        let fid = existing?.id
        const isNew = !fid
        // Blank means "no limit", which has to be written as NULL rather than
        // left alone — clearing an end date is how a fee is un-expired.
        const window = { valid_from: validFrom || null, valid_to: validTo || null }
        if (fid) {
          const { error } = await supabase.from('fee_structures')
            .update({ total_semesters: totalSems, ...window }).eq('id', fid)
          if (error) { failure = error; break }
        } else {
          const { data, error } = await supabase.from('fee_structures').insert({
            program_id: pid, session_id: rawSid || null, total_semesters: totalSems, ...window,
          }).select('id').single()
          if (error) { failure = error; break }
          fid = data?.id
        }
        if (!fid) { failure = { message: 'The fee structure row could not be created.' }; break }

        const { error: delErr } = await supabase.from('fee_items').delete().eq('fee_structure_id', fid)
        if (delErr) { failure = delErr; break }
        if (valid.length) {
          const { error } = await supabase.from('fee_items').insert(
            valid.map((i, idx) => ({
              fee_structure_id: fid, label: i.label.trim(),
              category: i.category, amount: parseFloat(i.amount) || 0, sort_order: idx,
            }))
          )
          if (error) { failure = error; break }
        }
        // A brand-new structure → auto-allot to centers that already offer this
        // program (Pending), matching the quick-add behaviour.
        if (isNew) await autoAllotToProgramCenters(pid, fid)
      }
      if (failure) break
    }

    if (failure) {
      setSaving(false)
      alert('Fee could not be saved: ' + (failure.message || 'unknown error'))
      fetchMaster()
      return
    }

    setSaving(false); setSaved(true)
    fetchMaster()

    // Back to whichever tab the editor was opened from. The confirmation moves
    // with them, so leaving the editor does not also lose the "saved" feedback.
    const count = progList.length * sessList.length
    setFlash(`Saved ${count} fee structure${count > 1 ? 's' : ''}.`)
    setTab(returnTab)
    setTimeout(() => setFlash(''), 4000)
  }

  /* ── cascading filter logic ── */
  const progsByDept  = deptId ? programs.filter(p => p.department_id === deptId) : programs
  const typeIdsInDept = [...new Set(progsByDept.map(p => p.programme_type_id).filter(Boolean))]
  const availableTypes = programmeTypes.filter(t => typeIdsInDept.includes(t.id))

  // Which courses already have a fee structure of any session.
  const feeProgramIds = new Set(masterList.map(s => s.program_id))
  // Something already ticked stays listed even when it has a fee — otherwise a
  // selection would silently disappear from the box that shows it.
  const dropFee = list => hideWithFee
    ? list.filter(p => !feeProgramIds.has(p.id) || selectedProgIds.has(p.id))
    : list
  const filteredProgs = dropFee(typeId ? progsByDept.filter(p => p.programme_type_id === typeId) : progsByDept)

  // The overall search looks at EVERY course, whatever Department / Type say.
  const deptNameOf = id => departments.find(d => d.id === id)?.name || ''
  const searchHits = (() => {
    const q = progSearch.trim().toLowerCase()
    if (!q) return []
    return dropFee(programs).filter(p =>
      programLabel(p).toLowerCase().includes(q) ||
      (p.short_name || '').toLowerCase().includes(q)
    ).slice(0, 40)
  })()

  /* ── editor derived totals ── */
  const entryItems     = items.filter(i => i.category === 'entry')
  const divideItems    = items.filter(i => i.category === 'divide')
  const multiply1Items = items.filter(i => i.category === 'multiply')
  const multiply2Items = items.filter(i => i.category === 'multiply2')
  const allMultiplyItems = [...multiply1Items, ...multiply2Items]
  const entryTotal      = entryItems.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const divideTotal     = divideItems.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const dividePerSem    = divideTotal / (totalSems || 1)
  const multiply1PerSem = multiply1Items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const multiply2PerSem = multiply2Items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const perSem1         = dividePerSem + multiply1PerSem                    // Sem 1 recurring
  const perSem          = dividePerSem + multiply1PerSem + multiply2PerSem  // Sem 2+ recurring
  const grandTotal      = entryTotal + divideTotal + multiply1PerSem * totalSems + multiply2PerSem * Math.max(totalSems - 1, 0)
  const progName = selectedProgIds.size === 1
    ? programLabel(programs.find(p => p.id === [...selectedProgIds][0]))
    : selectedProgIds.size > 1 ? `${selectedProgIds.size} programs selected` : ''

  return (
    <div className="p-6">
      <PageHeader title="Fee Management" subtitle="Program-wise fee structure" />

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-gray-100 p-1 rounded-xl w-fit">
        {/* No tab for the editor: it is opened FROM a program — Add or Edit on
            a Fee Master row, or the bulk button over ticked programs — so it
            always carries the programme it is about. A blank editor reached
            from a tab had no programme behind it. */}
        {[
          { key: 'master', label: 'Fee Master', icon: <List size={14} /> },
          { key: 'allot', label: 'Center Courses', icon: <Building2 size={14} /> },
          { key: 'other', label: 'Other Fee', icon: <FileBadge size={14} /> },
        ].map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${tab === t.key ? 'bg-white text-[#933d18] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
            {t.icon} {t.label}
            {t.key === 'master' && programs.length > 0 && (
              <span className="bg-[#933d18] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full ml-1">{programs.length}</span>
            )}
          </button>
        ))}
      </div>

      {flash && (
        <div className="mb-4 flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-2.5 text-sm font-semibold">
          <Check size={15} /> {flash}
        </div>
      )}

      {/* ══════════════ FEE MASTER TAB ══════════════ */}
      {tab === 'master' && (
        masterLoading ? (
          <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
        ) : programs.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-gray-300">
            <GraduationCap size={52} className="mb-3" />
            <p className="text-base font-semibold text-gray-400">No programs found</p>
            {may('fee_management.manage') && (
            <button onClick={() => openEditor()} className="mt-4 bg-[#933d18] text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-[#7a3214]">
              + Add Fee Structure
            </button>
            )}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3 mb-4">
              <div className="relative flex-1 max-w-sm min-w-[200px]">
                <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Search</label>
                <Search size={14} className="absolute left-3 top-[34px] -translate-y-1/2 text-gray-400" />
                <input
                  className="w-full pl-9 pr-8 py-2.5 text-sm border border-gray-200 rounded-xl bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10"
                  placeholder="Search by program or session..."
                  value={masterSearch}
                  onChange={e => setMasterSearch(e.target.value)}
                />
                {masterSearch && (
                  <button onClick={() => setMasterSearch('')} className="absolute right-2.5 top-[34px] -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    <X size={13} />
                  </button>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Department</label>
                <select value={masterDept} onChange={e => setMasterDept(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold text-gray-700 bg-white min-w-[170px] focus:outline-none focus:ring-2 focus:ring-[#933d18]/20">
                  <option value="all">All Departments</option>
                  {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Program Type</label>
                <select value={masterType} onChange={e => setMasterType(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold text-gray-700 bg-white min-w-[150px] focus:outline-none focus:ring-2 focus:ring-[#933d18]/20">
                  <option value="all">All Types</option>
                  {programmeTypes.map(t => <option key={t.id} value={t.id}>{t.programme_type_name}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Session</label>
                <select value={masterSession} onChange={e => setMasterSession(e.target.value)}
                  className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm font-semibold text-gray-700 bg-white min-w-[150px] focus:outline-none focus:ring-2 focus:ring-[#933d18]/20">
                  <option value="all">All Sessions</option>
                  {sessions.map(s => <option key={s.id} value={s.id}>{s.session_name}</option>)}
                </select>
              </div>
            </div>
            {(() => {
              const q = masterSearch.toLowerCase()
              const progMap = Object.fromEntries(programs.map(p => [p.id, p]))
              const filtered = masterList.filter(s => {
                const prog = progMap[s.program_id]
                if (masterDept !== 'all' && prog?.department_id !== masterDept) return false
                if (masterType !== 'all' && prog?.programme_type_id !== masterType) return false
                if (masterSession !== 'all' && s.session_id !== masterSession) return false
                if (q && !(
                  programLabel(s.programs).toLowerCase().includes(q) ||
                  (s.academic_sessions?.session_name || '').toLowerCase().includes(q)
                )) return false
                return true
              })
              // Collapse the per-session fee rows into ONE row per course (program).
              // A program with fees for 2 sessions becomes a single row; the newest
              // session (masterList is ordered newest-first) is the representative.
              const byProgram = new Map()
              for (const s of filtered) {
                if (!byProgram.has(s.program_id)) byProgram.set(s.program_id, [])
                byProgram.get(s.program_id).push(s)
              }
              const feeRows = [...byProgram.values()].map(list => {
                const labels = [...new Set(list.map(s => validityLabel(s)))]
                return {
                  ...list[0], __sessions: list, __sessionCount: list.length,
                  __validity: rowValidity(list),
                  // Sessions priced for different windows cannot be summed up in
                  // one line, so say so rather than showing the newest one's.
                  __validityLabel: labels.length === 1 ? labels[0] : 'Mixed',
                }
              })
              // Programs that have NO fee structure yet — show them too so every
              // course is visible/searchable (e.g. B.Com without a fee structure).
              const structProgramIds = new Set(masterList.map(s => s.program_id))
              const programRows = programs
                .filter(p => !structProgramIds.has(p.id))
                .filter(p => {
                  if (masterDept !== 'all' && p.department_id !== masterDept) return false
                  if (masterType !== 'all' && p.programme_type_id !== masterType) return false
                  if (q && !programLabel(p).toLowerCase().includes(q)) return false
                  return true
                })
                .map(p => ({
                  __programOnly: true,
                  id: `prog_${p.id}`,
                  program_id: p.id,
                  // duration is already the total semester count for every
                  // programme (a 3-year Ph.D is 6) — doubling it for Year
                  // mode overstated the course total in the fee master/PDF.
                  total_semesters: p.duration || null,
                  programs: { program_name: p.program_name, phd_school: p.phd_school },
                }))
              const expiredRows = feeRows.filter(r => r.__validity === 'expired')
              const allRows = masterStatus === 'done' ? feeRows
                : masterStatus === 'pending' ? programRows
                : masterStatus === 'expired' ? expiredRows
                : [...feeRows, ...programRows]
              const deptMap = Object.fromEntries(departments.map(d => [d.id, d.name]))
              return (
            <>
            {/* Status sub-tabs: Done = fee created, Pending = no fee yet */}
            <div className="flex items-center gap-3 flex-wrap mb-3">
            <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit">
              {[
                { key: 'all', label: 'All', count: feeRows.length + programRows.length },
                { key: 'done', label: 'Done', count: feeRows.length },
                { key: 'pending', label: 'Pending', count: programRows.length },
                // The list to work from when a fee is due for revision: these
                // are the courses centres can no longer be offered.
                { key: 'expired', label: 'Expired', count: expiredRows.length },
              ].map(t => (
                <button key={t.key} onClick={() => setMasterStatus(t.key)}
                  className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${masterStatus === t.key ? 'bg-white text-[#933d18] shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
                  {t.label}
                  <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${masterStatus === t.key ? 'bg-[#933d18] text-white' : 'bg-gray-200 text-gray-500'}`}>
                    {t.count}
                  </span>
                </button>
              ))}
            </div>
            {/* "How long does this fee stand?" — set it on the ticked courses,
                or on everything the filters are showing. Past the end date the
                course stops being offered to centres. */}
            {may('fee_management.manage') && (
            <button onClick={() => {
              setBulkScope(picked.size ? 'picked' : 'filtered')
              setBulkFrom(''); setBulkTo(''); setValidityOpen(true)
            }}
              className="ml-auto flex items-center gap-1.5 text-xs font-bold text-[#933d18] bg-[#933d18]/8 hover:bg-[#933d18]/15 px-3.5 py-2 rounded-xl transition-colors">
              <CalendarClock size={14} /> Set Validity
            </button>
            )}
            {/* Rows come from allRows, so the export matches the sub-tab, the
                search and every filter exactly as the table shows them. A row
                with no fee exports blank money columns rather than a dash. */}
            <ExportButtons title="Fee Master" rows={allRows}
              filename={`fee-master${masterStatus !== 'all' ? '_' + masterStatus : ''}`}
              meta={[
                ...(masterSearch ? [`Search: ${masterSearch}`] : []),
                ...(masterStatus !== 'all' ? [`Showing: ${
                  masterStatus === 'done' ? 'with fee'
                  : masterStatus === 'pending' ? 'without fee'
                  : 'expired fee'}`] : []),
                `${allRows.length} courses (${feeRows.length} with fee, ${programRows.length} without)`,
              ]}
              columns={[
                { header: 'Program', value: r => programLabel(r.programs) },
                { header: 'Department', value: r => deptMap[progMap[r.program_id]?.department_id] || '' },
                { header: 'Session', value: r => r.__programOnly ? 'All Sessions'
                  : (r.__sessions || [r]).map(x => x.academic_sessions?.session_name).filter(Boolean).join(', ') },
                { header: 'Semesters', value: r => r.total_semesters || '' },
                { header: 'Fee Components', value: r => r.__programOnly ? 0 : (r.fee_items?.length || 0) },
                { header: 'Entry Fees', value: r => r.__programOnly ? '' : calcTotals(r.fee_items, r.total_semesters).entryTotal,
                  pdfValue: r => r.__programOnly ? '—' : `₹${fmt(calcTotals(r.fee_items, r.total_semesters).entryTotal)}` },
                { header: 'Per Sem', value: r => r.__programOnly ? '' : calcTotals(r.fee_items, r.total_semesters).perSem,
                  pdfValue: r => r.__programOnly ? '—' : `₹${fmt(calcTotals(r.fee_items, r.total_semesters).perSem)}` },
                { header: 'Grand Total', value: r => r.__programOnly ? '' : calcTotals(r.fee_items, r.total_semesters).grandTotal,
                  pdfValue: r => r.__programOnly ? '—' : `₹${fmt(calcTotals(r.fee_items, r.total_semesters).grandTotal)}` },
                { header: 'Fee Status', value: r => r.__programOnly ? 'No fee yet' : 'Fee set' },
                { header: 'Valid', value: r => r.__programOnly ? '' : r.__validityLabel },
                { header: 'Validity Status', value: r => r.__programOnly ? '' : r.__validity },
              ]} />
            </div>
            {picked.size > 0 && (
              <div className="flex items-center justify-between gap-3 flex-wrap mb-3 bg-[#933d18]/8 border border-[#933d18]/20 rounded-xl px-4 py-2.5">
                <p className="text-sm font-semibold text-[#933d18]">
                  {picked.size} course{picked.size > 1 ? 's' : ''} selected
                  <span className="font-normal text-gray-500"> — give them all the same fee in one go</span>
                </p>
                <div className="flex gap-2">
                  <button onClick={() => setPicked(new Set())}
                    className="text-xs font-bold text-gray-500 hover:text-[#933d18] underline px-2">Clear</button>
                  {may('fee_management.manage') && (
                  <Button size="md" onClick={() => openEditorForPrograms(picked)}>
                    <Plus size={14} /> Set Fee for {picked.size}
                  </Button>
                  )}
                </div>
              </div>
            )}
            {/* Bulk delete bar — shown only in Done tab when rows are ticked */}
            {masterStatus === 'done' && doneSelected.size > 0 && (
              <div className="flex items-center justify-between gap-3 flex-wrap mb-3 bg-red-50 border border-red-200 rounded-xl px-4 py-2.5">
                <p className="text-sm font-semibold text-red-700">
                  {doneSelected.size} course{doneSelected.size > 1 ? 's' : ''} selected for deletion
                </p>
                <div className="flex gap-2">
                  <button onClick={() => setDoneSelected(new Set())}
                    className="text-xs font-bold text-gray-500 hover:text-red-600 underline px-2">Clear</button>
                  {may('fee_management.manage') && (
                  <button
                    disabled={bulkDoneDeleting}
                    onClick={() => handleBulkDeleteDone(feeRows)}
                    className="flex items-center gap-1.5 text-xs font-bold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 px-3.5 py-2 rounded-xl transition-colors">
                    <Trash2 size={13} />
                    {bulkDoneDeleting ? 'Deleting…' : `Delete ${doneSelected.size} Selected`}
                  </button>
                  )}
                </div>
              </div>
            )}
            <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
              {allRows.length === 0 && (masterSearch || masterDept !== 'all' || masterType !== 'all' || masterSession !== 'all' || masterStatus !== 'all') && (
                <div className="flex flex-col items-center justify-center py-14 text-gray-300">
                  <Search size={36} className="mb-2" />
                  <p className="text-sm font-semibold text-gray-400">No courses match the selected filters</p>
                </div>
              )}
              {allRows.length > 0 && (
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#933d18]">
                    <th className="px-4 py-3 w-10">
                      {masterStatus === 'done' ? (
                        // Done tab: header checkbox controls doneSelected
                        <input type="checkbox"
                          title="Select all for bulk delete"
                          checked={feeRows.length > 0 && feeRows.every(r => doneSelected.has(r.program_id))}
                          onChange={e => setDoneSelected(e.target.checked
                            ? new Set(feeRows.map(r => r.program_id))
                            : new Set())}
                          className="accent-white w-4 h-4 align-middle" />
                      ) : (
                        // All / Pending / Expired: header checkbox controls picked (bulk fee set)
                        <input type="checkbox"
                          title="Select every course listed"
                          checked={allRows.length > 0 && allRows.every(r => picked.has(r.program_id))}
                          onChange={e => setPicked(e.target.checked
                            ? new Set(allRows.map(r => r.program_id))
                            : new Set())}
                          className="accent-white w-4 h-4 align-middle" />
                      )}
                    </th>
                    <th className="text-left text-white font-semibold px-4 py-3">#</th>
                    <th className="text-left text-white font-semibold px-4 py-3">Program</th>
                    <th className="text-left text-white font-semibold px-4 py-3">Department</th>
                    <th className="text-left text-white font-semibold px-4 py-3">Session</th>
                    <th className="text-center text-white font-semibold px-4 py-3">Semesters</th>
                    <th className="text-center text-white font-semibold px-4 py-3 whitespace-nowrap">Valid</th>
                    <th className="text-right text-white font-semibold px-4 py-3">Entry Fees</th>
                    <th className="text-right text-white font-semibold px-4 py-3">Per Sem</th>
                    <th className="text-right text-white font-semibold px-4 py-3">Grand Total</th>
                    <th className="text-center text-white font-semibold px-4 py-3 whitespace-nowrap">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {allRows.map((struct, i) => {
                    if (struct.__programOnly) {
                      return (
                        <tr key={struct.id} className={`border-b border-gray-50 hover:bg-gray-50 transition-colors ${picked.has(struct.program_id) ? 'bg-[#933d18]/5' : i % 2 === 0 ? '' : 'bg-gray-50/50'}`}>
                          <td className="px-4 py-3">
                            <input type="checkbox" checked={picked.has(struct.program_id)}
                              onChange={() => togglePicked(struct.program_id)}
                              className="accent-[#933d18] w-4 h-4 align-middle" />
                          </td>
                          <td className="px-4 py-3 text-gray-400 text-xs">{i + 1}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <p className="font-semibold text-gray-900">{programLabel(struct.programs) || '—'}</p>
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700">No fee yet</span>
                            </div>
                            <p className="text-xs text-gray-400 mt-0.5">Fee structure not created</p>
                          </td>
                          <td className="px-4 py-3 text-gray-600 text-xs">
                            {deptMap[progMap[struct.program_id]?.department_id] || <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-4 py-3 text-gray-500 text-xs"><span className="text-gray-300">All Sessions</span></td>
                          <td className="px-4 py-3 text-center">
                            <span className="bg-gray-100 text-gray-700 font-bold text-xs px-2.5 py-1 rounded-full">
                              {struct.total_semesters ? `${struct.total_semesters} Sem` : '—'}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-center text-gray-300 text-xs">—</td>
                          <td className="px-4 py-3 text-right text-gray-300 text-xs">—</td>
                          <td className="px-4 py-3 text-right text-gray-300 text-xs">—</td>
                          <td className="px-4 py-3 text-right text-gray-300 text-xs">—</td>
                          <td className="px-4 py-3 text-center">
                            {may('fee_management.manage') && (
                            <button onClick={() => openEditorForProgram(struct.program_id)} title="Add Fee Structure"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#933d18] bg-[#933d18]/8 hover:bg-[#933d18]/15 px-3 py-1.5 rounded-lg transition-colors">
                              <Plus size={12} /> Add Fee
                            </button>
                            )}
                          </td>
                        </tr>
                      )
                    }
                    const t = calcTotals(struct.fee_items, struct.total_semesters)
                    return (
                      <tr key={struct.id} className={`border-b border-gray-50 hover:bg-gray-50 transition-colors ${
                        masterStatus === 'done' && doneSelected.has(struct.program_id) ? 'bg-red-50'
                        : picked.has(struct.program_id) ? 'bg-[#933d18]/5'
                        : i % 2 === 0 ? '' : 'bg-gray-50/50'}`}>
                        <td className="px-4 py-3">
                          {masterStatus === 'done' ? (
                            <input type="checkbox" checked={doneSelected.has(struct.program_id)}
                              onChange={() => toggleDoneSelected(struct.program_id)}
                              className="accent-red-600 w-4 h-4 align-middle" />
                          ) : (
                            <input type="checkbox" checked={picked.has(struct.program_id)}
                              onChange={() => togglePicked(struct.program_id)}
                              className="accent-[#933d18] w-4 h-4 align-middle" />
                          )}
                        </td>
                        <td className="px-4 py-3 text-gray-400 text-xs">{i + 1}</td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-gray-900">{programLabel(struct.programs) || '—'}</p>
                          <p className="text-xs text-gray-400 mt-0.5">{struct.fee_items?.length || 0} fee components</p>
                        </td>
                        <td className="px-4 py-3 text-gray-600 text-xs">
                          {deptMap[progMap[struct.program_id]?.department_id] || <span className="text-gray-300">—</span>}
                        </td>
                        <td className="px-4 py-3 text-gray-500 text-xs">
                          {/* Only the named sessions get a chip. A structure
                              with no session is a fallback, not a session, and
                              an "All Sessions" chip on nearly every course was
                              noise that pushed the real ones out of view. It is
                              still there, still editable, and still counted. */}
                          <div className="flex flex-wrap items-center gap-1 max-w-[200px]">
                            {(struct.__sessions || [struct]).filter(s => s.academic_sessions?.session_name).map(s => (
                              <span key={s.id} className="bg-indigo-50 text-indigo-700 font-semibold px-2 py-0.5 rounded-full whitespace-nowrap">
                                {s.academic_sessions.session_name}
                              </span>
                            ))}
                            {!(struct.__sessions || [struct]).some(s => s.academic_sessions?.session_name) && (
                              // Nothing but the fallback: say so rather than
                              // leaving the cell blank.
                              <span className="text-gray-300">No session set</span>
                            )}
                            {may('fee_management.manage') && (<>
                            <AddSessionBtn
                              sessions={sessions}
                              existingIds={new Set((struct.__sessions || [struct]).map(s => s.session_id).filter(Boolean))}
                              busy={addingSessFor === struct.program_id}
                              onPick={sid => addSessionFee(struct, sid)}
                            />
                            <RemoveSessionBtn
                              structs={struct.__sessions || [struct]}
                              busy={removingSessFor === struct.program_id}
                              onRemove={removeSessionFees}
                            />
                            </>)}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <span className="bg-gray-100 text-gray-700 font-bold text-xs px-2.5 py-1 rounded-full">
                            {struct.total_semesters} Sem
                          </span>
                        </td>
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          <div className="text-[11px] text-gray-600">{struct.__validityLabel}</div>
                          {struct.__validity !== 'open' && (
                            <span className={`inline-block mt-0.5 text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              struct.__validity === 'expired' ? 'bg-red-100 text-red-700'
                              : struct.__validity === 'scheduled' ? 'bg-amber-50 text-amber-700'
                              : 'bg-emerald-50 text-emerald-700'}`}>
                              {struct.__validity === 'expired' ? 'Expired'
                                : struct.__validity === 'scheduled' ? 'Not started' : 'Active'}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right text-amber-700 font-semibold text-xs">
                          ₹{fmt(t.entryTotal)}
                        </td>
                        <td className="px-4 py-3 text-right text-[#933d18] font-semibold text-xs">
                          ₹{fmt(t.perSem)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span className="font-black text-gray-900">₹{fmt(t.grandTotal)}</span>
                        </td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1.5">
                            <button onClick={() => setViewStruct(struct)} title="View"
                              className="flex items-center gap-1 text-xs font-semibold text-indigo-600 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1.5 rounded-lg transition-colors">
                              <Eye size={12} /> View
                            </button>
                            <button onClick={() => generateFeePDF(struct)} title="Download PDF"
                              className="flex items-center gap-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-2.5 py-1.5 rounded-lg transition-colors">
                              <Download size={12} /> PDF
                            </button>
                            {may('fee_management.manage') && (<>
                            <button onClick={() => openEditor(struct)} title="Edit"
                              className="flex items-center gap-1 text-xs font-semibold text-[#933d18] bg-[#933d18]/8 hover:bg-[#933d18]/15 px-2.5 py-1.5 rounded-lg transition-colors">
                              <Pencil size={12} /> Edit
                            </button>
                            <button onClick={() => handleDeleteProgramFees(struct.program_id, struct.__sessionCount)} title="Delete"
                              className="flex items-center gap-1 text-xs font-semibold text-red-600 bg-red-50 hover:bg-red-100 px-2.5 py-1.5 rounded-lg transition-colors">
                              <Trash2 size={12} />
                            </button>
                            </>)}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-gray-50 border-t-2 border-gray-200">
                    {/* Seven columns before the money: checkbox, #, Program,
                        Department, Session, Semesters, Valid. The entry total
                        used to sit a column early, under Semesters. */}
                    <td colSpan={7} className="px-4 py-3 font-bold text-gray-700 text-sm">
                      {`${allRows.length} courses (${feeRows.length} with fee, ${programRows.length} without`
                        + (expiredRows.length ? `, ${expiredRows.length} expired)` : ')')}
                    </td>
                    <td className="px-4 py-3 text-right font-black text-amber-700">
                      ₹{fmt(feeRows.reduce((s, st) => s + calcTotals(st.fee_items, st.total_semesters).entryTotal, 0))}
                    </td>
                    <td className="px-4 py-3 text-right font-black text-[#933d18]">—</td>
                    <td className="px-4 py-3 text-right font-black text-gray-900">—</td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
              )}
            </div>

            {validityOpen && (() => {
              // Only courses that HAVE a fee can carry a window. Each row is
              // counted as a course but written per fee structure, so a row
              // showing three session chips stamps all three.
              const structsOf = rows => rows.flatMap(r => (r.__sessions || []).map(s => s.id))
              const pickedRows   = feeRows.filter(r => picked.has(r.program_id))
              const filteredRows = allRows.filter(r => !r.__programOnly)
              const targetRows = bulkScope === 'picked' ? pickedRows : filteredRows
              const targets = structsOf(targetRows)
              const scopes = [
                { key: 'picked', label: 'Ticked courses', n: pickedRows.length },
                { key: 'filtered', label: 'All courses shown by the filters', n: filteredRows.length },
              ]
              return (
                <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
                  onClick={() => !savingValidity && setValidityOpen(false)}>
                  <div className="bg-white rounded-2xl w-full max-w-lg shadow-xl" onClick={e => e.stopPropagation()}>
                    <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
                      <div>
                        <h3 className="font-black text-gray-900 flex items-center gap-2">
                          <CalendarClock size={17} className="text-[#933d18]" /> Fee Validity
                        </h3>
                        <p className="text-xs text-gray-400 mt-0.5">
                          How long this fee may be offered. Past the end date the course stops
                          showing for centres — students already admitted are unaffected.
                        </p>
                      </div>
                      <button onClick={() => setValidityOpen(false)} disabled={savingValidity}
                        className="text-gray-400 hover:text-gray-700 disabled:opacity-40"><X size={18} /></button>
                    </div>

                    <div className="p-5 space-y-4">
                      <div>
                        <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1.5">Apply to</label>
                        <div className="space-y-1.5">
                          {scopes.map(s => (
                            <label key={s.key}
                              className={`flex items-center gap-2.5 px-3 py-2 rounded-xl border cursor-pointer text-sm transition-colors ${
                                bulkScope === s.key ? 'border-[#933d18] bg-[#933d18]/5' : 'border-gray-200 hover:bg-gray-50'} ${
                                s.n === 0 ? 'opacity-40 cursor-not-allowed' : ''}`}>
                              <input type="radio" name="validity-scope" className="accent-[#933d18]"
                                checked={bulkScope === s.key} disabled={s.n === 0}
                                onChange={() => setBulkScope(s.key)} />
                              <span className="flex-1 text-gray-700">{s.label}</span>
                              <span className="text-xs font-bold text-[#933d18] bg-[#933d18]/10 px-2 py-0.5 rounded-full">{s.n}</span>
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Valid From</label>
                          <input type="date" value={bulkFrom} onChange={e => setBulkFrom(e.target.value)}
                            className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10" />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-1">Valid To</label>
                          <input type="date" value={bulkTo} onChange={e => setBulkTo(e.target.value)} min={bulkFrom || undefined}
                            className="w-full px-3 py-2.5 text-sm border border-gray-200 rounded-xl focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/10" />
                        </div>
                      </div>

                      <p className="text-xs text-gray-500 bg-gray-50 border border-gray-100 rounded-xl px-3 py-2.5">
                        {!bulkFrom && !bulkTo
                          ? <>Both dates blank <strong>removes</strong> the limit — the fee is offered until further notice. That is how an expired fee is re-opened.</>
                          : bulkTo && bulkTo < todayISO()
                            ? <><strong className="text-red-600">This end date is in the past</strong>, so these courses will stop showing for centres straight away.</>
                            : <>Applies to {targets.length} fee structure{targets.length > 1 ? 's' : ''} across {targetRows.length} course{targetRows.length > 1 ? 's' : ''}.</>}
                      </p>
                    </div>

                    <div className="flex justify-end gap-2 px-5 py-4 border-t border-gray-100">
                      <button onClick={() => setValidityOpen(false)} disabled={savingValidity}
                        className="px-4 py-2 text-sm font-semibold text-gray-500 hover:text-gray-800 disabled:opacity-40">Cancel</button>
                      <Button size="md" disabled={savingValidity || targets.length === 0}
                        onClick={() => applyValidity(targets)}>
                        <Save size={14} /> {savingValidity ? 'Saving…' : `Apply to ${targetRows.length}`}
                      </Button>
                    </div>
                  </div>
                </div>
              )
            })()}
            </>
              )
            })()}
          </>
        )
      )}

      {/* ══════════════ VIEW MODAL ══════════════ */}
      {viewStruct && <FeeViewModal struct={viewStruct} onClose={() => setViewStruct(null)} onPDF={() => generateFeePDF(viewStruct)} />}

      {/* ══════════════ EDITOR TAB ══════════════ */}
      {tab === 'editor' && (
        <>
          {/* Cascading Selectors */}
          <div className="bg-white border border-gray-200 rounded-2xl p-5 mb-6 shadow-sm">
            <p className="text-xs font-bold text-gray-400 uppercase tracking-widest mb-4">Select Programs & Sessions</p>

            {/* Find a course straight away, without walking the three steps. */}
            <div className="mb-4">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[260px]">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input value={progSearch} onChange={e => setProgSearch(e.target.value)}
                    placeholder="Search any course by name or short name — e.g. MBA"
                    className="w-full pl-9 pr-9 py-2.5 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15" />
                  {progSearch && (
                    <button onClick={() => setProgSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">
                      <X size={14} />
                    </button>
                  )}
                </div>
                <label className="flex items-center gap-2 text-xs font-semibold text-gray-600 whitespace-nowrap cursor-pointer">
                  <input type="checkbox" checked={hideWithFee}
                    onChange={e => setHideWithFee(e.target.checked)}
                    className="accent-[#933d18] w-4 h-4" />
                  Hide courses that already have a fee
                </label>
              </div>

              {progSearch.trim() && (
                <div className="mt-2 border border-gray-200 rounded-xl bg-white max-h-64 overflow-y-auto">
                  {searchHits.length === 0 ? (
                    <p className="px-4 py-4 text-xs text-gray-400 text-center">
                      No course matches “{progSearch}”
                      {hideWithFee && <> — it may already have a fee. Untick the box above to include those.</>}
                    </p>
                  ) : searchHits.map(p => (
                    <button key={p.id} type="button"
                      onClick={() => {
                        const next = new Set(selectedProgIds)
                        next.has(p.id) ? next.delete(p.id) : next.add(p.id)
                        setSelectedProgIds(next); setIsEditMode(false); setSaved(false)
                      }}
                      className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left border-b border-gray-50 last:border-0 transition-colors ${
                        selectedProgIds.has(p.id) ? 'bg-[#933d18]/5' : 'hover:bg-gray-50'}`}>
                      <input type="checkbox" readOnly checked={selectedProgIds.has(p.id)} className="accent-[#933d18] w-4 h-4 pointer-events-none" />
                      <span className="flex-1 min-w-0">
                        <span className="text-xs font-semibold text-gray-800">{programLabel(p)}</span>
                        {p.short_name && (
                          <span className="ml-1.5 text-[10px] font-bold text-[#933d18] bg-[#933d18]/8 px-1.5 py-0.5 rounded">{p.short_name}</span>
                        )}
                        {feeProgramIds.has(p.id) && (
                          <span className="ml-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">fee set</span>
                        )}
                        <span className="block text-[11px] text-gray-400 mt-0.5">{deptNameOf(p.department_id) || '—'}</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 mb-4">
              <SearchableDropdown
                label="Step 1 — Department"
                placeholder="Search & select department"
                value={deptId}
                onChange={v => { setDeptId(v); setTypeId(''); setSelectedProgIds(new Set()); setIsEditMode(false); setSaved(false) }}
                options={departments}
                getLabel={d => d.name}
              />
              <SearchableDropdown
                label="Step 2 — Program Type"
                placeholder={deptId ? 'Search & select type' : 'Select department first'}
                value={typeId}
                onChange={v => { setTypeId(v); setSelectedProgIds(new Set()); setIsEditMode(false); setSaved(false) }}
                options={availableTypes}
                getLabel={t => t.programme_type_name}
                disabled={!deptId}
              />
              <MultiCheckDropdown
                label="Step 3 — Programs"
                placeholder={typeId ? 'Search by name or short name' : 'Select type first'}
                selectedIds={selectedProgIds}
                onChange={v => { setSelectedProgIds(v); setIsEditMode(false); setSaved(false) }}
                options={filteredProgs}
                getLabel={programLabel}
                getSubLabel={p => p.short_name}
                getNote={p => feeProgramIds.has(p.id) ? 'fee set' : ''}
                disabled={!typeId}
              />
              {/* Not a filter — this decides which sessions get a fee. The old
                  "All Sessions (no filter)" read as "leave it and you get them
                  all", when an empty selection actually writes ONE fee that
                  belongs to no session at all. */}
              <MultiCheckDropdown
                label="Sessions"
                placeholder="None — saves one fee with no session"
                selectedIds={selectedSessIds}
                onChange={v => { setSelectedSessIds(v); setIsEditMode(false); setSaved(false) }}
                options={sessions}
                getLabel={s => s.session_name}
              />
            </div>
            <div className="flex flex-wrap gap-3 items-center border-t border-gray-100 pt-4">
              {selectedProgIds.size > 0 && (
                <div className="flex items-center gap-1.5 text-xs text-gray-500">
                  <span className="bg-[#933d18]/10 text-[#933d18] font-bold px-2.5 py-1 rounded-full">
                    {selectedProgIds.size} program{selectedProgIds.size > 1 ? 's' : ''}
                  </span>
                  {selectedSessIds.size > 0 && (
                    <><span className="text-gray-300">×</span>
                    <span className="bg-indigo-100 text-indigo-700 font-bold px-2.5 py-1 rounded-full">
                      {selectedSessIds.size} session{selectedSessIds.size > 1 ? 's' : ''}
                    </span>
                    <span className="text-gray-400">= {selectedProgIds.size * selectedSessIds.size} structures</span></>
                  )}
                </div>
              )}
              <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-2.5">
                <span className="text-sm text-gray-500 whitespace-nowrap">Total Semesters</span>
                <select className="text-sm font-black text-[#933d18] focus:outline-none bg-transparent"
                  value={totalSems} onChange={e => setTotalSems(Number(e.target.value))}>
                  {[1,2,3,4,5,6,7,8,9,10].map(n => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              {/* How long this fee stands. Blank = no limit, which is what
                  every fee carried before validity existed. */}
              <div className="flex items-center gap-2 bg-white border border-gray-200 rounded-xl px-3 py-2 flex-wrap">
                <CalendarClock size={14} className="text-gray-400" />
                <span className="text-sm text-gray-500 whitespace-nowrap">Valid</span>
                <input type="date" value={validFrom} onChange={e => setValidFrom(e.target.value)}
                  title="Valid from — blank means no start limit"
                  className="text-sm text-gray-800 focus:outline-none bg-transparent" />
                <span className="text-gray-300">→</span>
                <input type="date" value={validTo} onChange={e => setValidTo(e.target.value)}
                  min={validFrom || undefined}
                  title="Valid to — blank means no end limit"
                  className="text-sm text-gray-800 focus:outline-none bg-transparent" />
                {(validFrom || validTo) && (
                  <button onClick={() => { setValidFrom(''); setValidTo('') }}
                    title="Remove the date limit"
                    className="text-gray-300 hover:text-red-500"><X size={13} /></button>
                )}
                {validTo && validTo < todayISO() && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">Expired</span>
                )}
              </div>
              {may('fee_management.manage') && selectedProgIds.size > 0 && (
                <Button onClick={handleSave} disabled={saving}>
                  <Save size={14} />
                  {saving ? 'Saving...' : saved ? '✓ Saved' : `Save${selectedProgIds.size > 1 || selectedSessIds.size > 1 ? ' All' : ''}`}
                </Button>
              )}
            </div>
          </div>

          {selectedProgIds.size === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-gray-300">
              <GraduationCap size={52} className="mb-3" />
              <p className="text-base font-semibold text-gray-400">Select at least one program to configure fees</p>
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>
          ) : (
            <>
              {/* A scratch pad, not part of the fee: nothing here is saved or
                  reaches a centre. Fed the same per-semester figures the
                  structure table's TOTAL row shows, so the two agree. */}
              <FeeCalculator
                semAmounts={Array.from({ length: totalSems }, (_, i) => i === 0 ? entryTotal + perSem1 : perSem)}
                grandTotal={grandTotal}
                centers={centers} />

              {/* 3 input columns */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
                <FeeCol title="One-time Fees" badge="entry"
                  hint="Paid once at admission (e.g. Prospectus)"
                  headerCls="bg-amber-500" footerCls="bg-amber-50 border-amber-100"
                  textCls="text-amber-700" addCls="text-amber-600 border-amber-300 hover:bg-amber-50"
                  items={entryItems} totalLabel="One-time Total" total={entryTotal}
                  onAdd={() => add('entry')} onUpd={upd} onDel={del}
                  colRight="Amount" />

                <FeeCol title="University Fee" badge="÷ sems"
                  hint={`Enter total → ÷ ${totalSems} = per sem`}
                  headerCls="bg-[#933d18]" footerCls="bg-[#fef9f6] border-[#f0e6df]"
                  textCls="text-[#933d18]" addCls="text-[#933d18] border-[#933d18]/30 hover:bg-[#933d18]/5"
                  items={divideItems} totalLabel={`Per Sem (÷${totalSems})`} total={dividePerSem}
                  onAdd={() => add('divide')} onUpd={upd} onDel={del}
                  colRight="Total Amount" showPerSem totalSems={totalSems} />

                <FeeCol title="Per Semester Fees" badge="× sems"
                  hint={`Per-sem amount (toggle Sem 2+ for reg. fees)`}
                  headerCls="bg-indigo-600" footerCls="bg-indigo-50 border-indigo-100"
                  textCls="text-indigo-700" addCls="text-indigo-600 border-indigo-300 hover:bg-indigo-50"
                  items={allMultiplyItems} totalLabel="Per Sem (Sem 2+)" total={multiply1PerSem + multiply2PerSem}
                  onAdd={() => add('multiply')} onUpd={upd} onDel={del}
                  colRight="Per Sem Amount" showTotal showToggle totalSems={totalSems} />
              </div>

              {/* Fee Structure Table */}
              <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
                <div className="flex items-center justify-between px-5 py-3 border-b border-gray-100">
                  <div>
                    <h3 className="font-bold text-gray-800">Fee Structure Table</h3>
                    <p className="text-xs text-gray-400 mt-0.5">{progName}</p>
                  </div>
                  <span className="text-xs font-bold text-[#933d18] bg-[#933d18]/8 px-3 py-1 rounded-full">
                    Grand Total: ₹{fmt(grandTotal)}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[#933d18]">
                        <th className="text-left text-white font-semibold px-4 py-2.5 whitespace-nowrap">Fee Component</th>
                        <th className="text-center text-white font-semibold px-3 py-2.5">Type</th>
                        <th className="text-right text-white font-semibold px-3 py-2.5 whitespace-nowrap">Entry</th>
                        {Array.from({ length: totalSems }, (_, i) => (
                          <th key={i} className="text-right text-white font-semibold px-3 py-2.5 whitespace-nowrap">Sem {i+1}</th>
                        ))}
                        <th className="text-right text-white font-semibold px-4 py-2.5 whitespace-nowrap">Course Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {entryItems.filter(isCharged).map((item, idx) => (
                        <tr key={item._key} className={idx % 2 === 0 ? 'bg-amber-50/40' : 'bg-white'}>
                          <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                          <td className="px-3 py-2 text-center"><span className="bg-amber-100 text-amber-700 font-bold px-2 py-0.5 rounded text-[10px]">One-time</span></td>
                          <td className="px-3 py-2 text-right font-semibold text-amber-700">{parseFloat(item.amount) > 0 ? `₹${fmt(parseFloat(item.amount))}` : '—'}</td>
                          {Array.from({ length: totalSems }, (_, i) => <td key={i} className="px-3 py-2 text-right text-gray-300">—</td>)}
                          <td className="px-4 py-2 text-right font-bold text-gray-800">{parseFloat(item.amount) > 0 ? `₹${fmt(parseFloat(item.amount))}` : '—'}</td>
                        </tr>
                      ))}
                      {divideItems.filter(isCharged).map((item, idx) => {
                        const total = parseFloat(item.amount) || 0
                        const ps = totalSems > 0 ? total / totalSems : 0
                        return (
                          <tr key={item._key} className={idx % 2 === 0 ? 'bg-[#933d18]/5' : 'bg-white'}>
                            <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                            <td className="px-3 py-2 text-center"><span className="bg-[#933d18]/10 text-[#933d18] font-bold px-2 py-0.5 rounded text-[10px]">÷{totalSems}</span></td>
                            <td className="px-3 py-2 text-right text-gray-300">—</td>
                            {Array.from({ length: totalSems }, (_, i) => <td key={i} className="px-3 py-2 text-right font-semibold text-[#933d18]">{ps > 0 ? `₹${fmt(ps)}` : '—'}</td>)}
                            <td className="px-4 py-2 text-right font-bold text-gray-800">{total > 0 ? `₹${fmt(total)}` : '—'}</td>
                          </tr>
                        )
                      })}
                      {multiply1Items.filter(isCharged).map((item, idx) => {
                        const ps = parseFloat(item.amount) || 0
                        return (
                          <tr key={item._key} className={idx % 2 === 0 ? 'bg-indigo-50/40' : 'bg-white'}>
                            <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                            <td className="px-3 py-2 text-center"><span className="bg-indigo-100 text-indigo-700 font-bold px-2 py-0.5 rounded text-[10px]">×{totalSems}</span></td>
                            <td className="px-3 py-2 text-right text-gray-300">—</td>
                            {Array.from({ length: totalSems }, (_, i) => <td key={i} className="px-3 py-2 text-right font-semibold text-indigo-700">{ps > 0 ? `₹${fmt(ps)}` : '—'}</td>)}
                            <td className="px-4 py-2 text-right font-bold text-gray-800">{ps > 0 ? `₹${fmt(ps * totalSems)}` : '—'}</td>
                          </tr>
                        )
                      })}
                      {multiply2Items.filter(isCharged).map((item, idx) => {
                        const ps = parseFloat(item.amount) || 0
                        return (
                          <tr key={item._key} className={idx % 2 === 0 ? 'bg-purple-50/40' : 'bg-white'}>
                            <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                            <td className="px-3 py-2 text-center"><span className="bg-purple-100 text-purple-700 font-bold px-2 py-0.5 rounded text-[10px]">Sem 2+</span></td>
                            <td className="px-3 py-2 text-right text-gray-300">—</td>
                            <td className="px-3 py-2 text-right text-gray-300">—</td>
                            {Array.from({ length: totalSems - 1 }, (_, i) => <td key={i} className="px-3 py-2 text-right font-semibold text-purple-700">{ps > 0 ? `₹${fmt(ps)}` : '—'}</td>)}
                            <td className="px-4 py-2 text-right font-bold text-gray-800">{ps > 0 ? `₹${fmt(ps * Math.max(totalSems - 1, 0))}` : '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="bg-gray-800 border-t-2 border-gray-700">
                        <td className="px-4 py-3 font-black text-white">TOTAL</td>
                        <td className="px-3 py-3"></td>
                        <td className="px-3 py-3 text-right font-black text-amber-300">{entryTotal > 0 ? `₹${fmt(entryTotal)}` : '—'}</td>
                        {Array.from({ length: totalSems }, (_, i) => {
                          const semAmt = i === 0 ? entryTotal + perSem1 : perSem
                          return <td key={i} className="px-3 py-3 text-right font-black text-white">₹{fmt(semAmt)}</td>
                        })}
                        <td className="px-4 py-3 text-right font-black text-emerald-400">₹{fmt(grandTotal)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <div className="flex flex-wrap gap-6 px-5 py-3 bg-gray-50 border-t border-gray-100 text-xs">
                  <span className="text-gray-500">Entry: <strong className="text-amber-700">₹{fmt(entryTotal)}</strong></span>
                  <span className="text-gray-500">Univ. Fee/sem: <strong className="text-[#933d18]">₹{fmt(dividePerSem)}</strong></span>
                  <span className="text-gray-500">Sem 1: <strong className="text-indigo-700">₹{fmt(entryTotal + perSem1)}</strong></span>
                  <span className="text-gray-500">Sem 2+: <strong className="text-purple-700">₹{fmt(perSem)}</strong></span>
                  <span className="text-gray-500">Grand Total: <strong className="text-[#933d18] text-sm">₹{fmt(grandTotal)}</strong></span>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* ══════════════ CENTER COURSES (ALLOTMENT) TAB ══════════════ */}
      {tab === 'allot' && <CenterCourses />}
      {tab === 'other' && <OtherFees />}
    </div>
  )
}

// Small "+" next to the session chips in Fee Master — pick a session that has
// no fee structure yet and it is created instantly with the same fee items.
// The "−" beside the "+": tick off the sessions a course should keep, and the
// unticked ones have their fee structure deleted.
//
// Checkboxes rather than a delete-per-row, because removing several at once is
// the usual case and because leaving them all ticked does nothing — the
// destructive reading takes an extra, deliberate action.
//
// A structure with no session is listed too, as "All Sessions", so the fallback
// rows can be cleared out from here rather than only from the database.
function RemoveSessionBtn({ structs, busy, onRemove }) {
  const [open, setOpen] = useState(false)
  const [keep, setKeep] = useState(null)   // Set of ids to KEEP; null until opened
  const ref = useRef(null)

  useEffect(() => {
    function onOut(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onOut)
    return () => document.removeEventListener('mousedown', onOut)
  }, [])

  function toggleOpen() {
    // Reset on every open so a half-made selection from last time cannot be
    // applied by accident.
    if (!open) setKeep(new Set(structs.map(s => s.id)))
    setOpen(o => !o)
  }

  const kept = keep || new Set(structs.map(s => s.id))
  const drop = structs.filter(s => !kept.has(s.id))

  return (
    <div className="relative inline-block" ref={ref}>
      <button type="button" title="Remove a session's fee"
        disabled={busy}
        onClick={toggleOpen}
        className={`w-5 h-5 inline-flex items-center justify-center rounded-full transition-colors
          ${busy ? 'bg-gray-100 text-gray-300 cursor-wait' : 'bg-red-50 text-red-500 hover:bg-red-100'}`}>
        <Minus size={11} />
      </button>
      {open && (
        <div className="absolute z-30 top-full mt-1 left-0 w-60 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
          <p className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-gray-400 border-b border-gray-100 bg-gray-50">
            Untick a session to remove its fee
          </p>
          <div className="max-h-44 overflow-y-auto">
            {structs.map(s => (
              <label key={s.id}
                className="flex items-center gap-2 px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-gray-50 border-b border-gray-50 last:border-0 cursor-pointer">
                <input type="checkbox" className="accent-[#933d18] w-3.5 h-3.5"
                  checked={kept.has(s.id)}
                  onChange={e => setKeep(prev => {
                    const next = new Set(prev || structs.map(x => x.id))
                    e.target.checked ? next.add(s.id) : next.delete(s.id)
                    return next
                  })} />
                <span className={kept.has(s.id) ? '' : 'line-through text-red-500'}>
                  {s.academic_sessions?.session_name || 'All Sessions'}
                </span>
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 px-3 py-2 border-t border-gray-100 bg-gray-50">
            <span className="text-[11px] text-gray-500">
              {drop.length === 0 ? 'Nothing unticked' : `${drop.length} to remove`}
            </span>
            <button type="button" disabled={busy || drop.length === 0}
              onClick={() => { setOpen(false); onRemove(drop) }}
              className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-red-600 text-white hover:bg-red-700 disabled:bg-gray-200 disabled:text-gray-400">
              Remove
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function AddSessionBtn({ sessions, existingIds, busy, onPick }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    function onOut(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onOut)
    return () => document.removeEventListener('mousedown', onOut)
  }, [])

  const avail = sessions.filter(s => !existingIds.has(s.id))

  return (
    <div className="relative inline-block" ref={ref}>
      <button type="button" title="Add fee for another session (copies current fees)"
        disabled={busy}
        onClick={() => setOpen(o => !o)}
        className={`w-5 h-5 inline-flex items-center justify-center rounded-full transition-colors
          ${busy ? 'bg-gray-100 text-gray-300 cursor-wait' : 'bg-[#933d18]/10 text-[#933d18] hover:bg-[#933d18]/25'}`}>
        <Plus size={11} />
      </button>
      {open && (
        <div className="absolute z-30 top-full mt-1 left-0 w-48 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
          <p className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-gray-400 border-b border-gray-100 bg-gray-50">
            Add session — same fees
          </p>
          <div className="max-h-44 overflow-y-auto">
            {avail.length === 0 ? (
              <p className="px-3 py-3 text-xs text-gray-400 text-center">All sessions already added</p>
            ) : avail.map(s => (
              <button type="button" key={s.id} disabled={busy}
                onClick={() => { setOpen(false); onPick(s.id) }}
                className="w-full text-left px-3 py-2 text-xs font-semibold text-gray-700 hover:bg-[#933d18]/5 hover:text-[#933d18] border-b border-gray-50 last:border-0 transition-colors">
                {s.session_name}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function MultiCheckDropdown({ label, placeholder, selectedIds, onChange, options, getLabel, getSubLabel, getNote, disabled }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    function onOut(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onOut)
    return () => document.removeEventListener('mousedown', onOut)
  }, [])

  const q = search.toLowerCase()
  const filtered = options.filter(o =>
    getLabel(o).toLowerCase().includes(q) ||
    (getSubLabel && getSubLabel(o)?.toLowerCase().includes(q))
  )
  const count = selectedIds.size
  const allSelected = count === options.length && options.length > 0

  const toggle = (id) => {
    const next = new Set(selectedIds)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    onChange(next)
  }

  const toggleAll = () => {
    onChange(allSelected ? new Set() : new Set(options.map(o => o.id)))
  }

  return (
    <div className="relative" ref={ref}>
      <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">{label}</p>
      <button type="button" disabled={disabled} onClick={() => !disabled && setOpen(o => !o)}
        className={`w-full flex items-center justify-between gap-2 border rounded-xl px-3 py-2.5 text-sm text-left transition-all
          ${disabled ? 'bg-gray-50 text-gray-300 cursor-not-allowed border-gray-100'
            : open ? 'border-[#933d18] ring-2 ring-[#933d18]/15 bg-white'
            : 'bg-white border-gray-200 hover:border-[#933d18]'}`}>
        <span className={`truncate flex-1 ${count && !disabled ? 'text-gray-900 font-semibold' : 'text-gray-400'}`}>
          {count ? `${count} selected` : placeholder}
        </span>
        {count > 0 && (
          <span className="bg-[#933d18] text-white text-[10px] font-bold px-1.5 py-0.5 rounded-full shrink-0">{count}</span>
        )}
        <ChevronDown size={14} className={`shrink-0 text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-40 top-full mt-1.5 left-0 right-0 min-w-[220px] bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
          <div className="p-2 border-b border-gray-100 bg-gray-50">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input autoFocus
                className="w-full pl-8 pr-3 py-1.5 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-[#933d18]"
                placeholder="Search..." value={search} onChange={e => setSearch(e.target.value)} />
            </div>
          </div>
          {options.length > 0 && (
            <div className="px-2 pt-1.5 pb-1 border-b border-gray-100">
              <button type="button" onClick={toggleAll}
                className="w-full flex items-center gap-2 px-2.5 py-1.5 text-xs font-bold text-[#933d18] hover:bg-[#933d18]/5 rounded-lg transition-colors">
                <Checkbox checked={allSelected} indeterminate={count > 0 && !allSelected} />
                Select All ({options.length})
              </button>
            </div>
          )}
          <div className="max-h-52 overflow-y-auto">
            {filtered.length === 0 ? (
              <p className="px-4 py-4 text-xs text-gray-400 text-center">No results</p>
            ) : filtered.map(o => (
              <button type="button" key={o.id} onClick={() => toggle(o.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm transition-colors border-b border-gray-50 last:border-0
                  ${selectedIds.has(o.id) ? 'bg-[#933d18]/5' : 'hover:bg-gray-50'}`}>
                <Checkbox checked={selectedIds.has(o.id)} />
                <span className="flex-1 text-left">
                  <span className={selectedIds.has(o.id) ? 'text-gray-900 font-semibold text-xs' : 'text-gray-700 text-xs'}>
                    {getLabel(o)}
                  </span>
                  {getSubLabel && getSubLabel(o) && (
                    <span className="ml-1.5 text-[10px] font-bold text-[#933d18] bg-[#933d18]/8 px-1.5 py-0.5 rounded">
                      {getSubLabel(o)}
                    </span>
                  )}
                  {getNote && getNote(o) && (
                    <span className="ml-1.5 text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded">
                      {getNote(o)}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
          {count > 0 && (
            <div className="px-3 py-2 bg-gray-50 border-t border-gray-100 flex justify-between items-center">
              <span className="text-xs text-gray-500">{count} selected</span>
              <button type="button" onClick={() => onChange(new Set())}
                className="text-xs text-red-500 hover:text-red-700 font-semibold">Clear</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Checkbox({ checked, indeterminate }) {
  return (
    <div className={`w-4 h-4 rounded border-2 flex items-center justify-center shrink-0 transition-colors
      ${checked ? 'bg-[#933d18] border-[#933d18]' : indeterminate ? 'bg-[#933d18]/20 border-[#933d18]' : 'border-gray-300 bg-white'}`}>
      {checked && <svg width="9" height="7" viewBox="0 0 9 7" fill="none"><path d="M1 3.5L3.5 6L8 1" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>}
      {!checked && indeterminate && <div className="w-2 h-0.5 bg-[#933d18] rounded-full" />}
    </div>
  )
}

function SearchableDropdown({ label, placeholder, value, onChange, options, getLabel, disabled }) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    function onOutside(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  const filtered = options.filter(o => getLabel(o).toLowerCase().includes(search.toLowerCase()))
  const selectedLabel = value ? (getLabel(options.find(o => o.id === value) || {}) || '') : ''

  return (
    <div className="relative" ref={ref}>
      <p className="text-[11px] font-bold text-gray-500 uppercase tracking-wider mb-1.5">{label}</p>
      <button type="button" disabled={disabled} onClick={() => !disabled && setOpen(o => !o)}
        className={`w-full flex items-center justify-between gap-2 border rounded-xl px-3 py-2.5 text-sm text-left transition-all
          ${disabled ? 'bg-gray-50 text-gray-300 cursor-not-allowed border-gray-100'
            : open ? 'border-[#933d18] ring-2 ring-[#933d18]/15 bg-white'
            : 'bg-white border-gray-200 hover:border-[#933d18]'}
          ${value && !disabled ? 'text-gray-900 font-semibold' : 'text-gray-400'}`}>
        <span className="truncate flex-1">{selectedLabel || placeholder}</span>
        <ChevronDown size={14} className={`shrink-0 text-gray-400 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute z-40 top-full mt-1.5 left-0 right-0 bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
          {/* Search input */}
          <div className="p-2 border-b border-gray-100 bg-gray-50">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input autoFocus
                className="w-full pl-8 pr-3 py-1.5 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-[#933d18]"
                placeholder="Type to search..."
                value={search}
                onChange={e => setSearch(e.target.value)}
              />
            </div>
            {filtered.length > 0 && (
              <p className="text-[10px] text-gray-400 mt-1 px-1">{filtered.length} result{filtered.length !== 1 ? 's' : ''}</p>
            )}
          </div>
          {/* Options list */}
          <div className="max-h-56 overflow-y-auto">
            {value && (
              <button type="button"
                onClick={() => { onChange(''); setOpen(false); setSearch('') }}
                className="w-full text-left px-3 py-2 text-xs text-gray-400 hover:bg-gray-50 border-b border-gray-50 italic">
                — Clear selection
              </button>
            )}
            {filtered.length === 0 ? (
              <p className="px-4 py-4 text-xs text-gray-400 text-center">No results found</p>
            ) : filtered.map(o => (
              <button type="button" key={o.id}
                onClick={() => { onChange(o.id); setOpen(false); setSearch('') }}
                className={`w-full text-left px-3 py-2.5 text-sm transition-colors border-b border-gray-50 last:border-0
                  ${o.id === value
                    ? 'bg-[#933d18]/8 text-[#933d18] font-semibold'
                    : 'text-gray-700 hover:bg-[#933d18]/5'}`}>
                {getLabel(o)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function FeeViewModal({ struct, onClose, onPDF }) {
  const sems       = struct.total_semesters || 4
  const feeItems   = struct.fee_items || []
  const entryItems    = feeItems.filter(i => i.category === 'entry')
  const divideItems   = feeItems.filter(i => i.category === 'divide')
  const multiply1Items = feeItems.filter(i => i.category === 'multiply')
  const multiply2Items = feeItems.filter(i => i.category === 'multiply2')

  const entryTotal      = entryItems.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const divideTotal     = divideItems.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const dividePerSem    = divideTotal / (sems || 1)
  const multiply1PerSem = multiply1Items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const multiply2PerSem = multiply2Items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0)
  const perSem1         = dividePerSem + multiply1PerSem
  const perSem          = dividePerSem + multiply1PerSem + multiply2PerSem
  const grandTotal      = entryTotal + divideTotal + multiply1PerSem * sems + multiply2PerSem * Math.max(sems - 1, 0)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Modal Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <div>
            <h2 className="font-black text-gray-900 text-base">{programLabel(struct.programs)}</h2>
            <p className="text-xs text-gray-400 mt-0.5">
              {struct.academic_sessions?.session_name || 'All Sessions'} &nbsp;•&nbsp; {sems} Semesters
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onPDF}
              className="flex items-center gap-1.5 text-sm font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 px-4 py-2 rounded-xl transition-colors">
              <Download size={14} /> Download PDF
            </button>
            <button onClick={onClose} className="text-gray-400 hover:text-gray-600 p-1.5 rounded-lg hover:bg-gray-100 transition-colors">
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Fee Structure Table */}
        <div className="overflow-auto flex-1 p-4">
          <div className="border border-gray-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[#933d18]">
                    <th className="text-left text-white font-semibold px-4 py-2.5 whitespace-nowrap">Fee Component</th>
                    <th className="text-center text-white font-semibold px-3 py-2.5">Type</th>
                    <th className="text-right text-white font-semibold px-3 py-2.5 whitespace-nowrap">Entry</th>
                    {Array.from({ length: sems }, (_, i) => (
                      <th key={i} className="text-right text-white font-semibold px-3 py-2.5 whitespace-nowrap">Sem {i + 1}</th>
                    ))}
                    <th className="text-right text-white font-semibold px-4 py-2.5 whitespace-nowrap">Course Total</th>
                  </tr>
                </thead>
                <tbody>
                  {entryItems.filter(isCharged).map((item, idx) => (
                    <tr key={idx} className={idx % 2 === 0 ? 'bg-amber-50/40' : 'bg-white'}>
                      <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                      <td className="px-3 py-2 text-center"><span className="bg-amber-100 text-amber-700 font-bold px-2 py-0.5 rounded text-[10px]">One-time</span></td>
                      <td className="px-3 py-2 text-right font-semibold text-amber-700">{parseFloat(item.amount) > 0 ? `₹${fmt(parseFloat(item.amount))}` : '—'}</td>
                      {Array.from({ length: sems }, (_, i) => <td key={i} className="px-3 py-2 text-right text-gray-300">—</td>)}
                      <td className="px-4 py-2 text-right font-bold text-gray-800">{parseFloat(item.amount) > 0 ? `₹${fmt(parseFloat(item.amount))}` : '—'}</td>
                    </tr>
                  ))}
                  {divideItems.filter(isCharged).map((item, idx) => {
                    const total = parseFloat(item.amount) || 0
                    const ps    = sems > 0 ? total / sems : 0
                    return (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-[#933d18]/5' : 'bg-white'}>
                        <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                        <td className="px-3 py-2 text-center"><span className="bg-[#933d18]/10 text-[#933d18] font-bold px-2 py-0.5 rounded text-[10px]">÷{sems}</span></td>
                        <td className="px-3 py-2 text-right text-gray-300">—</td>
                        {Array.from({ length: sems }, (_, i) => <td key={i} className="px-3 py-2 text-right font-semibold text-[#933d18]">{ps > 0 ? `₹${fmt(ps)}` : '—'}</td>)}
                        <td className="px-4 py-2 text-right font-bold text-gray-800">{total > 0 ? `₹${fmt(total)}` : '—'}</td>
                      </tr>
                    )
                  })}
                  {multiply1Items.filter(isCharged).map((item, idx) => {
                    const ps = parseFloat(item.amount) || 0
                    return (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-indigo-50/40' : 'bg-white'}>
                        <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                        <td className="px-3 py-2 text-center"><span className="bg-indigo-100 text-indigo-700 font-bold px-2 py-0.5 rounded text-[10px]">×{sems}</span></td>
                        <td className="px-3 py-2 text-right text-gray-300">—</td>
                        {Array.from({ length: sems }, (_, i) => <td key={i} className="px-3 py-2 text-right font-semibold text-indigo-700">{ps > 0 ? `₹${fmt(ps)}` : '—'}</td>)}
                        <td className="px-4 py-2 text-right font-bold text-gray-800">{ps > 0 ? `₹${fmt(ps * sems)}` : '—'}</td>
                      </tr>
                    )
                  })}
                  {multiply2Items.filter(isCharged).map((item, idx) => {
                    const ps = parseFloat(item.amount) || 0
                    return (
                      <tr key={idx} className={idx % 2 === 0 ? 'bg-purple-50/40' : 'bg-white'}>
                        <td className="px-4 py-2 font-medium text-gray-800">{item.label}</td>
                        <td className="px-3 py-2 text-center"><span className="bg-purple-100 text-purple-700 font-bold px-2 py-0.5 rounded text-[10px]">Sem 2+</span></td>
                        <td className="px-3 py-2 text-right text-gray-300">—</td>
                        <td className="px-3 py-2 text-right text-gray-300">—</td>
                        {Array.from({ length: sems - 1 }, (_, i) => <td key={i} className="px-3 py-2 text-right font-semibold text-purple-700">{ps > 0 ? `₹${fmt(ps)}` : '—'}</td>)}
                        <td className="px-4 py-2 text-right font-bold text-gray-800">{ps > 0 ? `₹${fmt(ps * Math.max(sems - 1, 0))}` : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
                <tfoot>
                  <tr className="bg-gray-800">
                    <td className="px-4 py-3 font-black text-white">TOTAL</td>
                    <td className="px-3 py-3"></td>
                    <td className="px-3 py-3 text-right font-black text-amber-300">{entryTotal > 0 ? `₹${fmt(entryTotal)}` : '—'}</td>
                    {Array.from({ length: sems }, (_, i) => {
                      const semAmt = i === 0 ? entryTotal + perSem1 : perSem
                      return <td key={i} className="px-3 py-3 text-right font-black text-white">₹{fmt(semAmt)}</td>
                    })}
                    <td className="px-4 py-3 text-right font-black text-emerald-400">₹{fmt(grandTotal)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>

          {/* Summary bar */}
          <div className="flex flex-wrap gap-5 mt-3 px-1 text-xs">
            <span className="text-gray-500">Entry: <strong className="text-amber-700">₹{fmt(entryTotal)}</strong></span>
            <span className="text-gray-500">Univ. Fee/sem: <strong className="text-[#933d18]">₹{fmt(dividePerSem)}</strong></span>
            <span className="text-gray-500">Sem 1: <strong className="text-indigo-700">₹{fmt(entryTotal + perSem1)}</strong></span>
            <span className="text-gray-500">Sem 2+: <strong className="text-purple-700">₹{fmt(perSem)}</strong></span>
            <span className="text-gray-500">Grand Total: <strong className="text-[#933d18] text-sm">₹{fmt(grandTotal)}</strong></span>
          </div>
        </div>
      </div>
    </div>
  )
}

function FeeCol({ title, badge, hint, headerCls, footerCls, textCls, addCls, items, totalLabel, total, onAdd, onUpd, onDel, colRight, showPerSem, showTotal, showToggle, totalSems }) {
  return (
    <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden flex flex-col">
      <div className={`${headerCls} px-4 py-3`}>
        <div className="flex items-center gap-2">
          <h3 className="text-white font-bold text-sm">{title}</h3>
          <span className="bg-white/20 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">{badge}</span>
        </div>
        <p className="text-white/70 text-xs mt-0.5">{hint}</p>
      </div>
      <div className="p-3 flex-1 space-y-2">
        <div className="flex gap-2 px-1">
          <span className="flex-1 text-[10px] text-gray-400 font-bold uppercase tracking-wider">Fee Name</span>
          <span className="w-28 text-[10px] text-gray-400 font-bold uppercase tracking-wider text-right">{colRight}</span>
          {(showPerSem || showTotal) && <span className="w-20 text-[10px] text-gray-400 font-bold uppercase tracking-wider text-right">{showPerSem ? 'Per Sem' : 'Total'}</span>}
          <span className="w-4"></span>
        </div>
        {items.map(item => {
          const amt      = parseFloat(item.amount) || 0
          const isSem2   = item.category === 'multiply2'
          const multiplier = isSem2 ? Math.max(totalSems - 1, 0) : totalSems
          const derived  = showPerSem ? (totalSems > 0 ? amt / totalSems : 0) : showTotal ? amt * multiplier : null
          return (
            <div key={item._key} className="flex items-center gap-2">
              <input className="flex-1 border border-gray-200 rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:border-[#933d18]"
                placeholder="Fee name" value={item.label} onChange={e => onUpd(item._key, 'label', e.target.value)} />
              <div className="relative w-28 shrink-0">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400 text-xs">₹</span>
                <input className="w-full border border-gray-200 rounded-lg pl-5 pr-2 py-1.5 text-sm text-right focus:outline-none focus:border-[#933d18]"
                  type="number" min="0" value={item.amount} onChange={e => onUpd(item._key, 'amount', e.target.value)} />
              </div>
              {derived !== null && (
                <div className="w-20 text-right shrink-0">
                  <span className={`text-xs font-bold ${isSem2 ? 'text-purple-600' : textCls}`}>{derived > 0 ? `₹${fmt(derived)}` : '—'}</span>
                </div>
              )}
              {showToggle && (
                <button type="button" title={isSem2 ? 'Click to charge all sems' : 'Click to start from Sem 2'}
                  onClick={() => onUpd(item._key, 'category', isSem2 ? 'multiply' : 'multiply2')}
                  className={`shrink-0 text-[9px] font-black px-1.5 py-0.5 rounded border transition-colors
                    ${isSem2
                      ? 'bg-purple-100 text-purple-700 border-purple-200 hover:bg-purple-200'
                      : 'bg-indigo-100 text-indigo-600 border-indigo-200 hover:bg-indigo-200'}`}>
                  {isSem2 ? 'Sem 2+' : 'All'}
                </button>
              )}
              <button onClick={() => onDel(item._key)} className="text-red-300 hover:text-red-500 shrink-0 w-4"><Trash2 size={13} /></button>
            </div>
          )
        })}
        <button onClick={onAdd} className={`w-full flex items-center justify-center gap-1.5 py-2 text-xs font-semibold border border-dashed rounded-lg transition-colors mt-1 ${addCls}`}>
          <Plus size={13} /> Add Fee
        </button>
      </div>
      <div className={`px-4 py-2.5 border-t flex justify-between text-sm ${footerCls}`}>
        <span className={`font-semibold ${textCls}`}>{totalLabel}</span>
        <span className={`font-black ${textCls}`}>₹{fmt(total)}</span>
      </div>
    </div>
  )
}
