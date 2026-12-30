import { useEffect, useState, useRef } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../context/AuthContext'
import { supabase } from '../../lib/supabase'
import PageHeader from '../../components/ui/PageHeader'
import Input, { Select, Textarea } from '../../components/ui/Input'
import DateInput from '../../components/ui/DateInput'
import Button from '../../components/ui/Button'
import FormSection from '../../components/ui/FormSection'
import { formatDate } from '../../utils/formatDate'
import { computeCumulativeCourseFee, holdAmount } from '../../utils/courseFee'
import { courseLength } from '../../utils/courseDuration'
// Fee Sharing calculation version: 2.1 (Strict centers.fee_sharing 60% -> 4000)
import { resolveStudentDocUrls } from '../../utils/resolveStudentDocs'
import { findFreeNumber, countIssued } from '../../utils/uniqueNumbers'
import { isOfferable } from '../../utils/feeValidity'
import { fetchAllRows } from '../../utils/fetchAllRows'
import { programLabel } from '../../utils/programLabel'
import { docUrls, signDocUrl, openDocUrl } from '../../utils/studentDocs'
import { titleCaseInput } from '../../utils/titleCase'
import { ENTRY_TYPES } from '../../utils/entryTypes'
import {
  ClipboardList, User, Users, MapPin, BookOpen, FileText, Upload, Eye, EyeOff,
  ChevronDown, CheckCircle2, AlertCircle, Wallet, ArrowRight, ArrowLeft,
  KeyRound, RefreshCw, CreditCard, X
} from 'lucide-react'

// Center-style auto password, e.g. Sg@A1B2C3
const genStudentPassword = () => `Sg@${Math.random().toString(36).slice(-6).toUpperCase()}`

