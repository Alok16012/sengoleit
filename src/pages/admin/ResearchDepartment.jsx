import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import ExportButtons from '../../components/ExportButtons'
import Button from '../../components/ui/Button'
import { Search, FlaskConical, FileCheck2, ShieldCheck, Settings2, Pencil, ToggleLeft, ToggleRight, Send, GraduationCap, BadgeCheck, Ticket, Trash2, Hash, CreditCard, IndianRupee, FileText, Wallet, Award } from 'lucide-react'
import { generateOfferLetter, generateEntranceClearance, generateHallTicket, generateIDCard, generatePhdDocument } from '../../utils/generateStudentCards'
import { PHD_DOCS, docSpec, LATER_PHD_DOCS, phdDocLabel, extrasIn, standardFormat, savedFormat, letterPrintOptions } from '../../utils/phdDocs'
import { dateRangeText, inDateRange } from '../../utils/dateRange'
import { resolveStudentDocUrls } from '../../utils/resolveStudentDocs'
import { isPhdStudent, phdDocVisible, ID_CARD_DOC } from '../../utils/isPhdStudent'
import { formatDate, formatDateLong, localDay } from '../../utils/formatDate'
import DateRange from '../../components/ui/DateRange'
import ResearchMasterPanel from '../../components/ResearchMasterPanel'
import { useAuth } from '../../context/AuthContext'
import ResearchPaymentConditions from '../../components/ResearchPaymentConditions'
import ResearchFeeEntry from '../../components/ResearchFeeEntry'
import HonoraryPhd from '../../components/HonoraryPhd'
import { SearchableSelect } from '../../components/ui/SearchSelect'
import { loadLetterSettings, saveLetterSettings, loadAssignedRefs, assignRef, unassignRef, deleteLetterSetting, setSitting, setIssueDate, migratePrefix } from '../../utils/letterSettings'

const SETTINGS_KEY = 'phd_doc_settings'
// Guide's name, thesis title, viva date… typed when a later document is issued,
// kept per candidate so a re-print offers the same answers again.
const EXTRAS_KEY = 'phd_doc_extras'
// The second series (S.no) of a document is claimed under its own name.
const ref2Key = name => `${name} — S.no`

// Optional columns that only exist after add_phd_portal_flow.sql has been run.
// Every query and update degrades gracefully when they are still missing.
const OPTIONAL_COLS = 'stream, department_of, offer_letter_active, entrance_letter_active, research_forwarded_at'

const centerText = s => [s.centers?.center_name, s.centers?.center_code && `(${s.centers.center_code})`].filter(Boolean).join(' ')

