// "SHREE edusoft" -> "Shree Edusoft": every word starts with a capital, the
// rest small. Used while typing names and addresses into the entry forms.
export const toTitleCase = str => String(str).toLowerCase().replace(/(^|[\s\-'./])([a-z])/g, (_, sep, ch) => sep + ch.toUpperCase())

// An input's value in Title Case, for its onChange. Only letter case changes,
// never length or positions, so the caret index stays valid: it is put back
// after React re-sets the value, or the cursor would jump to the end on every
// keystroke and break mid-word edits.
export function titleCaseInput(input) {
  const caret = input.selectionStart
  requestAnimationFrame(() => {
    try { input.setSelectionRange(caret, caret) } catch { /* not a text input */ }
  })
  return toTitleCase(input.value)
}

// The fields of the center / super center forms typed as names or addresses.
// E-mail, PAN, IFSC, registration no and boards (CBSE) are left as typed.
export const CENTER_TITLE_FIELDS = new Set([
  'center_name', 'staff_name', 'contact_person', 'father_mother_name', 'nationality', 'current_occupation',
  'current_address', 'permanent_address', 'address_line1', 'landmark', 'post_office', 'city',
  'organization_name', 'org_address', 'org_post_office', 'org_city',
  'bank_account_holder', 'bank_branch',
  ...['10th', '12th', 'ug', 'pg', 'diploma'].map(l => `edu_${l}_institute`),
])
