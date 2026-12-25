// Course Codes are a department's prefix and a number from 101 up — SAS183,
// SOS138, "SET 277" (Engineering writes a space).

const parse = code => {
  const m = String(code || '').trim().match(/^([A-Za-z]+[\s-]*)(\d+)$/)
  return m ? { prefix: m[1].toUpperCase(), num: Number(m[2]) } : null
}
const letters = prefix => prefix.replace(/[^A-Z]/g, '')

// "SET 101", "SET-101" and "set101" are the same code.
export const sameCode = code => String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

// The first unused code for a department: the prefix most of its programs
// carry, with the lowest free number after 100. A prefix can be shared (SHM is
// used by Hotel Management and by Library Science), so a number is free only
// when no program of ANY department has it. '' when the department has no codes
// to take a prefix from.
export function nextCourseCode(programs, departmentId) {
  if (!departmentId) return ''
  const count = {}
  for (const p of programs) {
    if (p.department_id !== departmentId) continue
    const c = parse(p.course_code)
    if (c) count[c.prefix] = (count[c.prefix] || 0) + 1
  }
  const prefix = Object.keys(count).sort((a, b) => count[b] - count[a])[0]
  if (!prefix) return ''
  const taken = new Set(programs.map(p => parse(p.course_code))
    .filter(c => c && letters(c.prefix) === letters(prefix)).map(c => c.num))
  let n = 101
  while (taken.has(n)) n++
  return `${prefix}${n}`
}