export default function ResearchDepartment() {
  const { may, mayTab } = useAuth()
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [tab, setTab] = useState(() => ['letters', 'exam', 'master', 'payment', 'fee', 'honorary'].find(k => mayTab('research_dept', k)) || 'letters')      // 'letters' | 'exam'
  const [q, setQ] = useState('')
  const [range, setRange] = useState({ from: '', to: '' })   // forwarded to Research
  const [sessions, setSessions] = useState([])
  const [sessionFilter, setSessionFilter] = useState('all')
  // Candidates / Forward to Exam filters, and the centres they pick from.
  const [superFilter, setSuperFilter] = useState('all')
  const [centerFilter, setCenterFilter] = useState('all')
  const [centers, setCenters] = useState([])
  useEffect(() => {
    supabase.from('centers').select('id, center_name, center_code, center_type, super_center_id').order('center_name')
      .then(({ data }) => setCenters(data || []))
  }, [])
  const [busy, setBusy] = useState(null)
  // Payment Condition — least fee paid before each document; null = loading.
  const [payRules, setPayRules] = useState(null)
  const [payMissing, setPayMissing] = useState(false)
  // True once a query proves the new columns are missing — drives the banner.
  const [needsSql, setNeedsSql] = useState(false)
  // Master panel — each letter type has its own reference series + date.
  const today = new Date().toISOString().slice(0, 10)
  // Each entry is one letter type FOR ONE SESSION — so June 2026 and July 2025
  // keep their own reference series and dates. Entries saved before sessions were
  // tracked have no `session` and act as the fallback for any session without its
  // own entry. testDate fills the certificate's "conducted on ____" blank.
  // Prefixes start BLANK on purpose. These defaults are also what refFor sees
  // while the shared settings are still loading (or were never saved), and a
  // sample prefix here once let Generate mint a real ".../001" from it before
  // the true series arrived. An empty prefix trips refFor's guard instead.
  const DEFAULT_LETTERS = [
    { name: 'Hall Ticket', prefix: '', nextNum: 1, date: today, testDate: '', examTime: '', reportTime: '', examCentre: '' },
    { name: 'Offer Letter', prefix: '', nextNum: 1, date: today },
    { name: 'Entrance Certificate', prefix: '', nextNum: 1, date: today, testDate: '' },
  ]
  const LETTER_NAMES = ['Hall Ticket', 'Offer Letter', 'Entrance Certificate']
  // Every Ph.D document from the Master Panel. The Registration Certificate's
  // condition covers the Registration No. and the ID card.
  const PAY_DOCS = PHD_DOCS.map(d => d.name)
  const [letters, setLetters] = useState(DEFAULT_LETTERS)
  // Open while asking which exam sitting a candidate's letter is for.
  const [sittingAsk, setSittingAsk] = useState(null)   // { letter, resolve }
  // Master Panel: the session ('' = all) and document on screen.
  const [masterSel, setMasterSel] = useState({ session: '', doc: 'Hall Ticket' })
  const [assigned, setAssigned] = useState({}) // { [letterName]: { [studentId]: num } }
  // Which exam sitting each issued letter was given, so a re-print reuses it.
  const [sittings, setSittings] = useState({}) // { [letterName]: { [studentId]: 1|2 } }
  // The date given to each candidate's registration certificate.
  const [issueDates, setIssueDates] = useState({}) // { [letterName]: { [studentId]: 'yyyy-mm-dd' } }
  // Open while generating a registration number, or changing its date.
  const [regAsk, setRegAsk] = useState(null)
  // Whether the shared letter_settings/letter_refs tables exist, and whether the
  // series still has to be pushed there once (table present but empty).
  const [settingsInDb, setSettingsInDb] = useState(false)
  const [settingsNeedSeed, setSettingsNeedSeed] = useState(false)

  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null')
      if (Array.isArray(s?.letters) && s.letters.length) {
        // De-duplicate by name (case-insensitive) — earlier saves could double up.
        const seen = new Set(), uniq = []
        for (const l of s.letters) {
          const k = (l.name || '').trim().toLowerCase()
          if (k && !seen.has(k)) { seen.add(k); uniq.push(migratePrefix(l)) }
        }
        setLetters(uniq)
        const changed = uniq.length !== s.letters.length
          || uniq.some((l, i) => l.prefix !== s.letters[i]?.prefix)
        if (changed) {
          localStorage.setItem(SETTINGS_KEY, JSON.stringify({ letters: uniq, assigned: s.assigned || {} }))
        }
      }
      if (s?.assigned) setAssigned(s.assigned)
    } catch { /* ignore */ }

    // The DB copy is shared by every admin, so it wins over this browser's copy.
    // If the tables aren't migrated yet, loadLetterSettings/loadAssignedRefs
    // return null and we simply keep the local values above.
    ;(async () => {
      const [dbLetters, dbAssigned] = await Promise.all([loadLetterSettings(), loadAssignedRefs()])
      if (dbLetters?.length) setLetters(dbLetters.map(migratePrefix))
      else if (dbLetters) setSettingsNeedSeed(true)   // table exists but is empty
      if (dbAssigned) { setAssigned(dbAssigned.refs); setSittings(dbAssigned.sittings || {}); setIssueDates(dbAssigned.dates || {}) }
      setSettingsInDb(dbLetters != null)
    })()
  }, [])

  // The entry for one session + letter. An entry saved without a session (from
  // before this was session-aware) stands in for sessions that have none yet.
  const entryFor = (sessionId, name) =>
    letters.find(l => l.name === name && (l.session || '') === (sessionId || ''))
    || letters.find(l => l.name === name && !l.session)

  const sessionName = (id) => sessions.find(s => s.id === id)?.session_name || '—'
  const letterNames = [...new Set([...LETTER_NAMES, ...letters.map(l => l.name)])].filter(Boolean)
  const blankLetter = (name, session = '') =>
    ({ name, session, prefix: '', nextNum: 1, prefix2: '', nextNum2: 1, date: today, testDate: '', examTime: '', reportTime: '', examCentre: '' })
  // Keep the browser copy as a fallback, but the DB is the shared source of truth.
  // Only the entry that changed is written there, so a page left open since the
  // morning cannot put its old copy of the other documents back.
  function persist(nextLetters, nextAssigned, changed) {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ letters: nextLetters, assigned: nextAssigned }))
    if (settingsInDb && changed) saveLetterSettings([changed])
  }
  // Save one document's entry from the Master Panel. true when it is stored.
  async function saveLetter(entry) {
    const same = l => l.name === entry.name && (l.session || '') === (entry.session || '')
    const next = letters.some(same) ? letters.map(l => same(l) ? entry : l) : [...letters, entry]
    // A shared table that is still empty takes this browser's series with it.
    const { error } = await saveLetterSettings(settingsNeedSeed ? next : [entry])
    if (error) { alert('Could not save letter settings.\n\n' + error.message); return false }
    setLetters(next)
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ letters: next, assigned }))
    setSettingsInDb(true); setSettingsNeedSeed(false)
    return true
  }

  // Remove one letter entry. Needed to clear out duplicates and the session-less
  // entries left behind from before the panel tracked sessions — there was no
  // way to take a letter off this list once it had been added.
  async function removeLetter(l) {
    const where = l.session ? `for ${sessionName(l.session)}` : 'for “Any session”'
    // Reference numbers already handed to candidates live in letter_refs and are
    // keyed by the letter NAME, so they survive — but they lose the prefix that
    // makes them readable. Say so rather than silently breaking issued letters.
    const issued = Object.keys(assigned[l.name] || {}).length
    const warn = issued
      ? `\n\n${issued} candidate(s) already have a ${phdDocLabel(l.name)} reference number. Their copies lose its prefix until you set this letter up again.`
      : ''
    if (!confirm(`Delete the ${phdDocLabel(l.name)} settings ${where}?${warn}`)) return false

    // The upsert of a save can't remove a row, so delete it explicitly.
    if (settingsInDb) {
      const { error } = await deleteLetterSetting(l.session || '', l.name)
      if (error) { alert('Could not delete:\n\n' + error.message); return false }
    }
    const next = letters.filter(x => !(x.name === l.name && (x.session || '') === (l.session || '')))
    setLetters(next)
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ letters: next, assigned }))
    return true
  }

  // Letter serials print zero-padded to 3 digits — 010, 011 … 099, 100 — so the
  // running number keeps a fixed width instead of growing (…/9 then …/10).
  const refSerial = (n) => String(Math.max(Number(n) || 0, 0)).padStart(3, '0')

  // Assign / reuse a student's reference for a specific letter type. The series
  // comes from the STUDENT's own session, not whichever session is on screen.
  // `second` claims from the document's second series (prefix2 / nextNum2 —
  // the S.no on the Provisional Certificate and Title of Thesis).
  function refFor(student, letterName, second = false) {
    const letter = entryFor(student.session_id, letterName)
    const key = second ? ref2Key(letterName) : letterName
    const pf = second ? 'prefix2' : 'prefix', nf = second ? 'nextNum2' : 'nextNum'
    const map = assigned[key] || {}
    let num = map[student.id]
    // An already-issued number is shown with whatever series exists — even a
    // missing one — so the admin can still see (and ×-clear) a stale claim.
    if (num != null) return `${letter?.[pf] || ''}${refSerial(num)}`
    // Never mint a number without a configured series. This used to fall back
    // to a blank letter and quietly issue "001" with no prefix — e.g. when
    // Generate was pressed before the shared settings finished loading, or for
    // a session that was never set up. Fail loudly instead of numbering junk.
    // The Hall Ticket prints the application number, not this one — it needs
    // no series, but the number is still claimed so the ticket counts as
    // issued (Print, not Generate) for every admin.
    // A document with no reference series of its own (the Thesis Submission
    // Letter) is the same: claimed only so it counts as issued.
    const needsSeries = second || (letterName !== 'Hall Ticket' && docSpec(letterName).fields.some(f => f.k === 'ref'))
    const noSeries = !letter || !String(letter[pf] || '').trim()
    if (noSeries && needsSeries) {
      alert(`No ${second ? `${phdDocLabel(letterName)} ${docSpec(letterName).ref2Label || 'S.no'}` : phdDocLabel(letterName)} reference series is set up for ${student.academic_sessions?.session_name || 'this student’s session'} yet.\n\nSet its prefix in the Master Panel and press Save, then Generate again. This copy prints with the application number instead.`)
      return null
    }
    // Never hand out a serial another candidate already holds — the panel's
    // Next No. can drift backwards (an edit, or a stale browser overwriting
    // the shared copy), and that once re-issued 010 to a second student.
    // Walk forward past every taken number; persisting num+1 also heals the
    // drifted series.
    const taken = new Set(Object.values(map).map(Number))
    num = Number(letter?.[nf]) || 1
    while (taken.has(num)) num++
    const nextAssigned = { ...assigned, [key]: { ...map, [student.id]: num } }
    const changed = letter ? { ...letter, [nf]: num + 1 } : null
    const nextLetters = letters.map(l => l === letter ? changed : l)
    setAssigned(nextAssigned); setLetters(nextLetters); persist(nextLetters, nextAssigned, changed)
    // Record the claim so every admin — and the student's own copy — reuses it.
    if (settingsInDb) assignRef(key, student.id, num)
    return `${letter?.[pf] || ''}${refSerial(num)}`
  }
  function docOptsFor(student, letterName, sitting = 1) {
    const letter = entryFor(student.session_id, letterName) || blankLetter(letterName)
    const own = issueDates[letterName]?.[student.id]
    return {
      ...letterPrintOptions(letter, sitting),
      ...(own ? { date: formatDate(own) } : {}),
      refNo: refFor(student, letterName),
      format: savedFormat(letters, student.session_id, letterName),
    }
  }
  // The reference this candidate already holds for a letter, or null if the
  // letter has not been issued to them yet.
  function issuedRef(student, letterName) {
    const num = assigned[letterName]?.[student.id]
    if (num == null) return null
    return `${entryFor(student.session_id, letterName)?.prefix || ''}${refSerial(num)}`
  }

  // Let go of a candidate's issued number so the next Generate claims a fresh
  // one from the CURRENT series. Numbers lock on first issue (so reopening a
  // letter never renumbers it), but that also locks in numbers claimed under an
  // old series — like a certificate issued before the session's series existed.
  // `field` is the *_active column, so withdrawing also takes the letter off the
  // student portal — leaving it downloadable after the number is gone would show
  // the candidate a letter the office no longer has a record of.
  async function clearRef(student, letterName, field) {
    // The Registration Certificate's number is the candidate's Enrollment No.;
    // releasing it would hand the same number to the next candidate.
    if (letterName === 'Enrollment Certificate' && student.enrollment_no) {
      alert(`${student.student_name}'s Registration No. (${student.enrollment_no}) is this certificate's number, so it cannot be withdrawn.`)
      return
    }
    const letter = entryFor(student.session_id, letterName)
    const cur = `${letter?.prefix || ''}${refSerial(assigned[letterName]?.[student.id])}`
    if (!confirm(`Withdraw ${student.student_name}'s ${phdDocLabel(letterName)} (${cur})?\n\nIt disappears from the student portal, and pressing Generate again issues the NEXT number of the current series — not this one.`)) return
    // Always write, never trust the on-screen copy. `rows` is loaded once and
    // never refetched, so a letter another admin published after this page
    // opened still reads as inactive here — gating on that would skip the
    // update, drop the number anyway, and leave the letter live with no record.
    // A missing column means the portal columns were never migrated, so there is
    // nothing published to take down and the withdrawal can go ahead.
    if (field) {
      const { error } = await supabase.from('students').update({ [field]: false }).eq('id', student.id)
      const notMigrated = error && /column|schema cache|PGRST204|42703/i.test(error.message || '')
      if (error && !notMigrated) {
        alert('Could not hide it from the student portal, so nothing was withdrawn:\n\n' + error.message)
        return
      }
      if (!error) setRows(rs => rs.map(r => r.id === student.id ? { ...r, [field]: false } : r))
    }
    const map = { ...(assigned[letterName] || {}) }
    delete map[student.id]
    const nextAssigned = { ...assigned, [letterName]: map }
    // The S.no goes with it, so a fresh issue takes a fresh pair.
    const had2 = assigned[ref2Key(letterName)]?.[student.id] != null
    if (had2) {
      const map2 = { ...assigned[ref2Key(letterName)] }
      delete map2[student.id]
      nextAssigned[ref2Key(letterName)] = map2
    }
    setAssigned(nextAssigned)
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ letters, assigned: nextAssigned }))
    if (settingsInDb) {
      const { error } = await unassignRef(letterName, student.id)
      if (had2) await unassignRef(ref2Key(letterName), student.id)
      if (error) alert('Cleared here, but the shared copy could not be removed:\n\n' + error.message)
    }
  }

  // Ask which sitting the candidate is being given. Resolves straight away when
  // the letter has only one exam date, so nothing changes for a single sitting.
  function askSitting(letter) {
    if (!letter?.testDate2) return Promise.resolve(1)
    return new Promise(resolve => setSittingAsk({ letter, resolve }))
  }

  // Issue a letter: pick the sitting, record it against the candidate so their
  // own copy prints the same date, then hand the options to the generator.
  //
  // A RE-print reuses the sitting already on record rather than asking again.
  // Asking again would let a second, different answer rewrite letter_refs.sitting
  // — moving the exam date on a letter the candidate is already holding, while
  // the button promises the same document back.
  async function issue(student, letterName, generate) {
    const letter = entryFor(student.session_id, letterName) || blankLetter(letterName)
    const alreadyIssued = hasLetter(student, letterName)
    if (!alreadyIssued && !(await ensurePaid(student, letterName))) return
    const recorded = sittings[letterName]?.[student.id]
    const sitting = alreadyIssued ? (recorded || 1) : await askSitting(letter)
    if (!sitting) return                       // cancelled
    const opts = docOptsFor(student, letterName, sitting)
    // Only record on a first issue; a re-print must not rewrite what is stored.
    if (!alreadyIssued && settingsInDb && letter.testDate2) {
      await setSitting(letterName, student.id, sitting)
      setSittings(prev => ({ ...prev, [letterName]: { ...(prev[letterName] || {}), [student.id]: sitting } }))
    }
    await generate(opts)
  }

  // The Hall Ticket prints the photo and signature, which live in private
  // storage — swap the stored paths for signed URLs before generating.
  async function hallTicketFor(student) {
    await issue(student, 'Hall Ticket', async (opts) =>
      generateHallTicket(await resolveStudentDocUrls(student), opts))
  }

  // The documents after enrolment (Enrollment Certificate … Compliance
  // Certificate). Same rules as the first three: Payment Condition on a first
  // issue, the number claimed from the student's session series and reused on
  // every re-print. They follow the Enrollment Number, which several print.
  async function issueLater(student, name) {
    if (!student.enrollment_no) return alert(`Generate ${student.student_name}'s Registration Number first — the ${phdDocLabel(name)} follows it.`)
    const alreadyIssued = assigned[name]?.[student.id] != null
    if (!alreadyIssued && !(await ensurePaid(student, name))) return
    // Ask for the facts the database does not hold, offering the last answers.
    let saved = {}
    try { saved = JSON.parse(localStorage.getItem(EXTRAS_KEY) || '{}') } catch { /* ignore */ }
    const extra = { ...(saved[student.id] || {}) }
    const format = savedFormat(letters, student.session_id, name) || standardFormat(name)
    for (const { k, ask: label } of extrasIn(format)) {
      const ans = prompt(`${phdDocLabel(name)} — ${student.student_name}\n\n${label} (leave blank to fill in by hand):`, extra[k] || '')
      if (ans === null) return                 // cancelled
      extra[k] = ans.trim()
    }
    try { localStorage.setItem(EXTRAS_KEY, JSON.stringify({ ...saved, [student.id]: extra })) } catch { /* ignore */ }
    const spec = docSpec(name)
    const opts = docOptsFor(student, name)
    if (!opts.refNo && spec.fields.some(f => f.k === 'ref')) return
    // No series of its own: the letterhead's Ref. No. shows the Enrollment No.
    if (!spec.fields.some(f => f.k === 'ref')) opts.refNo = student.enrollment_no
    if (spec.fields.some(f => f.k === 'ref2')) {
      opts.ref2 = refFor(student, name, true)
      if (!opts.ref2) return
    }
    generatePhdDocument(student, name, { ...opts, extra })
  }

  useEffect(() => { load() }, [])
  useEffect(() => {
    supabase.from('research_payment_rules').select('doc, min_fee').then(({ data, error }) => {
      setPayMissing(!!error)
      setPayRules(Object.fromEntries((data || []).map(r => [r.doc, Number(r.min_fee) || 0])))
    })
  }, [])
  useEffect(() => {
    supabase.from('academic_sessions').select('id, session_name, status').order('start_date', { ascending: true, nullsFirst: false }).order('session_name')
      .then(({ data }) => setSessions((data || []).filter(s => (s.status || 'Active').toLowerCase() !== 'inactive')))
  }, [])

  // Ph.D candidates handed over by the Document Dept. `research_forwarded_at` is
  // set the moment their documents are verified, so letters can be issued before
  // the fee is approved; forwarding to the Exam Section still waits for it.
  async function load() {
    setLoading(true)
    const base = 'id, student_name, status, registration_no, enrollment_no, admission_number, session_id, programme_id, fathers_name, mobile_no, date_of_birth, gender, photo_url, signature_url, academic_year, fee_collected, fee_held, center_id, exam_forwarded_at, doc_verified_at, student_perm_village_town, student_perm_landmark, student_perm_city, student_perm_district, student_perm_state, student_perm_pin_code, programs(program_name, enrollment_code, duration, complete_duration, semester_year, programme_types(programme_type_name)), academic_sessions(session_name, start_date), departments(name), centers(center_name, center_code)'
    const cols = `specialization, ${OPTIONAL_COLS}, ${base}`

    // Everyone the Document Dept forwarded to Research. `doc_verified_at` is
    // accepted too: candidates verified before add_phd_portal_flow.sql existed
    // never got a research_forwarded_at, and they must not be stranded.
    const forwarded = (sel) => supabase.from('students').select(sel)
      .or('research_forwarded_at.not.is.null,doc_verified_at.not.is.null')
      .order('created_at', { ascending: false })

    // hall_ticket_active arrives with add_hall_ticket.sql — retry without it so
    // a database migrated only up to add_phd_portal_flow.sql still works.
    let { data, error } = await forwarded(`hall_ticket_active, ${cols}`)
    if (error) ({ data, error } = await forwarded(cols))

    if (error) {
      // add_phd_portal_flow.sql not applied yet — fall back to the old rule
      // (account-approved Ph.D students) so the page keeps working.
      setNeedsSql(true)
      ;({ data } = await supabase.from('students').select(`specialization, ${base}`)
        .eq('status', 'Approved').order('created_at', { ascending: false }))
    } else {
      setNeedsSql(false)
    }
    const list = (data || []).filter(isPhdStudent)
    setRows(list)
    setLoading(false)
    // Hide / Unhide of the later documents — read apart, so a database without
    // add_phd_doc_visibility.sql still lists the candidates.
    if (list.length) {
      const { data: vis } = await supabase.from('students').select('id, phd_doc_visible').in('id', list.map(r => r.id))
      if (vis) {
        const byId = Object.fromEntries(vis.map(v => [v.id, v.phd_doc_visible || {}]))
        setRows(rs => rs.map(r => ({ ...r, phd_doc_visible: byId[r.id] || {} })))
      }
    }
  }

  // Hide / Unhide one of the documents that has no column of its own.
  async function toggleDoc(student, name) {
    setBusy(`${student.id}-vis-${name}`)
    const next = { ...(student.phd_doc_visible || {}), [name]: !phdDocVisible(student, name) }
    const { error } = await supabase.from('students').update({ phd_doc_visible: next }).eq('id', student.id)
    if (error) alert(`Could not update: ${error.message}\n\nRun add_phd_doc_visibility.sql in Supabase first.`)
    else setRows(rs => rs.map(r => r.id === student.id ? { ...r, phd_doc_visible: next } : r))
    setBusy(null)
  }

  // Publish / unpublish a letter. Active = the Centre and Student panels show a
  // Download button for it; inactive keeps it admin-only.
  async function toggleLetter(student, field) {
    setBusy(`${student.id}-${field}`)
    const next = !student[field]
    const { error } = await supabase.from('students').update({ [field]: next }).eq('id', student.id)
    if (error) {
      const sqlFile = field === 'hall_ticket_active' ? 'add_hall_ticket.sql' : 'add_phd_portal_flow.sql'
      alert(`Could not update: ${error.message}\n\nRun ${sqlFile} in Supabase first.`)
    } else {
      setRows(rs => rs.map(r => r.id === student.id ? { ...r, [field]: next } : r))
    }
    setBusy(null)
  }

  // A Ph.D candidate's Enrollment No. IS the Registration (Enrollment)
  // Certificate's Provisional Registration No. — the series set in the Master
  // Panel for the student's session (e.g. SIUPHDPE + 25001), not the
  // programme's enrollment code. Claiming it here also records it against the
  // certificate, so the certificate prints the same number. null (with an
  // alert) when no series is set up for the session.
  const ENROLL_DOC = 'Enrollment Certificate'
  function generateEnrollmentNumber(student) {
    return refFor(student, ENROLL_DOC)
  }

  // All three letters must have an issued reference number before the
  // enrollment number can be generated — that is the Research Dept's rule.
  // Issued = a number is on record. Hall Tickets printed before they were
  // numbered have none, but one that is Visible was plainly issued.
  function hasLetter(s, name) {
    return assigned[name]?.[s.id] != null || (name === 'Hall Ticket' && !!s.hall_ticket_active)
  }
  const lettersDone = (s) => LETTER_NAMES.every(n => hasLetter(s, n))

  // What the candidate has paid: collected, plus the hold taken at forward
  // (it becomes collected the moment the Account Dept approves).
  const paidOf = s => (Number(s.fee_collected) || 0) + (Number(s.fee_held) || 0)

  // Payment Condition: the candidate must have paid the least fee set for this
  // document. When short, the shortfall — or more — can be taken from the
  // centre's wallet right here. Resolves true once the condition is met.
  const [collectAsk, setCollectAsk] = useState(null)   // { student, doc, min, paid, amount, balance, saving, error, resolve }
  async function ensurePaid(student, doc) {
    const min = Number(payRules?.[doc]) || 0
    const paid = paidOf(student)
    if (paid >= min) return true
    if (!may('research_dept.manage')) {
      alert(`${student.student_name} has paid ₹${paid.toLocaleString('en-IN')}.\n\nThe ${phdDocLabel(doc)} needs at least ₹${min.toLocaleString('en-IN')} paid first (Research Dept → Payment Condition).`)
      return false
    }
    return openCollect(student, doc, min)
  }
  // min 0 = a free-hand collection: any amount, nothing required.
  function openCollect(student, doc, min = 0) {
    const paid = paidOf(student)
    return new Promise(resolve => {
      setCollectAsk({ student, doc, min, paid, amount: String(Math.max(min - paid, 0) || ''), balance: null, saving: false, error: '', resolve })
      if (student.center_id) {
        supabase.from('centers').select('virtual_balance').eq('id', student.center_id).maybeSingle()
          .then(({ data }) => setCollectAsk(c => c && c.student.id === student.id
            ? { ...c, balance: data ? Number(data.virtual_balance || 0) : null } : c))
      }
    })
  }
  const closeCollect = (ok) => { collectAsk?.resolve(ok); setCollectAsk(null) }
  async function confirmCollect() {
    const c = collectAsk
    if (!c || c.saving) return
    const amount = Math.round(Number(c.amount) || 0)
    const short = Math.max(c.min - c.paid, 0)
    if (amount <= 0) return setCollectAsk({ ...c, error: 'Enter the amount to deduct.' })
    if (amount < short) return setCollectAsk({ ...c, error: `At least ₹${short.toLocaleString('en-IN')} is needed for this document.` })
    if (c.balance != null && amount > c.balance) return setCollectAsk({ ...c, error: `The centre wallet holds only ₹${c.balance.toLocaleString('en-IN')}.` })
    setCollectAsk({ ...c, saving: true, error: '' })
    const { data, error } = await supabase.rpc('research_collect_fee', { p_student: c.student.id, p_amount: amount, p_doc: c.doc || null })
    if (error) {
      setCollectAsk(x => x && { ...x, saving: false, error: /research_collect_fee/.test(error.message || '')
        ? 'Run add_research_wallet_collect.sql in Supabase → SQL Editor first.' : error.message })
      return
    }
    const row = Array.isArray(data) ? data[0] : data
    const collected = row?.fee_collected != null ? Number(row.fee_collected) : (Number(c.student.fee_collected) || 0) + amount
    setRows(rs => rs.map(r => r.id === c.student.id ? { ...r, fee_collected: collected } : r))
    closeCollect(true)
  }

  // From when a candidate's registration certificate may be issued: the Offer
  // Letter's date for their session plus the days set in the Master Panel.
  function registrationFrom(student) {
    const raw = entryFor(student.session_id, ENROLL_DOC)?.afterDays
    const days = String(raw ?? '').trim() === '' ? null : Number(raw)
    const offer = entryFor(student.session_id, 'Offer Letter')?.date || ''
    if (days == null) return { days, offer, from: '' }
    if (!offer) return { days, offer, from: null }          // cannot be counted
    const d = new Date(`${offer}T00:00:00`)
    d.setDate(d.getDate() + days)
    return { days, offer, from: localDay(d) }
  }
  // Ask for the certificate's date. Resolves the date, or null when cancelled.
  const askRegistration = (student, current = '') => new Promise(resolve =>
    setRegAsk({ student, ...registrationFrom(student), date: current || localDay(new Date()), edit: !!current, resolve }))
  const closeRegAsk = date => { regAsk?.resolve(date); setRegAsk(null) }
  const regDateOf = s => issueDates[ENROLL_DOC]?.[s.id] || entryFor(s.session_id, ENROLL_DOC)?.date || ''
  async function saveIssueDate(student, enrollNo, date) {
    const num = assigned[ENROLL_DOC]?.[student.id] ?? Number(String(enrollNo).slice((entryFor(student.session_id, ENROLL_DOC)?.prefix || '').length))
    const { error } = await setIssueDate(ENROLL_DOC, student.id, num, date)
    if (error) return alert('The registration number is saved, but its date could not be:\n\n' + error.message)
    setIssueDates(d => ({ ...d, [ENROLL_DOC]: { ...(d[ENROLL_DOC] || {}), [student.id]: date } }))
  }
  async function changeRegDate(student) {
    const date = await askRegistration(student, regDateOf(student) || localDay(new Date()))
    if (date) await saveIssueDate(student, student.enrollment_no, date)
  }

  // Generate the enrollment number from the Candidates row (once the Hall
  // Ticket, Offer Letter and Entrance Certificate are all issued), and open
  // the candidate's ID card right away — enrollment is what the card needs.
  // Forwarding to the Exam Section stays a separate, fee-gated step.
  async function generateEnrollment(student) {
    if (student.enrollment_no) return
    if (!lettersDone(student)) return
    // The number IS the Registration Certificate's, so its condition applies.
    if (!(await ensurePaid(student, ENROLL_DOC))) return
    const date = await askRegistration(student)
    if (!date) return
    const enrollNo = generateEnrollmentNumber(student)
    if (!enrollNo) return
    setBusy(`${student.id}-enroll`)
    const { error } = await supabase.from('students')
      .update({ enrollment_no: enrollNo }).eq('id', student.id)
    if (error) {
      alert('Could not save the registration number: ' + error.message)
      setBusy(null)
      return
    }
    setRows(rs => rs.map(r => r.id === student.id ? { ...r, enrollment_no: enrollNo } : r))
    await saveIssueDate(student, enrollNo, date)
    // Auto-generate the ID card with the fresh number (signed photo/signature URLs).
    generateIDCard(await resolveStudentDocUrls({ ...student, enrollment_no: enrollNo }))
    setBusy(null)
  }

  // Forward to the Exam Section. The enrollment number is normally issued
  // from the Candidates tab once all three letters are out; if it wasn't,
  // it is minted here as a fallback.
  async function forwardToExam(student) {
    if (student.exam_forwarded_at) return
    if (!examReady(student)) return alert(`Issue these for ${student.student_name} first:\n\n${EXAM_READY_DOCS.filter(n => !hasLetter(student, n)).map(phdDocLabel).join('\n')}`)
    if (!student.enrollment_no && !(await ensurePaid(student, ENROLL_DOC))) return
    if (!confirm(`Forward ${student.student_name} to the Exam Section?`)) return
    // Without a number yet, one is generated now — with its date, as in Candidates.
    const regDate = student.enrollment_no ? null : await askRegistration(student)
    if (!student.enrollment_no && !regDate) return
    const enrollNo = student.enrollment_no || generateEnrollmentNumber(student)
    if (!enrollNo) return
    if (regDate) await saveIssueDate(student, enrollNo, regDate)
    setBusy(`${student.id}-exam`)
    const now = new Date().toISOString()
    const { error } = await supabase.from('students')
      .update({ exam_forwarded_at: now, enrollment_no: enrollNo }).eq('id', student.id)
    if (error) alert('Could not forward: ' + error.message)
    else setRows(rs => rs.map(r => r.id === student.id ? { ...r, exam_forwarded_at: now, enrollment_no: enrollNo } : r))
    setBusy(null)
  }

  // A centre's super centre — a super centre is its own.
  const centerById = Object.fromEntries(centers.map(c => [c.id, c]))
  const superOf = id => (centerById[id]?.center_type === 'super_center' ? id : centerById[id]?.super_center_id) || null
  // Only centres that have a Ph.D candidate here are offered.
  const usedCenterIds = new Set(rows.map(r => r.center_id).filter(Boolean))
  const usedSuperIds = new Set([...usedCenterIds].map(superOf).filter(Boolean))
  const centerLabel = c => `${c.center_name}${c.center_code ? ` (${c.center_code})` : ''}`
  const superOptions = centers.filter(c => usedSuperIds.has(c.id)).map(c => ({ id: c.id, label: centerLabel(c) }))
  const centerOptions = centers
    .filter(c => usedCenterIds.has(c.id) && (superFilter === 'all' || superOf(c.id) === superFilter))
    .map(c => ({ id: c.id, label: centerLabel(c) }))
  const sessionOptions = sessions.filter(x => rows.some(r => r.session_id === x.id)).map(x => ({ id: x.id, label: x.session_name }))
  // The day the Document Dept. handed the candidate over.
  const forwardedAt = s => s.research_forwarded_at || s.doc_verified_at
  const filterMeta = [
    ...dateRangeText('Forwarded to Research', range),
    superFilter !== 'all' && `Super Center: ${centerById[superFilter]?.center_name || ''}`,
    centerFilter !== 'all' && `Center: ${centerById[centerFilter]?.center_name || ''}`,
    sessionFilter !== 'all' && `Session: ${sessions.find(x => x.id === sessionFilter)?.session_name || ''}`,
  ].filter(Boolean)

  const filtered = rows.filter(s => {
    if (sessionFilter !== 'all' && s.session_id !== sessionFilter) return false
    if (centerFilter !== 'all' && s.center_id !== centerFilter) return false
    if (superFilter !== 'all' && superOf(s.center_id) !== superFilter) return false
    if (!inDateRange(forwardedAt(s), range)) return false
    if (!q.trim()) return true
    const hay = `${s.student_name} ${s.mobile_no} ${s.admission_number} ${s.enrollment_no} ${s.programs?.program_name} ${s.stream} ${s.specialization} ${s.centers?.center_name}`.toLowerCase()
    return hay.includes(q.trim().toLowerCase())
  })

  const TabBtn = ({ id, icon: Icon, label, count }) => (
    <button onClick={() => setTab(id)}
      className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-colors ${tab === id ? 'bg-[#933d18] text-white' : 'bg-[#933d18]/8 text-[#933d18] hover:bg-[#933d18]/15'}`}>
      <Icon size={15} /> {label}
      {count != null && <span className={`text-xs px-1.5 py-0.5 rounded-full ${tab === id ? 'bg-white/25' : 'bg-white/70'}`}>{count}</span>}
    </button>
  )

  // Forward to Exam lists a candidate only once these have been issued. One
  // already forwarded stays on the list.
  const EXAM_READY_DOCS = ['Hall Ticket', 'Entrance Certificate', 'Offer Letter', ENROLL_DOC, 'Admission Confirmation and Research Proposal']
  const examReady = s => EXAM_READY_DOCS.every(n => hasLetter(s, n))
  const examRows = filtered.filter(s => s.exam_forwarded_at || examReady(s))

  return (
    <div className="p-6 space-y-5">
      <PageHeader title="Research Department"
        subtitle="Ph.D candidates forwarded by the Document Dept — issue letters, then forward to the Exam Section" />

      {needsSql && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-800">
          <strong>Migration pending.</strong> Run <code className="font-mono text-xs bg-white px-1.5 py-0.5 rounded">add_phd_portal_flow.sql</code> in
          the Supabase SQL Editor to enable Stream, letter Active/Inactive and the Document&nbsp;→&nbsp;Research handover.
          Until then this page falls back to showing account-approved Ph.D students.
        </div>
      )}

      {/* The letter setup and the student lists each live in their own tab —
          the master panel is tall, and it buried the candidates below it. */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {mayTab('research_dept', 'master') && <TabBtn id="master" icon={Settings2} label="Master Panel" />}
          {mayTab('research_dept', 'letters') && <TabBtn id="letters" icon={FlaskConical} label="Candidates" count={filtered.length} />}
          {mayTab('research_dept', 'exam') && <TabBtn id="exam" icon={GraduationCap} label="Forward to Exam" count={examRows.filter(s => !s.exam_forwarded_at).length} />}
          {mayTab('research_dept', 'payment') && <TabBtn id="payment" icon={IndianRupee} label="Payment Condition" />}
          {mayTab('research_dept', 'fee') && <TabBtn id="fee" icon={Wallet} label="Fee Entry" />}
          {mayTab('research_dept', 'honorary') && <TabBtn id="honorary" icon={Award} label="Honorary Ph.D." />}
        </div>
        {tab !== 'master' && tab !== 'payment' && tab !== 'fee' && tab !== 'honorary' && (
          <div className="flex items-center gap-2 flex-wrap">
            {/* Both tabs list the same candidates; the columns differ. */}
            <ExportButtons
              title={tab === 'exam' ? 'Forward to Exam' : 'Ph.D Candidates'}
              filename={tab === 'exam' ? 'phd-forward-to-exam' : 'phd-candidates'}
              rows={tab === 'exam' ? examRows : filtered}
              meta={[...filterMeta, ...(q ? [`Search: ${q}`] : [])]}
              columns={tab === 'exam' ? [
                { header: 'Student', value: s => s.student_name || '' },
                { header: 'Mobile', value: s => s.mobile_no || '' },
                { header: 'Application No', value: s => s.admission_number || '' },
                { header: 'Center', value: s => centerText(s) },
                { header: 'Stream', value: s => s.stream || '' },
                { header: 'Programme', value: s => s.programs?.program_name || '' },
                { header: 'Fee Status', value: s => (s.status === 'Approved' ? 'Approved' : s.status || 'Pending') },
                { header: 'Registration No', value: s => s.enrollment_no || '' },
                { header: 'Forwarded', value: s => (s.exam_forwarded_at ? 'Forwarded' : 'Pending') },
              ] : [
                { header: 'Student', value: s => s.student_name || '' },
                { header: 'Mobile', value: s => s.mobile_no || '' },
                { header: 'Application No', value: s => s.admission_number || '' },
                { header: 'Center', value: s => centerText(s) },
                { header: 'Stream', value: s => s.stream || '' },
                { header: 'Programme', value: s => s.programs?.program_name || '' },
                { header: 'Specialization', value: s => s.specialization || '' },
                { header: 'Session', value: s => s.academic_sessions?.session_name || s.academic_year || '' },
                { header: 'Forwarded On', value: s => (forwardedAt(s) ? formatDate(forwardedAt(s)) : '') },
                // The reference numbers the office copies carry.
                ...letterNames.map(name => ({
                  header: `${phdDocLabel(name)} Ref`,
                  value: s => {
                    const num = assigned[name]?.[s.id]
                    if (num == null) return ''
                    return `${entryFor(s.session_id, name)?.prefix || ''}${refSerial(num)}`
                  },
                })),
                { header: 'Hall Ticket', value: s => (s.hall_ticket_active ? 'Visible' : 'Hidden') },
                { header: 'Offer Letter', value: s => (s.offer_letter_active ? 'Visible' : 'Hidden') },
                { header: 'Entrance Certificate', value: s => (s.entrance_letter_active ? 'Visible' : 'Hidden') },
                { header: 'Registration No', value: s => s.enrollment_no || '' },
              ]} />
          </div>
        )}
      </div>

      {/* Narrow the Candidates / Forward to Exam lists. */}
      {(tab === 'letters' || tab === 'exam') && (
        <div className="flex items-end gap-3 flex-wrap bg-white border border-gray-200 rounded-2xl px-4 py-3">
          <div className="flex-1 min-w-64">
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1">Search</label>
            <div className="relative">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={q} onChange={e => setQ(e.target.value)} placeholder="Name / mobile / application no / registration no / stream"
                className="pl-9 pr-3 py-2.5 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#933d18]/30 w-full" />
            </div>
          </div>
          <SearchableSelect label="Super Center" allLabel="All Super Centers" value={superFilter} options={superOptions}
            onChange={v => { setSuperFilter(v); setCenterFilter('all') }} minWidth={210} />
          <SearchableSelect label="Center" allLabel="All Centers" value={centerFilter} options={centerOptions}
            onChange={setCenterFilter} minWidth={230} />
          <SearchableSelect label="Session" allLabel="All Sessions" value={sessionFilter} options={sessionOptions}
            onChange={setSessionFilter} minWidth={170} />
          <DateRange label="Forwarded From" value={range} onChange={setRange} />
          {(filterMeta.length > 0 || q) && (
            <button onClick={() => { setQ(''); setRange({ from: '', to: '' }); setSuperFilter('all'); setCenterFilter('all'); setSessionFilter('all') }}
              className="text-xs font-bold text-[#933d18] hover:underline pb-3">Clear filters</button>
          )}
        </div>
      )}

      {/* Master panel — per-letter reference series + date */}
      {tab === 'payment' && (payRules == null
        ? <p className="text-center text-gray-400 py-12 text-sm">Loading…</p>
        : <ResearchPaymentConditions docs={PAY_DOCS} rules={payRules} missing={payMissing}
            canEdit={may('research_dept.manage')} onSaved={setPayRules} />)}

      {tab === 'honorary' && <HonoraryPhd canEdit={may('research_dept.manage')} />}

      {tab === 'fee' && (payRules == null
        ? <p className="text-center text-gray-400 py-12 text-sm">Loading…</p>
        : <ResearchFeeEntry sessions={sessions} canEdit={may('research_dept.manage')}
            minFee={Math.max(0, ...PAY_DOCS.map(d => Number(payRules[d])).filter(Number.isFinite))} />)}

      {tab === 'master' && (
        <ResearchMasterPanel letters={letters} sessions={sessions} canEdit={may('research_dept.manage')}
          sel={masterSel} onSel={setMasterSel} onSave={saveLetter} onRemove={removeLetter} browserOnly={!settingsInDb} />
      )}

      {tab === 'letters' && (
        <Table stickyScroll>
          <Thead>
            <Tr>
              <Th>#</Th>
              <Th>Student</Th>
              <Th>Application No</Th>
              <Th>Center</Th>
              <Th>Stream</Th>
              <Th>Programme</Th>
              <Th>Specialization</Th>
              <Th>Session</Th>
              <Th>Hall Ticket</Th>
              <Th>Offer Letter</Th>
              <Th>Entrance Certificate</Th>
              <Th>Registration / ID Card</Th>
              <Th>Further Documents</Th>
            </Tr>
          </Thead>
          <Tbody>
            {loading ? (
              <Tr><Td colSpan={13} className="text-center text-gray-400 py-8">Loading...</Td></Tr>
            ) : filtered.length === 0 ? (
              <Tr><Td colSpan={13} className="text-center text-gray-400 py-8">No Ph.D candidates forwarded by the Document Dept yet.</Td></Tr>
            ) : filtered.map((s, i) => (
              <Tr key={s.id}>
                <Td>{i + 1}</Td>
                <Td>
                  <div className="font-semibold text-gray-900">{s.student_name}</div>
                  <div className="text-xs text-gray-400 font-mono">{s.mobile_no || '—'}</div>
                  {forwardedAt(s) && <div className="text-[11px] text-gray-400 whitespace-nowrap" title="Forwarded to Research by the Document Dept">Forwarded: {formatDate(forwardedAt(s))}</div>}
                  <div className="text-[11px] text-gray-500 mt-1 whitespace-nowrap">
                    Paid: <span className="font-bold text-emerald-700">₹{paidOf(s).toLocaleString('en-IN')}</span>
                    {may('research_dept.manage') && (
                      <button onClick={() => openCollect(s, null, 0)} title="Take an amount from the centre's wallet"
                        className="ml-2 inline-flex items-center gap-1 font-bold text-[#933d18] hover:underline">
                        <Wallet size={11} /> Deduct Fee
                      </button>
                    )}
                  </div>
                </Td>
                <Td className="font-mono text-xs font-bold text-[#933d18]">
                  {s.admission_number || '—'}
                  {/* One chip per letter NAME (not per entry — a name can have
                      per-session entries too), with the prefix of the student's
                      own session and the serial padded exactly as printed. */}
                  {letterNames.map(name => {
                    const num = assigned[name]?.[s.id]
                    if (num == null) return null
                    const letter = entryFor(s.session_id, name)
                    return (
                      <div key={name} className="text-[10px] text-gray-400 font-normal mt-0.5">
                        {phdDocLabel(name)}: {letter?.prefix}{refSerial(num)}
                      </div>
                    )
                  })}
                </Td>
                <Td className="text-sm min-w-[150px]">{s.centers?.center_name || '—'}{s.centers?.center_code && <div className="text-[11px] text-gray-400 font-mono">{s.centers.center_code}</div>}</Td>
                <Td className="text-sm">{s.stream || '—'}</Td>
                <Td className="text-sm">{s.programs?.program_name || '—'}</Td>
                <Td className="text-sm">{s.specialization || '—'}</Td>
                <Td className="text-sm">{s.academic_sessions?.session_name || s.academic_year || '—'}</Td>
                <LetterCell student={s} field="hall_ticket_active" busy={busy}
                  issued={hasLetter(s, 'Hall Ticket')}
                  refNo={issuedRef(s, 'Hall Ticket')}
                  onWithdraw={() => clearRef(s, 'Hall Ticket', 'hall_ticket_active')}
                  onGenerate={() => hallTicketFor(s)}
                  onToggle={() => toggleLetter(s, 'hall_ticket_active')}
                  icon={Ticket} label="Hall Ticket" />
                <LetterCell student={s} field="offer_letter_active" busy={busy}
                  issued={assigned['Offer Letter']?.[s.id] != null}
                  refNo={issuedRef(s, 'Offer Letter')}
                  onWithdraw={() => clearRef(s, 'Offer Letter', 'offer_letter_active')}
                  onGenerate={() => issue(s, 'Offer Letter', opts => generateOfferLetter(s, opts))}
                  onToggle={() => toggleLetter(s, 'offer_letter_active')}
                  icon={FileCheck2} label="Offer Letter" />
                <LetterCell student={s} field="entrance_letter_active" busy={busy}
                  issued={assigned['Entrance Certificate']?.[s.id] != null}
                  refNo={issuedRef(s, 'Entrance Certificate')}
                  onWithdraw={() => clearRef(s, 'Entrance Certificate', 'entrance_letter_active')}
                  onGenerate={() => issue(s, 'Entrance Certificate', opts => generateEntranceClearance(s, opts))}
                  onToggle={() => toggleLetter(s, 'entrance_letter_active')}
                  icon={ShieldCheck} label="Entrance Letter" />
                <Td>
                  {s.enrollment_no ? (
                    <div className="flex flex-col gap-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded w-fit font-mono">
                        <BadgeCheck size={12} /> {s.enrollment_no}
                      </span>
                      <span className="inline-flex items-center gap-1 text-[11px] text-gray-500 whitespace-nowrap">
                        Date: {regDateOf(s) ? formatDate(regDateOf(s)) : '—'}
                        {may('research_dept.manage') && (
                          <button type="button" onClick={() => changeRegDate(s)} title="Change the certificate's date" aria-label="Change the certificate's date"
                            className="p-1 rounded text-gray-400 hover:text-[#933d18] hover:bg-gray-100"><Pencil size={11} /></button>
                        )}
                      </span>
                      <Button size="sm" variant="secondary" className="w-fit"
                        title="Open the ID card"
                        onClick={async () => generateIDCard(await resolveStudentDocUrls(s))}>
                        <CreditCard size={13} /> ID Card
                      </Button>
                      {may('research_dept.manage') && (
                        <VisToggle active={phdDocVisible(s, ID_CARD_DOC)} working={busy === `${s.id}-vis-${ID_CARD_DOC}`}
                          onToggle={() => toggleDoc(s, ID_CARD_DOC)} />
                      )}
                    </div>
                  ) : may('research_dept.manage') && (
                    <Button size="sm" variant="primary" className="w-fit"
                      disabled={!lettersDone(s) || busy === `${s.id}-enroll`}
                      title={lettersDone(s)
                        ? 'Generate the Registration Number — the ID card opens along with it'
                        : 'Generate the Hall Ticket, Offer Letter and Entrance Certificate first'}
                      onClick={() => generateEnrollment(s)}>
                      <Hash size={13} /> {busy === `${s.id}-enroll` ? '…' : 'Registration'}
                    </Button>
                  )}
                </Td>
                <LaterDocsCell student={s} issuedRef={name => issuedRef(s, name)} busy={busy}
                  onToggle={name => toggleDoc(s, name)}
                  onIssue={name => issueLater(s, name)} onWithdraw={name => clearRef(s, name, null)} />
              </Tr>
            ))}
          </Tbody>
        </Table>
      )}

      {tab === 'exam' && (
        <Table stickyScroll>
          <Thead>
            <Tr>
              <Th>#</Th>
              <Th>Student</Th>
              <Th>Application No</Th>
              <Th>Center</Th>
              <Th>Stream</Th>
              <Th>Programme</Th>
              <Th>Fee Status</Th>
              <Th>Registration No</Th>
              <Th>Action</Th>
            </Tr>
          </Thead>
          <Tbody>
            {loading ? (
              <Tr><Td colSpan={9} className="text-center text-gray-400 py-8">Loading...</Td></Tr>
            ) : examRows.length === 0 ? (
              <Tr><Td colSpan={9} className="text-center text-gray-400 py-8">No Ph.D candidates to forward yet — a candidate appears here once the Hall Ticket, Entrance Certificate, Offer Letter, registration certificate and Admission Confirmation are issued.</Td></Tr>
            ) : examRows.map((s, i) => {
              // The fee gate still belongs to the Account Dept: only an approved
              // candidate may move on to the Exam Section.
              const feeCleared = s.status === 'Approved'
              return (
                <Tr key={s.id}>
                  <Td>{i + 1}</Td>
                  <Td>
                    <div className="font-semibold text-gray-900">{s.student_name}</div>
                    <div className="text-xs text-gray-400 font-mono">{s.mobile_no || '—'}</div>
                  </Td>
                  <Td className="font-mono text-xs font-bold text-[#933d18]">{s.admission_number || '—'}</Td>
                  <Td className="text-sm min-w-[150px]">{s.centers?.center_name || '—'}{s.centers?.center_code && <div className="text-[11px] text-gray-400 font-mono">{s.centers.center_code}</div>}</Td>
                  <Td className="text-sm">{s.stream || '—'}</Td>
                  <Td className="text-sm">{s.programs?.program_name || '—'}</Td>
                  <Td>
                    <span className={`text-[10px] font-bold px-2 py-1 rounded ${feeCleared ? 'text-emerald-700 bg-emerald-50' : 'text-amber-700 bg-amber-50'}`}>
                      {feeCleared ? 'Approved' : (s.status || 'Pending')}
                    </span>
                  </Td>
                  <Td className="font-mono text-xs font-bold text-emerald-700">{s.enrollment_no || '—'}</Td>
                  <Td>
                    {s.exam_forwarded_at ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded">
                        <BadgeCheck size={12} /> Forwarded
                      </span>
                    ) : may('research_dept.manage') && (
                      <Button size="sm" variant="primary" disabled={!feeCleared || busy === `${s.id}-exam`}
                        title={feeCleared ? 'Forward to Exam Section & generate Registration No' : 'Waiting for Account Dept approval'}
                        onClick={() => forwardToExam(s)}>
                        <Send size={13} /> {busy === `${s.id}-exam` ? '…' : 'Forward to Exam'}
                      </Button>
                    )}
                  </Td>
                </Tr>
              )
            })}
          </Tbody>
        </Table>
      )}

      {/* Take a fee from the centre's wallet — for a document's Payment
          Condition, or any amount by hand. */}
      {collectAsk && (() => {
        const c = collectAsk
        const short = Math.max(c.min - c.paid, 0)
        const money = n => `₹${Number(n || 0).toLocaleString('en-IN')}`
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
            onClick={() => !c.saving && closeCollect(false)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
              <h3 className="font-bold text-gray-900 flex items-center gap-2"><Wallet size={16} className="text-[#933d18]" /> Deduct from Centre Wallet</h3>
              <p className="text-xs text-gray-500 mt-1">
                {c.student.student_name}{c.doc ? ` — ${phdDocLabel(c.doc)}` : ''}
                {c.student.centers?.center_name ? ` · ${c.student.centers.center_name}` : ''}
              </p>
              <div className="mt-3 space-y-1.5 text-sm bg-gray-50 border border-gray-100 rounded-xl p-3">
                <div className="flex justify-between"><span className="text-gray-500">Fee paid so far</span><span className="font-semibold">{money(c.paid)}</span></div>
                {c.min > 0 && <div className="flex justify-between"><span className="text-gray-500">Needed for this document</span><span className="font-semibold">{money(c.min)}</span></div>}
                {short > 0 && <div className="flex justify-between"><span className="text-gray-500">Short by</span><span className="font-bold text-red-600">{money(short)}</span></div>}
                <div className="flex justify-between border-t border-gray-200 pt-1.5"><span className="text-gray-500">Centre wallet balance</span><span className="font-semibold text-emerald-700">{c.balance == null ? '—' : money(c.balance)}</span></div>
              </div>
              <label className="block text-xs font-bold text-gray-500 mt-3 mb-1">Amount to deduct (₹)</label>
              <input type="number" min="1" autoFocus value={c.amount} disabled={c.saving}
                onChange={e => setCollectAsk(x => x && { ...x, amount: e.target.value, error: '' })}
                className="w-full px-3 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:border-[#933d18]" />
              <p className="text-[11px] text-gray-400 mt-1">
                {short > 0 ? `At least ${money(short)}; a larger amount can be entered.` : 'Any amount — it is added to the fee this candidate has paid.'}
              </p>
              {c.error && <p className="text-xs font-semibold text-red-600 mt-2">{c.error}</p>}
              <div className="flex justify-end gap-2 mt-4">
                <Button size="md" variant="secondary" disabled={c.saving} onClick={() => closeCollect(false)}>Cancel</Button>
                <Button size="md" variant="primary" disabled={c.saving} onClick={confirmCollect}>
                  {c.saving ? 'Deducting…' : (c.doc && short > 0 ? 'Deduct & Continue' : 'Deduct')}
                </Button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* The registration certificate's date, asked as the number is generated. */}
      {regAsk && (() => {
        const today = localDay(new Date())
        // null = the days cannot be counted without an Offer Letter date.
        const waiting = regAsk.from === null || (regAsk.from && regAsk.from > today)
        const early = regAsk.from && regAsk.date && regAsk.date < regAsk.from
        const bad = waiting || !regAsk.date || early || regAsk.date > today
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4" onClick={() => closeRegAsk(null)}>
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-5" onClick={e => e.stopPropagation()}>
              <h3 className="font-bold text-gray-900">{regAsk.edit ? 'Change the certificate’s date' : 'Generate Registration / ID Card'}</h3>
              <p className="text-xs text-gray-500 mt-1">{regAsk.student.student_name} · {phdDocLabel('Enrollment Certificate')}</p>
              {regAsk.days != null && (
                <div className="mt-3 space-y-1.5 text-sm bg-gray-50 border border-gray-100 rounded-xl p-3">
                  <div className="flex justify-between"><span className="text-gray-500">Offer Letter date</span><span className="font-semibold">{regAsk.offer ? formatDate(regAsk.offer) : 'Not set'}</span></div>
                  <div className="flex justify-between"><span className="text-gray-500">Wait after it</span><span className="font-semibold">{regAsk.days} days</span></div>
                  <div className="flex justify-between border-t border-gray-200 pt-1.5"><span className="text-gray-500">Can be issued from</span><span className="font-bold">{regAsk.from ? formatDate(regAsk.from) : '—'}</span></div>
                </div>
              )}
              <label className="block text-xs font-bold text-gray-500 mt-3 mb-1">Date of Issue
                <input type="date" value={regAsk.date} min={regAsk.from || undefined} max={today} disabled={waiting}
                  onChange={e => setRegAsk(x => x && { ...x, date: e.target.value })}
                  className="mt-1 w-full px-3 py-2 border border-gray-200 rounded-lg text-sm font-normal text-gray-900 focus:outline-none focus:border-[#933d18] disabled:bg-gray-50" />
              </label>
              <p className={`text-xs mt-1 ${bad ? 'font-semibold text-red-600' : 'text-gray-400'}`}>
                {regAsk.from === null ? 'Set the Offer Letter’s Date of Issue for this session in the Master Panel first.'
                  : waiting ? `The ${regAsk.days} days are not over yet. It can be generated from ${formatDate(regAsk.from)}.`
                    : !regAsk.date ? 'Choose the date.'
                      : early ? `The date cannot be before ${formatDate(regAsk.from)}.`
                        : regAsk.date > today ? 'The date cannot be in the future.'
                          : regAsk.edit ? 'This date prints on the certificate.' : 'This date prints on the certificate. The ID card opens along with it.'}
              </p>
              <div className="flex justify-end gap-2 mt-4">
                <Button size="md" variant="secondary" onClick={() => closeRegAsk(null)}>Cancel</Button>
                <Button size="md" variant="primary" disabled={!!bad} onClick={() => closeRegAsk(regAsk.date)}>{regAsk.edit ? 'Save Date' : 'Generate'}</Button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* Which of the two exam sittings this candidate is being given. Only
          appears when the letter has a second date set. */}
      {sittingAsk && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4"
          onClick={() => { sittingAsk.resolve(null); setSittingAsk(null) }}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-5" onClick={e => e.stopPropagation()}>
            <h3 className="font-bold text-gray-900">Which exam sitting?</h3>
            <p className="text-xs text-gray-500 mt-1 mb-4">
              This date prints on the candidate's letter, and on their own copy in the student portal.
            </p>
            <div className="space-y-2">
              {[1, 2].map(n => {
                const d = n === 1 ? sittingAsk.letter.testDate : sittingAsk.letter.testDate2
                return (
                  <button key={n}
                    onClick={() => { sittingAsk.resolve(n); setSittingAsk(null) }}
                    className="w-full text-left border border-gray-200 hover:border-[#933d18] hover:bg-[#933d18]/5 rounded-xl px-4 py-3 transition-colors">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Sitting {n}</p>
                    <p className="text-sm font-bold text-gray-900">{d ? formatDateLong(d) : 'No date set'}</p>
                  </button>
                )
              })}
            </div>
            <div className="flex justify-end mt-4">
              <Button size="md" variant="secondary"
                onClick={() => { sittingAsk.resolve(null); setSittingAsk(null) }}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// One letter column: generate the PDF, and publish it to the Centre / Student
// panels with the Active toggle.
// Before a letter is issued the cell offers Generate. Once it has a reference
// number it is a real document the candidate may already hold, so the cell
// switches to Print (the same number again), Hide/Show, and withdraw.
// Hide / Unhide — the same chip under every document.
function VisToggle({ active, working, onToggle }) {
  return (
    <button onClick={onToggle} disabled={working}
      title={active ? 'Visible — student & center can download' : 'Hidden from student & center'}
      className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded w-fit transition-colors ${active ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100' : 'text-gray-500 bg-gray-100 hover:bg-gray-200'}`}>
      {active ? <ToggleRight size={13} /> : <ToggleLeft size={13} />}
      {active ? 'Visible' : 'Hidden'}
    </button>
  )
}

