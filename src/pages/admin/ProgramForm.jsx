import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import PageHeader from '../../components/ui/PageHeader'
import Input, { Select, Textarea } from '../../components/ui/Input'
import Button from '../../components/ui/Button'
import FormSection from '../../components/ui/FormSection'
import { fetchAllRows } from '../../utils/fetchAllRows'
import { nextCourseCode, sameCode } from '../../utils/courseCode'
import { isPhdProgram } from '../../utils/generateStudentCards'
import { BookOpen, Settings, IndianRupee, FileText } from 'lucide-react'

// Every program's code — what "not used yet" is measured against.
const fetchCodes = () => fetchAllRows(() => supabase.from('programs')
  .select('*').order('id'))

// The Enrollment Code goes into every enrollment number (EN26MASSC0001).
const ENROLL_MAX = 5

const emptyForm = {
  program_name: '', course_code: '', enrollment_code: '', short_name: '',
  university_id: '', department_id: '', programme_type_id: '', mode_id: '', mode_of_study_id: '',
  stream: '', duration: '', complete_duration: '', semester_year: '',
  seats_limit: '', fees_per_year: '', fees_per_semester: '',
  eligibility: '', required_education_level: '', description: '', status: 'Active',
}

export default function ProgramForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [form, setForm] = useState(emptyForm)
  const [universities, setUniversities] = useState([])
  const [departments, setDepartments] = useState([])
  const [programmeTypes, setProgrammeTypes] = useState([])
  const [studyModes, setStudyModes] = useState([])
  const [modesOfStudy, setModesOfStudy] = useState([])
  const [loading, setLoading] = useState(false)
  // The Course Code filled in for the chosen department. While the field still
  // holds it, changing the department changes it too; a typed code is kept.
  const [autoCode, setAutoCode] = useState('')
  const [codes, setCodes] = useState([])
  const [savedCode, setSavedCode] = useState('')
  const [savedEnroll, setSavedEnroll] = useState('')
  // Ph.D.: the schools of Departments → Ph.D., and the ones ticked here to be
  // given this Ph.D. too (add_phd_schools.sql).
  const [phdSchools, setPhdSchools] = useState([])
  const [ticked, setTicked] = useState(new Set())
  const isEdit = Boolean(id)

  useEffect(() => {
    Promise.all([
      supabase.from('universities').select('id, university_name').order('university_name'),
      supabase.from('departments').select('id, name').order('name'),
      supabase.from('programme_types').select('id, programme_type_name').order('programme_type_name'),
      supabase.from('study_modes').select('id, mode_name').order('mode_name'),
      supabase.from('modes_of_study').select('id, mode_name').order('mode_name'),
    ]).then(([unis, depts, types, modes, mods]) => {
      setUniversities(unis.data || [])
      setDepartments(depts.data || [])
      setProgrammeTypes(types.data || [])
      setStudyModes(modes.data || [])
      setModesOfStudy(mods.data || [])
    })
    if (isEdit) {
      supabase.from('programs').select('*').eq('id', id).single()
        .then(({ data }) => { if (data) { setForm(prev => ({ ...prev, ...data })); setSavedCode(data.course_code || ''); setSavedEnroll(data.enrollment_code || '') } })
    }
    fetchCodes().then(({ data }) => setCodes(data || []))
    supabase.from('phd_departments').select('name').eq('status', 'Active').order('name')
      .then(({ data }) => setPhdSchools((data || []).map(d => d.name)))
  }, [id])

  // This Ph.D. in the other schools: same program, a row for each.
  const isPhd = isPhdProgram(form.program_name)
  const rootId = form.phd_parent_id || id
  const group = isEdit && isPhd ? codes.filter(p => p.id !== id && (p.id === rootId || p.phd_parent_id === rootId)) : []
  const plain = t => String(t || '').trim().toLowerCase()
  const taken = new Set([form, ...group].map(p => plain(p.phd_school)))
  const schools = phdSchools.map(name => ({ name, has: taken.has(plain(name)) }))
  const free = schools.filter(s => !s.has).map(s => s.name)
  const chosen = free.filter(name => ticked.has(name))
  // A Ph.D. that has no school yet is itself the first one ticked.
  const ownSchool = form.phd_school || chosen[0] || null
  const tick = name => setTicked(prev => { const n = new Set(prev); n.has(name) ? n.delete(name) : n.add(name); return n })

  // After the program itself is saved: the same details for its other schools,
  // and a program for each school newly ticked. True when nothing went wrong.
  async function saveSchools(programId) {
    const more = chosen.filter(name => name !== ownSchool)
    if (!isPhd || (!more.length && !group.length)) return true
    // Each school's next free Course Code of the department, counting the ones
    // just given out.
    const { data, error: codeErr } = await fetchCodes()
    if (codeErr) { alert('The program is saved, but its schools could not be added:\n\n' + codeErr.message); return false }
    const list = [...data]
    const p_schools = more.map(school => {
      const course_code = nextCourseCode(list, form.department_id)
      list.push({ course_code, department_id: form.department_id })
      return { school, course_code }
    })
    const { error } = await supabase.rpc('phd_save_schools', { p_program: programId, p_schools })
    if (error) {
      alert('The program is saved, but its schools were not:\n\n' + (/phd_save_schools/.test(error.message)
        ? 'Run add_phd_schools.sql in Supabase → SQL Editor first.' : error.message))
      return false
    }
    return true
  }

  const set = (key) => (e) => setForm(f => ({ ...f, [key]: e.target.value }))

  async function handleDepartment(e) {
    const department_id = e.target.value
    setForm(f => ({ ...f, department_id }))
    if (isEdit) return
    // Chosen before the codes had loaded: wait for them rather than skip.
    const list = codes.length ? codes : (await fetchCodes()).data || []
    const next = nextCourseCode(list, department_id)
    // Not if the department was changed again, or a code typed, meanwhile.
    setForm(f => (f.department_id === department_id && (!f.course_code.trim() || f.course_code === autoCode)
      ? { ...f, course_code: next } : f))
    setAutoCode(next)
  }

  // A Course Code belongs to one program. Read again at save time, in case
  // another program took it while this form was open. True when it is free.
  async function courseCodeFree() {
    const code = sameCode(form.course_code)
    if (!code || (isEdit && code === sameCode(savedCode))) return true
    const { data, error } = await fetchCodes()
    if (error) { alert('Could not check the Course Code, so nothing was saved:\n\n' + error.message); return false }
    setCodes(data || [])
    const other = (data || []).find(p => p.id !== id && sameCode(p.course_code) === code)
    if (!other) return true
    const next = nextCourseCode(data, form.department_id)
    alert(`Course Code ${form.course_code} is already used by "${other.program_name}".`
      + (next ? `\n\nThe next free code is ${next}.` : ''))
    if (next && !isEdit) { setForm(f => ({ ...f, course_code: next })); setAutoCode(next) }
    return false
  }

  function validate() {
    if (isPhd && chosen.length && !form.department_id) {
      alert('Choose the Department first.')
      return false
    }
    // A longer code saved before this limit is left alone until it is changed.
    const enroll = (form.enrollment_code || '').trim()
    if (enroll.length > ENROLL_MAX && enroll !== savedEnroll.trim()) {
      alert(`Enrollment Code can have at most ${ENROLL_MAX} letters. "${enroll}" has ${enroll.length}.`)
      return false
    }
    if (form.course_code && form.enrollment_code && form.course_code === form.enrollment_code) {
      alert('Course Code and Enrollment Code cannot be the same value.')
      return false
    }
    return true
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!validate()) { setLoading(false); return }
    setLoading(true)
    if (!(await courseCodeFree())) { setLoading(false); return }
    const payload = { ...form }
    delete payload.id; delete payload.created_at; delete payload.updated_at
    if (isPhd) payload.phd_school = ownSchool
    const nullFields = ['university_id', 'department_id', 'programme_type_id', 'mode_id', 'mode_of_study_id']
    nullFields.forEach(f => { if (!payload[f]) delete payload[f] })
    // Convert numeric fields, remove empty strings
    const numericFields = ['duration', 'fees_per_year', 'total_seats', 'admission_intake']
    numericFields.forEach(f => { if (payload[f] === '' || payload[f] === null) delete payload[f]; else if (payload[f]) payload[f] = Number(payload[f]) })
    // Minimum required education level: store as int, or null when "None".
    payload.required_education_level = form.required_education_level ? Number(form.required_education_level) : null
    Object.keys(payload).forEach(k => { if (payload[k] === '') delete payload[k] })
    const save = (p) => isEdit
      ? supabase.from('programs').update(p).eq('id', id).select('id')
      : supabase.from('programs').insert(p).select('id')
    let { data: saved, error: err } = await save(payload)
    // If the required_education_level column hasn't been added yet, retry the
    // save without it so program editing isn't blocked (run the migration to
    // enable the eligibility feature).
    if (err && /required_education_level/.test(err.message || '')) {
      const { required_education_level, ...rest } = payload
      ;({ data: saved, error: err } = await save(rest))
      if (!err) alert('Program saved, but the "Required Education" setting was NOT stored — the required_education_level column is missing. Run add_program_required_education.sql in Supabase to enable it.')
    }
    if (err) { alert('Error: ' + err.message); setLoading(false); return }
    const savedId = id || saved?.[0]?.id
    if (savedId && !(await saveSchools(savedId)) && isEdit) { setLoading(false); return }
    navigate('/admin/programs')
  }

  return (
    <div className="p-6 max-w-3xl">
      <PageHeader title={isEdit ? 'Edit Program' : 'Add Program'} backTo="/admin/programs" />

      <form onSubmit={handleSubmit} className="space-y-5">

        <FormSection title="Classification" icon={<Settings size={16} />}>
          <div className="grid grid-cols-2 gap-4">
            <Select label="University" value={form.university_id} onChange={set('university_id')}>
              <option value="">Select University</option>
              {universities.map(u => <option key={u.id} value={u.id}>{u.university_name}</option>)}
            </Select>
            <Select label="Department" value={form.department_id} onChange={handleDepartment}>
              <option value="">Select Department</option>
              {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Select label="Program Type" value={form.programme_type_id} onChange={set('programme_type_id')}>
              <option value="">Select Program Type</option>
              {programmeTypes.map(t => <option key={t.id} value={t.id}>{t.programme_type_name}</option>)}
            </Select>
            <Select label="Mode" value={form.mode_id} onChange={set('mode_id')}>
              <option value="">Select Mode</option>
              {studyModes.map(m => <option key={m.id} value={m.id}>{m.mode_name}</option>)}
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Select label="Mode of Study" value={form.mode_of_study_id} onChange={set('mode_of_study_id')}>
              <option value="">Select Mode of Study</option>
              {modesOfStudy.map(m => <option key={m.id} value={m.id}>{m.mode_name}</option>)}
            </Select>
            <Select label="Status" value={form.status} onChange={set('status')}>
              <option value="Active">Active</option>
              <option value="Inactive">Inactive</option>
            </Select>
          </div>
        </FormSection>

        <FormSection title="Program Identity" icon={<BookOpen size={16} />}>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Program Name *" placeholder="E.g. B.Tech in Computer Science" value={form.program_name} onChange={set('program_name')} required />
            <Input label="Short Name" placeholder="E.g. B.Tech" value={form.short_name} onChange={set('short_name')} />
          </div>
          {isPhd && phdSchools.length > 0 && (
            <div>
              <div className="flex items-center justify-between gap-3 mb-1">
                <label className="text-xs font-semibold text-gray-600 ml-0.5">
                  Schools offering this Ph.D. <span className="text-gray-400 font-medium">({schools.filter(s => s.has).length + chosen.length} of {schools.length})</span>
                </label>
                {free.length > 0 && (
                  <button type="button" onClick={() => setTicked(chosen.length === free.length ? new Set() : new Set(free))}
                    className="text-xs font-bold text-[#933d18] hover:underline">
                    {chosen.length === free.length ? 'Clear' : 'Select all'}
                  </button>
                )}
              </div>
              <div className="border border-gray-200 rounded-xl p-2 grid grid-cols-1 sm:grid-cols-2 gap-x-3 max-h-80 overflow-y-auto">
                {schools.map(s => (
                  <label key={s.name} title={s.has ? 'Already has this Ph.D.' : undefined}
                    className={`flex items-center gap-2.5 px-2 py-1.5 rounded-lg text-sm ${s.has ? 'text-gray-500' : 'text-gray-800 cursor-pointer hover:bg-gray-50'}`}>
                    <input type="checkbox" className="accent-[#933d18] w-4 h-4 shrink-0" checked={s.has || ticked.has(s.name)}
                      disabled={s.has} onChange={() => tick(s.name)} />
                    <span>{s.name}</span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-gray-400 mt-1 ml-0.5">
                Everything on this form is the same for all of them; only the Course Code and fee are separate. A new school starts with this Ph.D.'s fee and centers. To take a school out, delete its row in the Programs list.
              </p>
            </div>
          )}
          <div className="grid grid-cols-3 gap-4">
            <Input label="Course Code" placeholder="E.g. SET101" value={form.course_code} onChange={set('course_code')}
              hint={isEdit ? undefined : autoCode && form.course_code === autoCode
                ? 'Next free code of this department'
                : form.department_id && !autoCode ? 'This department has no codes yet — type the first one'
                : 'Fills in when you choose the Department'} />
            <Input label="Enrollment Code *" placeholder="E.g. PUCCC" value={form.enrollment_code} onChange={set('enrollment_code')} maxLength={ENROLL_MAX}
              hint={`At most ${ENROLL_MAX} letters`} />
            <Input label="Specialisation" placeholder="E.g. Computer Science" value={form.stream} onChange={set('stream')} />
          </div>
        </FormSection>

        <FormSection title="Duration & Capacity" icon={<Settings size={16} />}>
          <div className="grid grid-cols-3 gap-4">
            <Input label="Duration (Semesters)" type="number" placeholder="8" value={form.duration} onChange={set('duration')} />
            <Input label="Complete Duration" placeholder="4 Years" value={form.complete_duration} onChange={set('complete_duration')} />
            <Select label="Semester / Year" value={form.semester_year} onChange={set('semester_year')}>
              <option value="">Select</option>
              <option value="Semester">Semester</option>
              <option value="Year">Year</option>
            </Select>
          </div>
          <Input label="Admission Intake (Seats)" type="number" placeholder="1000" value={form.seats_limit} onChange={set('seats_limit')} />
        </FormSection>

        <FormSection title="Fee Structure" icon={<IndianRupee size={16} />}>
          <div className="grid grid-cols-2 gap-4">
            <Input label="Fees Per Year (₹)" type="number" placeholder="50000" value={form.fees_per_year} onChange={set('fees_per_year')} />
            <Input label="Fees Per Semester (₹)" type="number" placeholder="25000" value={form.fees_per_semester} onChange={set('fees_per_semester')} />
          </div>
        </FormSection>

        <FormSection title="Eligibility & Description" icon={<FileText size={16} />}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Eligibility" placeholder="E.g. 12th (PCM), 10+2 in any stream" value={form.eligibility} onChange={set('eligibility')} />
            <Select label="Required Education (minimum)" value={form.required_education_level} onChange={set('required_education_level')}>
              <option value="">None — no requirement</option>
              <option value="1">1 — 10th</option>
              <option value="2">2 — up to 12th</option>
              <option value="3">3 — up to UG (Graduation)</option>
              <option value="4">4 — up to PG (Post Graduation)</option>
              <option value="5">5 — up to MPhil</option>
            </Select>
          </div>
          <p className="text-xs text-gray-400 -mt-2">During student admission, all education levels up to this minimum must be filled before continuing. Extra (higher) levels are still allowed.</p>
          <Textarea label="Program Description" placeholder="Brief description about this program..." value={form.description} onChange={set('description')} />
        </FormSection>

        <div className="flex gap-3 pt-2">
          <Button type="submit" disabled={loading}>{loading ? 'Saving...' : isEdit ? 'Update Program' : 'Add Program'}</Button>
          <Button type="button" variant="outline" onClick={() => navigate('/admin/programs')}>Cancel</Button>
        </div>
      </form>
    </div>
  )
}
