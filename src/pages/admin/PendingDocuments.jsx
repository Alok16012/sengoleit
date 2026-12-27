import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import { Notice, fieldCls } from '../../components/ui/FormBits'
import { ReceiveFields } from '../../components/PendingDocsModal'
import { Search, CheckCircle } from 'lucide-react'
import { fetchAllRows } from '../../utils/fetchAllRows'
import { formatDate } from '../../utils/formatDate'
import { openDocUrl } from '../../utils/studentDocs'
import {
  pendingDocLabel, sentText, receivedText, receiveError, receivePendingDoc, rejectPendingDoc, errorText, todayLocal,
} from '../../utils/certificates'
import { useAuth } from '../../context/AuthContext'

const TABS = [['Pending', 'To Verify'], ['Received', 'Received'], ['Rejected', 'Rejected']]
const fetchSent = () => fetchAllRows(() => supabase.from('pending_document_submissions')
  .select('*, students(student_name, enrollment_no, admission_number, mobile_no), centers(center_name, center_code)')
  .order('created_at', { ascending: false }).order('id'))

// Document Dept → Pending Documents: papers sent in after admission, as a scan
// or as a scan and the hard copy. Ticked here once received.
export default function PendingDocuments({ onCount }) {
  const { may } = useAuth()
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState('Pending')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null)
  const [v, setV] = useState({})
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [modalErr, setModalErr] = useState('')

  const take = ({ data, error }) => {
    if (error) { setErr(errorText(error)); setRows([]); return }
    setRows(data || [])
    onCount?.((data || []).filter(p => p.status === 'Pending').length)
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchSent().then(take) }, [])

  const canVerify = may('document_dept.verify')
  const canReject = canVerify || may('document_dept.reject')
  const q = search.trim().toLowerCase()
  const found = (rows || []).filter(p => !q || [p.students?.student_name, p.students?.enrollment_no, p.students?.admission_number, p.students?.mobile_no,
    p.centers?.center_name, p.centers?.center_code, p.docket_no, p.courier_name, p.to_address, p.given_to, p.given_location, pendingDocLabel(p.document)].filter(Boolean).join(' ').toLowerCase().includes(q))
  const list = found.filter(p => p.status === tab)

  function start(p) {
    setOpen(p); setRemarks(''); setModalErr('')
    // What was accepted before stays ticked; the rest is for the office to tick.
    setV({ scan: !!p.scan_received_at, hard: false, via: p.delivery === 'HAND' ? 'HAND' : p.delivery === 'POST' ? 'COURIER' : '', receiver: '', receivedOn: todayLocal() })
  }
  async function act(run) {
    setBusy(true); setModalErr('')
    try { await run(); setOpen(null); take(await fetchSent()) } catch (e) { setModalErr(e.message) }
    setBusy(false)
  }
  function receive() {
    const bad = receiveError(v, true)
    if (bad) { setModalErr(bad); return }
    act(() => receivePendingDoc({ ...v, id: open.id, remarks }))
  }
  function reject() {
    if (!remarks.trim()) { setModalErr('Write why it is rejected.'); return }
    act(() => rejectPendingDoc(open.id, remarks))
  }

  if (!rows) return <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>

  return (
    <div>
      {err && <div className="mb-4"><Notice tone="warn">{err}</Notice></div>}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit">
          {TABS.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${tab === k ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'}`}>
              {l} <span className="ml-1 text-xs text-gray-400">({found.filter(p => p.status === k).length})</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student, center, docket no..."
            className="pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm w-72 focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white" />
        </div>
      </div>
      <Table stickyScroll>
        <Thead>
          <tr><Th>#</Th><Th>Student</Th><Th>Enrollment / App. No</Th><Th>Center</Th><Th>Document</Th><Th>Sent</Th><Th>Scan</Th><Th>Received</Th><Th>Submitted</Th><Th>{tab === 'Pending' ? 'Action' : 'Decision'}</Th></tr>
        </Thead>
        <Tbody>
          {list.length === 0 ? (
            <Tr><Td colSpan={10} className="text-center text-gray-400 py-12">{q ? 'Nothing matches your search' : tab === 'Pending' ? 'No document is waiting' : 'Nothing here yet'}</Td></Tr>
          ) : list.map((p, i) => (
            <Tr key={p.id}>
              <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
              <Td><p className="font-semibold text-gray-900">{p.students?.student_name || '—'}</p><p className="text-xs text-gray-400">{p.students?.mobile_no || ''}</p></Td>
              <Td className="font-mono text-xs text-gray-500">{p.students?.enrollment_no || p.students?.admission_number || '—'}</Td>
              <Td><p className="text-xs text-gray-700">{p.centers?.center_name || '—'}</p>{p.centers?.center_code && <p className="text-[11px] text-gray-400">{p.centers.center_code}</p>}</Td>
              <Td className="font-semibold text-gray-800 whitespace-nowrap">{pendingDocLabel(p.document)}</Td>
              <Td className="text-xs text-gray-600 max-w-[220px] whitespace-normal">{sentText(p)}</Td>
              <Td>{p.scan_url ? <button onClick={() => openDocUrl(p.scan_url)} className="text-[#933d18] text-xs font-semibold underline">View</button> : <span className="text-gray-300 text-xs">—</span>}</Td>
              <Td className="text-xs text-gray-600 max-w-[240px] whitespace-normal">{receivedText(p) || '—'}</Td>
              <Td className="text-xs text-gray-500 whitespace-nowrap"><p>{formatDate(p.created_at)}</p><p className="text-gray-400">by {p.submitted_by}</p></Td>
              <Td>
                {p.status === 'Pending'
                  ? (canReject ? <Button size="sm" onClick={() => start(p)}><CheckCircle size={13} /> Receive</Button> : <span className="text-gray-300 text-xs">—</span>)
                  : <div className="text-xs text-gray-500 max-w-[200px] whitespace-normal"><p>{formatDate(p.decided_at)}{p.decided_by ? ` · ${p.decided_by}` : ''}</p>{p.admin_remarks && <p className="text-gray-400">{p.admin_remarks}</p>}</div>}
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>

      <Modal isOpen={!!open} onClose={() => !busy && setOpen(null)} title="Receive Document" size="lg">
        {open && (
          <div className="space-y-4">
            <div className="bg-gray-50 rounded-xl p-4 text-sm">
              <p className="font-bold text-gray-900">{pendingDocLabel(open.document)} — {open.students?.student_name}</p>
              <p className="text-xs text-gray-500 mt-1">{sentText(open)}</p>
              {open.remarks && <p className="text-xs text-gray-500 mt-1">Remarks: {open.remarks}</p>}
              {receivedText(open) && <p className="text-xs text-emerald-700 mt-1">{receivedText(open)}</p>}
              {open.scan_url && <button onClick={() => openDocUrl(open.scan_url)} className="mt-2 text-xs font-semibold text-[#933d18] underline">View the scan</button>}
            </div>
            {canVerify && (
              <>
                <p className="text-xs font-semibold text-gray-500">Tick what has been received</p>
                <ReceiveFields v={v} set={x => { setV(p => ({ ...p, ...x })); setModalErr('') }} via />
                {open.with_hard_copy && !v.hard && <p className="text-xs text-amber-700">The hard copy has not been ticked — this stays under To Verify until it is received.</p>}
              </>
            )}
            <input className={fieldCls} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Remarks (required to reject)" />
            {modalErr && <Notice>{modalErr}</Notice>}
            <div className="flex justify-end gap-2">
              <Button variant="danger" onClick={reject} disabled={busy}>Reject</Button>
              {canVerify && <Button variant="success" onClick={receive} disabled={busy}>{busy ? 'Saving…' : 'Submit'}</Button>}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
