import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import PageHeader from '../../components/ui/PageHeader'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import { formatDate } from '../../utils/formatDate'
import DateRange from '../../components/ui/DateRange'
import ExportButtons from '../../components/ExportButtons'
import { inDateRange, dateRangeText } from '../../utils/dateRange'
import { docNeeded, docPending, docUploaded } from '../../utils/requiredDocs'
import { Search, CheckCircle2, XCircle, FileText } from 'lucide-react'

// Which uploads count towards the summary — mirrors the student Documents page.
const DOC_COLS = [
  { key: 'photo_url', label: 'Photo' },
  { key: 'signature_url', label: 'Sign' },
  { key: 'aadhar_url', label: 'Aadhar' },
  { key: 'tenth_marksheet_url', label: '10th' },
  { key: 'twelfth_marksheet_url', label: '12th' },
  { key: 'ug_marksheet_url', label: 'UG' },
  { key: 'pg_marksheet_url', label: 'PG' },
  { key: 'tc_migration', label: 'TC / Migration', cols: 'tc_url, migration_url' },
  { key: 'declaration_url', label: 'Declaration' },
]

const TABS = ['All', 'Pending', 'Complete']

// Per-student matrix of which documents have been uploaded. A center sees its
// own students; a super center sees its own plus its sub-centers'.
export default function DocumentSummary() {
  const { user, profile } = useAuth()
  const role = profile?.role || user?.user_metadata?.role || 'center'
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [q, setQ] = useState('')
  const [range, setRange] = useState({ from: '', to: '' })   // by Entered On
  const [tab, setTab] = useState('All')

  useEffect(() => {
    if (!user?.email) return
    async function load() {
      const { data: me } = await supabase.from('centers').select('id').eq('email', user.email).maybeSingle()
      if (!me) { setLoading(false); return }
      let ids = [me.id]
      if (role === 'super_center') {
        const { data: subs } = await supabase.from('centers').select('id').eq('super_center_id', me.id)
        ids = [me.id, ...(subs || []).map(c => c.id)]
      }
      const { data } = await supabase
        .from('students')
        .select(`id, student_name, admission_number, enrollment_no, status, created_at, ${DOC_COLS.map(d => d.cols || d.key).join(', ')}, diploma_marksheet_url, programs(program_name, eligibility, required_education_level, programme_types(programme_type_name)), centers(center_name)`)
        .in('center_id', ids)
        .order('created_at', { ascending: false })
      setRows(data || [])
      setLoading(false)
    }
    load()
  }, [user?.email, role])

  const pendingDocs = s => DOC_COLS.filter(d => docPending(s, d.key))
  const pendingText = s => pendingDocs(s).map(d => d.label).join(', ')

  const matched = rows.filter(s => inDateRange(s.created_at, range) && (
    !q.trim() || `${s.student_name} ${s.admission_number} ${s.enrollment_no} ${s.programs?.program_name} ${s.centers?.center_name}`.toLowerCase().includes(q.toLowerCase())))

  const inTab = (s, t) => t === 'All' || (pendingDocs(s).length > 0) === (t === 'Pending')
  const filtered = matched.filter(s => inTab(s, tab))

  // "5/6": of the documents the course needs, how many are there.
  const needed = (s) => DOC_COLS.filter(d => docNeeded(s, d.key)).length
  const done = (s) => needed(s) - pendingDocs(s).length

  return (
    <div className="p-6 space-y-4">
      <PageHeader title="Document Summary"
        subtitle="Which documents each student has uploaded — ✓ uploaded, ✗ pending, — not needed for the course" />

      <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit">
        {TABS.map(t => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${tab === t ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'}`}>
            {t} <span className="text-xs text-gray-400">({matched.filter(s => inTab(s, t)).length})</span>
          </button>
        ))}
      </div>

      <div className="flex items-end gap-3 flex-wrap">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name / application no…"
            className="pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#933d18]/30 w-72" />
        </div>
        <DateRange label="Entered From" value={range} onChange={setRange} />
        <ExportButtons className="ml-auto" title={`Document Summary${tab === 'All' ? '' : ` — ${tab}`}`} filename={`document-summary${tab === 'All' ? '' : `-${tab.toLowerCase()}`}`} rows={filtered}
          meta={[...(q.trim() ? [`Search: ${q.trim()}`] : []), ...dateRangeText('Entered', range)]}
          columns={[
            { header: 'Student Name', value: s => s.student_name || '' },
            { header: 'Application No', value: s => s.admission_number || '' },
            { header: 'Enrollment No', value: s => s.enrollment_no || '' },
            ...(role === 'super_center' ? [{ header: 'Center', value: s => s.centers?.center_name || '' }] : []),
            { header: 'Programme', value: s => s.programs?.program_name || '' },
            { header: 'Entered On', value: s => (s.created_at ? formatDate(s.created_at) : '') },
            ...DOC_COLS.map(d => ({ header: d.label, value: s => (docUploaded(s, d.key) ? 'Yes' : docPending(s, d.key) ? 'Pending' : '') })),
            { header: 'Uploaded', value: s => `${done(s)} of ${needed(s)}` },
            { header: 'Pending Documents', value: pendingText },
          ]} />
      </div>

      <p className="text-sm text-gray-500">{filtered.length} students</p>

      <Table>
        <Thead>
          <Tr>
            <Th>#</Th>
            <Th>Student</Th>
            {role === 'super_center' && <Th>Center</Th>}
            <Th>Programme</Th>
            <Th>Entered On</Th>
            {DOC_COLS.map(d => <Th key={d.key} className="text-center">{d.label}</Th>)}
            <Th>Uploaded</Th>
            <Th>Pending Documents</Th>
          </Tr>
        </Thead>
        <Tbody>
          {loading ? (
            <Tr><Td colSpan={DOC_COLS.length + 7} className="text-center text-gray-400 py-8">Loading...</Td></Tr>
          ) : filtered.length === 0 ? (
            <Tr><Td colSpan={DOC_COLS.length + 7} className="text-center text-gray-400 py-8">
              <FileText size={32} className="text-gray-200 mx-auto mb-2" /> No students found.
            </Td></Tr>
          ) : filtered.map((s, i) => (
            <Tr key={s.id}>
              <Td>{i + 1}</Td>
              <Td>
                <div className="font-semibold text-gray-900">{s.student_name}</div>
                <div className="text-xs text-gray-400 font-mono">{s.admission_number || s.enrollment_no || '—'}</div>
              </Td>
              {role === 'super_center' && <Td className="text-xs">{s.centers?.center_name || '—'}</Td>}
              <Td className="text-xs">{s.programs?.program_name || '—'}</Td>
              <Td className="text-xs text-gray-500 whitespace-nowrap">{s.created_at ? formatDate(s.created_at) : '—'}</Td>
              {DOC_COLS.map(d => (
                <Td key={d.key} className="text-center">
                  {docUploaded(s, d.key)
                    ? <CheckCircle2 size={15} className="text-emerald-500 inline" />
                    : docPending(s, d.key)
                      ? <XCircle size={15} className="text-red-500 inline" />
                      : <span className="text-gray-300">—</span>}
                </Td>
              ))}
              <Td>
                <span className={`text-[11px] font-bold px-2 py-1 rounded-full ${done(s) === needed(s) ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                  {done(s)}/{needed(s)}
                </span>
              </Td>
              <Td className="text-xs min-w-[140px]">
                {pendingDocs(s).length
                  ? <span className="font-semibold text-red-600">{pendingText(s)}</span>
                  : <span className="font-semibold text-emerald-600">Complete</span>}
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </div>
  )
}