// Searchable dropdown for picking one of the center's available coupons.
function CouponSearchSelect({ coupons, value, onSelect }) {
  const [open, setOpen] = useState(false)
  const [dropUp, setDropUp] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    function handle(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [])

  function toggleOpen() {
    setOpen(v => {
      const next = !v
      if (next && ref.current) {
        // If there isn't enough room below the control (it sits near the
        // bottom of the page), flip the menu so it opens upward instead of
        // being clipped by the viewport.
        const rect = ref.current.getBoundingClientRect()
        const spaceBelow = window.innerHeight - rect.bottom
        setDropUp(spaceBelow < 280)
      }
      return next
    })
  }

  const opts = coupons.map(c => ({
    // Show the real coupon_code (same as admin Coupon Management), falling back to
    // the id prefix only for legacy coupons that have no coupon_code.
    code: (c.coupon_code || c.id.slice(0, 8).toUpperCase()).toUpperCase(),
    face: Number(c.face_value || 0),
  }))
  const filtered = query
    ? opts.filter(o => o.code.includes(query.toUpperCase()))
    : opts

  return (
    <div className="relative flex-1" ref={ref}>
      <button
        type="button"
        onClick={toggleOpen}
        className={`w-full flex items-center justify-between border rounded-xl px-3 py-2 text-sm bg-white transition-all ${
          open ? 'border-[#933d18] ring-2 ring-[#933d18]/10' : 'border-gray-200 hover:border-gray-300'
        }`}
      >
        <span className={value ? 'text-gray-900 font-mono font-medium' : 'text-gray-400'}>
          {value || 'Have a coupon code? (optional)'}
        </span>
        <ChevronDown size={14} className={`text-gray-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className={`absolute z-50 w-full bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden ${
          dropUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
        }`}>
          <div className="p-2 border-b border-gray-100">
            <input
              autoFocus
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Search coupon code..."
              className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#933d18] uppercase font-mono"
            />
          </div>
          <ul className="max-h-44 overflow-y-auto">
            {filtered.length === 0 ? (
              <li className="px-3 py-3 text-xs text-gray-400 text-center">No matching coupons</li>
            ) : filtered.map(o => (
              <li key={o.code}
                onClick={() => { onSelect(o.code); setOpen(false); setQuery('') }}
                className={`flex items-center justify-between px-3 py-2 text-sm cursor-pointer hover:bg-gray-50 ${
                  value === o.code ? 'bg-[#933d18]/5' : ''
                }`}>
                <span className="font-mono text-gray-700">{o.code}</span>
                <span className="text-xs font-semibold text-[#933d18]">₹{o.face.toLocaleString('en-IN')} off</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

// Generic searchable single-select. `onChange` is called event-style
// ({ target: { value } }) so it can drop in for a native <Select>.
function SearchSelect({ label, options, value, onChange, placeholder = 'Select', disabled, required }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const ref = useRef(null)

  useEffect(() => {
    function handle(e) { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [])

  const selected = options.find(o => o.id === value)
  const filtered = query
    ? options.filter(o => o.label.toLowerCase().includes(query.toLowerCase()))
    : options

  function pick(id) { onChange({ target: { value: id } }); setOpen(false); setQuery('') }

  return (
    <div className="flex flex-col gap-1">
      {label && <label className="text-xs font-semibold text-gray-600 ml-0.5">{label}</label>}
      <div className="relative" ref={ref}>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setOpen(v => !v)}
          className={`w-full flex items-center justify-between border rounded-xl py-2.5 px-3.5 text-sm bg-white transition-all
            disabled:bg-gray-50 disabled:text-gray-400 disabled:cursor-not-allowed
            ${open ? 'border-[#933d18] ring-2 ring-[#933d18]/20' : 'border-gray-200 hover:border-gray-300'}`}
        >
          <span className={`truncate ${selected ? 'text-gray-900' : 'text-gray-400'}`}>
            {selected ? selected.label : placeholder}
          </span>
          <ChevronDown size={14} className={`text-gray-400 shrink-0 ml-2 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>

        {open && !disabled && (
          <div className="absolute z-50 mt-1.5 w-full bg-white border border-gray-200 rounded-xl shadow-xl overflow-hidden">
            <div className="p-2 border-b border-gray-100">
              <input
                autoFocus
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search..."
                className="w-full px-3 py-1.5 text-xs border border-gray-200 rounded-lg focus:outline-none focus:border-[#933d18]"
              />
            </div>
            <ul className="max-h-56 overflow-y-auto">
              <li onClick={() => pick('')}
                className={`px-3.5 py-2 text-sm cursor-pointer hover:bg-gray-50 ${!value ? 'text-[#933d18] font-semibold bg-[#933d18]/5' : 'text-gray-500'}`}>
                {placeholder}
              </li>
              {filtered.length === 0 ? (
                <li className="px-3.5 py-3 text-xs text-gray-400 text-center">No results</li>
              ) : filtered.map(o => (
                <li key={o.id} onClick={() => pick(o.id)}
                  className={`px-3.5 py-2 text-sm cursor-pointer hover:bg-gray-50 ${value === o.id ? 'text-[#933d18] font-semibold bg-[#933d18]/5' : 'text-gray-700'}`}>
                  {o.label}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  )
}

function AddressBlock({ prefix, label, form, onChange, onChangeDigits, setForm, countries = [], states, districts, sameAsOptions, readOnly, isLocked = () => false, requireAll = false }) {
  const ro = (suffix) => readOnly || isLocked(`${prefix}_${suffix}`)
  // When requireAll is set (Student Permanent Address), every field is mandatory,
  // so the fields that are otherwise optional get a * too.
  const req = requireAll ? ' *' : ''
  const selectedCountry = countries.find(c => c.country_name === form[`${prefix}_country`])
  // Show states linked to the chosen country PLUS any state with no country
  // assigned (many states have a null country_id), so picking a country never
  // hides unassigned states from the dropdown.
  const countryStates = selectedCountry ? states.filter(s => s.country_id === selectedCountry.id || !s.country_id) : states
  const uniqueStates = countryStates.filter((s, i, arr) => arr.findIndex(x => x.state_name === s.state_name) === i)
  const selectedStateIds = countryStates.filter(s => s.state_name === form[`${prefix}_state`]).map(s => s.id)
  const filteredDistricts = selectedStateIds.length > 0
    ? districts.filter(d => selectedStateIds.includes(d.state_id))
    : districts

  return (
    <div className="bg-gray-50/60 rounded-xl p-4 space-y-4 border border-gray-100">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-black text-[#933d18] uppercase tracking-widest">{label}</p>
        {!readOnly && sameAsOptions && sameAsOptions.map(opt => (
          <label key={opt.label} className="flex items-center gap-1.5 cursor-pointer group select-none">
            <input type="checkbox" checked={opt.checked}
              onChange={e => { if (e.target.checked) opt.onCopy(); opt.onToggle(e.target.checked) }}
              className="w-3.5 h-3.5 accent-[#933d18] cursor-pointer rounded" />
            <span className="text-[11px] font-semibold text-[#933d18] group-hover:underline">{opt.label}</span>
          </label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Input label={`Village / Town / Locality${req}`} value={form[`${prefix}_village_town`]} onChange={onChange(`${prefix}_village_town`)} readOnly={ro('village_town')} />
        <Input label={`Landmark${req}`} value={form[`${prefix}_landmark`]} onChange={onChange(`${prefix}_landmark`)} readOnly={ro('landmark')} />
      </div>
      <div className="grid grid-cols-3 gap-4">
        <Input label={`Post Office${req}`} value={form[`${prefix}_post_office`]} onChange={onChange(`${prefix}_post_office`)} readOnly={ro('post_office')} />
        <Input label="City *" value={form[`${prefix}_city`]} onChange={onChange(`${prefix}_city`)} readOnly={ro('city')} />
        <Input label="PIN Code *" type="tel" inputMode="numeric" maxLength={6} placeholder="6-digit PIN" value={form[`${prefix}_pin_code`]} onChange={onChangeDigits(`${prefix}_pin_code`, 6)} readOnly={ro('pin_code')} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        {countries.length > 0 ? (
          <Select label="Country *" value={form[`${prefix}_country`] || ''}
            onChange={e => setForm(f => ({ ...f, [`${prefix}_country`]: e.target.value, [`${prefix}_state`]: '', [`${prefix}_district`]: '' }))}
            disabled={ro('country')}>
            <option value="">Select Country</option>
            {countries.map(c => <option key={c.id} value={c.country_name}>{c.country_name}</option>)}
          </Select>
        ) : (
          <Input label="Country *" value={form[`${prefix}_country`]} onChange={onChange(`${prefix}_country`)} readOnly={ro('country')} />
        )}
        {uniqueStates.length > 0 ? (
          <Select label="State *" value={form[`${prefix}_state`] || ''}
            onChange={e => setForm(f => ({ ...f, [`${prefix}_state`]: e.target.value, [`${prefix}_district`]: '' }))}
            disabled={ro('state')}>
            <option value="">Select State</option>
            {uniqueStates.map(s => <option key={s.id} value={s.state_name}>{s.state_name}</option>)}
          </Select>
        ) : (
          <Input label="State *" value={form[`${prefix}_state`]} onChange={onChange(`${prefix}_state`)} readOnly={ro('state')} />
        )}
      </div>
      <div className="grid grid-cols-2 gap-4">
        {filteredDistricts.length > 0 ? (
          <Select label={`District${req}`} value={form[`${prefix}_district`] || ''} onChange={onChange(`${prefix}_district`)} disabled={ro('district')}>
            <option value="">Select District</option>
            {filteredDistricts.map(d => <option key={d.id} value={d.district_name}>{d.district_name}</option>)}
          </Select>
        ) : (
          <Input label={`District${req}`} value={form[`${prefix}_district`]} onChange={onChange(`${prefix}_district`)} readOnly={ro('district')} />
        )}
      </div>
    </div>
  )
}

function EduRow({ prefix, label, boardType, boards, form, onChange, onUpload, onRemove, uploading, isOpen, onToggle, readOnly, isLocked = () => false }) {
  const ro = (suffix) => readOnly || isLocked(`${prefix}_${suffix}`)
  // UG / PG / Diploma / MPhil / Others: Board / University is free text (no dropdown).
  const freeBoard = ['UG', 'PG', 'Diploma', 'MPhil', 'Others'].includes(boardType)
  const levelBoards = freeBoard ? [] : boards.filter(b => b.type === 'All' || b.type === boardType)
  const obtained = parseFloat(form[`${prefix}_obtained_marks`]) || 0
  const total = parseFloat(form[`${prefix}_total_marks`]) || 0
  const percentage = obtained > 0 && total > 0 ? ((obtained / total) * 100).toFixed(2) : ''
  const marksError = obtained > 0 && total > 0 && obtained > total ? `Cannot exceed Total Marks (${total})` : ''
  const marksheetKey = `${prefix}_marksheet_url`
  const isFilled = !!(form[`${prefix}_institute_name`] || form[`${prefix}_board_university`] || form[`${prefix}_passing_year`])

  return (
    <div className={`border rounded-xl overflow-hidden transition-all ${isOpen ? 'border-[#933d18]/30 shadow-sm' : 'border-gray-200'}`}>
      <button
        type="button"
        onClick={onToggle}
        className={`w-full flex items-center justify-between px-5 py-3.5 transition-colors ${isOpen ? 'bg-[#933d18]/5' : 'bg-gray-50 hover:bg-gray-100'}`}
      >
        <div className="flex items-center gap-3">
          {isFilled
            ? <CheckCircle2 size={15} className="text-green-500 shrink-0" />
            : <div className="w-[15px] h-[15px] rounded-full border-2 border-gray-300 shrink-0" />
          }
          <span className={`text-sm font-bold ${isOpen ? 'text-[#933d18]' : 'text-gray-700'}`}>{label}</span>
          {isFilled && !isOpen && (
            <span className="text-[10px] px-2 py-0.5 bg-green-100 text-green-700 rounded-full font-bold tracking-wide">FILLED</span>
          )}
        </div>
        <ChevronDown size={15} className={`shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180 text-[#933d18]' : 'text-gray-400'}`} />
      </button>

      {isOpen && (
        <div className="p-5 space-y-4 border-t border-[#933d18]/10">
          <div className="grid grid-cols-3 gap-4">
            <Input label="Institute Name" value={form[`${prefix}_institute_name`]} onChange={onChange(`${prefix}_institute_name`)} readOnly={ro('institute_name')} />
            {levelBoards.length > 0 ? (
              <Select label="Board / University" value={form[`${prefix}_board_university`]} onChange={onChange(`${prefix}_board_university`)} disabled={ro('board_university')}>
                <option value="">Select Board</option>
                {levelBoards.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}
              </Select>
            ) : (
              <Input label="Board / University" placeholder="Type board / university name" value={form[`${prefix}_board_university`]} onChange={onChange(`${prefix}_board_university`)} readOnly={ro('board_university')} />
            )}
            <Input label="Passing Year" type="text" inputMode="numeric" maxLength={4} placeholder="2023" value={form[`${prefix}_passing_year`]} onChange={e => onChange(`${prefix}_passing_year`)({ target: { value: e.target.value.replace(/\D/g, '').slice(0, 4) } })} readOnly={ro('passing_year')} />
          </div>
          <div className="grid grid-cols-4 gap-4">
            <Input label="Obtained Marks" type="number" min="0"
              max={total > 0 ? total : undefined}
              value={form[`${prefix}_obtained_marks`]}
              onChange={onChange(`${prefix}_obtained_marks`)}
              error={marksError}
              readOnly={ro('obtained_marks')} />
            <Input label="Total Marks" type="number" min="0"
              value={form[`${prefix}_total_marks`]}
              onChange={onChange(`${prefix}_total_marks`)}
              readOnly={ro('total_marks')} />
            <Input
              label="Percentage (%)"
              value={percentage ? `${percentage}%` : ''}
              readOnly
              placeholder="Auto-calculated"
              className="bg-[#933d18]/5 text-[#933d18] font-bold cursor-not-allowed"
            />
            <FileField
              label="Marksheet (multiple allowed)"
              fieldKey={marksheetKey}
              accept="image/*,application/pdf"
              isImage={false}
              multiple
              value={form[marksheetKey]}
              onUpload={onUpload}
              onRemove={onRemove}
              isUploading={!!uploading[marksheetKey]}
              readOnly={ro('marksheet_url')}
            />
          </div>
        </div>
      )}
    </div>
  )
}

function FileField({ label, fieldKey, accept, isImage, value, onUpload, onRemove, isUploading, readOnly, multiple }) {
  const urls = docUrls(value)
  const [thumb, setThumb] = useState('')

  // Resolve a signed URL for the image thumbnail preview.
  useEffect(() => {
    let cancelled = false
    if (isImage && urls[0]) signDocUrl(urls[0]).then(su => { if (!cancelled) setThumb(su) })
    else setThumb('')
    return () => { cancelled = true }
  }, [value])

  const openDoc = openDocUrl

  return (
    <div className="flex flex-col gap-1.5">
      <label className="text-xs font-semibold text-gray-600 ml-0.5">{label}</label>
      <div className="flex items-center gap-2 flex-wrap">
        {!readOnly && (
          <label className={`cursor-pointer flex items-center gap-2 px-3 py-2 border rounded-xl text-xs font-semibold transition-all
            ${isUploading ? 'border-gray-200 text-gray-400 cursor-not-allowed bg-gray-50' : 'border-[#933d18]/30 text-[#933d18] hover:bg-[#933d18]/5 bg-white'}`}>
            <Upload size={12} />
            {isUploading ? 'Uploading...' : (urls.length ? (multiple ? 'Add More' : 'Change') : (multiple ? 'Upload Files' : 'Upload'))}
            <input type="file" accept={accept} multiple={multiple} className="hidden" disabled={isUploading}
              onChange={e => {
                if (!e.target.files.length) return
                if (multiple) onUpload(fieldKey, Array.from(e.target.files), true)
                else onUpload(fieldKey, e.target.files[0])
                e.target.value = ''
              }} />
          </label>
        )}
        {urls[0] && isImage && thumb && (
          <img src={thumb} alt={label} className="h-10 w-10 object-cover rounded-lg border border-gray-200 shadow-sm" />
        )}
        {urls.map((u, i) => (
          <span key={i} className="flex items-center gap-1 pl-2 pr-1 py-1 bg-[#933d18]/5 border border-[#933d18]/15 rounded-lg">
            <button type="button" onClick={() => openDoc(u)}
              className="flex items-center gap-1 text-xs font-semibold text-[#933d18] hover:underline">
              <Eye size={12} /> View{urls.length > 1 ? ` ${i + 1}` : ''}
            </button>
            {!readOnly && onRemove && (
              <button type="button" onClick={() => onRemove(fieldKey, i)} title="Remove"
                className="flex items-center justify-center w-4 h-4 rounded-full text-gray-400 hover:text-red-600 hover:bg-red-50">
                <X size={12} />
              </button>
            )}
          </span>
        ))}
        {!urls.length && <span className="text-xs text-gray-400 italic">{readOnly ? '—' : 'No file'}</span>}
      </div>
    </div>
  )
}

const emptyForm = {
  // The fee sharing in force when this admission was taken. Stamped at submit
  // and never recomputed, so re-pricing a centre cannot re-price students it
  // has already admitted.
  fee_sharing_pct: '', original_fee: '', center_share: '', university_payable: '',
  date_of_submission: '',
  date_of_admission: '', entry_type: 'External',
  session_id: '', mode_id: '', university_id: '',
  center_id: '', center_name: '',
  department_id: '', programme_id: '', course_code: '',
  semester_year: '', academic_year: '', specialization: '', stream: '', department_of: '',
  enrollment_no: '', admission_number: '', registration_no: '',
  login_password: '',
  bank_account_holder: '', bank_account_number: '', ifsc_code: '', bank_branch: '',
  status: 'Pending', remarks: '',
  student_name: '', date_of_birth: '', profession: '', gender: '', email: '',
  mobile_no: '', whatsapp_no: '', nationality: 'Indian',
  caste: '', religion: '', blood_group: '', height: '', mother_tongue: '',
  physically_handicapped: 'No', aadhar_link_mobile: '', aadhar_no: '',
  identification_marks: '', scholarship_applied: 'None', pan_no: '',
  fathers_name: '', fathers_occupation: '',
  mothers_name: '', mothers_occupation: '',
  guardian_name: '', guardian_occupation: '', guardian_relation: '',
  guardian_email: '', guardian_mobile: '',
  student_perm_village_town: '', student_perm_landmark: '',
  student_perm_post_office: '', student_perm_city: '',
  student_perm_state: '', student_perm_district: '', student_perm_pin_code: '',
  student_pres_village_town: '', student_pres_landmark: '',
  student_pres_post_office: '', student_pres_city: '',
  student_pres_state: '', student_pres_district: '', student_pres_pin_code: '',
  guardian_pres_village_town: '', guardian_pres_landmark: '',
  guardian_pres_post_office: '', guardian_pres_city: '',
  guardian_pres_state: '', guardian_pres_district: '', guardian_pres_pin_code: '',
  guardian_perm_village_town: '', guardian_perm_landmark: '',
  guardian_perm_post_office: '', guardian_perm_city: '',
  guardian_perm_state: '', guardian_perm_district: '', guardian_perm_pin_code: '',
  tenth_institute_name: '', tenth_board_university: '', tenth_passing_year: '', tenth_obtained_marks: '', tenth_total_marks: '',
  twelfth_institute_name: '', twelfth_board_university: '', twelfth_passing_year: '', twelfth_obtained_marks: '', twelfth_total_marks: '',
  ug_institute_name: '', ug_board_university: '', ug_passing_year: '', ug_obtained_marks: '', ug_total_marks: '',
  pg_institute_name: '', pg_board_university: '', pg_passing_year: '', pg_obtained_marks: '', pg_total_marks: '',
  diploma_institute_name: '', diploma_board_university: '', diploma_passing_year: '', diploma_obtained_marks: '', diploma_total_marks: '',
  mphil_institute_name: '', mphil_board_university: '', mphil_passing_year: '', mphil_obtained_marks: '', mphil_total_marks: '',
  others_institute_name: '', others_board_university: '', others_passing_year: '', others_obtained_marks: '', others_total_marks: '',
  photo_url: '', aadhar_url: '', aadhar_back_url: '', signature_url: '', declaration_url: '',
  tenth_marksheet_url: '', twelfth_marksheet_url: '', ug_marksheet_url: '', pg_marksheet_url: '', diploma_marksheet_url: '', mphil_marksheet_url: '', others_marksheet_url: '',
  tc_url: '', migration_url: '', noc_url: '',
}

const PROFESSION_OPTIONS = ['Student', 'Private Service', 'Govt. Service', 'Self Employed', 'Others']
const CASTE_OPTIONS = ['General', 'OBC', 'SC', 'ST', 'Minorities', 'Others']
const SCHOLARSHIP_OPTIONS = ['None', 'Scholarship-1', 'Scholarship-2', 'Scholarship-3', 'Scholarship-4']
const STATUS_OPTIONS = ['Pending', 'Reviewing', 'Document Verified', 'Account Section', 'Rejected', 'Admitted']

const STEPS = [
  { id: 'sec-basic', label: 'Basic Entry', icon: ClipboardList },
  { id: 'sec-program', label: 'Program Info', icon: BookOpen },
  { id: 'sec-personal', label: 'Personal Info', icon: User },
  { id: 'sec-family', label: 'Family Info', icon: Users },
  { id: 'sec-contact', label: 'Contact', icon: MapPin },
  { id: 'sec-bank', label: 'Bank Details', icon: CreditCard },
  { id: 'sec-education', label: 'Education', icon: FileText },
  { id: 'sec-documents', label: 'Documents', icon: Upload },
]

function fmtDate(d) {
  if (!d) return ''
  return formatDate(d + 'T00:00:00')
}

// Maps each Document-Dept verify label (as written into the hold remark, "Label: detail"
// per line) back to the StudentForm field name(s) it refers to. Used as a fallback for
// students that were held before the structured correction_fields column existed, so
// per-field locking still works from the remark text alone.
const STUDENT_LABEL_TO_FORM_FIELDS = {
  // Program information
  'Program': ['department_id', 'programme_id'], 'Academic Session': ['session_id'],
  'Study Mode': ['mode_id'], 'Department': ['department_id', 'programme_id'],
  'Course Code': ['course_code'], 'Semester / Year': ['semester_year'],
  'Academic Year': ['academic_year'], 'Entry Type': ['entry_type'],
  // Personal details
  'Student Name': ['student_name'], 'Date of Birth': ['date_of_birth'], 'Gender': ['gender'],
  'Profession': ['profession'], 'Email': ['email'], 'Mobile No.': ['mobile_no'],
  'WhatsApp No.': ['whatsapp_no'], 'Nationality': ['nationality'], 'Caste': ['caste'],
  'Religion': ['religion'], 'Blood Group': ['blood_group'], 'Mother Tongue': ['mother_tongue'],
  'Physically Handicapped': ['physically_handicapped'], 'Aadhar Linked Mobile': ['aadhar_link_mobile'],
  'Aadhar Number': ['aadhar_no'], 'Identification Marks': ['identification_marks'],
  'Scholarship Applied': ['scholarship_applied'], 'PAN Number': ['pan_no'],
  // Family details
  "Father's Name": ['fathers_name'], "Father's Occupation": ['fathers_occupation'],
  "Mother's Name": ['mothers_name'], "Mother's Occupation": ['mothers_occupation'],
  'Guardian Name': ['guardian_name'], 'Guardian Occupation': ['guardian_occupation'],
  'Guardian Relation': ['guardian_relation'], 'Guardian Email': ['guardian_email'],
  'Guardian Mobile': ['guardian_mobile'],
  // Address labels are shared between Permanent & Present sections, so unlock both
  // (the structured correction_fields column resolves this precisely for new holds).
  'Village / Town': ['student_perm_village_town', 'student_pres_village_town'],
  'Landmark': ['student_perm_landmark', 'student_pres_landmark'],
  'Post Office': ['student_perm_post_office', 'student_pres_post_office'],
  'City': ['student_perm_city', 'student_pres_city'],
  'District': ['student_perm_district', 'student_pres_district'],
  'State': ['student_perm_state', 'student_pres_state'],
  'Pin Code': ['student_perm_pin_code', 'student_pres_pin_code'],
  // Documents
  'Student Photo': ['photo_url'], 'Signature': ['signature_url'], 'Aadhar Card': ['aadhar_url'],
  'Aadhar Front': ['aadhar_url'], 'Aadhar Back': ['aadhar_back_url'],
  'Declaration Form': ['declaration_url'], '10th Marksheet': ['tenth_marksheet_url'],
  '12th Marksheet': ['twelfth_marksheet_url'], 'UG Marksheet': ['ug_marksheet_url'],
  'PG Marksheet': ['pg_marksheet_url'], 'Diploma Marksheet': ['diploma_marksheet_url'],
  'MPhil Marksheet': ['mphil_marksheet_url'], 'Others Marksheet': ['others_marksheet_url'],
  'Transfer Certificate': ['tc_url'], 'Migration Certificate': ['migration_url'],
}

// Education rows are labelled "10th — <Institute>" etc, so map by the leading level token.
const STUDENT_EDU_LEVEL_FIELDS = {
  '10th': ['tenth_institute_name', 'tenth_board_university', 'tenth_passing_year', 'tenth_obtained_marks', 'tenth_total_marks', 'tenth_marksheet_url'],
  '12th': ['twelfth_institute_name', 'twelfth_board_university', 'twelfth_passing_year', 'twelfth_obtained_marks', 'twelfth_total_marks', 'twelfth_marksheet_url'],
  'UG': ['ug_institute_name', 'ug_board_university', 'ug_passing_year', 'ug_obtained_marks', 'ug_total_marks', 'ug_marksheet_url'],
  'PG': ['pg_institute_name', 'pg_board_university', 'pg_passing_year', 'pg_obtained_marks', 'pg_total_marks', 'pg_marksheet_url'],
  'Diploma': ['diploma_institute_name', 'diploma_board_university', 'diploma_passing_year', 'diploma_obtained_marks', 'diploma_total_marks', 'diploma_marksheet_url'],
  'MPhil': ['mphil_institute_name', 'mphil_board_university', 'mphil_passing_year', 'mphil_obtained_marks', 'mphil_total_marks', 'mphil_marksheet_url'],
  'Others': ['others_institute_name', 'others_board_university', 'others_passing_year', 'others_obtained_marks', 'others_total_marks', 'others_marksheet_url'],
}

// Parse a hold remark ("Label: detail" per line) into the set of StudentForm fields it flags.
function fieldsFromStudentRemark(remark) {
  if (!remark) return []
  const out = new Set()
  String(remark).split('\n').forEach(line => {
    const idx = line.indexOf(':')
    if (idx === -1) return
    const label = line.slice(0, idx).trim()
    if (STUDENT_LABEL_TO_FORM_FIELDS[label]) {
      STUDENT_LABEL_TO_FORM_FIELDS[label].forEach(f => out.add(f))
      return
    }
    // Education rows: "10th — <Institute>", "UG — <Institute>", etc.
    const level = Object.keys(STUDENT_EDU_LEVEL_FIELDS).find(lv => label === lv || label.startsWith(lv + ' '))
    if (level) STUDENT_EDU_LEVEL_FIELDS[level].forEach(f => out.add(f))
  })
  return [...out]
}

// A timestamp's day on the LOCAL calendar, as YYYY-MM-DD. Slicing the ISO string
// would give the UTC day and shift anything entered after midnight IST back one.
function toLocalDay(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

// viewOnly — /admin/students/view/:id: the whole record and its documents,
// never editable (a staff role with Students → View but not Edit).
export default function StudentForm({ viewOnly = false }) {
  const { id } = useParams()
  const navigate = useNavigate()
  const { profile, user } = useAuth()
  const role = profile?.role || user?.user_metadata?.role || 'admin'
  const isAdmin = role === 'admin'
  const byUniversity = isAdmin || role === 'staff'
  const isEdit = Boolean(id)
  const [form, setForm] = useState(emptyForm)
  // Edit: the centre the student was saved under, and which of its old
  // centre's coupons to take off when the admin moves it elsewhere.
  const [savedCenterId, setSavedCenterId] = useState(null)
  const [savedCourse, setSavedCourse] = useState(null)   // Edit: course, session and number as saved
  const [dropCoupons, setDropCoupons] = useState({ admission: true, course: true })
  // A center/super-center may edit their own student only while it is still
  // actionable on their side: freshly Pending, or sent back for correction
  // (Hold but not yet document-verified). Once it's forwarded to Account
  // (doc-verified), approved or rejected, the form is view-only for them.
  // Its own student, saved but not yet forwarded: a centre may change all of it.
  const centerDraftEdit = isEdit && role === 'center' && form.status === 'Pending' && !form.forwarded_at
  const ownerCanEdit = (role === 'center' ? centerDraftEdit : form.status === 'Pending') || (form.status === 'Hold' && !form.doc_verified_at)
  const isReadOnly = isEdit && (viewOnly || (!isAdmin && !ownerCanEdit))
  // Edit by the admin that moves the student to another centre while it still
  // carries the old centre's coupon(s). Not offered after approval — the fee
  // collected then was priced with the coupon.
  const movingWithCoupons = isEdit && isAdmin && !!savedCenterId && !!form.center_id
    && form.center_id !== savedCenterId && form.status !== 'Approved'
    && !!(form.coupon_code || form.course_coupon_code)
  // When a center resubmits a student sent back for correction (Hold + not yet
  // doc-verified), only the fields the Document Dept flagged may be edited — every
  // other field stays locked. The flagged list is stored on students.correction_fields.
  const correctionMode = isEdit && !isAdmin && form.status === 'Hold' && !form.doc_verified_at
  const correctionArr = correctionMode && Array.isArray(form.correction_fields) ? form.correction_fields : []
  // Fallback for students held before the structured correction_fields column existed:
  // recover the flagged fields from the remark text so locking still applies.
  const correctionFromRemark = correctionMode && correctionArr.length === 0 ? fieldsFromStudentRemark(form.remarks) : []
  const effectiveCorrection = correctionArr.length ? correctionArr : correctionFromRemark
  const correctionSet = effectiveCorrection.length ? new Set(effectiveCorrection) : null
  // A field is locked if we're in correction mode with a specific flagged list and
  // this field isn't on it. With no specific list, the whole form stays editable.
  const isLocked = (name) => !!correctionSet && !correctionSet.has(name)
  // Changing the Session resets Date of Submission/Admission (handleSessionChange),
  // so when Session is unlocked for correction these dates must unlock with it —
  // otherwise the cleared admission date can never be re-entered to pass validation.
  const isDateLocked = (name) => isLocked(name) && isLocked('session_id')
  const backPath = role === 'center' ? '/center/students' : role === 'super_center' ? '/super-center/students' : '/admin/students'

  const [universities, setUniversities] = useState([])
  const [programs, setPrograms] = useState([])
  const [programmeTypes, setProgrammeTypes] = useState([])
  const [phdDepts, setPhdDepts] = useState([])   // Master Setup → Departments → Ph.D.
  const [departments, setDepartments] = useState([])
  const [centers, setCenters] = useState([])
  // What the logged-in CENTRE may admit under — { entry_types, adm_sessions },
  // set by the admin on the Centers list. null = never restricted, which is
  // every centre until someone says otherwise.
  const [myLimits, setMyLimits] = useState(null)
  // Empty = no restriction. An admin picks the centre from a dropdown, so the
  // restriction is read off whichever centre is selected; a centre user is
  // always its own. Declared here, below the state it reads — above it, the
  // consts are still in their dead zone and the page throws on first render.
  const limits = isAdmin ? centers.find(c => c.id === form?.center_id) : myLimits
  const allowedEntryTypes = ENTRY_TYPES.filter(t => (limits?.entry_types || []).includes(t))
  const [sessions, setSessions] = useState([])
  const allowedSessions = sessions.filter(s => (limits?.adm_sessions || []).includes(s.id)).map(s => s.id)
  // A new entry starts on External. For a centre that may not admit External it
  // moves to the first type it may — otherwise the form opened on External and
  // was saved that way unless someone changed it by hand.
  const firstEntryType = isEdit || !allowedEntryTypes.length || allowedEntryTypes.includes(form.entry_type) ? null : allowedEntryTypes[0]
  useEffect(() => {
    if (firstEntryType) setForm(f => ({ ...f, entry_type: firstEntryType }))
  }, [firstEntryType])
  const [studyModes, setStudyModes] = useState([])
  const [boards, setBoards] = useState([])
  const [countries, setCountries] = useState([])
  const [states, setStates] = useState([])
  const [districts, setDistricts] = useState([])
  const [loading, setLoading] = useState(false)
  const [uploading, setUploading] = useState({})
  const [openEdu, setOpenEdu] = useState({ tenth: true, twelfth: false, ug: false, pg: false, diploma: false, mphil: false, others: false })

  const [step, setStep] = useState(0)
  const activeStepRef = useRef(null)
  const [showPassword, setShowPassword] = useState(false)
  const [stepError, setStepError] = useState('')
  const [checkingEntry, setCheckingEntry] = useState(false)
  // "Entered On" — the record's created_at — is editable by an admin on an
  // existing student. null = untouched, so the stored value is shown and kept.
  const [enteredOn, setEnteredOn] = useState(null)
  const [walletInfo, setWalletInfo] = useState({ checking: false, balance: 0, courseFee: 0, ok: null, checked: false, dueSem: 1, calendarActive: false })
  // A Staging (draft) center collects no fee at entry — the fee is charged from
  // the destination center only when the student is transferred/forwarded.
  const [isStagingCenter, setIsStagingCenter] = useState(false)
  const [coupon, setCoupon] = useState({ code: '', applying: false, applied: null, error: '', discount: 0 })
  const [availableCoupons, setAvailableCoupons] = useState([])
  // Course Coupon — comes off the COURSE FEE itself, before the admission
  // coupon above comes off the 50% required at entry. Tied to the chosen
  // programme, so it only offers (and only validates against) coupons minted
  // for that course at this center.
  const [courseCoupon, setCourseCoupon] = useState({ code: '', applying: false, applied: null, error: '', discount: 0 })
  const [availableCourseCoupons, setAvailableCourseCoupons] = useState([])
  // Program IDs that have a fee structure (admin) OR are allotted+approved to
  // this center (center/super-center). The Program Info dropdown only offers
  // these, so a student can't be admitted into a course with no fee set up.
  // null = not yet loaded (don't filter).
  const [feeProgramIds, setFeeProgramIds] = useState(null)

  const toggleEdu = (key) => setOpenEdu(prev => ({ ...prev, [key]: !prev[key] }))

  // Keep the horizontal stepper's active tab in view WITHOUT scrolling the page
  // (no vertical jump). Only adjust the stepper strip's own horizontal scroll;
  // never touch the page / main scroll position and never animate.
  useEffect(() => {
    const el = activeStepRef.current
    if (!el) return
    // Walk up to the horizontally-scrollable strip (the overflow-x-auto wrapper).
    let strip = el.parentElement
    while (strip && strip.scrollWidth <= strip.clientWidth) strip = strip.parentElement
    if (!strip) return
    const offsetWithin = (el.getBoundingClientRect().left - strip.getBoundingClientRect().left) + strip.scrollLeft
    strip.scrollLeft = offsetWithin - (strip.clientWidth - el.offsetWidth) / 2
  }, [step])

  useEffect(() => {
    Promise.all([
      supabase.from('universities').select('id, university_name').order('university_name'),
      supabase.from('programs').select('id, program_name, course_code, department_id, programme_type_id, semester_year, duration, complete_duration, eligibility').order('program_name'),
      supabase.from('departments').select('id, name').order('name'),
      supabase.from('centers').select('id, center_name, center_code').order('center_name'),
      // Oldest session first, by date: by name, January 2027 came before July 2025.
      supabase.from('academic_sessions').select('*').order('start_date', { ascending: true, nullsFirst: false }).order('session_name'),
      supabase.from('study_modes').select('id, mode_name').order('mode_name'),
      supabase.from('boards').select('id, name, type').order('name'),
      supabase.from('countries').select('id, country_name').order('country_name'),
      supabase.from('states').select('id, state_name, country_id').order('state_name'),
      supabase.from('districts').select('id, district_name, state_id').order('district_name'),
    ]).then(([unis, progs, depts, cents, sess, modes, bds, ctrs, sts, dists]) => {
      setUniversities(unis.data || [])
      setPrograms(progs.data || [])
      setDepartments(depts.data || [])
      // entry_types / adm_sessions arrive with add_center_entry_types.sql and
      // add_center_adm_sessions.sql. Asked for
      // separately so a database without it still loads the centre list —
      // naming a missing column fails the WHOLE select, which would leave
      // the centre dropdown empty and no student could be entered at all.
      supabase.from('centers').select('id, entry_types, adm_sessions')
        .then(({ data }) => {
          if (!data) return
          const byId = Object.fromEntries(data.map(c => [c.id, c]))
          setCenters(prev => prev.map(c => ({ ...c, entry_types: byId[c.id]?.entry_types, adm_sessions: byId[c.id]?.adm_sessions })))
        })
      // Programme types drive the minimum required prior education when a program
      // has no explicit required_education_level set. Loaded resiliently.
      supabase.from('programme_types').select('id, programme_type_name')
        .then(({ data }) => setProgrammeTypes(data || []))
      // Empty (or the table not there yet) = the Ph.D. boxes are typed in.
      supabase.from('phd_departments').select('name, subjects').eq('status', 'Active').order('name')
        .then(({ data }) => setPhdDepts(data || []))
      // Merge in required_education_level separately so a missing column (migration
      // not yet run) never breaks the program list. Silently skipped on error.
      supabase.from('programs').select('id, required_education_level').then(({ data, error }) => {
        if (error || !data) return
        const lvl = Object.fromEntries(data.map(p => [p.id, p.required_education_level]))
        setPrograms(prev => prev.map(p => ({ ...p, required_education_level: lvl[p.id] })))
      })
      setCenters(cents.data || [])
      setSessions(sess.data || [])
      setStudyModes(modes.data || [])
      setBoards(bds.data || [])
      setCountries(ctrs.data || [])
      setStates(sts.data || [])
      setDistricts(dists.data || [])

      if (!isEdit && unis.data?.length === 1) {
        setForm(f => ({ ...f, university_id: unis.data[0].id }))
      }
      // New student: auto-generate a login password (center-style). Editable below.
      if (!isEdit) {
        setForm(f => (f.login_password ? f : { ...f, login_password: genStudentPassword() }))
      }
      if (!isAdmin && user?.email && !isEdit) {
        supabase.from('centers').select('id, center_name, is_staging').eq('email', user.email).single()
          .then(({ data: cd }) => {
            if (cd) {
              setForm(f => ({ ...f, center_id: cd.id, center_name: cd.center_name }))
              setIsStagingCenter(!!cd.is_staging)
              // Same reason as above: kept out of the main select so a
              // missing column cannot stop a centre filling its own id in.
              supabase.from('centers').select('entry_types, adm_sessions').eq('id', cd.id).maybeSingle()
                .then(({ data: l }) => setMyLimits(l))
              // Super Centers → Student Entry switched off: no new students.
              if (role === 'super_center') {
                supabase.from('centers').select('student_entry').eq('id', cd.id).maybeSingle()
                  .then(({ data: e }) => {
                    if (e?.student_entry !== false) return
                    alert('Student Entry is not active for your super center. Please contact the university.')
                    navigate(backPath)
                  })
              }
            }
          })
      }
    })
    if (isEdit && role === 'center' && user?.email) {
      supabase.from('centers').select('entry_types, adm_sessions').eq('email', user.email).maybeSingle()
        .then(({ data: l }) => setMyLimits(l))
    }
    if (isEdit) {
      supabase.from('students').select('*').eq('id', id).single()
        .then(async ({ data }) => {
          if (!data) return
          // Docs live in a private bucket; the stored URLs 404 unless converted
          // to short-lived signed URLs — otherwise the View links / previews break.
          const resolved = await resolveStudentDocUrls(data)
          setForm(prev => ({ ...prev, ...resolved }))
          setSavedCenterId(data.center_id || null)
          setSavedCourse({ programme_id: data.programme_id, session_id: data.session_id, semester_year: data.semester_year, admission_number: data.admission_number, aadhar_no: data.aadhar_no, mobile_no: data.mobile_no })
        })
    }
  }, [id])

  // Country is NOT a column on `students` (only state/district are stored), so
  // on edit the Country dropdown comes back empty ("Select Country") even
  // though it was picked at entry. Derive it from each address's saved state
  // (states carry a country_id) so the field shows what was chosen and keeps
  // the state list filtered correctly. Only fills an empty country — never
  // overrides a value the user picks in the dropdown.
  useEffect(() => {
    if (!isEdit || !states.length || !countries.length) return
    const countryById = Object.fromEntries(countries.map(c => [c.id, c.country_name]))
    const prefixes = ['student_perm', 'student_pres', 'guardian_pres', 'guardian_perm']
    setForm(f => {
      let changed = false
      const next = { ...f }
      for (const p of prefixes) {
        if (next[`${p}_country`]) continue
        const st = states.find(s => s.state_name === f[`${p}_state`])
        const cName = st?.country_id ? countryById[st.country_id] : ''
        if (cName) { next[`${p}_country`] = cName; changed = true }
      }
      return changed ? next : f
    })
  }, [isEdit, states, countries, form.student_perm_state, form.student_pres_state, form.guardian_pres_state, form.guardian_perm_state])

  // Auto wallet check when on step 1 and program/semester/center changes.
  // Skipped for a Staging center — no fee is collected there (charged on transfer).
  useEffect(() => {
    if (step === 1 && form.programme_id && form.center_id && !isAdmin && !isEdit && !isStagingCenter) {
      runWalletCheck()
    }
  }, [step, form.programme_id, form.session_id, form.date_of_submission, form.semester_year, form.center_id, isStagingCenter])

  // Load this center's unused coupons so they can be picked from a dropdown
  useEffect(() => {
    if (!form.center_id || isEdit) { setAvailableCoupons([]); return }
    supabase.from('coupons')
      .select('id, coupon_code, coupon_type, face_value, is_used, used_at, is_disabled, center_id')
      .eq('center_id', form.center_id)
      .then(({ data }) => {
        // Only unused DISCOUNT coupons — must be strictly coupon_type 'discount'
        // so it matches exactly what admin's Coupon Management shows. Legacy
        // coupons with a null coupon_type are NOT offered (they don't appear in
        // admin either), avoiding phantom codes the center can't reconcile.
        //
        // A switched-off coupon is left out too. reserve_coupon() refuses it
        // anyway, but offering it here would mean picking a code and only
        // finding out at submit time.
        const avail = (data || []).filter(c => !c.is_used && !c.used_at && !c.is_disabled && c.coupon_type === 'discount')
        setAvailableCoupons(avail)
      })
  }, [form.center_id])

  // Same, for Course Coupons — also narrowed to the chosen programme, since a
  // course coupon is only valid for the course it was minted for.
  useEffect(() => {
    if (!form.center_id || !form.programme_id || isEdit) { setAvailableCourseCoupons([]); return }
    supabase.from('coupons')
      .select('id, coupon_code, coupon_type, face_value, is_used, used_at, is_disabled, center_id, program_id')
      .eq('center_id', form.center_id)
      .eq('program_id', form.programme_id)
      .then(({ data }) => {
        const avail = (data || []).filter(c => !c.is_used && !c.used_at && !c.is_disabled && c.coupon_type === 'course')
        setAvailableCourseCoupons(avail)
      })
  }, [form.center_id, form.programme_id])

  // Resolve which programs can be admitted into.
  //  • center  → courses APPROVED-allotted to this center in Fee Management →
  //    Center Courses, for the SELECTED session. Allotment is per program+session
  //    and admin-approval-gated, so a course approved only for June 2025 must not
  //    appear when admitting into June 2026 (where it may still be pending) or
  //    Jan 2027. Needs the resolved center_id.
  //  • admin / super-center → any program that has a fee structure in Fee
  //    Management (the full "courses added in the fee section").
  useEffect(() => {
    let cancelled = false
    async function loadFeePrograms() {
      if (role === 'center') {
        // center_id is resolved async (from the logged-in center's email); until
        // it's known, don't filter (null) rather than showing an empty list.
        if (!form.center_id) { if (!cancelled) setFeeProgramIds(null); return }
        // Embed program_id + session_id through the fee_structures FK in ONE
        // query. (A second .in('id', [...]) blew past the URL length limit once a
        // center had hundreds of allotted courses, so nothing came back.)
        // Paged: a center with every course in every session is past the 1000
        // rows one select returns.
        const { data: cc } = await fetchAllRows(() => supabase.from('center_courses')
          .select('fee_structures(program_id, session_id, valid_from, valid_to)')
          .eq('center_id', form.center_id)
          .eq('status', 'approved').order('id'))
        if (!cancelled) {
          let rows = (cc || []).map(r => r.fee_structures).filter(Boolean)
          // A fee whose validity window has passed cannot be admitted into —
          // that is the whole point of the window: when the fee is revised, the
          // old one stops taking new students. Students already admitted under
          // it are untouched; this list only decides what can be admitted TO.
          rows = rows.filter(isOfferable)
          // Once a session is chosen, only that session's approved courses apply.
          if (form.session_id) rows = rows.filter(r => r.session_id === form.session_id)
          setFeeProgramIds(new Set(rows.map(r => r.program_id).filter(Boolean)))
        }
        return
      }
      const { data } = await fetchAllRows(() => supabase.from('fee_structures').select('program_id').order('id'))
      if (!cancelled) setFeeProgramIds(new Set((data || []).map(r => r.program_id).filter(Boolean)))
    }
    loadFeePrograms()
    return () => { cancelled = true }
  }, [role, form.center_id, form.session_id])

  // Name / free-text fields that should auto-convert to Title Case (each word
  // capitalised) as the user types or pastes — so CAPS-LOCK / pasted ALL-CAPS
  // text comes out proper-cased. Excludes email, phone, Aadhar, PAN, IFSC,
  // codes and dropdown (state/district/country/board) values.
  const TITLE_CASE_FIELDS = new Set([
    'student_name', 'fathers_name', 'fathers_occupation', 'mothers_name', 'mothers_occupation',
    'guardian_name', 'guardian_occupation', 'guardian_relation', 'religion', 'mother_tongue',
    'identification_marks', 'bank_account_holder', 'bank_branch',
    ...['student_perm', 'student_pres', 'guardian_pres', 'guardian_perm']
      .flatMap(p => ['village_town', 'landmark', 'post_office', 'city'].map(f => `${p}_${f}`)),
    ...['tenth', 'twelfth', 'ug', 'pg', 'diploma', 'mphil', 'others'].map(p => `${p}_institute_name`),
  ])

  const set = (key) => (e) => {
    const v = TITLE_CASE_FIELDS.has(key) ? titleCaseInput(e.target) : e.target.value
    setForm(f => ({ ...f, [key]: v }))
  }
  // Numeric-only input, capped at `max` digits (strips everything else)
  const setDigits = (key, max) => (e) => setForm(f => ({ ...f, [key]: e.target.value.replace(/\D/g, '').slice(0, max) }))

  const ADDR_KEYS = ['village_town', 'landmark', 'post_office', 'city', 'pin_code', 'country', 'state', 'district']
  const copyAddress = (from, to) => setForm(f => {
    const next = { ...f }
    ADDR_KEYS.forEach(k => { next[`${to}_${k}`] = f[`${from}_${k}`] || '' })
    return next
  })

  // Quick-fill the guardian's name/occupation/relation from the father or the
  // mother. Locked fields (correction mode) are left untouched.
  const fillGuardianFrom = (who) => setForm(f => {
    const next = { ...f }
    if (!isLocked('guardian_name'))       next.guardian_name = who === 'father' ? f.fathers_name : f.mothers_name
    if (!isLocked('guardian_occupation')) next.guardian_occupation = who === 'father' ? f.fathers_occupation : f.mothers_occupation
    if (!isLocked('guardian_relation'))   next.guardian_relation = who === 'father' ? 'Father' : 'Mother'
    return next
  })

  const [pressSameAsPerm, setPressSameAsPerm] = useState(false)
  const [guardianPresSameAsStudent, setGuardianPresSameAsStudent] = useState(false)
  const [guardianPermSameAsPres, setGuardianPermSameAsPres] = useState(false)
  const [guardianPermSameAsStudentPerm, setGuardianPermSameAsStudentPerm] = useState(false)

  const handleDepartmentChange = (e) => {
    setForm(f => ({ ...f, department_id: e.target.value, programme_id: '', course_code: '', semester_year: '' }))
    setWalletInfo({ checking: false, balance: 0, courseFee: 0, ok: null, checked: false })
    setCoupon({ code: '', applying: false, applied: null, error: '', discount: 0 })
    setCourseCoupon({ code: '', applying: false, applied: null, error: '', discount: 0 })
  }

  // The Mode is a property of the programme, not a choice: a Year-based
  // programme is "Yearly", a semester-based one is "Sem". Match it against the
  // study_modes rows by name so the stored mode_id always agrees with the
  // programme the student was admitted to.
  const modeIdForProgram = (prog) => {
    if (!prog) return ''
    const wanted = prog.semester_year === 'Year' ? 'year' : 'sem'
    const hit = studyModes.find(m => String(m.mode_name || '').toLowerCase().startsWith(wanted))
    return hit?.id || ''
  }

  const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase()
  const isDoctorate = prog => (programmeTypes.find(t => t.id === prog?.programme_type_id)?.programme_type_name || '').toLowerCase().includes('doctorate')
  // The Ph.D. list of Master Setup → Departments (name, subjects) for a department.
  const schoolOf = deptId => {
    const name = departments.find(d => d.id === deptId)?.name
    return name ? phdDepts.find(d => sameText(d.name, name)) : undefined
  }

  const handleProgramChange = (e) => {
    const prog = programs.find(p => p.id === e.target.value)
    // Default the Semester/Year to the program's entry point (Sem 1, or Sem 3 for
    // a lateral program) — this is what appears on the admission form.
    // Ph.D.: the school chosen in Department is also the Stream and the
    // "Department of" its letters print. Another course has neither.
    const phd = isDoctorate(prog)
    const school = phd ? schoolOf(prog.department_id)?.name || departments.find(d => d.id === prog.department_id)?.name || '' : ''
    const subjects = phd ? schoolOf(prog.department_id)?.subjects || [] : []
    setForm(f => ({
      ...f,
      department_id: f.department_id || prog?.department_id || '',
      programme_id: e.target.value,
      course_code: prog?.course_code || '',
      semester_year: prog ? entrySemLabel(prog) : '',
      mode_id: modeIdForProgram(prog) || f.mode_id,
      ...(phd
        ? { stream: school, department_of: school, specialization: !subjects.length || subjects.some(x => sameText(x, f.specialization)) ? f.specialization : '' }
        : f.stream || f.department_of ? { stream: '', department_of: '', specialization: '' } : {}),
    }))
    // A Course Coupon is minted for ONE programme — changing the course
    // invalidates whatever was applied for the old one.
    setCourseCoupon({ code: '', applying: false, applied: null, error: '', discount: 0 })
  }

  const handleSessionChange = (e) => {
    const sess = sessions.find(s => s.id === e.target.value)
    const yr = sessionYear(sess)
    setForm(f => ({
      ...f,
      session_id: e.target.value,
      academic_year: sess?.academic_year || sess?.session_name || f.academic_year,
      // Both dates are entered by hand. Pre-filling the submission date (today,
      // clamped into the session window) meant a form opened for an older
      // session silently carried the session's LAST day as the entry date.
      date_of_submission: '',
      date_of_admission: '',
      // Keep the admission number's year segment in sync with the session.
      admission_number: f.admission_number
        ? f.admission_number.replace(/^(ADM-)\d{4}(-)/, `$1${yr}$2`)
        : f.admission_number,
    }))
  }

  const selectedSession = sessions.find(s => s.id === form.session_id)
  // Date of Submission falls in the session's Date of Submission range
  // (start_date / end_date); Date of Admission in its Date of Admission range
  // (session_start_date / session_end_date), or the submission range when the
  // session has none set.
  const sessionMinDate = selectedSession?.start_date || ''
  const sessionMaxDate = selectedSession?.end_date || ''
  const admissionMinDate = selectedSession?.session_start_date || sessionMinDate
  const admissionMaxDate = selectedSession?.session_end_date || sessionMaxDate

  // The admission-number year follows the session: prefer the session start
  // year, then the first 4-digit year in the session name, else current year.
  function sessionYear(sess) {
    if (sess?.start_date) {
      const y = new Date(sess.start_date).getFullYear()
      if (y) return y
    }
    const m = (sess?.session_name || sess?.academic_year || '').match(/(\d{4})/)
    return m ? Number(m[1]) : new Date().getFullYear()
  }

  const filteredPrograms = (form.department_id
    ? programs.filter(p => p.department_id === form.department_id)
    : programs
  ).filter(p =>
    // Only courses that exist in the fee section (admin) / are approved for this
    // center. Keep the currently-selected program visible in edit mode even if
    // it later falls out of the set, so the dropdown still shows its value.
    feeProgramIds === null || feeProgramIds.has(p.id) || p.id === form.programme_id
  )

  // Only departments that have at least one allowed program (fee exists / approved
  // for this center). Keep the currently-selected department visible in edit mode.
  const allowedDeptIds = feeProgramIds === null
    ? null
    : new Set(programs.filter(p => feeProgramIds.has(p.id)).map(p => p.department_id))
  const filteredDepartments = departments.filter(d =>
    allowedDeptIds === null || allowedDeptIds.has(d.id) || d.id === form.department_id
  )

  const selectedProgram = programs.find(p => p.id === form.programme_id)
  const progSemYear = selectedProgram?.semester_year
  // PhD (Doctorate) programmes take a Subject beside the programme, kept as the
  // student's Specialization.
  const isPhd = isDoctorate(selectedProgram)

  // Ph.D.: a subject of the chosen school, from the list in Master Setup; typed
  // in for a school that has none. What is already on the student stays on offer
  // even if the list no longer has it.
  const phdSubjects = isPhd ? schoolOf(form.department_id)?.subjects || [] : []
  const ownSubject = form.specialization && !phdSubjects.some(x => sameText(x, form.specialization)) ? [form.specialization] : []
  const subjectField = phdSubjects.length ? (
    <SearchSelect label="Subject *" placeholder="Select Subject"
      value={phdSubjects.find(x => sameText(x, form.specialization)) || form.specialization} onChange={set('specialization')}
      disabled={isReadOnly || isLocked('specialization')}
      options={[...ownSubject, ...phdSubjects].map(n => ({ id: n, label: n }))} />
  ) : (
    <Input label="Subject *" placeholder="e.g. Mathematics, Zoology, Management"
      value={form.specialization} onChange={set('specialization')}
      readOnly={isReadOnly || isLocked('specialization')} />
  )

  // Which prior education levels MUST be filled:
  //   1 = 10th, 2 = +12th, 3 = +UG, 4 = +PG, 5 = +MPhil. 0 = no requirement.
  // It is the MINIMUM ladder — the student may fill extra levels too.
  // Prefer the program's explicit required_education_level; when it isn't set
  // (the column is empty for almost every program), infer it from the programme
  // type so e.g. a Master's (MBA) still requires a UG / graduation.
  const EDU_LADDER = ['tenth', 'twelfth', 'ug', 'pg', 'mphil']
  const eduLevelFromType = (() => {
    const typeName = programmeTypes.find(t => t.id === selectedProgram?.programme_type_id)?.programme_type_name || ''
    const t = typeName.toLowerCase()
    if (t.includes('doctorate')) return 4                 // needs up to PG
    if (t.includes("master") || t.includes('pg diploma')) return 3  // needs up to UG
    if (t.includes("bachelor") || t.includes('integrated')) return 2 // needs up to 12th
    return 0                                              // Certificate/Diploma/etc: no fixed minimum
  })()
  const requiredEduLevels = (() => {
    const explicit = parseInt(selectedProgram?.required_education_level, 10) || 0
    const lvl = explicit > 0 ? explicit : eduLevelFromType
    return lvl > 0 ? EDU_LADDER.slice(0, lvl) : []
  })()
  const EDU_LEVEL_LABEL = { tenth: '10th', twelfth: '12th', ug: 'UG (Graduation)', pg: 'PG (Post Graduation)', mphil: 'MPhil' }
  const isEduComplete = (pfx) => !!(
    String(form[`${pfx}_institute_name`] || '').trim() &&
    String(form[`${pfx}_board_university`] || '').trim() &&
    String(form[`${pfx}_passing_year`] || '').trim() &&
    String(form[`${pfx}_obtained_marks`] || '').trim() &&
    String(form[`${pfx}_total_marks`] || '').trim()
  )

  const parseDuration = (prog) => {
    if (!prog) return 0
    if (prog.duration) return Number(prog.duration)
    if (prog.complete_duration) {
      const match = prog.complete_duration.match(/\d+/)
      return match ? Number(match[0]) : 0
    }
    return 0
  }
  const progDuration = parseDuration(selectedProgram)

  const ordinal = (n) => {
    const s = ['th', 'st', 'nd', 'rd']
    const v = n % 100
    return n + (s[(v - 20) % 10] || s[v] || s[0])
  }

  // `duration` is stored in semesters for every programme, so a Year-mode
  // course has duration/2 years — a 3-year Ph.D (duration 6) offers
  // 1st–3rd Year, not 1st–6th.
  const semesterOptions = progDuration > 0
    ? progSemYear === 'Year'
      ? Array.from({ length: Math.max(Math.round(progDuration / 2), 1) }, (_, i) => `${ordinal(i + 1)} Year`)
      : Array.from({ length: progDuration }, (_, i) => `${ordinal(i + 1)} Semester`)
    : null

  // The admission ENTRY semester (what shows on the form / download): a regular
  // program starts at Sem 1; a lateral-entry program starts at Sem 3.
  const isLateralProgram = (prog) => {
    const typeName = programmeTypes.find(t => t.id === prog?.programme_type_id)?.programme_type_name || ''
    return /lateral/i.test(typeName) || /lateral/i.test(prog?.program_name || '')
  }
  const entrySemLabel = (prog) => {
    const n = isLateralProgram(prog) ? 3 : 1
    return prog?.semester_year === 'Year' ? `${ordinal(Math.ceil(n / 2))} Year` : `${ordinal(n)} Semester`
  }
  // Entry semester is fixed by the program, so lock the field for center entries.
  const semesterLocked = !isAdmin && (!isEdit || centerDraftEdit) && !!form.programme_id
  // A Course Coupon is minted for one programme, and only the university can
  // take it off — so a centre cannot carry it over to another course.
  const courseHeldByCoupon = centerDraftEdit && !!form.course_coupon_code

  // `append` (used by multi-file fields like marksheets) keeps existing uploads
  // and stores all URLs comma-joined in the same column; otherwise it replaces.
  async function handleFileUpload(fieldKey, fileOrFiles, append = false) {
    const files = Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles]
    if (!files.length) return
    setUploading(u => ({ ...u, [fieldKey]: true }))
    try {
      const urls = []
      for (const file of files) {
        const ext = file.name.split('.').pop()
        const path = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}_${fieldKey}.${ext}`
        const { error } = await supabase.storage.from('student-docs').upload(path, file, { upsert: true })
        if (error) throw error
        const { data: { publicUrl } } = supabase.storage.from('student-docs').getPublicUrl(path)
        urls.push(publicUrl)
      }
      setForm(f => {
        const prev = append && f[fieldKey] ? String(f[fieldKey]).split(',').filter(Boolean) : []
        return { ...f, [fieldKey]: [...prev, ...urls].join(',') }
      })
    } catch (err) {
      alert('Upload failed: ' + err.message)
    }
    setUploading(u => ({ ...u, [fieldKey]: false }))
  }

  // Remove one uploaded file (by index) from a field's comma-joined URL list.
  function removeFileUrl(fieldKey, index) {
    setForm(f => {
      const urls = String(f[fieldKey] || '').split(',').filter(Boolean)
      urls.splice(index, 1)
      return { ...f, [fieldKey]: urls.join(',') }
    })
  }

  async function generateAdmissionNumber() {
    const year = sessionYear(sessions.find(s => s.id === form.session_id))
    // Counting gives the starting serial; findFreeNumber steps past any that is
    // already taken. Plain count+1 handed out live numbers whenever the count
    // and the highest serial disagreed — two submissions at once, or a deleted
    // student — which is how students ended up sharing an application number.
    const start = (await countIssued('admission_number')) + 1
    return findFreeNumber('admission_number', n => `ADM-${year}-${String(n).padStart(5, '0')}`, start)
  }

  async function runWalletCheck() {
    setWalletInfo(w => ({ ...w, checking: true }))
    try {
      // Shared source of truth so the entry fee here exactly matches the fee held
      // at forward (StudentListReport) and collected at Account Dept.
      const { courseFee, grossFee, centerShare, sharingPct, dueSem, calendarActive, researchFee, entryHold, totalToUniversity } = await computeCumulativeCourseFee({
        programme_id: form.programme_id,
        session_id: form.session_id,
        semester_year: form.semester_year,
        semYear: progSemYear,
        duration: progDuration,
        programName: selectedProgram?.program_name,
        // Named so the centre's sharing comes off — this is what the CENTRE
        // owes the university, not the university's own full fee.
        center_id: form.center_id,
        // An existing admission keeps the rate it was taken on; a new one uses
        // the centre's rate today.
        sharing_pct: isEdit ? form.fee_sharing_pct : undefined,
      })

      const { data: ctr } = await supabase
        .from('centers')
        .select('virtual_balance')
        .eq('id', form.center_id)
        .maybeSingle()

      const balance = Number(ctr?.virtual_balance || 0)
      // Required = 50% of the course fee (less any Course Coupon), then minus
      // any admission coupon discount.
      const minRequired = holdAmount(courseFee, coupon.discount, courseCoupon.discount, entryHold)
      const ok = courseFee === 0 || balance >= minRequired
      setWalletInfo({ checking: false, balance, courseFee, grossFee, centerShare, sharingPct, ok, checked: true, dueSem, calendarActive, researchFee, entryHold, totalToUniversity })
      return ok
    } catch (err) {
      // Fail closed. Passing the check because it could not be RUN is how a
      // centre gets charged the wrong fee, or none at all — the failure has to
      // stop the admission and say so, not wave it through.
      setWalletInfo(w => ({
        ...w, checking: false, checked: true, ok: false,
        error: err?.message || 'Could not check the wallet. Please try again.',
      }))
      return false
    }
  }

  async function applyCoupon() {
    const code = coupon.code.trim().toUpperCase()
    if (!code) { setCoupon(c => ({ ...c, error: 'Enter a coupon code' })); return }
    if (!form.center_id) { setCoupon(c => ({ ...c, error: 'Select a center first' })); return }
    setCoupon(c => ({ ...c, applying: true, error: '' }))
    try {
      // coupon_type distinguishes 'approval' codes from 'discount' coupons.
      // Fall back gracefully if the column hasn't been migrated yet.
      let rows = null
      const withType = await supabase
        .from('coupons')
        .select('id, coupon_code, face_value, is_used, used_at, is_disabled, center_id, coupon_type')
        .eq('center_id', form.center_id)
      if (withType.error) {
        const plain = await supabase
          .from('coupons')
          .select('id, face_value, is_used, used_at, center_id')
          .eq('center_id', form.center_id)
        rows = plain.data
      } else {
        rows = withType.data
      }
      const match = (rows || []).find(
        r => !r.is_used && !r.used_at && !r.is_disabled
          && r.coupon_type === 'discount'
          // Match the code the center actually sees: the real coupon_code (as in
          // admin), falling back to the id prefix only for legacy coupons.
          && (r.coupon_code || r.id?.slice(0, 8).toUpperCase() || '').toUpperCase() === code
      )
      if (!match) {
        setCoupon(c => ({ ...c, applying: false, applied: null, discount: 0, error: 'Invalid or already-used coupon code for this center' }))
        return
      }
      const discount = Number(match.face_value || 0)
      setCoupon(c => ({ ...c, applying: false, applied: match, discount, error: '' }))
      // Re-evaluate: required = 50% of (course fee less any Course Coupon),
      // then minus this coupon's discount.
      const minRequired = holdAmount(walletInfo.courseFee, discount, courseCoupon.discount, walletInfo.entryHold)
      setWalletInfo(w => ({ ...w, ok: w.courseFee === 0 || w.balance >= minRequired }))
    } catch (err) {
      setCoupon(c => ({ ...c, applying: false, error: 'Could not validate coupon. Try again.' }))
    }
  }

  function removeCoupon() {
    setCoupon({ code: '', applying: false, applied: null, error: '', discount: 0 })
    setWalletInfo(w => ({ ...w, ok: w.courseFee === 0 || w.balance >= holdAmount(w.courseFee, 0, courseCoupon.discount, w.entryHold) }))
  }

  // Course Coupon — same shape as applyCoupon/removeCoupon above, but matched
  // on coupon_type 'course' AND the chosen programme, and it comes off the
  // course fee itself rather than the 50% required.
  async function applyCourseCoupon() {
    const code = courseCoupon.code.trim().toUpperCase()
    if (!code) { setCourseCoupon(c => ({ ...c, error: 'Enter a coupon code' })); return }
    if (!form.center_id) { setCourseCoupon(c => ({ ...c, error: 'Select a center first' })); return }
    if (!form.programme_id) { setCourseCoupon(c => ({ ...c, error: 'Select a course first' })); return }
    setCourseCoupon(c => ({ ...c, applying: true, error: '' }))
    try {
      const { data: rows } = await supabase
        .from('coupons')
        .select('id, coupon_code, face_value, is_used, used_at, is_disabled, center_id, coupon_type, program_id')
        .eq('center_id', form.center_id)
        .eq('program_id', form.programme_id)
      const match = (rows || []).find(
        r => !r.is_used && !r.used_at && !r.is_disabled
          && r.coupon_type === 'course'
          && (r.coupon_code || r.id?.slice(0, 8).toUpperCase() || '').toUpperCase() === code
      )
      if (!match) {
        setCourseCoupon(c => ({ ...c, applying: false, applied: null, discount: 0, error: 'Invalid or already-used course coupon for this center / course' }))
        return
      }
      const discount = Number(match.face_value || 0)
      setCourseCoupon(c => ({ ...c, applying: false, applied: match, discount, error: '' }))
      const minRequired = holdAmount(walletInfo.courseFee, coupon.discount, discount, walletInfo.entryHold)
      setWalletInfo(w => ({ ...w, ok: w.courseFee === 0 || w.balance >= minRequired }))
    } catch (err) {
      setCourseCoupon(c => ({ ...c, applying: false, error: 'Could not validate coupon. Try again.' }))
    }
  }

  function removeCourseCoupon() {
    setCourseCoupon({ code: '', applying: false, applied: null, error: '', discount: 0 })
    setWalletInfo(w => ({ ...w, ok: w.courseFee === 0 || w.balance >= holdAmount(w.courseFee, coupon.discount, 0, w.entryHold) }))
  }

  function validateStep(s) {
    switch (s) {
      case 0:
        if (!form.session_id) return 'Please select a Session'
        if (!isEdit && allowedSessions.length && !allowedSessions.includes(form.session_id)) return 'This center may not admit students in the chosen Session'
        if (!form.entry_type) return 'Please select an Entry Type'
        if (!form.date_of_submission) return 'Date of Submission is required'
        if (!form.date_of_admission) return 'Date of Admission is required'
        if (isAdmin && !form.center_id) return 'Please select a Center'
        if (!isAdmin && !form.center_name) return 'Center Name is required'
        return null
      case 1:
        if (!form.department_id) return 'Please select a Department'
        if (!form.programme_id) return 'Please select a Program'
        // Mode is derived from the programme (see modeIdForProgram), so it is
        // checked here rather than on Basic Entry where it can't be filled yet.
        if (!form.mode_id) return 'This programme has no Mode set — check the programme’s Semester/Year'
        if (!form.semester_year) return 'Please select Semester / Year'
        if (isPhd && !form.specialization.trim()) return 'Subject is required for Ph.D'
        return null
      case 2:
        if (!form.student_name.trim()) return 'Student Name is required'
        if (!form.date_of_birth) return 'Date of Birth is required'
        if (!form.profession) return 'Please select Profession'
        if (!form.gender) return 'Please select Gender'
        if (!form.email.trim()) return 'Email is required'
        if (!form.mobile_no.trim()) return 'Mobile Number is required'
        if (form.mobile_no.length !== 10) return 'Mobile Number must be 10 digits'
        if (!form.whatsapp_no.trim()) return 'WhatsApp Number is required'
        if (form.whatsapp_no.length !== 10) return 'WhatsApp Number must be 10 digits'
        if (!String(form.nationality || '').trim()) return 'Please select Nationality'
        if (!form.caste) return 'Please select Caste'
        if (!form.religion.trim()) return 'Religion is required'
        if (!form.mother_tongue.trim()) return 'Mother Tongue is required'
        if (!form.aadhar_link_mobile.trim()) return 'Aadhar Link Mobile is required'
        if (form.aadhar_link_mobile.length !== 10) return 'Aadhar Link Mobile must be 10 digits'
        if (!form.aadhar_no.trim()) return 'Aadhar Number is required'
        if (form.aadhar_no.length !== 12) return 'Aadhar Number must be 12 digits'
        return null
      case 3:
        if (!form.fathers_name.trim()) return "Father's Name is required"
        if (!form.fathers_occupation.trim()) return "Father's Occupation is required"
        if (!form.mothers_name.trim()) return "Mother's Name is required"
        if (!form.mothers_occupation.trim()) return "Mother's Occupation is required"
        if (!form.guardian_name.trim()) return "Guardian's Name is required"
        if (!form.guardian_occupation.trim()) return "Guardian's Occupation is required"
        if (!form.guardian_relation.trim()) return 'Relation is required'
        if (!form.guardian_email.trim()) return 'Guardian Email Id is required'
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.guardian_email.trim())) return 'Guardian Email Id must be a valid email (e.g. name@example.com)'
        if (form.guardian_mobile && form.guardian_mobile.length !== 10) return 'Guardian Mobile No must be 10 digits'
        return null
      case 4: {
        // Student Permanent Address: every field is mandatory.
        const permReq = [
          ['village_town', 'Village / Town / Locality'],
          ['landmark', 'Landmark'],
          ['post_office', 'Post Office'],
          ['city', 'City'],
          ['pin_code', 'PIN Code'],
          ['country', 'Country'],
          ['state', 'State'],
          ['district', 'District'],
        ]
        for (const [suf, lbl] of permReq) {
          if (!String(form[`student_perm_${suf}`] || '').trim()) return `Student Permanent Address: ${lbl} is required`
        }
        for (const p of ['student_perm', 'student_pres', 'guardian_pres', 'guardian_perm']) {
          const pin = form[`${p}_pin_code`]
          if (pin && pin.length !== 6) return 'PIN Code must be 6 digits'
        }
        return null
      }
      // case 5 = Bank Details — all fields optional, no validation needed.
      case 6: {
        // Education: require prior levels based on the program level.
        for (const lv of requiredEduLevels) {
          if (!isEduComplete(lv)) {
            return `Please complete ${EDU_LEVEL_LABEL[lv]} education details (Institute, Board, Passing Year, Obtained & Total Marks) before continuing.`
          }
        }
        // Passing Year: wherever entered, must be a 4-digit year not later than now.
        const thisYear = new Date().getFullYear()
        for (const pfx of ['tenth', 'twelfth', 'ug', 'pg', 'diploma', 'mphil', 'others']) {
          const yr = String(form[`${pfx}_passing_year`] || '').trim()
          if (!yr) continue
          if (!/^\d{4}$/.test(yr) || Number(yr) > thisYear) {
            return `Passing Year must be a valid 4-digit year not later than ${thisYear}`
          }
        }
        return null
      }
      case 7:
        if (!form.photo_url) return 'Student Photo is required'
        if (!form.signature_url) return 'Signature is required'
        if (!form.aadhar_url) return 'Aadhar Front is required'
        return null
      default:
        return null
    }
  }

  // The entry rules that need every centre's students — duplicates, one running
  // course at a time, Aadhaar and mobile of someone else. See
  // add_student_entry_checks.sql, whose trigger applies them again on save. An
  // existing student is asked about only for a number that was changed.
  async function entryProblem() {
    const newAadhar = !isEdit || form.aadhar_no !== savedCourse?.aadhar_no
    const newMobile = !isEdit || form.mobile_no !== savedCourse?.mobile_no
    if (isReadOnly || (!newAadhar && !newMobile)) return null
    setCheckingEntry(true)
    const { data, error } = await supabase.rpc('student_entry_check', {
      p_student: isEdit ? id : null,
      p_aadhar: newAadhar ? form.aadhar_no : null,
      p_mobile: newMobile ? form.mobile_no : null,
      p_dob: form.date_of_birth || null,
      p_session: form.session_id || null,
      p_programme: form.programme_id || null,
    })
    setCheckingEntry(false)
    if (error) return 'Could not check for an existing student: ' + error.message
    return data || null
  }

  async function handleNext() {
    const err = validateStep(step)
    if (err) { setStepError(err); return }
    setStepError('')

    if (step === 2) {
      const problem = await entryProblem()
      if (problem) { setStepError(problem); return }
    }

    // Staging center collects no fee at entry, so skip the wallet gate entirely.
    if (step === 1 && !isAdmin && !isEdit && !isStagingCenter) {
      const ok = walletInfo.checked ? walletInfo.ok : await runWalletCheck()
      if (!ok) {
        setStepError(walletInfo.error
          || 'Insufficient wallet balance. Please recharge your wallet before proceeding.')
        return
      }
    }

    setStep(s => s + 1)
  }

  function handlePrev() {
    setStepError('')
    setStep(s => s - 1)
  }

  // The university moves a forwarded student to another course, session or
  // semester: the fee on hold is the old course's. Course and hold are changed
  // together in the database — a dearer course takes the difference from the
  // centre's wallet, a cheaper one gives it back — before the rest is saved.
  // Returns true to go on saving, false to stop.
  async function moveHeldFee(payload) {
    const { data: st, error } = await supabase.from('students')
      .select('status, fee_held, programme_id, session_id, semester_year, center_id, fee_sharing_pct, coupon_discount, course_coupon_code, course_coupon_discount')
      .eq('id', id).single()
    if (error) { alert('Could not read the fee on hold, so nothing was saved:\n\n' + error.message); return false }
    if (st.status === 'Approved' || st.fee_held == null) return true
    const next = Object.fromEntries(['programme_id', 'session_id', 'semester_year'].map(k => [k, payload[k] || st[k]]))
    if (Object.keys(next).every(k => next[k] === st[k])) return true

    const newCourse = next.programme_id !== st.programme_id
    const dropped = newCourse ? Number(st.course_coupon_discount) || 0 : 0
    let fee
    try {
      fee = await computeCumulativeCourseFee({
        ...next,
        semYear: progSemYear,
        duration: progDuration,
        programName: selectedProgram?.program_name,
        center_id: st.center_id,
        sharing_pct: st.fee_sharing_pct,
      })
    } catch (err) {
      alert('Could not work out the new fee, so nothing was saved:\n\n' + err.message)
      return false
    }
    if (!fee.grossFee) {
      alert('No fee is set for this course and session, so nothing was saved.\n\nSet it in Fee Management first.')
      return false
    }
    const held = Number(st.fee_held)
    const hold = Math.round(holdAmount(fee.courseFee, st.coupon_discount, newCourse ? 0 : st.course_coupon_discount, fee.entryHold))
    const rs = n => '₹' + Number(n).toLocaleString('en-IN')
    if (hold !== held || dropped) {
      const ok = window.confirm([
        'The fee on hold changes with the course / session.',
        '',
        `On hold now: ${rs(held)}`,
        `For the new course / session: ${rs(hold)}`,
        dropped ? `Course Coupon ${st.course_coupon_code || ''} (${rs(dropped)}) is for the old course — it comes off and becomes Unused.` : null,
        '',
        hold > held ? `${rs(hold - held)} more will be deducted from the center's wallet.`
          : hold < held ? `${rs(held - hold)} will go back to the center's wallet.` : 'The wallet does not change.',
        '',
        'Save?',
      ].filter(l => l != null).join('\n'))
      if (!ok) return false
    }
    const { error: err } = await supabase.rpc('admin_change_student_course', {
      p_student: id, p_programme: next.programme_id, p_session: next.session_id, p_semester: next.semester_year,
      p_hold: hold, p_expected: st.fee_held,
    })
    if (err) {
      alert('Nothing was saved:\n\n' + (/PGRST202|schema cache/i.test(`${err.code} ${err.message}`)
        ? 'Please run add_change_student_course.sql in Supabase first.' : err.message))
      return false
    }
    return true
  }

  async function handleSubmit(e) {
    e.preventDefault()
    // Guard: only the final (Documents) step may actually submit. If the form
    // is submitted from any earlier step — e.g. pressing Enter inside a field
    // on the Education step — treat it as "Next" so we never skip the
    // remaining steps (especially Documents).
    if (step < STEPS.length - 1) { handleNext(); return }
    const err = validateStep(step)
    if (err) { setStepError(err); return }

    const eduPrefixes = ['tenth', 'twelfth', 'ug', 'pg', 'diploma', 'mphil', 'others']
    for (const pfx of eduPrefixes) {
      const obt = parseFloat(form[`${pfx}_obtained_marks`]) || 0
      const tot = parseFloat(form[`${pfx}_total_marks`]) || 0
      if (obt > 0 && tot > 0 && obt > tot) {
        alert(`Obtained marks cannot exceed Total marks. Please check the marks for ${pfx.toUpperCase()} qualification.`)
        return
      }
    }

    setLoading(true)
    const payload = { ...form }
    if (!isEdit) payload.status = 'Pending'
    // A student that was sent back for correction (Hold + not yet doc-verified)
    // re-enters the Document Dept queue as Pending once it is resubmitted.
    if (isEdit && form.status === 'Hold' && !form.doc_verified_at) payload.status = 'Pending'
    // NOTE: registration_no is intentionally NOT generated at submission.
    // It is assigned later by the Account Dept after account verification, at
    // the same time the student is enrolled (enrollment_no). On submit, only the
    // admission number below is issued.
    // Assign the admission number right at submission so it is visible from the
    // start (Pending list). The Document Dept keeps whatever is assigned here.
    if (!isEdit && !payload.admission_number) {
      payload.admission_number = await generateAdmissionNumber()
    }
    delete payload.id; delete payload.created_at; delete payload.updated_at
    // The address blocks add transient keys (e.g. student_perm_country) that
    // aren't columns on `students`. Keep only the canonical form columns so
    // the insert/update doesn't fail on unknown columns.
    const allowedKeys = new Set(Object.keys(emptyForm))
    Object.keys(payload).forEach(k => { if (!allowedKeys.has(k)) delete payload[k] })
    const fkFields = ['university_id', 'session_id', 'programme_id', 'department_id', 'mode_id', 'center_id']
    fkFields.forEach(k => { if (!payload[k]) delete payload[k] })

    // Freeze the sharing on a NEW admission. Recomputed here rather than taken
    // from the wallet check, so what is stored is what was true at the moment
    // of saving even if the form sat open for a while. An edit leaves the
    // stamp alone — that is the whole point of freezing it.
    if (!isEdit && payload.center_id) {
      try {
        const snap = await computeCumulativeCourseFee({
          programme_id: payload.programme_id,
          session_id: payload.session_id,
          semester_year: payload.semester_year,
          semYear: progSemYear,
          duration: progDuration,
          programName: selectedProgram?.program_name,
          center_id: payload.center_id,
        })
        payload.fee_sharing_pct    = snap.sharingPct
        payload.original_fee       = snap.grossFee
        payload.center_share       = snap.centerShare
        payload.university_payable = snap.courseFee
      } catch { /* the columns arrive with add_admission_fee_sharing_snapshot.sql */ }
    } else if (isEdit) {
      ;['fee_sharing_pct', 'original_fee', 'center_share', 'university_payable']
        .forEach(k => delete payload[k])
      // Moved to another course or session before approval — by the university,
      // or by the centre before forwarding: the fee recorded at entry was the
      // old course's. The sharing rate stays the one frozen then.
      if ((centerDraftEdit || (byUniversity && form.status !== 'Approved')) && savedCourse
        && ['programme_id', 'session_id', 'semester_year'].some(k => (payload[k] || '') !== (savedCourse[k] || ''))) {
        try {
          const snap = await computeCumulativeCourseFee({
            programme_id: payload.programme_id,
            session_id: payload.session_id,
            semester_year: payload.semester_year,
            semYear: progSemYear,
            duration: progDuration,
            programName: selectedProgram?.program_name,
            center_id: payload.center_id,
            sharing_pct: form.fee_sharing_pct,
          })
          payload.original_fee       = snap.grossFee
          payload.center_share       = snap.centerShare
          payload.university_payable = snap.courseFee
        } catch { /* the forward works the fee out again in any case */ }
      }
      // Another session re-writes the year inside the application number, and
      // that number may already be someone else's.
      if ((centerDraftEdit || (byUniversity && payload.session_id !== savedCourse?.session_id)) && payload.admission_number && payload.admission_number !== savedCourse?.admission_number) {
        const m = String(payload.admission_number).match(/^(.*-)(\d+)$/)
        if (m) payload.admission_number = await findFreeNumber('admission_number', n => `${m[1]}${String(n).padStart(m[2].length, '0')}`, Number(m[2]))
      }
    }

    // An admin correcting Entered On. created_at was stripped above with the
    // other system columns, and it is not a form key, so it is set back here —
    // after that filtering — and only when the date was actually changed. The
    // original time of day is kept, so the student keeps its place among the
    // others entered that day.
    if (isAdmin && isEdit && enteredOn && form.created_at && enteredOn !== toLocalDay(form.created_at)) {
      const [y, m, d] = enteredOn.split('-').map(Number)
      const next = new Date(form.created_at)
      next.setFullYear(y, m - 1, d)
      payload.created_at = next.toISOString()
    }

    if (isEdit && byUniversity && !(await moveHeldFee(payload))) { setLoading(false); return }

    const saveStudent = (p) => isEdit
      ? supabase.from('students').update(p).eq('id', id).select('id').single()
      : supabase.from('students').insert(p).select('id').single()
    let { data: saved, error } = await saveStudent(payload)
    // Resilient: if a not-yet-migrated column shows up in the error, drop it and
    // retry so saving still works (that field just isn't persisted). Covers
    // aadhar_back_url and specialization (add_student_specialization.sql).
    if (error && /aadhar_back_url|specialization|noc_url|stream/.test(error.message || '')) {
      const clean = { ...payload }
      if (/aadhar_back_url/.test(error.message || '')) delete clean.aadhar_back_url
      if (/specialization/.test(error.message || '')) delete clean.specialization
      if (/noc_url/.test(error.message || '')) delete clean.noc_url
      if (/stream/.test(error.message || '')) delete clean.stream
      ;({ data: saved, error } = await saveStudent(clean))
    }

    // Moved to another centre: take the old centre's coupons off if the admin
    // left them ticked. The coupons go back to Unused for their own centre.
    if (!error && movingWithCoupons) {
      const { error: cErr } = await supabase.rpc('admin_remove_student_coupons', {
        p_student: id,
        p_admission: !!(form.coupon_code && dropCoupons.admission),
        p_course: !!(form.course_coupon_code && dropCoupons.course),
      })
      if (cErr) {
        alert('The student was moved, but the coupon could not be removed:\n\n' +
          (/admin_remove_student_coupons|PGRST202|schema cache/i.test(cErr.message || '')
            ? 'Please run add_remove_student_coupons.sql in Supabase, then open the student and save again.'
            : cErr.message))
      }
    }

    if (!error) {
      // NOTE: The wallet is NOT charged on submission any more. The center
      // only needs 50% of the course fee available (checked above) to submit.
      // The actual fee is deducted in full by the Account Dept after the
      // Document Dept verifies the application. We still reserve the coupon
      // here (mark it used + link it to this application) so the Account Dept
      // can apply its discount when it collects the fee.
      // Mark the coupon used + link it to this application via a SECURITY
      // DEFINER RPC (the center role can't UPDATE the coupons table directly
      // under RLS). reserve_coupon() returns true only if it actually flipped
      // a still-unused coupon — false means someone else (another student
      // submitted moments earlier) already claimed it. Only keep the discount
      // on this student's record when the reservation truly succeeded, so a
      // coupon can never be applied to two students.
      let couponReserveFailed = false
      let courseCouponReserveFailed = false
      if (!isEdit && coupon.applied?.id) {
        // Mark the coupon used. The center role can't UPDATE coupons under
        // RLS, so use the service-role admin client. The `is_used=false`
        // guard makes it atomic: only the first student to claim a
        // still-unused coupon flips it — a second claim updates 0 rows and
        // fails, so a coupon can never be applied to two students.
        // NOTE: application_id is intentionally NOT written here —
        // coupons.application_id has a FK to center_applications (not
        // students), so writing a students.id into it fails with 23503 and
        // made every reservation error out (the false "coupon already used"
        // alert). The student linkage lives on the student row itself
        // (coupon_code / coupon_discount below), which is what the Account
        // Dept reads at fee collection.
        // Through reserve_coupon(), which is SECURITY DEFINER — and that is the
        // whole point. A centre cannot UPDATE coupons under RLS, so the direct
        // update this used to do matched ZERO rows on every submission once
        // supabaseAdmin became null. It is null by design: the service key must
        // never ship inside a browser bundle. The failure was silent in the
        // worst way — the coupon stayed unused, the discount was wiped off the
        // student row, and the centre was charged the full fee at forward even
        // though the entry screen had shown the discount coming off.
        //
        // p_application_id is null on purpose: coupons.application_id is a FK to
        // center_applications, so writing a students.id there fails with 23503.
        // The student linkage lives on the student row (coupon_code below).
        //
        // The function returns true only when it actually flipped a still-unused
        // coupon, so two students cannot claim the same one.
        const { data: reserved, error: reserveErr } = await supabase
          .rpc('reserve_coupon', { p_coupon_id: coupon.applied.id, p_application_id: null })
        couponReserveFailed = !!reserveErr || reserved !== true
      }
      // Same reservation, independently, for the Course Coupon — the two are
      // unrelated coupons and either can fail without touching the other.
      if (!isEdit && courseCoupon.applied?.id) {
        const { data: reserved, error: reserveErr } = await supabase
          .rpc('reserve_coupon', { p_coupon_id: courseCoupon.applied.id, p_application_id: null })
        courseCouponReserveFailed = !!reserveErr || reserved !== true
      }
      // Persist (or clear) the discount on the student row itself. The center
      // always has write access to its own student records, so this survives
      // even if RLS blocks the center from updating the coupons table —
      // letting the Account Dept apply the discount reliably at fee
      // collection. Best-effort: if the migration (add_student_coupon_discount.sql)
      // hasn't run, the unknown-column error is ignored and the insert above still stands.
      if (!isEdit && saved?.id) {
        const { error: discErr } = await supabase.from('students')
          .update({
            coupon_discount: (coupon.applied && !couponReserveFailed) ? (coupon.discount || 0) : null,
            coupon_code: (coupon.applied && !couponReserveFailed) ? coupon.code.trim().toUpperCase() : null,
            course_coupon_discount: (courseCoupon.applied && !courseCouponReserveFailed) ? (courseCoupon.discount || 0) : null,
            course_coupon_code: (courseCoupon.applied && !courseCouponReserveFailed) ? courseCoupon.code.trim().toUpperCase() : null,
            course_coupon_program_id: (courseCoupon.applied && !courseCouponReserveFailed) ? payload.programme_id : null,
          })
          .eq('id', saved.id)
        if (discErr && (coupon.applied || courseCoupon.applied)) alert('The student is saved, but the coupon discount could not be added:\n\n' + discErr.message)
      }
      if (couponReserveFailed) {
        alert('This coupon could not be claimed — it may have been used by another student submitted moments ago, or switched off. The student has been saved WITHOUT the discount, so the full fee will be held at forward.')
      }
      if (courseCouponReserveFailed) {
        alert('This course coupon could not be claimed — it may have been used by another student submitted moments ago, or switched off. The student has been saved WITHOUT the course discount, so the full course fee will be held at forward.')
      }
      navigate(backPath)
    } else {
      alert('Error: ' + error.message)
      setLoading(false)
    }
  }

  return (
    <div className="p-4 lg:p-6 pb-20">
      <PageHeader title={isEdit ? (isReadOnly ? 'View Student' : 'Edit Student') : 'Add Student'} backTo={backPath} />

      {/* Read-only banner */}
      {isReadOnly && (
        <div className="mt-4 mb-2 flex items-center gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700">
          <AlertCircle size={15} />
          This application has been submitted. Contact the university for any changes.
        </div>
      )}

      {/* Correction-mode banner — only the flagged fields are editable */}
      {correctionMode && correctionSet && (
        <div className="mt-4 mb-2 flex items-start gap-2 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-sm text-amber-700">
          <AlertCircle size={15} className="mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold">Sent back for correction — only the requested fields can be edited.</p>
            {form.remarks && <p className="text-xs text-amber-600 mt-1 whitespace-pre-line">{form.remarks}</p>}
          </div>
        </div>
      )}

      {/* Step header */}
      <div className="sticky top-0 z-20 mt-4 mb-5 bg-white rounded-2xl border border-gray-200 shadow-md overflow-hidden">
        <div className="overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]">
          <div className="flex items-stretch min-w-max">
            {STEPS.map((s, i) => {
              const isActive = step === i
              const isPast = i < step
              const Icon = s.icon
              return (
                <div key={s.id} className="flex items-center">
                  <button
                    ref={isActive ? activeStepRef : null}
                    type="button"
                    onClick={() => { setStepError(''); setStep(i) }}
                    className={`relative flex items-center gap-2.5 px-5 py-3.5 transition-all group cursor-pointer
                      ${isActive
                        ? 'bg-[#933d18] text-white'
                        : isPast
                          ? 'bg-[#933d18]/8 text-[#933d18]/70 hover:bg-[#933d18]/12'
                          : 'text-gray-400 hover:bg-gray-50'
                      }`}
                  >
                    <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black shrink-0 transition-all
                      ${isActive
                        ? 'bg-white/20 text-white'
                        : isPast
                          ? 'bg-[#933d18]/20 text-[#933d18]'
                          : 'bg-gray-100 text-gray-400'
                      }`}>
                      {isPast ? <CheckCircle2 size={13} /> : i + 1}
                    </div>
                    <div className="flex flex-col items-start">
                      <div className="flex items-center gap-1.5">
                        <Icon size={13} className={isActive ? 'text-white/80' : isPast ? 'text-[#933d18]/60' : 'text-gray-300'} />
                        <span className={`text-xs font-bold whitespace-nowrap leading-tight
                          ${isActive ? 'text-white' : isPast ? 'text-[#933d18]/80' : 'text-gray-500'}`}>
                          {s.label}
                        </span>
                      </div>
                    </div>
                    {isActive && <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/40 rounded-full" />}
                  </button>
                  {i < STEPS.length - 1 && (
                    <div className={`w-px self-stretch my-2 transition-colors ${isPast ? 'bg-[#933d18]/20' : 'bg-gray-200'}`} />
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* Step error */}
      {stepError && (
        <div className="mb-4 flex items-center gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 text-sm text-red-700">
          <AlertCircle size={15} className="shrink-0" /> {stepError}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          // Enter should never implicitly submit the form from an input field
          // (that used to submit the application early, before Documents).
          // Instead, on every step except the last, Enter behaves like the
          // "Next" button and advances the wizard. Textareas keep newlines,
          // and on the final (Documents) step Enter is left alone so the
          // normal submit can happen.
          if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA') return
          if (step < STEPS.length - 1) {
            e.preventDefault()
            handleNext()
          }
        }}
        className="flex flex-col gap-5"
      >

        {/* STEP 0: Basic Entry */}
        {step === 0 && (
          <FormSection title="Basic Entry" icon={<ClipboardList size={16} />}>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Select label="Session *" value={form.session_id} onChange={handleSessionChange} disabled={isReadOnly || isLocked('session_id')} required>
                <option value="">Select Session</option>
                {sessions
                  // Inactive sessions are hidden for new entries, but keep the one
                  // already saved on this student so an edited record still shows it.
                  .filter(s => (s.status || 'Active').toLowerCase() !== 'inactive' || s.id === form.session_id)
                  // Only the ones this centre may admit in (Centers → Action → Adm Session).
                  .filter(s => !allowedSessions.length || allowedSessions.includes(s.id) || s.id === form.session_id)
                  .map(s => <option key={s.id} value={s.id}>{s.session_name}</option>)}
              </Select>
              {/* Mode belongs to the programme (Year-based → Yearly, otherwise
                  Sem), so it is filled in on the Program Info step rather than
                  chosen here — the list also carried modes from other courses. */}
              <Input
                label="Mode"
                value={studyModes.find(m => m.id === form.mode_id)?.mode_name || ''}
                placeholder="From the programme"
                readOnly
                className="bg-gray-50 text-gray-700 font-medium cursor-not-allowed"
                hint="Set automatically from the programme"
              />
              {/* Narrowed to what this centre is allowed to admit under. An
                  admin, or a centre with nothing set, sees all three. The
                  value already on an existing student is always kept, so a
                  later restriction cannot make a saved record unselectable. */}
              <Select label="Entry Type *" value={form.entry_type} onChange={set('entry_type')} disabled={isReadOnly || isLocked('entry_type')}>
                {ENTRY_TYPES
                  .filter(t => !allowedEntryTypes.length || allowedEntryTypes.includes(t) || t === form.entry_type)
                  .map(t => <option key={t} value={t}>{t}</option>)}
              </Select>
            </div>
            {isAdmin && isEdit && form.created_at && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <DateInput
                  label="Entered On"
                  value={enteredOn ?? toLocalDay(form.created_at)}
                  onChange={v => setEnteredOn(v?.target ? v.target.value : v)}
                  max={toLocalDay(new Date().toISOString())}
                  hint="The day this record was entered in the system. It sets where the student sorts and which date filters include it."
                />
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <DateInput
                label="Date of Submission *"
                value={form.date_of_submission}
                onChange={set('date_of_submission')}
                min={sessionMinDate || undefined}
                max={sessionMaxDate || undefined}
                readOnly={isReadOnly || isDateLocked('date_of_submission')}
                hint={
                  sessionMinDate && sessionMaxDate
                    ? `Between ${fmtDate(sessionMinDate)} and ${fmtDate(sessionMaxDate)}`
                    : 'Select a session first'
                }
              />
              <DateInput
                label="Date of Admission *"
                value={form.date_of_admission}
                onChange={set('date_of_admission')}
                min={admissionMinDate || undefined}
                max={admissionMaxDate || undefined}
                readOnly={isReadOnly || isDateLocked('date_of_admission')}
                hint={
                  admissionMinDate && admissionMaxDate
                    ? `Between ${fmtDate(admissionMinDate)} and ${fmtDate(admissionMaxDate)}`
                    : 'Select a session first'
                }
              />
              <Input
                label="University"
                value={universities.find(u => u.id === form.university_id)?.university_name || ''}
                readOnly
                className="bg-gray-50 text-gray-700 font-medium cursor-not-allowed"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {isAdmin ? (
                <>
                  <Select label="Center Name *" value={form.center_id} onChange={set('center_id')} disabled={isReadOnly}>
                    <option value="">Select Center</option>
                    {centers.map(c => <option key={c.id} value={c.id}>{c.center_name}{c.center_code ? ` (${c.center_code})` : ''}</option>)}
                  </Select>
                  <Input label="Center Name (manual)" placeholder="Auto-filled or type" value={form.center_name} onChange={set('center_name')} readOnly={isReadOnly} />
                  {movingWithCoupons && (
                    <div className="sm:col-span-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 space-y-1.5">
                      <p className="font-bold">This student is moving to another centre. Its coupons belong to the old centre:</p>
                      {form.coupon_code && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={dropCoupons.admission} onChange={e => setDropCoupons(d => ({ ...d, admission: e.target.checked }))} />
                          <span>Remove Admission Coupon <b className="font-mono">{form.coupon_code}</b> (₹{Number(form.coupon_discount || 0).toLocaleString('en-IN')}) — it becomes Unused for the old centre</span>
                        </label>
                      )}
                      {form.course_coupon_code && (
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input type="checkbox" checked={dropCoupons.course} onChange={e => setDropCoupons(d => ({ ...d, course: e.target.checked }))} />
                          <span>Remove Course Coupon <b className="font-mono">{form.course_coupon_code}</b> (₹{Number(form.course_coupon_discount || 0).toLocaleString('en-IN')}) — it becomes Unused for the old centre</span>
                        </label>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <Input label="Center Name" value={form.center_name || ''} readOnly className="bg-gray-50 text-gray-500 cursor-not-allowed" />
              )}
            </div>
          </FormSection>
        )}

        {/* STEP 1: Program Information */}
        {step === 1 && (
          <>
            <FormSection title="Program Information" icon={<BookOpen size={16} />}>
              <div className={`grid grid-cols-1 gap-4 ${isPhd ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
                <SearchSelect
                  label="Department *"
                  placeholder="Select Department"
                  value={form.department_id}
                  onChange={handleDepartmentChange}
                  disabled={isReadOnly || courseHeldByCoupon || isLocked('department_id')}
                  options={filteredDepartments.map(d => ({ id: d.id, label: d.name }))}
                />
                <SearchSelect
                  label="Program Name *"
                  placeholder="Select Program"
                  value={form.programme_id}
                  onChange={handleProgramChange}
                  disabled={isReadOnly || courseHeldByCoupon || isLocked('department_id')}
                  options={filteredPrograms.map(p => ({ id: p.id, label: form.department_id ? p.program_name : programLabel(p, departments.find(d => d.id === p.department_id)?.name) }))}
                />
                {isPhd && subjectField}
              </div>
              {courseHeldByCoupon && (
                <p className="text-xs text-amber-700 -mt-2">
                  Course Coupon <b className="font-mono">{form.course_coupon_code}</b> is applied for this course, so the course cannot be changed. Ask the university to remove the coupon first.
                </p>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <Input label="Course Code" value={form.course_code} onChange={set('course_code')} readOnly={isReadOnly || isLocked('course_code')} />
                <Select label={semesterLocked ? 'Semester / Year * (entry semester)' : 'Semester / Year *'} value={form.semester_year} onChange={set('semester_year')} disabled={isReadOnly || isLocked('semester_year') || semesterLocked} required>
                  <option value="">Select</option>
                  {semesterOptions
                    ? semesterOptions.map(opt => <option key={opt} value={opt}>{opt}</option>)
                    : <>
                        {['1st','2nd','3rd','4th','5th','6th','7th','8th'].map(s => (
                          <option key={s} value={s + ' Semester'}>{s} Semester</option>
                        ))}
                        {['1st Year','2nd Year','3rd Year','4th Year'].map(y => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </>
                  }
                </Select>
                <Input label="Academic Year" placeholder="2024-25" value={form.academic_year} readOnly className="bg-gray-50 text-gray-700 font-medium cursor-not-allowed" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Filled in from the programme's Semester/Year — shown here so
                    it is visible where it is actually decided. */}
                <Input label="Mode"
                  value={studyModes.find(m => m.id === form.mode_id)?.mode_name || ''}
                  placeholder="From the programme" readOnly
                  className="bg-gray-50 text-gray-700 font-medium cursor-not-allowed" />
                <Input label="Course Duration" value={courseLength(selectedProgram)}
                  placeholder="From the programme" readOnly
                  className="bg-gray-50 text-gray-700 font-medium cursor-not-allowed" />
                <Input label="Eligibility" value={selectedProgram?.eligibility || ''} title={selectedProgram?.eligibility || ''}
                  placeholder={selectedProgram ? 'Not set for this programme' : 'From the programme'} readOnly
                  className="bg-gray-50 text-gray-700 font-medium cursor-not-allowed" />
              </div>
              {/* Optional, for every programme but Ph.D, whose Subject is beside
                  the programme above. */}
              {!isPhd && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Input label="Specialization" placeholder="e.g. Mathematics, Physical Science, Machine Learning"
                    value={form.specialization} onChange={set('specialization')}
                    readOnly={isReadOnly || isLocked('specialization')} />
                </div>
              )}
              {/* Only the Application Number is issued at the admission step.
                  Enrollment No (and Registration No) are assigned later by the
                  Account Dept after account verification, so they are not shown
                  on the admission form. */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  label="Application Number"
                  placeholder={isAdmin ? '' : '—'}
                  value={form.admission_number}
                  onChange={set('admission_number')}
                  readOnly={!isAdmin || isReadOnly}
                  className={!isAdmin ? 'bg-gray-50 text-gray-400 cursor-not-allowed' : ''}
                />
              </div>
              {isAdmin && isEdit && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <Select
                    label="Status"
                    value={form.status}
                    onChange={set('status')}
                  >
                    {STATUS_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
                  </Select>
                  <Textarea label="Remarks" value={form.remarks} onChange={set('remarks')} />
                </div>
              )}
              {isAdmin && !isEdit && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="flex flex-col gap-1.5">
                    <p className="text-xs font-bold text-gray-500">Status</p>
                    <div className="flex items-center gap-2 px-3 py-2 bg-amber-50 border border-amber-200 rounded-xl">
                      <span className="text-xs font-bold text-amber-700">Pending</span>
                      <span className="text-xs text-amber-600">— will go to Document Dept. first</span>
                    </div>
                  </div>
                  <Textarea label="Remarks" value={form.remarks} onChange={set('remarks')} />
                </div>
              )}
              {!isAdmin && isReadOnly && form.remarks && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs font-bold text-amber-600 uppercase tracking-widest mb-1">Remarks</p>
                  <p className="text-sm text-gray-700">{form.remarks}</p>
                </div>
              )}
            </FormSection>

            {/* Staging center: no fee at entry — charged on transfer. */}
            {!isAdmin && !isEdit && isStagingCenter && (
              <div className="mt-2 flex items-center gap-2 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-sm text-blue-700">
                <Wallet size={16} className="text-blue-500" />
                <span>Staging center — no fee is charged here. The fee is held from the destination center when this student is transferred &amp; forwarded.</span>
              </div>
            )}

            {/* Wallet check panel */}
            {!isAdmin && !isEdit && !isStagingCenter && (
              <div className="mt-2">
                {walletInfo.checking ? (
                  <div className="flex items-center gap-2 bg-blue-50 border border-blue-100 rounded-xl px-4 py-3 text-sm text-blue-600">
                    <div className="w-4 h-4 border-2 border-blue-400 border-t-transparent rounded-full animate-spin" />
                    Checking wallet balance...
                  </div>
                ) : walletInfo.checked && form.programme_id ? (
                  <>
                  <div className={`flex items-center justify-between rounded-xl px-4 py-3 ${walletInfo.ok ? 'bg-emerald-50 border border-emerald-200' : 'bg-red-50 border border-red-200'}`}>
                    <div className="flex items-center gap-3">
                      <Wallet size={16} className={walletInfo.ok ? 'text-emerald-600' : 'text-red-600'} />
                      <div>
                        <p className="text-sm font-bold text-gray-800">
                          Wallet Balance Check
                          {walletInfo.calendarActive && walletInfo.dueSem > 0 && (
                            <span className="ml-2 text-[11px] font-semibold text-[#933d18]">
                              · Fee for Sem 1–{walletInfo.dueSem} (per exam calendar)
                            </span>
                          )}
                          {!walletInfo.researchFee && (
                            <span className={`${walletInfo.calendarActive && walletInfo.dueSem > 0 ? '' : 'ml-2 '}text-[11px] font-semibold text-[#933d18]`}>
                              {walletInfo.calendarActive && walletInfo.dueSem > 0 ? ', ' : '· '}Total Fee = ₹{Number(walletInfo.totalToUniversity || 0).toLocaleString('en-IN')} (To University)
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-gray-500 mt-0.5">
                          {/* The centre sees only what it owes the university —
                              its own share is not spelled out here. A Ph.D
                              shows no course fee at all at entry: it is taken
                              candidate by candidate after registration. */}
                          {!walletInfo.researchFee && <>Course Fee: ₹{walletInfo.courseFee.toLocaleString('en-IN')}&nbsp;·&nbsp;</>}
                          {courseCoupon.discount > 0 && (
                            <>Course Coupon: −₹{courseCoupon.discount.toLocaleString('en-IN')}&nbsp;·&nbsp;
                            {!walletInfo.researchFee && <>Fee after: ₹{Math.max(walletInfo.courseFee - courseCoupon.discount, 0).toLocaleString('en-IN')}&nbsp;·&nbsp;</>}</>
                          )}
                          {coupon.discount > 0 && (
                            <>Coupon: −₹{coupon.discount.toLocaleString('en-IN')}&nbsp;·&nbsp;</>
                          )}
                          Required{walletInfo.entryHold == null ? ' (50%)' : ''}: ₹{holdAmount(walletInfo.courseFee, coupon.discount, courseCoupon.discount, walletInfo.entryHold).toLocaleString('en-IN')}
                          &nbsp;·&nbsp;Your Balance: ₹{walletInfo.balance.toLocaleString('en-IN')}
                        </p>
                      </div>
                    </div>
                    <span className={`text-xs font-black px-3 py-1 rounded-full ${walletInfo.ok ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white'}`}>
                      {walletInfo.ok ? '✓ Sufficient' : '✗ Insufficient'}
                    </span>
                  </div>

                  {/* Course Coupon apply — comes off the course fee itself */}
                  {walletInfo.courseFee > 0 && (
                    <div className="mt-2">
                      {courseCoupon.applied ? (
                        <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5">
                          <p className="text-xs font-semibold text-emerald-700">
                            Course Coupon <span className="font-mono">{courseCoupon.code.toUpperCase()}</span> applied · ₹{courseCoupon.discount.toLocaleString('en-IN')} off the course fee
                          </p>
                          <button type="button" onClick={removeCourseCoupon} className="text-xs font-semibold text-gray-400 hover:text-red-500 underline">Remove</button>
                        </div>
                      ) : availableCourseCoupons.length === 0 ? (
                        <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-400">
                          No course coupons available for this course at this center.
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <CouponSearchSelect
                            coupons={availableCourseCoupons}
                            value={courseCoupon.code}
                            onSelect={code => setCourseCoupon(c => ({ ...c, code, error: '' }))}
                          />
                          <button
                            type="button"
                            onClick={applyCourseCoupon}
                            disabled={courseCoupon.applying || !courseCoupon.code}
                            className="px-4 py-2 text-sm font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                          >
                            {courseCoupon.applying ? 'Applying...' : 'Apply'}
                          </button>
                        </div>
                      )}
                      {courseCoupon.error && <p className="text-xs text-red-500 mt-1.5 px-1">{courseCoupon.error}</p>}
                    </div>
                  )}

                  {/* Coupon code apply */}
                  {walletInfo.courseFee > 0 && (
                    <div className="mt-2">
                      {coupon.applied ? (
                        <div className="flex items-center justify-between bg-[#933d18]/5 border border-[#933d18]/20 rounded-xl px-4 py-2.5">
                          <p className="text-xs font-semibold text-[#933d18]">
                            Coupon <span className="font-mono">{coupon.code.toUpperCase()}</span> applied · ₹{coupon.discount.toLocaleString('en-IN')} off
                          </p>
                          <button type="button" onClick={removeCoupon} className="text-xs font-semibold text-gray-400 hover:text-red-500 underline">Remove</button>
                        </div>
                      ) : availableCoupons.length === 0 ? (
                        <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-400">
                          No coupons available for this center.
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <CouponSearchSelect
                            coupons={availableCoupons}
                            value={coupon.code}
                            onSelect={code => setCoupon(c => ({ ...c, code, error: '' }))}
                          />
                          <button
                            type="button"
                            onClick={applyCoupon}
                            disabled={coupon.applying || !coupon.code}
                            className="px-4 py-2 text-sm font-bold rounded-xl bg-[#933d18] text-white hover:bg-[#7a3213] disabled:opacity-60 transition-colors"
                          >
                            {coupon.applying ? 'Applying...' : 'Apply'}
                          </button>
                        </div>
                      )}
                      {coupon.error && <p className="text-xs text-red-500 mt-1.5 px-1">{coupon.error}</p>}
                    </div>
                  )}
                  </>
                ) : form.programme_id ? (
                  <p className="text-xs text-gray-400 italic">Balance check will run automatically...</p>
                ) : null}
                {walletInfo.checked && !walletInfo.ok && (
                  // A check that could not RUN is not an empty wallet, and
                  // telling the centre to recharge would send it to top up a
                  // balance that was never the problem.
                  walletInfo.error ? (
                    <p className="text-xs text-red-600 mt-2 px-1">
                      {walletInfo.error} The fee has not been worked out, so the
                      admission cannot go ahead until this succeeds.
                    </p>
                  ) : (
                    <p className="text-xs text-red-600 mt-2 px-1">
                      Please recharge your wallet to proceed.{' '}
                      <a href={role === 'center' ? '/center/balance' : '/super-center/balance'}
                        className="underline font-semibold">Recharge Now →</a>
                    </p>
                  )
                )}
              </div>
            )}

            {/* Course Coupon apply — Admin (no wallet gate). Comes off the course
                fee itself; the admission coupon below still applies on top. */}
            {isAdmin && !isEdit && form.center_id && form.programme_id && (
              <div className="mt-3">
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Apply Course Coupon (optional)</label>
                {courseCoupon.applied ? (
                  <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5">
                    <p className="text-xs font-semibold text-emerald-700">
                      Course Coupon <span className="font-mono">{courseCoupon.code.toUpperCase()}</span> applied · ₹{courseCoupon.discount.toLocaleString('en-IN')} off the course fee
                    </p>
                    <button type="button" onClick={removeCourseCoupon} className="text-xs font-semibold text-gray-400 hover:text-red-500 underline">Remove</button>
                  </div>
                ) : availableCourseCoupons.length === 0 ? (
                  <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-400">
                    No course coupons available for this course at this center.
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <CouponSearchSelect
                      coupons={availableCourseCoupons}
                      value={courseCoupon.code}
                      onSelect={code => setCourseCoupon(c => ({ ...c, code, error: '' }))}
                    />
                    <button
                      type="button"
                      onClick={applyCourseCoupon}
                      disabled={courseCoupon.applying || !courseCoupon.code}
                      className="px-4 py-2 text-sm font-bold rounded-xl bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-60 transition-colors"
                    >
                      {courseCoupon.applying ? 'Applying...' : 'Apply'}
                    </button>
                  </div>
                )}
                {courseCoupon.error && <p className="text-xs text-red-500 mt-1.5 px-1">{courseCoupon.error}</p>}
                <p className="text-[11px] text-gray-400 mt-1.5 px-1">Reduces the course fee itself; the admission coupon below (if any) then comes off the reduced 50%.</p>
              </div>
            )}

            {/* Coupon apply — Admin (no wallet gate). Reserves the coupon so the
                Account Dept applies its discount when it collects the fee. */}
            {isAdmin && !isEdit && form.center_id && form.programme_id && (
              <div className="mt-3">
                <label className="text-xs font-semibold text-gray-600 mb-1.5 block">Apply Coupon (optional)</label>
                {coupon.applied ? (
                  <div className="flex items-center justify-between bg-[#933d18]/5 border border-[#933d18]/20 rounded-xl px-4 py-2.5">
                    <p className="text-xs font-semibold text-[#933d18]">
                      Coupon <span className="font-mono">{coupon.code.toUpperCase()}</span> applied · ₹{coupon.discount.toLocaleString('en-IN')} off
                    </p>
                    <button type="button" onClick={removeCoupon} className="text-xs font-semibold text-gray-400 hover:text-red-500 underline">Remove</button>
                  </div>
                ) : availableCoupons.length === 0 ? (
                  <div className="bg-gray-50 border border-gray-200 rounded-xl px-4 py-2.5 text-xs text-gray-400">
                    No coupons available for this center.
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <CouponSearchSelect
                      coupons={availableCoupons}
                      value={coupon.code}
                      onSelect={code => setCoupon(c => ({ ...c, code, error: '' }))}
                    />
                    <button
                      type="button"
                      onClick={applyCoupon}
                      disabled={coupon.applying || !coupon.code}
                      className="px-4 py-2 text-sm font-bold rounded-xl bg-[#933d18] text-white hover:bg-[#7a3213] disabled:opacity-60 transition-colors"
                    >
                      {coupon.applying ? 'Applying...' : 'Apply'}
                    </button>
                  </div>
                )}
                {coupon.error && <p className="text-xs text-red-500 mt-1.5 px-1">{coupon.error}</p>}
                <p className="text-[11px] text-gray-400 mt-1.5 px-1">The coupon discount is deducted from the fee when the Account Dept enrolls this student.</p>
              </div>
            )}
          </>
        )}

        {/* STEP 2: Personal Information */}
        {step === 2 && (
          <FormSection title="Personal Information" icon={<User size={16} />}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Student Name *" value={form.student_name} onChange={set('student_name')} required readOnly={isReadOnly || isLocked('student_name')} />
              <DateInput label="Date of Birth *" value={form.date_of_birth} onChange={set('date_of_birth')} required readOnly={isReadOnly || isLocked('date_of_birth')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Select label="Profession *" value={form.profession} onChange={set('profession')} disabled={isReadOnly || isLocked('profession')} required>
                <option value="">Select</option>
                {PROFESSION_OPTIONS.map(p => <option key={p} value={p}>{p}</option>)}
              </Select>
              <Select label="Gender *" value={form.gender} onChange={set('gender')} disabled={isReadOnly || isLocked('gender')} required>
                <option value="">Select</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Others">Others</option>
              </Select>
              <Input label="Email Id *" type="email" value={form.email} onChange={set('email')} required readOnly={isReadOnly || isLocked('email')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="Mobile No *" type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={form.mobile_no} onChange={setDigits('mobile_no', 10)} required readOnly={isReadOnly || isLocked('mobile_no')} />
              <Input label="WhatsApp No *" type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit number" value={form.whatsapp_no} onChange={setDigits('whatsapp_no', 10)} required readOnly={isReadOnly || isLocked('whatsapp_no')} />
              {countries.length > 0 ? (
                <Select label="Nationality *" value={form.nationality} onChange={set('nationality')} disabled={isReadOnly || isLocked('nationality')} required>
                  <option value="">Select Country</option>
                  {countries.map(c => <option key={c.id} value={c.country_name}>{c.country_name}</option>)}
                </Select>
              ) : (
                <Input label="Nationality *" value={form.nationality} onChange={set('nationality')} required readOnly={isReadOnly || isLocked('nationality')} />
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Select label="Caste *" value={form.caste} onChange={set('caste')} disabled={isReadOnly || isLocked('caste')} required>
                <option value="">Select</option>
                {CASTE_OPTIONS.map(c => <option key={c} value={c}>{c}</option>)}
              </Select>
              <Input label="Religion *" value={form.religion} onChange={set('religion')} required readOnly={isReadOnly || isLocked('religion')} />
              <Input label="Blood Group" placeholder="A+, B-, O+" value={form.blood_group} onChange={set('blood_group')} readOnly={isReadOnly || isLocked('blood_group')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="Mother Tongue *" value={form.mother_tongue} onChange={set('mother_tongue')} required readOnly={isReadOnly || isLocked('mother_tongue')} />
              <Select label="Physically Handicapped *" value={form.physically_handicapped} onChange={set('physically_handicapped')} disabled={isReadOnly || isLocked('physically_handicapped')}>
                <option value="No">No</option>
                <option value="Yes">Yes</option>
              </Select>
              <Input label="Aadhar Link Mobile *" type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={form.aadhar_link_mobile} onChange={setDigits('aadhar_link_mobile', 10)} required readOnly={isReadOnly || isLocked('aadhar_link_mobile')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="Aadhar No *" inputMode="numeric" maxLength={12} placeholder="12-digit Aadhar" value={form.aadhar_no} onChange={setDigits('aadhar_no', 12)} required readOnly={isReadOnly || isLocked('aadhar_no')} />
              <Input label="PAN No" placeholder="ABCDE1234F" value={form.pan_no} onChange={set('pan_no')} readOnly={isReadOnly || isLocked('pan_no')} />
              <Select label="Scholarship Applied *" value={form.scholarship_applied} onChange={set('scholarship_applied')} disabled={isReadOnly || isLocked('scholarship_applied')}>
                {SCHOLARSHIP_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </Select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="Height" placeholder="e.g. 5'7&quot; or 170 cm" value={form.height} onChange={set('height')} readOnly={isReadOnly || isLocked('height')} />
              <div className="sm:col-span-2">
                <Input label="Identification Marks" placeholder="Any visible identification marks..." value={form.identification_marks} onChange={set('identification_marks')} readOnly={isReadOnly || isLocked('identification_marks')} />
              </div>
            </div>
          </FormSection>
        )}

        {/* STEP 3: Family Information */}
        {step === 3 && (
          <FormSection title="Family Information" icon={<Users size={16} />}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Father's Name *" value={form.fathers_name} onChange={set('fathers_name')} required readOnly={isReadOnly || isLocked('fathers_name')} />
              <Input label="Father's Occupation *" value={form.fathers_occupation} onChange={set('fathers_occupation')} required readOnly={isReadOnly || isLocked('fathers_occupation')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Mother's Name *" value={form.mothers_name} onChange={set('mothers_name')} required readOnly={isReadOnly || isLocked('mothers_name')} />
              <Input label="Mother's Occupation *" value={form.mothers_occupation} onChange={set('mothers_occupation')} required readOnly={isReadOnly || isLocked('mothers_occupation')} />
            </div>
            {!isReadOnly && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-gray-400">Quick-fill guardian:</span>
                <button type="button" onClick={() => fillGuardianFrom('father')}
                  className="text-xs font-semibold text-[#933d18] bg-[#933d18]/8 hover:bg-[#933d18]/15 px-3 py-1.5 rounded-lg transition-colors">
                  Same as Father
                </button>
                <button type="button" onClick={() => fillGuardianFrom('mother')}
                  className="text-xs font-semibold text-[#933d18] bg-[#933d18]/8 hover:bg-[#933d18]/15 px-3 py-1.5 rounded-lg transition-colors">
                  Same as Mother
                </button>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Input label="Guardian's Name *" value={form.guardian_name} onChange={set('guardian_name')} required readOnly={isReadOnly || isLocked('guardian_name')} />
              <Input label="Guardian's Occupation *" value={form.guardian_occupation} onChange={set('guardian_occupation')} required readOnly={isReadOnly || isLocked('guardian_occupation')} />
              <Input label="Relation *" placeholder="E.g. Uncle, Elder Brother" value={form.guardian_relation} onChange={set('guardian_relation')} required readOnly={isReadOnly || isLocked('guardian_relation')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Guardian Email Id *" type="email" value={form.guardian_email} onChange={set('guardian_email')} readOnly={isReadOnly || isLocked('guardian_email')} />
              <Input label="Guardian Mobile No" type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit mobile" value={form.guardian_mobile} onChange={setDigits('guardian_mobile', 10)} readOnly={isReadOnly || isLocked('guardian_mobile')} />
            </div>
          </FormSection>
        )}

        {/* STEP 4: Contact Information */}
        {step === 4 && (
          <FormSection title="Contact Information" icon={<MapPin size={16} />}>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <AddressBlock prefix="student_perm" label="Student Permanent Address" requireAll
                form={form} onChange={set} onChangeDigits={setDigits} setForm={setForm} countries={countries} states={states} districts={districts} readOnly={isReadOnly} isLocked={isLocked} />
              <AddressBlock prefix="student_pres" label="Student Present Address"
                form={form} onChange={set} onChangeDigits={setDigits} setForm={setForm} countries={countries} states={states} districts={districts} readOnly={isReadOnly} isLocked={isLocked}
                sameAsOptions={[{
                  label: 'Same as Permanent Address',
                  checked: pressSameAsPerm,
                  onCopy: () => copyAddress('student_perm', 'student_pres'),
                  onToggle: v => setPressSameAsPerm(v),
                }]} />
              <AddressBlock prefix="guardian_pres" label="Guardian Present Address"
                form={form} onChange={set} onChangeDigits={setDigits} setForm={setForm} countries={countries} states={states} districts={districts} readOnly={isReadOnly} isLocked={isLocked}
                sameAsOptions={[{
                  label: "Same as Student's Present Address",
                  checked: guardianPresSameAsStudent,
                  onCopy: () => copyAddress('student_pres', 'guardian_pres'),
                  onToggle: v => setGuardianPresSameAsStudent(v),
                }]} />
              <AddressBlock prefix="guardian_perm" label="Guardian Permanent Address"
                form={form} onChange={set} onChangeDigits={setDigits} setForm={setForm} countries={countries} states={states} districts={districts} readOnly={isReadOnly} isLocked={isLocked}
                sameAsOptions={[
                  {
                    label: 'Same as Guardian Present Address',
                    checked: guardianPermSameAsPres,
                    onCopy: () => copyAddress('guardian_pres', 'guardian_perm'),
                    onToggle: v => { setGuardianPermSameAsPres(v); if (v) setGuardianPermSameAsStudentPerm(false) },
                  },
                  {
                    label: "Same as Student's Permanent Address",
                    checked: guardianPermSameAsStudentPerm,
                    onCopy: () => copyAddress('student_perm', 'guardian_perm'),
                    onToggle: v => { setGuardianPermSameAsStudentPerm(v); if (v) setGuardianPermSameAsPres(false) },
                  },
                ]} />
            </div>
          </FormSection>
        )}

        {/* STEP 5: Bank Account Details */}
        {step === 5 && (
          <FormSection title="Bank Account Details" icon={<CreditCard size={16} />}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="Account Holder Name" value={form.bank_account_holder || ''} onChange={set('bank_account_holder')} readOnly={isReadOnly || isLocked('bank_account_holder')} />
              <Input label="Account Number" value={form.bank_account_number || ''} onChange={set('bank_account_number')} readOnly={isReadOnly || isLocked('bank_account_number')} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input label="IFSC Code" value={form.ifsc_code || ''} onChange={set('ifsc_code')} readOnly={isReadOnly || isLocked('ifsc_code')} />
              <Input label="Bank Branch" value={form.bank_branch || ''} onChange={set('bank_branch')} readOnly={isReadOnly || isLocked('bank_branch')} />
            </div>
          </FormSection>
        )}

        {/* STEP 6: Education Qualification */}
        {step === 6 && (
          <FormSection title="Education Qualification" icon={<FileText size={16} />}
            subtitle="Click on each level to expand and fill details">
            <div className="space-y-2">
              <EduRow prefix="tenth" label="10th / SSC / Matric" boardType="10th" boards={boards} form={form} onChange={set} onUpload={handleFileUpload} onRemove={removeFileUrl} uploading={uploading} isOpen={openEdu.tenth} onToggle={() => toggleEdu('tenth')} readOnly={isReadOnly} isLocked={isLocked} />
              <EduRow prefix="twelfth" label="12th / HSC / Intermediate" boardType="12th" boards={boards} form={form} onChange={set} onUpload={handleFileUpload} onRemove={removeFileUrl} uploading={uploading} isOpen={openEdu.twelfth} onToggle={() => toggleEdu('twelfth')} readOnly={isReadOnly} isLocked={isLocked} />
              <EduRow prefix="ug" label="UG (Graduation)" boardType="UG" boards={boards} form={form} onChange={set} onUpload={handleFileUpload} onRemove={removeFileUrl} uploading={uploading} isOpen={openEdu.ug} onToggle={() => toggleEdu('ug')} readOnly={isReadOnly} isLocked={isLocked} />
              <EduRow prefix="pg" label="PG (Post Graduation)" boardType="PG" boards={boards} form={form} onChange={set} onUpload={handleFileUpload} onRemove={removeFileUrl} uploading={uploading} isOpen={openEdu.pg} onToggle={() => toggleEdu('pg')} readOnly={isReadOnly} isLocked={isLocked} />
              <EduRow prefix="diploma" label="Diploma / Polytechnic" boardType="Diploma" boards={boards} form={form} onChange={set} onUpload={handleFileUpload} onRemove={removeFileUrl} uploading={uploading} isOpen={openEdu.diploma} onToggle={() => toggleEdu('diploma')} readOnly={isReadOnly} isLocked={isLocked} />
              <EduRow prefix="mphil" label="MPhil" boardType="MPhil" boards={boards} form={form} onChange={set} onUpload={handleFileUpload} onRemove={removeFileUrl} uploading={uploading} isOpen={openEdu.mphil} onToggle={() => toggleEdu('mphil')} readOnly={isReadOnly} isLocked={isLocked} />
              <EduRow prefix="others" label="Others" boardType="Others" boards={boards} form={form} onChange={set} onUpload={handleFileUpload} onRemove={removeFileUrl} uploading={uploading} isOpen={openEdu.others} onToggle={() => toggleEdu('others')} readOnly={isReadOnly} isLocked={isLocked} />
            </div>
          </FormSection>
        )}

        {/* STEP 7: Documents */}
        {step === 7 && (
          <FormSection title="Documents" icon={<Upload size={16} />}
            subtitle="Upload student photo, Aadhar, signature and declaration">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3 items-center">
                {form.photo_url
                  ? <img src={form.photo_url} alt="Photo" className="h-24 w-24 object-cover rounded-xl border-2 border-[#933d18]/20 shadow" />
                  : <div className="h-24 w-24 rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center bg-white">
                      <User size={28} className="text-gray-300" />
                    </div>
                }
                <FileField label="Student Photo *" fieldKey="photo_url" accept="image/*" isImage value={form.photo_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.photo_url} readOnly={isReadOnly || isLocked('photo_url')} />
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3 items-center">
                {form.signature_url
                  ? <img src={form.signature_url} alt="Signature" className="h-24 w-24 object-contain rounded-xl border-2 border-[#933d18]/20 shadow bg-white" />
                  : <div className="h-24 w-24 rounded-xl border-2 border-dashed border-gray-300 flex items-center justify-center bg-white">
                      <FileText size={28} className="text-gray-300" />
                    </div>
                }
                <FileField label="Signature *" fieldKey="signature_url" accept="image/*" isImage value={form.signature_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.signature_url} readOnly={isReadOnly || isLocked('signature_url')} />
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3">
                <p className="text-xs font-semibold text-gray-500">Aadhar Front *</p>
                <FileField label="" fieldKey="aadhar_url" accept="image/*,application/pdf" isImage={false} value={form.aadhar_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.aadhar_url} readOnly={isReadOnly || isLocked('aadhar_url')} />
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3">
                <p className="text-xs font-semibold text-gray-500">Aadhar Back</p>
                <FileField label="" fieldKey="aadhar_back_url" accept="image/*,application/pdf" isImage={false} value={form.aadhar_back_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.aadhar_back_url} readOnly={isReadOnly || isLocked('aadhar_back_url')} />
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3">
                <p className="text-xs font-semibold text-gray-500">Declaration Form</p>
                <FileField label="" fieldKey="declaration_url" accept="image/*,application/pdf" isImage={false} value={form.declaration_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.declaration_url} readOnly={isReadOnly || isLocked('declaration_url')} />
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3">
                <p className="text-xs font-semibold text-gray-500">Transfer Certificate (TC)</p>
                <FileField label="" fieldKey="tc_url" accept="image/*,application/pdf" isImage={false} value={form.tc_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.tc_url} readOnly={isReadOnly || isLocked('tc_url')} />
              </div>
              <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3">
                <p className="text-xs font-semibold text-gray-500">Migration Certificate</p>
                <FileField label="" fieldKey="migration_url" accept="image/*,application/pdf" isImage={false} value={form.migration_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.migration_url} readOnly={isReadOnly || isLocked('migration_url')} />
              </div>
              {isPhd && (
                <div className="bg-gray-50 rounded-xl p-4 border border-gray-100 flex flex-col gap-3">
                  <p className="text-xs font-semibold text-gray-500">NOC Letter <span className="text-[#933d18]">(Ph.D)</span></p>
                  <FileField label="" fieldKey="noc_url" accept="image/*,application/pdf" isImage={false} value={form.noc_url} onUpload={handleFileUpload} onRemove={removeFileUrl} isUploading={!!uploading.noc_url} readOnly={isReadOnly || isLocked('noc_url')} />
                </div>
              )}
            </div>
          </FormSection>
        )}

        {/* Navigation buttons */}
        <div className="flex items-center justify-between pt-2 pb-8">
          <div>
            {step > 0 && (
              <Button type="button" variant="outline" onClick={handlePrev}>
                <ArrowLeft size={14} /> Back
              </Button>
            )}
          </div>
          <div className="flex gap-3">
            <Button type="button" variant="outline" onClick={() => navigate(backPath)}>Cancel</Button>
            {step < STEPS.length - 1 ? (
              <Button type="button" onClick={handleNext} disabled={walletInfo.checking || checkingEntry}>
                {walletInfo.checking ? 'Checking...' : 'Next'} <ArrowRight size={14} />
              </Button>
            ) : (
              !isReadOnly && (
                <Button type="submit" disabled={loading}>
                  {loading ? 'Saving...' : isEdit ? 'Update Student' : 'Submit Application'}
                </Button>
              )
            )}
          </div>
        </div>

      </form>
    </div>
  )
}
