import { useEffect, useState } from 'react'
import { Table, Thead, Tbody, Th, Td, Tr } from '../../components/ui/Table'
import Button from '../../components/ui/Button'
import Modal from '../../components/ui/Modal'
import ExportButtons from '../../components/ExportButtons'
import { Notice, fieldCls } from '../../components/ui/FormBits'
import { Search, CheckCircle, Eye } from 'lucide-react'
import { printApplicationForm } from '../../utils/applicationForm'
import { formatDate } from '../../utils/formatDate'
import { certTitle, detailLines, paidAfterIssue, rupees, errorText, decideCertificate, fetchApplications } from '../../utils/certificates'
import { useAuth } from '../../context/AuthContext'

const TABS = [['pending', 'To Verify', 'Pending'], ['approved', 'Approved', 'Approved'], ['rejected', 'Rejected', 'Rejected']]
const modeText = a => (a.payment_mode === 'BANK' ? 'Bank deposit' : a.payment_mode === 'QR' ? 'QR code' : Number(a.discount) > 0 ? 'Coupon' : 'No fee')

// Account Dept → Other Certificate: certificates applied for (Apply Now). The
// payment is checked here; an approved one goes to Exam Section → Print → Other.
export default function OtherCertificates({ onCount }) {
  const { may, mayTab } = useAuth()
  const tabs = TABS.filter(([k]) => mayTab('account_dept', 'other_certificates', k))
  const [tab, setTab] = useState(tabs[0]?.[0] || 'pending')
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(null)
  const [remarks, setRemarks] = useState('')
  const [busy, setBusy] = useState(false)
  const [modalErr, setModalErr] = useState('')

  const take = ({ data, error }) => {
    if (error) { setErr(errorText(error)); setRows([]); return }
    setRows(data || [])
    onCount?.((data || []).filter(a => a.status === 'Pending').length)
  }
  const load = () => fetchApplications().then(take)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchApplications().then(take) }, [])

  const q = search.trim().toLowerCase()
  const found = (rows || []).filter(a => !q || [a.students?.student_name, a.students?.enrollment_no, a.students?.mobile_no,
    a.centers?.center_name, a.centers?.center_code, a.utr_number, a.paid_by, certTitle(a)].filter(Boolean).join(' ').toLowerCase().includes(q))
  const inTab = k => found.filter(a => a.status === TABS.find(t => t[0] === k)[2])
  const list = inTab(tab)

  async function decide(approve) {
    if (!approve && !remarks.trim()) { setModalErr('Write why it is rejected.'); return }
    setBusy(true); setModalErr('')
    try {
      await decideCertificate(open.id, approve, remarks)
      setOpen(null)
      await load()
    } catch (e) { setModalErr(e.message) }
    setBusy(false)
  }

  if (!rows) return <div className="flex items-center justify-center py-20 text-gray-400 text-sm">Loading...</div>

  const detail = (l, v) => <div key={l}><p className="text-[11px] text-gray-400">{l}</p><p className="text-sm font-semibold text-gray-800 break-words">{v || '—'}</p></div>

  return (
    <>
      {err && <div className="mb-4"><Notice tone="warn">{err}</Notice></div>}
      <div className="flex flex-wrap items-center gap-3 mb-4">
        <div className="flex gap-1 bg-gray-100 p-1 rounded-xl w-fit">
          {tabs.map(([k, l]) => (
            <button key={k} onClick={() => setTab(k)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all ${tab === k ? 'bg-white text-[#933d18] shadow-sm border border-gray-200' : 'text-gray-500 hover:text-gray-700'}`}>
              {l} <span className="ml-1 text-xs text-gray-400">({inTab(k).length})</span>
            </button>
          ))}
        </div>
        <div className="relative">
          <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search student, center, UTR..."
            className="pl-9 pr-4 py-2.5 border border-gray-200 rounded-xl text-sm w-72 focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 bg-white" />
        </div>
        <div className="ml-auto">
          <ExportButtons title="Other Certificate" filename={`other-certificate-${tab}`} rows={list}
            columns={[
              { header: 'Student Name', value: a => a.students?.student_name || '' },
              { header: 'Enrollment No', value: a => a.students?.enrollment_no || '' },
              { header: 'Program', value: a => a.students?.programs?.program_name || '' },
              { header: 'Center', value: a => a.centers?.center_name || '' },
              { header: 'Certificate', value: certTitle },
              { header: 'Application Details', value: a => detailLines(a).join('; ') },
              { header: 'Issued On', value: a => (a.first_printed_at ? formatDate(a.first_printed_at) : '') },
              { header: 'Amount', value: a => Number(a.amount) || 0, pdfValue: a => rupees(a.amount) },
              { header: 'Discount', value: a => Number(a.discount) || 0, pdfValue: a => (Number(a.discount) > 0 ? rupees(a.discount) : '') },
              { header: 'Coupon Code', value: a => a.coupon_code || '' },
              { header: 'Paid By', value: a => a.paid_by || '' },
              { header: 'Mode', value: modeText },
              { header: 'UTR / Txn No', value: a => a.utr_number || '' },
              { header: 'Payment Date', value: a => (a.paid_on ? formatDate(a.paid_on) : '') },
              { header: 'Applied On', value: a => formatDate(a.created_at) },
              { header: 'Applied By', value: a => a.applied_by },
              { header: 'Verify By', value: a => a.decided_by || '' },
              { header: 'Verified On', value: a => (a.decided_at ? formatDate(a.decided_at) : '') },
              { header: 'Status', value: a => a.status },
              { header: 'Remarks', value: a => a.admin_remarks || '' },
            ]} />
        </div>
      </div>
      <Table stickyScroll>
        <Thead>
          <tr><Th>#</Th><Th>Student</Th><Th>Enrollment No</Th><Th>Center</Th><Th>Certificate</Th><Th>Amount</Th><Th>Paid By</Th><Th>UTR / Txn No</Th><Th>Payment Date</Th><Th>Slip</Th><Th>Applied</Th>{tab !== 'pending' && <Th>{tab === 'rejected' ? 'Rejected By' : 'Verify By'}</Th>}<Th>{tab === 'pending' ? 'Action' : 'Status'}</Th></tr>
        </Thead>
        <Tbody>
          {list.length === 0 ? (
            <Tr><Td colSpan={13} className="text-center text-gray-400 py-12">{q ? 'Nothing matches your search' : tab === 'pending' ? 'No certificate application is waiting' : 'Nothing here yet'}</Td></Tr>
          ) : list.map((a, i) => (
            <Tr key={a.id}>
              <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
              <Td><p className="font-semibold text-gray-900">{a.students?.student_name || '—'}</p><p className="text-xs text-gray-400">{a.students?.mobile_no || ''}</p></Td>
              <Td className="font-mono text-xs text-gray-500">{a.students?.enrollment_no || '—'}</Td>
              <Td><p className="text-xs text-gray-700">{a.centers?.center_name || '—'}</p>{a.centers?.center_code && <p className="text-[11px] text-gray-400">{a.centers.center_code}</p>}</Td>
              <Td className="font-semibold text-gray-800 whitespace-nowrap"><p>{certTitle(a)}</p>{paidAfterIssue(a) && <p className="text-[11px] font-normal text-emerald-700">Already issued {formatDate(a.first_printed_at)}</p>}<button type="button" onClick={() => printApplicationForm({ student: { id: a.student_id } }, a.certificate, a.id).catch(e => setErr(e.message))} className="text-[11px] font-semibold text-[#933d18] underline">Application Form</button></Td>
              <Td className="font-bold text-gray-900 whitespace-nowrap">{Number(a.amount) > 0 ? rupees(a.amount) : Number(a.discount) > 0 ? rupees(0) : 'Free'}{Number(a.discount) > 0 && <p className="text-[11px] font-normal text-emerald-700">{rupees(a.discount)} off · {a.coupon_code}</p>}</Td>
              <Td className="text-xs text-gray-600"><p>{a.paid_by || '—'}</p><p className="text-gray-400">{modeText(a)}</p></Td>
              <Td className="font-mono text-xs text-gray-700">{a.utr_number || '—'}</Td>
              <Td className="text-xs text-gray-500 whitespace-nowrap">{a.paid_on ? formatDate(a.paid_on) : '—'}</Td>
              <Td>{a.slip_url ? <a href={a.slip_url} target="_blank" rel="noreferrer" className="text-[#933d18] text-xs font-semibold underline">View</a> : <span className="text-gray-300 text-xs">—</span>}</Td>
              <Td className="text-xs text-gray-500 whitespace-nowrap"><p>{formatDate(a.created_at)}</p><p className="text-gray-400">by {a.applied_by}</p></Td>
              {a.status !== 'Pending' && <Td className="text-xs"><p className="font-semibold text-gray-700">{a.decided_by || '—'}</p><p className="text-gray-400 whitespace-nowrap">{formatDate(a.decided_at)}</p></Td>}
              <Td>
                {a.status === 'Pending' ? (
                  <Button size="sm" onClick={() => { setOpen(a); setRemarks(''); setModalErr('') }}>
                    {may('account_dept.other_certificates') ? <><CheckCircle size={13} /> Verify</> : <><Eye size={13} /> View</>}
                  </Button>
                ) : (
                  <div className="text-xs text-gray-500 max-w-[200px] whitespace-normal">
                    {a.status === 'Rejected' && <p className="text-red-600 font-semibold">Rejected</p>}
                    {a.status === 'Approved' && <p className={a.print_count > 0 ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>{a.print_count > 0 ? `Printed ${formatDate(a.first_printed_at)}` : 'Waiting in Print'}</p>}
                    {a.admin_remarks && <p className="text-gray-400">{a.admin_remarks}</p>}
                  </div>
                )}
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>

      <Modal isOpen={!!open} onClose={() => !busy && setOpen(null)} title="Verify Certificate Payment" size="lg">
        {open && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 bg-gray-50 rounded-xl p-4">
              {detail('Student', open.students?.student_name)}{detail('Enrollment No', open.students?.enrollment_no)}{detail('Course', open.students?.programs?.program_name)}
              {detail('Center', open.centers?.center_name)}{detail('Certificate', certTitle(open) + (paidAfterIssue(open) ? ` (already issued ${formatDate(open.first_printed_at)})` : ''))}{detail('Applied By', [open.applied_by, open.applied_name].filter(Boolean).join(' — '))}
              {detail('Amount', Number(open.discount) > 0 ? `${rupees(open.amount)} (fee ${rupees(Number(open.amount) + Number(open.discount))} − ${rupees(open.discount)} coupon ${open.coupon_code})` : Number(open.amount) > 0 ? rupees(open.amount) : 'Free')}{detail('Paid Through', modeText(open))}{detail('UTR / Txn No', open.utr_number)}
              {detail('Paid By', open.paid_by)}{detail('Payment Date', open.paid_on ? formatDate(open.paid_on) : '')}{detail('Remarks', open.remarks)}
            </div>
            {detailLines(open).length > 0 && (
              <div className="text-sm text-gray-700 border border-gray-200 rounded-xl p-3 space-y-1">{detailLines(open).map(l => <p key={l} className="break-words">{l}</p>)}</div>
            )}
            {open.slip_url && (/\.pdf$/i.test(open.slip_url)
              ? <a href={open.slip_url} target="_blank" rel="noreferrer" className="inline-block text-sm font-semibold text-[#933d18] underline">Open the payment slip (PDF)</a>
              : <a href={open.slip_url} target="_blank" rel="noreferrer"><img src={open.slip_url} alt="Payment slip" className="max-h-72 rounded-xl border border-gray-200 mx-auto" /></a>)}
            {may('account_dept.other_certificates') && (
              <>
                <input className={fieldCls} value={remarks} onChange={e => setRemarks(e.target.value)} placeholder="Remarks (required to reject)" />
                {modalErr && <Notice>{modalErr}</Notice>}
                <div className="flex justify-end gap-2">
                  <Button variant="danger" onClick={() => decide(false)} disabled={busy}>Reject</Button>
                  <Button variant="success" onClick={() => decide(true)} disabled={busy}>{busy ? 'Saving…' : paidAfterIssue(open) ? 'Verify Payment' : 'Verify & Send to Print'}</Button>
                </div>
              </>
            )}
          </div>
        )}
      </Modal>
    </>
  )
}