function LetterCell({ student, field, busy, issued, refNo, onGenerate, onToggle, onWithdraw, icon: Icon, label }) {
  const { may } = useAuth()
  const active = !!student[field]
  const working = busy === `${student.id}-${field}`
  // Only the top row swaps. The Hide/Show toggle stays in BOTH states: it is
  // the only control over `students.*_active`, and that column lives in a
  // different place from the reference number — a letter can be visible to the
  // student with no number against it (no series prefix set yet, or letter_refs
  // not migrated on this machine). Hiding the toggle there left such a letter
  // published with no way to take it down.
  return (
    <Td>
      <div className="flex flex-col gap-1.5">
        {issued ? (
          <>
            {refNo && <p className="text-[10px] font-mono text-gray-400 leading-none">{refNo}</p>}
            <div className="flex items-center gap-1">
              <Button size="sm" variant="secondary" disabled={working} onClick={onGenerate}
                title={`Print ${label} again with the same number`} className="w-fit">
                <Icon size={13} /> Print
              </Button>
              {may('research_dept.manage') && (
              <button onClick={onWithdraw} disabled={working} title={`Withdraw this ${label}`}
                className="inline-flex items-center p-1.5 rounded text-red-500 hover:bg-red-50 transition-colors disabled:opacity-40">
                <Trash2 size={13} />
              </button>
              )}
            </div>
          </>
        ) : may('research_dept.manage') && (
          <Button size="sm" variant="secondary" onClick={onGenerate} title={`Generate ${label}`} className="w-fit">
            <Icon size={13} /> Generate
          </Button>
        )}
        {may('research_dept.manage') && (
        <button onClick={onToggle} disabled={working}
          title={active ? 'Visible — student & center can download' : 'Hidden from student & center'}
          className={`inline-flex items-center gap-1 text-[10px] font-bold px-2 py-1 rounded w-fit transition-colors ${active ? 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100' : 'text-gray-500 bg-gray-100 hover:bg-gray-200'}`}>
          {active ? <ToggleRight size={13} /> : <ToggleLeft size={13} />}
          {active ? 'Visible' : 'Hidden'}
        </button>
        )}
      </div>
    </Td>
  )
}

