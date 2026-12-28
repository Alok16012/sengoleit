// Which documents a student's course needs, so a B.B.A. student is not shown
// as owing a PG marksheet. The marksheets follow the admission form's own rule
// (Required Education of the programme, else its type); a certificate or
// diploma, for which the form has no minimum, goes by the Eligibility text.
const LADDER = ['tenth_marksheet_url', 'twelfth_marksheet_url', 'ug_marksheet_url', 'pg_marksheet_url']
const ALWAYS = ['photo_url', 'signature_url', 'aadhar_url', 'declaration_url', 'tc_migration']

// Every student owes a TC or a Migration Certificate; either one will do.
export const docUploaded = (s, key) => (key === 'tc_migration' ? !!(s.tc_url || s.migration_url) : !!s[key])

// 1 = 10th, 2 = 12th, 3 = UG, 4 = PG
export function educationLevel(program) {
  const explicit = parseInt(program?.required_education_level, 10) || 0
  if (explicit > 0) return Math.min(explicit, LADDER.length)
  const type = (program?.programme_types?.programme_type_name || '').toLowerCase()
  if (type.includes('doctorate')) return 4
  if (type.includes('master') || type.includes('pg diploma')) return 3
  if (type.includes('bachelor') || type.includes('integrated')) return 2
  const e = (program?.eligibility || '').toLowerCase()
  if (/12\s*th|10\s*\+\s*2|\bxii\b/.test(e)) return 2
  if (/graduat|bachelor|\bb\.?\s*(sc|tech|ed|lis|com|a)\b|ll\.?b|b\.?\s*pharm/.test(e)) return 3
  return 1
}

// Does this course need the document in column `key`?
export const docNeeded = (s, key) => ALWAYS.includes(key) || LADDER.slice(0, educationLevel(s.programs)).includes(key)

// Needed and not uploaded. A diploma marksheet stands in for the 12th.
export const docPending = (s, key) => docNeeded(s, key) && !docUploaded(s, key)
  && !(key === 'twelfth_marksheet_url' && s.diploma_marksheet_url)
