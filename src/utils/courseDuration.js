import { formatMonthYear } from './formatDate'

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december']

// The months a student's course runs: "July 2025 - June 2026" for a one-year
// course from the July 2025 session. '' when the length or start is not known.
//
// The start is the month in the session's NAME, the one shown beside it; the
// session's start date can fall in another month (June 2026 opens on 15 July).
// The length is read as the ID card reads it: complete_duration when it names
// years, else `duration`, which counts semesters of six months.
export function coursePeriod(s = {}) {
  const named = String(s.programs?.complete_duration || '').match(/(\d+)\s*year/i)
  const months = named ? parseInt(named[1], 10) * 12 : (Number(s.programs?.duration) || 0) * 6
  const session = s.academic_sessions || {}
  const m = String(session.session_name || '').match(/([a-z]+)\s*(20\d{2})/i)
  let month = m ? MONTHS.findIndex(x => x.startsWith(m[1].toLowerCase().slice(0, 3))) : -1
  let year = m ? +m[2] : 0
  if (month < 0) {
    const d = String(session.start_date || '').match(/^(\d{4})-(\d{2})/)
    if (!d) return ''
    year = +d[1]
    month = +d[2] - 1
  }
  if (!months) return ''
  const label = n => formatMonthYear(`${Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, '0')}-01`)
  const start = year * 12 + month
  return `${label(start)} - ${label(start + months - 1)}`
}