// The documents after enrolment, one dropdown per candidate: pick a document,
// then Generate (first issue) or Print (same number again). A tick in the list
// marks the ones already issued.
function LaterDocsCell({ student, issuedRef, onIssue, onWithdraw, onToggle, busy }) {
  const { may } = useAuth()
  const [doc, setDoc] = useState(LATER_PHD_DOCS[0])
  const ref = issuedRef(doc)
  const issuedCount = LATER_PHD_DOCS.filter(n => issuedRef(n)).length
  if (!student.enrollment_no) {
    return <Td><span className="text-[11px] text-gray-400">After Registration</span></Td>
  }
  return (
    <Td>
      <div className="flex flex-col gap-1.5 min-w-52">
        <select value={doc} onChange={e => setDoc(e.target.value)}
          className="px-2 py-1.5 border border-gray-200 rounded-lg text-xs bg-white focus:outline-none focus:border-[#933d18]">
          {LATER_PHD_DOCS.map(n => <option key={n} value={n}>{issuedRef(n) ? '✓ ' : ''}{phdDocLabel(n)}</option>)}
        </select>
        {ref && <p className="text-[10px] font-mono text-gray-400 leading-none">{ref}</p>}
        <div className="flex items-center gap-1">
          {(ref || may('research_dept.manage')) && (
            <Button size="sm" variant="secondary" className="w-fit" onClick={() => onIssue(doc)}
              title={ref ? `Print ${phdDocLabel(doc)} again with the same number` : `Generate ${phdDocLabel(doc)}`}>
              <FileText size={13} /> {ref ? 'Print' : 'Generate'}
            </Button>
          )}
          {ref && may('research_dept.manage') && (
            <button onClick={() => onWithdraw(doc)} title={`Withdraw this ${phdDocLabel(doc)}`}
              className="inline-flex items-center p-1.5 rounded text-red-500 hover:bg-red-50 transition-colors">
              <Trash2 size={13} />
            </button>
          )}
        </div>
        {may('research_dept.manage') && (
          <VisToggle active={phdDocVisible(student, doc)} working={busy === `${student.id}-vis-${doc}`}
            onToggle={() => onToggle(doc)} />
        )}
        <p className="text-[10px] text-gray-400">{issuedCount} of {LATER_PHD_DOCS.length} issued</p>
      </div>
    </Td>
  )
}
