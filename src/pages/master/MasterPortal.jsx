import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import PageHeader from '../../components/ui/PageHeader'
import Badge from '../../components/ui/Badge'
import { formatDate } from '../../utils/formatDate'
import { Building2, Search, Star, Users, UserCheck } from 'lucide-react'

const TITLES = { dashboard: 'Dashboard', supers: 'Super Centers', centers: 'Centers', students: 'Students' }
const STAGES = ['Pending', 'Under Process', 'Hold', 'Approved', 'Rejected']

// Where an application stands, in one word.
function stageOf(s) {
  if (s.status === 'Hold') return s.doc_verified ? 'Under Process' : 'Hold'
  if (s.status === 'Pending') return s.forwarded ? 'Under Process' : 'Pending'
  return s.status || 'Pending'
}

const selectCls = 'px-3 py-2.5 bg-white border border-gray-200 rounded-xl text-sm font-medium text-gray-700 focus:outline-none focus:border-[#933d18] w-52'

// The Master Center login: everything under its super centers, to look at.
// The database hands over only what belongs to this login (master_portal,
// master_portal_students in add_master_centers.sql).
export default function MasterPortal({ page }) {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const urlSuper = params.get('super') || 'all'
  const urlCenter = params.get('center') || 'all'
  const urlQ = params.get('q') || ''
  const [data, setData] = useState(null)
  const [students, setStudents] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    let off = false
    Promise.all([supabase.rpc('master_portal'), supabase.rpc('master_portal_students')]).then(([a, b]) => {
      if (off) return
      const e = a.error || b.error
      if (e) setError(e.message)
      else if (!a.data) setError('This Master Center login is not active. Please contact the university.')
      setData(a.data || { supers: [], centers: [] })
      setStudents(b.data || [])
    })
    return () => { off = true }
  }, [])

  const count = useMemo(() => {
    const n = {}
    for (const s of students) n[s.center_id] = (n[s.center_id] || 0) + 1
    return n
  }, [students])

  if (!data) return <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>

  const centersOf = id => data.centers.filter(c => c.super_id === id)
  const studentsOf = id => (count[id] || 0) + centersOf(id).reduce((n, c) => n + (count[c.id] || 0), 0)
  const cards = [
    ['Super Centers', data.supers.length, Star, 'bg-purple-500', '/master/super-centers'],
    ['Centers', data.centers.length, Building2, 'bg-indigo-500', '/master/centers'],
    ['Students', students.length, Users, 'bg-blue-500', '/master/students'],
    ['Approved Students', students.filter(s => s.status === 'Approved').length, UserCheck, 'bg-emerald-600', '/master/students'],
  ]

  return (
    <div className="p-6">
      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-4 text-sm text-red-700">{error}</div>}

      {page === 'dashboard' && (
        <>
          <PageHeader title="Master Center Dashboard" subtitle={data.me?.name} />
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 mb-6">
            {cards.map(([label, value, Icon, color, to]) => (
              <button key={label} type="button" onClick={() => navigate(to)}
                className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5 flex items-center gap-4 text-left hover:border-[#933d18]/30 transition-colors">
                <span className={`w-12 h-12 rounded-xl flex items-center justify-center ${color}`}><Icon size={22} className="text-white" /></span>
                <span>
                  <span className="block text-2xl font-bold text-gray-900">{value}</span>
                  <span className="block text-sm text-gray-500">{label}</span>
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {(page === 'dashboard' || page === 'supers') && (
        <>
          {page === 'supers' && <PageHeader title={TITLES.supers} subtitle={`${data.supers.length} super centers`} />}
          <Table>
            <Thead><tr><Th>#</Th><Th>Super Center</Th><Th>Code</Th><Th>Contact Person</Th><Th>Phone</Th><Th>Centers</Th><Th>Students</Th><Th>Status</Th></tr></Thead>
            <Tbody>
              {data.supers.length === 0 ? (
                <Tr><Td colSpan={8} className="text-center text-gray-400 py-12">No super centers under you yet</Td></Tr>
              ) : data.supers.map((s, i) => (
                <Tr key={s.id}>
                  <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
                  <Td className="font-semibold text-gray-900">{s.name}</Td>
                  <Td className="font-mono text-xs text-gray-500">{s.code || '—'}</Td>
                  <Td className="text-gray-500">{s.contact || '—'}</Td>
                  <Td className="text-gray-500">{s.phone || '—'}</Td>
                  <Td><CountLink n={centersOf(s.id).length} onClick={() => navigate(`/master/centers?super=${s.id}`)} /></Td>
                  <Td><CountLink n={studentsOf(s.id)} onClick={() => navigate(`/master/students?super=${s.id}`)} /></Td>
                  <Td><Badge status={s.status?.toLowerCase()}>{s.status || 'Pending'}</Badge></Td>
                </Tr>
              ))}
            </Tbody>
          </Table>
        </>
      )}

      {/* Keyed by the address, so a link from another page starts with its filter. */}
      {page === 'centers' && <Centers key={params.toString()} data={data} count={count} startSuper={urlSuper} navigate={navigate} />}
      {page === 'students' && <Students key={params.toString()} data={data} students={students} startSuper={urlSuper} startCenter={urlCenter} startQ={urlQ} />}
    </div>
  )
}

function CountLink({ n, onClick }) {
  return <button type="button" onClick={onClick} disabled={!n} className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-blue-700 enabled:hover:bg-blue-100 disabled:bg-gray-50 disabled:text-gray-400">{n}</button>
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <div className="relative flex-1 min-w-[220px] max-w-sm">
      <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        className="w-full pl-9 pr-4 py-2.5 bg-white border border-gray-200 rounded-xl text-sm focus:outline-none focus:border-[#933d18]" />
    </div>
  )
}

function Centers({ data, count, startSuper, navigate }) {
  const [superId, setSuperId] = useState(startSuper)
  const [search, setSearch] = useState('')
  const superName = Object.fromEntries(data.supers.map(s => [s.id, s.name]))
  const q = search.trim().toLowerCase()
  const rows = data.centers.filter(c => (superId === 'all' || c.super_id === superId)
    && (!q || [c.name, c.code, c.contact, c.phone, c.city, superName[c.super_id]].some(v => String(v || '').toLowerCase().includes(q))))
  return (
    <>
      <PageHeader title={TITLES.centers} subtitle={`${rows.length} centers`}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search centers..." />
        <select value={superId} onChange={e => setSuperId(e.target.value)} className={selectCls}>
          <option value="all">All Super Centers</option>
          {data.supers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </PageHeader>
      <Table>
        <Thead><tr><Th>#</Th><Th>Center</Th><Th>Code</Th><Th>Super Center</Th><Th>Contact Person</Th><Th>Phone</Th><Th>City</Th><Th>Students</Th><Th>Status</Th></tr></Thead>
        <Tbody>
          {rows.length === 0 ? (
            <Tr><Td colSpan={9} className="text-center text-gray-400 py-12">No centers found</Td></Tr>
          ) : rows.map((c, i) => (
            <Tr key={c.id}>
              <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
              <Td className="font-semibold text-gray-900">{c.name}</Td>
              <Td className="font-mono text-xs text-gray-500">{c.code || '—'}</Td>
              <Td className="text-gray-500 text-sm">{superName[c.super_id] || '—'}</Td>
              <Td className="text-gray-500">{c.contact || '—'}</Td>
              <Td className="text-gray-500">{c.phone || '—'}</Td>
              <Td className="text-gray-500 text-xs">{c.city || '—'}</Td>
              <Td><CountLink n={count[c.id] || 0} onClick={() => navigate(`/master/students?center=${c.id}`)} /></Td>
              <Td><Badge status={c.status?.toLowerCase()}>{c.status || 'Pending'}</Badge></Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </>
  )
}

function Students({ data, students, startSuper, startCenter, startQ }) {
  const [superId, setSuperId] = useState(startSuper)
  const [centerId, setCenterId] = useState(startCenter)
  const [stage, setStage] = useState('All')
  const [search, setSearch] = useState(startQ)
  const byId = useMemo(() => Object.fromEntries([...data.supers, ...data.centers].map(c => [c.id, c])), [data])
  const q = search.trim().toLowerCase()
  const rows = students.filter(s => {
    const c = byId[s.center_id]
    if (superId !== 'all' && s.center_id !== superId && c?.super_id !== superId) return false
    if (centerId !== 'all' && s.center_id !== centerId) return false
    if (stage !== 'All' && stageOf(s) !== stage) return false
    return !q || [s.name, s.father, s.mobile, s.enrollment_no, s.admission_number, s.program, c?.name].some(v => String(v || '').toLowerCase().includes(q))
  })
  const centerChoices = data.centers.filter(c => superId === 'all' || c.super_id === superId)
  return (
    <>
      <PageHeader title={TITLES.students} subtitle={`${rows.length} students`}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search name, mobile, enrollment no..." />
        <select value={superId} onChange={e => { setSuperId(e.target.value); setCenterId('all') }} className={selectCls}>
          <option value="all">All Super Centers</option>
          {data.supers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select value={centerId} onChange={e => setCenterId(e.target.value)} className={selectCls}>
          <option value="all">All Centers</option>
          {centerChoices.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </PageHeader>
      <div className="flex flex-wrap gap-1.5 mb-4">
        {['All', ...STAGES].map(s => (
          <button key={s} type="button" onClick={() => setStage(s)}
            className={`px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${stage === s ? 'bg-[#933d18] text-white border-[#933d18]' : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'}`}>{s}</button>
        ))}
      </div>
      <Table stickyScroll>
        <Thead><tr><Th>#</Th><Th>Student Name</Th><Th>Enrollment No</Th><Th>Application No</Th><Th>Program</Th><Th>Session</Th><Th>Center</Th><Th>Mobile</Th><Th>Entered On</Th><Th>Status</Th></tr></Thead>
        <Tbody>
          {rows.length === 0 ? (
            <Tr><Td colSpan={10} className="text-center text-gray-400 py-12">No students found</Td></Tr>
          ) : rows.map((s, i) => (
            <Tr key={s.id}>
              <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
              <Td>
                <p className="font-semibold text-gray-900">{s.name}</p>
                {s.father && <p className="text-xs text-gray-400 mt-0.5">{s.father}</p>}
              </Td>
              <Td className="font-mono text-xs text-gray-700">{s.enrollment_no || '—'}</Td>
              <Td className="font-mono text-xs text-gray-700">{s.admission_number || '—'}</Td>
              <Td className="text-gray-500 text-xs min-w-[150px]">{s.program || '—'}</Td>
              <Td className="text-gray-500 text-xs">{s.session || '—'}</Td>
              <Td className="text-gray-500 text-xs min-w-[130px]">{byId[s.center_id]?.name || '—'}</Td>
              <Td className="text-gray-500">{s.mobile || '—'}</Td>
              <Td className="text-gray-400 text-xs">{formatDate(s.created_at)}</Td>
              <Td><Badge status={{ Approved: 'approved', Rejected: 'rejected', Hold: 'hold' }[stageOf(s)] || 'pending'}>{stageOf(s)}</Badge></Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
    </>
  )
}
