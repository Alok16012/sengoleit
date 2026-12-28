import { useEffect, useState } from 'react'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import ExportButtons from '../../components/ExportButtons'
import DateRange from '../../components/ui/DateRange'
import { Search } from 'lucide-react'
import { approvedPayments } from '../../utils/allPayments'
import { inDateRange, dateRangeText } from '../../utils/dateRange'
import { fetchApplications } from '../../utils/certificates'
import { formatDate } from '../../utils/formatDate'
import { useAuth } from '../../context/AuthContext'

const TABS = [
  ['all', 'All', null], ['recharge', 'Recharge', 'Recharge'],
  ['approval_code', 'Approval Code', 'Approval Code'], ['center_applications', 'Center Applications', 'Center Application'],
  ['other_certificate', 'Other Certificate', 'Other Certificate'],
]
const money = n => `₹${Number(n || 0).toLocaleString('en-IN')}`
const TONE = { Recharge: 'bg-blue-50 text-blue-700', 'Approval Code': 'bg-emerald-50 text-emerald-700', 'Center Application': 'bg-purple-50 text-purple-700', 'Other Certificate': 'bg-amber-50 text-amber-700' }

// Account Dept → All Payment: every approved payment, together or by kind.
export default function AllPayments({ recharges, codes, centers }) {
  const { mayTab } = useAuth()
  const tabs = TABS.filter(([k]) => mayTab('account_dept', 'all_payments', k))
  const [tab, setTab] = useState(tabs[0]?.[0] || 'all')
  const [search, setSearch] = useState('')
  const [range, setRange] = useState({ from: '', to: '' })

  // Certificates paid for through Apply Now.
  const [certificates, setCertificates] = useState([])
  useEffect(() => { fetchApplications().then(({ data }) => setCertificates(data || [])) }, [])

  const all = approvedPayments({ recharges, codes, centers, certificates })
  const q = search.trim().toLowerCase()
  const scoped = all.filter(p => inDateRange(p.date && `${p.date}T12:00:00`, range)
    && (!q || [p.center, p.code, p.superCenter, p.ref, p.note].filter(Boolean).join(' ').toLowerCase().includes(q)))
  // Under All, money that appears twice (a registration fee also put into the
  // wallet, or paid by an approval code) is listed once.
  const inTab = (key) => { const type = TABS.find(([k]) => k === key)[2]; return scoped.filter(p => (type ? p.type === type : !p.repeat)) }
  const rows = inTab(tab)
  const total = rows.reduce((a, p) => a + p.amount, 0)
  const label = TABS.find(([k]) => k === tab)[1]

  return (
    <>
      <div className="flex items-center justify-between gap-3 flex-wrap mb-4">
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit max-w-full overflow-x-auto">
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold whitespace-nowrap transition-all ${tab === k ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'}`}>
              {l} <span className="ml-1 text-xs text-gray-400">({inTab(k).length})</span>
            </button>
          ))}
        </div>
        <ExportButtons title={`All Payment — ${label}`} filename={`all-payment-${tab}`} rows={rows}
          meta={[`Total: ${money(total)}`, ...(q ? [`Search: ${search}`] : []), ...dateRangeText('Paid', range)]}
          columns={[
            { header: 'Payment', value: p => p.type },
            { header: 'Center', value: p => p.center || '' },
            { header: 'Center Code', value: p => p.code || '' },
            { header: 'Super Center', value: p => p.superCenter || '' },
            { header: 'Approved Amount', value: p => p.amount, pdfValue: p => money(p.amount) },
            { header: 'UTR / Transaction ID', value: p => p.ref || '' },
            { header: 'Payment Date', value: p => (p.date ? formatDate(p.date) : '') },
            { header: 'Details', value: p => p.note || '' },
          ]} />
      </div>
      <div className="flex flex-wrap items-end gap-3 mb-4">
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search center, student, UTR..."
            className="pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm w-72 focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white" />
        </div>
        <DateRange label="Paid From" value={range} onChange={setRange} />
        <div className="ml-auto bg-[#933d18]/5 rounded-xl px-4 py-2 text-right">
          <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400">Total approved</p>
          <p className="text-lg font-black text-[#933d18]">{money(total)}</p>
        </div>
      </div>
      <Table stickyScroll>
        <Thead>
          <tr><Th>#</Th><Th>Payment</Th><Th>Center</Th><Th>Super Center</Th><Th>Approved Amount</Th><Th>UTR / Transaction ID</Th><Th>Payment Date</Th><Th>Details</Th><Th>Slip</Th></tr>
        </Thead>
        <Tbody>
          {rows.length === 0 ? (
            <Tr><Td colSpan={9} className="text-center text-gray-400 py-12">No approved payments{q || range.from || range.to ? ' match these filters' : ''}</Td></Tr>
          ) : rows.map((p, i) => (
            <Tr key={p.id}>
              <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
              <Td><span className={`text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${TONE[p.type]}`}>{p.type}</span></Td>
              <Td><p className="font-semibold text-gray-900">{p.center || '—'}</p>{p.code && <p className="text-xs text-gray-400">{p.code}</p>}</Td>
              <Td className="text-gray-600 text-xs">{p.superCenter || '—'}</Td>
              <Td className="font-bold text-gray-900 whitespace-nowrap">{money(p.amount)}</Td>
              <Td className="font-mono text-xs text-gray-700">{p.ref || '—'}</Td>
              <Td className="text-gray-500 text-xs whitespace-nowrap">{p.date ? formatDate(p.date) : '—'}</Td>
              <Td className="text-gray-500 text-xs max-w-[240px] whitespace-normal break-words">{p.note || '—'}</Td>
              <Td>{p.slip ? <a href={p.slip} target="_blank" rel="noreferrer" className="text-[#933d18] text-xs font-semibold underline">View</a> : <span className="text-gray-300 text-xs">—</span>}</Td>
            </Tr>
          ))}
        </Tbody>
      </Table>
      <p className="text-xs text-gray-500 mt-4">Showing <b className="text-gray-700">{rows.length}</b> approved payments</p>
    </>
  )
}
