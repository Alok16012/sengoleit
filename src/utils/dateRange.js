import { formatDate, localDay } from './formatDate'

// Whether a timestamp's local day falls in { from, to }, both ends included.
export function inDateRange(ts, { from, to }) {
  if (!from && !to) return true
  const day = localDay(ts)
  return !!day && (!from || day >= from) && (!to || day <= to)
}

// "Added: 01/12/2026 to today" — the range as an export's heading line.
export const dateRangeText = (label, { from, to }) => (from || to
  ? [`${label}: ${from ? formatDate(from) : 'start'} to ${to ? formatDate(to) : 'today'}`] : [])
