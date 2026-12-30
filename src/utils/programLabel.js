// A course's name for a list or dropdown. The Ph.D. is one program per school,
// all with the same name, so there it is told apart by the school
// (programs.phd_school, add_phd_schools.sql).
export const programLabel = p => (p?.phd_school ? `${p.program_name} — ${p.phd_school}` : p?.program_name || '')
