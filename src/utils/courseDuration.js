import { formatMonthYear } from './formatDate'

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december']

// The month a session starts, counted from year 0; null when it is not known.
// The month in the session's NAME, the one shown beside it, wins: the start
// date can fall in another month (June 2026 opens on 15 July).
function sessionMonth(session = {}) {
  const m = String(session.session_name || '').match(/([a-z]+)\s*(20\d{2})/i)
  const month = m ? MONTHS.findIndex(x => x.startsWith(m[1].toLowerCase().slice(0, 3))) : -1
  if (month >= 0) return +m[2] * 12 + month
  const d = String(session.start_date || '').match(/^(\d{4})-(\d{2})/)
  return d ? +d[1] * 12 + +d[2] - 1 : null
}

// "3 Years (6 Semesters)" for a programme; '' when its length is not set.
// complete_duration is typed by hand ("2 YEAR", "3"), so only its number is used.
export function courseLength(program) {
  const sems = Number(program?.duration) || 0
  const years = parseFloat(String(program?.complete_duration || '').match(/\d+(\.\d+)?/)?.[0]) || sems / 2
  if (!years) return ''
  return `${years} Year${years === 1 ? '' : 's'}${sems ? ` (${sems} Semester${sems === 1 ? '' : 's'})` : ''}`
}

// The academic year a semester falls in, "2026-2027". A year has two semesters
// and turns in June / July: from July 2025, Sem 1-2 are 2025-2026 and Sem 3-4
// 2026-2027; from January 2026, Sem 1 is 2025-2026 and Sem 2-3 2026-2027.
// students.academic_year is the year of ADMISSION and never moves on; it is
// used only when the session's month cannot be read.
export function academicYearOf(s = {}, sem = 1) {
  const steps = Math.max((Number(sem) || 1) - 1, 0)
  const start = sessionMonth(s.academic_sessions || s)
  if (start == null) {
    const y = String(s.academic_year || '').match(/20\d{2}/)
    if (!y) return s.academic_year || ''
    const from = +y[0] + Math.floor(steps / 2)
    return `${from}-${from + 1}`
  }
  const at = start + steps * 6
  const from = Math.floor(at / 12) - (at % 12 >= 5 ? 0 : 1)
  return `${from}-${from + 1}`
}

// The months a student's course runs: "July 2025 - June 2026" for a one-year
// course from the July 2025 session. '' when the length or start is not known.
//
// The length is read as the ID card reads it: complete_duration when it names
// years, else `duration`, which counts semesters of six months.
export function coursePeriod(s = {}) {
  const named = String(s.programs?.complete_duration || '').match(/(\d+)\s*year/i)
  const months = named ? parseInt(named[1], 10) * 12 : (Number(s.programs?.duration) || 0) * 6
  const start = sessionMonth(s.academic_sessions || {})
  if (start == null || !months) return ''
  const label = n => formatMonthYear(`${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-01`)
  return `${label(start)} - ${label(start + months - 1)}`
}
