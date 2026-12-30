import { isPhdProgram } from './generateStudentCards'

// A course's name for a list or dropdown. The Ph.D. is one program per school,
// all with the same name, so there it is told apart by the school. `department`
// is the name, when the program does not carry departments(name) itself.
export function programLabel(p, department = p?.departments?.name) {
  const name = p?.program_name || ''
  return department && isPhdProgram(name) ? `${name} — ${department}` : name
}
