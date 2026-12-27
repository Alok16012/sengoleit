import { supabase } from '../lib/supabase'
import { formatDayMonthYear, formatMonthYear } from './formatDate'

function fmtDT(val) {
  if (!val) return ''
  const d = new Date(val)
  if (isNaN(d.getTime())) return val
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const BLANK = { examSchedule: '', admitCardTime: '', admitCardAt: '' }

// Per-course (program + session) exam settings printed on a student's Admit
// Card, wherever it is downloaded from. Returns display-ready strings plus the
// raw admit_card_time (`admitCardAt`) used for the date gate. Never throws.
// Examination start–end dates for the student's term, read from exam_calendar.
// Regular programmes use semesters 1–10; Ph.D uses the 101–106 (Year 1–6) offset.
// When `sem` (1-based term) is given, returns THAT term's dates (used by the
// per-semester admit card); otherwise picks the current/nearest-upcoming period.
// `token` is the student portal's own session token. exam_calendar is open only
// TO authenticated, so the portal reading it directly got an empty list and no
// error — and the admit card then quietly GUESSED the examination session by
// shifting the admission batch six months per semester. Semester 1 printed
// "July 2025", the admission batch itself. Pass the token and the same rows
// come back through the student's own function.
// The Examination Calendar's dates are also gates: no admit card before the
// Admit Card Issue Date, no result declared before the Result Published Date,
// no marksheet printed before the Marksheet Printing Date. A blank date is no
// gate. `raw` is 'YYYY-MM-DD'; compared with today's local date.
export function dateReached(raw) {
  if (!raw) return true
  const t = new Date()
  const today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
  return today >= String(raw).slice(0, 10)
}

export async function fetchExamDates(student, sem, token) {
  try {
    const sid = student?.session_id || null
    if (!sid) return { examDates: '', examTerm: '' }
    const progName = student?.programs?.program_name || student?.program_name || ''
    const typeName = student?.programs?.programme_types?.programme_type_name || ''
    const isPhd = /ph\.?\s*d|doctor of philosophy|doctoral/i.test(progName) || /doctorate|ph\.?\s*d|doctoral/i.test(typeName)
    const offset = isPhd ? 100 : 0
    let data, error
    if (token) {
      const res = await supabase.rpc('student_exam_calendar_self', { p_token: token })
      error = res.error
      data = (Array.isArray(res.data) ? res.data : [])
        .filter(r => r.semester > offset && r.semester <= offset + 12)
    } else {
      // exam_held needs add_exam_calendar_held.sql — retry without it so cards
      // keep printing on an unmigrated database.
      const build = (cols) => supabase.from('exam_calendar').select(cols)
        .eq('session_id', sid).gt('semester', offset).lte('semester', offset + 12)
      // admit_card_issued_on arrives with add_exam_calendar_admit_issue.sql.
      ;({ data, error } = await build('semester, start_date, end_date, exam_held, result_published, result_declared_on, admit_card_issued_on'))
      if (error) ({ data, error } = await build('semester, start_date, end_date, exam_held, result_published, result_declared_on'))
      if (error) ({ data, error } = await build('semester, start_date, end_date, exam_held, result_published'))
      if (error) ({ data } = await build('semester, start_date, end_date'))
    }
    if (error && !data) return { examDates: '', examTerm: '' }
    // A row may carry only the typed "Exam. Held" label, with no dates yet.
    const rows = (data || []).filter(r => r.start_date || r.end_date || r.exam_held)
    if (!rows.length) return { examDates: '', examTerm: '' }
    const key = r => new Date(r.start_date || r.end_date).getTime()
    const today = Date.now()
    // Prefer the requested term; else the current/nearest-upcoming DATED period
    // (an undated label can't be ranked against today).
    let row = sem ? rows.find(r => r.semester === offset + Number(sem)) : null
    if (!row) {
      const dated = rows.filter(r => r.start_date || r.end_date)
      const upcoming = dated.filter(r => r.end_date && new Date(r.end_date).getTime() >= today).sort((a, b) => key(a) - key(b))
      row = upcoming[0] || [...dated].sort((a, b) => key(b) - key(a))[0]
    }
    if (!row) return { examDates: '', examTerm: '' }
    const fmt = d => (d ? formatDayMonthYear(d, '—') : '—')
    // The examination session printed on the card ("January 2026"), so Semester
    // 2's card stops carrying the ADMISSION session. The admin's typed
    // "Exam. Held" label wins; the exam start date's month is the fallback.
    // Only trustworthy when the row is the requested term's own; the
    // nearest-upcoming fallback may belong to a different semester.
    const semMatch = !sem || row.semester === offset + Number(sem)
    return {
      examDates: (row.start_date || row.end_date) ? `${fmt(row.start_date)} to ${fmt(row.end_date)}` : '',
      examTerm: `${isPhd ? 'Year' : 'Semester'} ${row.semester - offset}`,
      examSession: !semMatch ? ''
        : (String(row.exam_held || '').trim() || formatMonthYear(row.start_date)),
      // When the result was published — the marksheet's Date of Issue, so every
      // copy of a semester's statement carries the same date rather than
      // whichever day it happened to be printed. Same term-match rule as above.
      resultPublished: semMatch ? formatDayMonthYear(row.result_published) : '',
      // The raw 'YYYY-MM-DD', for storing rather than printing.
      resultPublishedRaw: semMatch ? (row.result_published || '') : '',
      // The calendar's Result Published Date — the day the result was
      // declared, as opposed to the day marksheets are printed (above).
      resultDeclaredRaw: semMatch ? (row.result_declared_on || '') : '',
      resultDeclared: semMatch && row.result_declared_on ? formatDayMonthYear(row.result_declared_on) : '',
      // The calendar's Admit Card Issue Date, printed on the card as "Issued".
      admitCardIssued: semMatch && row.admit_card_issued_on ? formatDayMonthYear(row.admit_card_issued_on) : '',
      // The same date raw — no card of this semester is issued before it.
      admitCardIssuedRaw: semMatch ? (row.admit_card_issued_on || '') : '',
    }
  } catch {
    return { examDates: '', examTerm: '' }
  }
}

// Examination END dates for a set of sessions, keyed `${session_id}:${semester}`
// (Ph.D years keep their 101+ offset, as stored). The centre may raise a
// student's next re-registration only once their current term's exams are
// over, so this is what decides when a student turns up in that queue.
// Returns {} on any error — an unreadable calendar must not freeze the queue.
export async function fetchExamEndDates(sessionIds) {
  const ids = [...new Set((sessionIds || []).filter(Boolean))]
  if (!ids.length) return {}
  const { data, error } = await supabase
    .from('exam_calendar')
    .select('session_id, semester, end_date')
    .in('session_id', ids)
  if (error) return {}
  const map = {}
  for (const r of data || []) if (r.end_date) map[`${r.session_id}:${r.semester}`] = r.end_date
  return map
}

// Admit Card Issue Date of every semester of a session, keyed by the calendar's
// own semester number (Ph.D years at 100+). {} when it cannot be read — a
// semester with no date counts as not issued yet.
export async function fetchAdmitIssueDates(sessionId) {
  if (!sessionId) return {}
  const { data, error } = await supabase.from('exam_calendar')
    .select('semester, admit_card_issued_on').eq('session_id', sessionId)
  if (error) return {}
  return Object.fromEntries((data || []).filter(r => r.admit_card_issued_on)
    .map(r => [r.semester, String(r.admit_card_issued_on).slice(0, 10)]))
}

// The exam end date for the term a student is currently in, or null when the
// calendar has none. Ph.D terms are years, stored at the 100+ offset.
// `termNo` asks for another term than the one they are in.
export function examEndDateFor(student, endDates, termNo) {
  const sid = student?.session_id
  if (!sid || !endDates) return null
  const term = termNo || Math.max(parseInt(String(student.semester_year || ''), 10) || 1, 1)
  const progName = student?.programs?.program_name || ''
  const isPhd = /ph\.?\s*d|doctor of philosophy|doctoral/i.test(progName)
  return endDates[`${sid}:${isPhd ? 100 + term : term}`] || null
}

export async function fetchExamSettingsMeta(student) {
  try {
    const pid = student?.programme_id || student?.program_id
    const sid = student?.session_id || null
    if (!pid) return BLANK
    // Fetch all rows for this program, then prefer the session-specific one,
    // falling back to the program-wide ("All Sessions" / null) row.
    const { data, error } = await supabase
      .from('exam_schedules')
      .select('session_id, exam_schedule, admit_card_time')
      .eq('program_id', pid)
    if (error || !data || data.length === 0) return BLANK
    const row =
      (sid && data.find(r => r.session_id === sid)) ||
      data.find(r => !r.session_id) ||
      null
    if (!row) return BLANK
    return {
      examSchedule: fmtDT(row.exam_schedule),
      admitCardTime: fmtDT(row.admit_card_time),
      admitCardAt: row.admit_card_time || '',
    }
  } catch {
    return BLANK
  }
}
