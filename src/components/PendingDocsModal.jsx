import { useCallback, useEffect, useState } from 'react'
import Button from './ui/Button'
import Modal from './ui/Modal'
import DateInput from './ui/DateInput'
import { Labeled, FilePick, Choice, Notice, fieldCls } from './ui/FormBits'
import { formatDate } from '../utils/formatDate'
import {
  PENDING_DOCS, docsStillPending, pendingDocLabel, fetchPendingDocs, submitPendingDoc, receivePendingDoc, uploadFile, todayLocal,
  sentText, receivedText, receiveError,
} from '../utils/certificates'

const STATUS = {
  Pending: 'bg-amber-50 text-amber-700', Received: 'bg-emerald-50 text-emerald-700', Rejected: 'bg-red-50 text-red-700',
}

const BLANK = {
  document: '', hard: null, delivery: '', docket: '', courier: '', postedOn: '', toAddress: '', givenTo: '', givenOn: '', location: '', remarks: '',
}

function useSent(student, token) {
  const [info, setInfo] = useState(null)
  const [err, setErr] = useState('')
  const id = student?.id
  const load = useCallback(() => fetchPendingDocs({ student: { id }, token }).then(setInfo).catch(e => setErr(e.message)), [id, token])
  useEffect(() => { load() }, [load])
  return { info, err, load }
}

const optionText = (info, key, label) => {
  const p = info.sent.find(x => x.document === key)
  if (p?.status === 'Pending') return `${label} — sent, waiting`
  return info.on_record.includes(key) ? `${label} — scan on record` : label
}

function SentList({ info }) {
  if (!info.sent.length) return null
  return (
    <div className="border-t border-gray-100 pt-4 mt-4">
      <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-2">Sent so far</p>
      <div className="space-y-2">
        {info.sent.map(p => (
          <div key={p.id} className="flex items-start justify-between gap-3 bg-gray-50 rounded-xl px-3 py-2">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-800">{pendingDocLabel(p.document)}</p>
              <p className="text-[11px] text-gray-500">{formatDate(p.created_at)} · {sentText(p)}</p>
              {receivedText(p) && <p className="text-[11px] text-gray-600 mt-0.5">{receivedText(p)}</p>}
              {p.status === 'Rejected' && p.admin_remarks && <p className="text-[11px] text-red-600 mt-0.5">{p.admin_remarks}</p>}
            </div>
            <span className={`text-[10px] font-bold px-2 py-1 rounded-lg shrink-0 ${STATUS[p.status]}`}>{p.status}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// Center login and student portal: send a document in — a scan, or a scan and
// the hard copy. Only the documents still pending are offered. The Document Dept.
// marks what it received.
export default function PendingDocsModal({ student, token, onClose }) {
  const { info, err: loadErr, load } = useSent(student, token)
  const [f, setF] = useState(BLANK)
  const [scan, setScan] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')
  const put = (k, v) => { setF(p => ({ ...p, [k]: v })); setErr(''); setDone('') }
  const pending = info ? docsStillPending(info) : []
  // The scan is already there: what is left to send is the hard copy.
  const choose = k => { put('document', k); if (pending.find(d => d[0] === k)?.[2]) put('hard', true) }

  async function submit() {
    setErr('')
    if (!f.document) { setErr('Choose the document.'); return }
    if (f.hard == null) { setErr('Choose Scan, or Scan and Hard Copy.'); return }
    if (!scan) { setErr('Upload the scan of the document.'); return }
    if (f.hard && !f.delivery) { setErr('Choose By Post or In Hand.'); return }
    if (f.hard && f.delivery === 'POST' && !f.docket.trim()) { setErr('Enter the docket number.'); return }
    if (f.hard && f.delivery === 'POST' && !f.courier.trim()) { setErr('Enter the courier name.'); return }
    if (f.hard && f.delivery === 'POST' && !f.postedOn) { setErr('Enter the date of post.'); return }
    if (f.hard && f.delivery === 'POST' && f.postedOn > todayLocal()) { setErr('The date of post cannot be in the future.'); return }
    if (f.hard && f.delivery === 'POST' && !f.toAddress.trim()) { setErr('Enter the address it was sent to.'); return }
    if (f.hard && f.delivery === 'HAND' && (!f.givenTo.trim() || !f.givenOn)) { setErr('Enter the name of the person it was given to and the date.'); return }
    if (f.hard && f.delivery === 'HAND' && !f.location.trim()) { setErr('Enter the location where it was given.'); return }
    setBusy(true)
    try {
      await submitPendingDoc({ student, token }, { ...f, scan: await uploadFile('doc', scan) })
      setDone(`${pendingDocLabel(f.document)} sent to the Document Department.`)
      setF(BLANK); setScan(null)
      await load()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  return (
    <Modal isOpen onClose={onClose} title={`Pending Documents — ${student.student_name || ''}`} size="lg">
      {!info ? (loadErr ? <Notice>{loadErr}</Notice> : <p className="text-sm text-gray-400 py-6 text-center">Loading…</p>) : (
        <div className="space-y-4">
          {done && <Notice tone="ok">{done}</Notice>}
          {!pending.length && <Notice tone="ok">No document is pending{info.sent.some(p => p.status === 'Pending') ? ' to be sent — the Document Department is checking what was sent' : ''}.</Notice>}
          {pending.length > 0 && (<>
          <Labeled label={`Pending Document (${pending.length})`} required>
            <select className={fieldCls} value={f.document} onChange={e => choose(e.target.value)}>
              <option value="">Choose the document</option>
              {pending.map(([k, l, hardOnly]) => <option key={k} value={k}>{hardOnly ? `${l} — hard copy pending` : l}</option>)}
            </select>
          </Labeled>
          <div className="grid grid-cols-2 gap-2">
            <Choice on={f.hard === false} onClick={() => put('hard', false)} title="Scan" text="Upload the scanned copy" />
            <Choice on={f.hard === true} onClick={() => put('hard', true)} title="Scan and Hard Copy" text="Upload the scan and send the original" />
          </div>
          {f.hard != null && <Labeled label="Scan of the document" required><FilePick file={scan} onPick={x => { setScan(x); setErr('') }} /></Labeled>}
          {f.hard && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <Choice on={f.delivery === 'POST'} onClick={() => put('delivery', 'POST')} title="By Post" text="Sent by post or courier" />
                <Choice on={f.delivery === 'HAND'} onClick={() => put('delivery', 'HAND')} title="In Hand" text="Given to a person" />
              </div>
              {f.delivery === 'POST' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Labeled label="Docket No." required><input className={fieldCls} value={f.docket} onChange={e => put('docket', e.target.value)} /></Labeled>
                    <Labeled label="Courier Name" required><input className={fieldCls} maxLength={100} value={f.courier} onChange={e => put('courier', e.target.value)} /></Labeled>
                    <Labeled label="Date of Post" required><DateInput value={f.postedOn} onChange={e => put('postedOn', e.target.value)} /></Labeled>
                  </div>
                  <Labeled label="To Address" required><textarea className={fieldCls} rows={2} maxLength={500} value={f.toAddress} onChange={e => put('toAddress', e.target.value)} /></Labeled>
                </>
              )}
              {f.delivery === 'HAND' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Labeled label="Given To (Name)" required><input className={fieldCls} value={f.givenTo} onChange={e => put('givenTo', e.target.value)} /></Labeled>
                  <Labeled label="Date" required><DateInput value={f.givenOn} onChange={e => put('givenOn', e.target.value)} /></Labeled>
                  <Labeled label="Location" required><input className={fieldCls} maxLength={200} value={f.location} onChange={e => put('location', e.target.value)} /></Labeled>
                </div>
              )}
            </>
          )}
          {err && <Notice>{err}</Notice>}
          <div className="flex justify-end"><Button onClick={submit} disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</Button></div>
          </>)}
          <SentList info={info} />
        </div>
      )}
    </Modal>
  )
}

// What was received, ticked: Scan and / or Hard copy with who received it and
// when. Shared by the Students list and the Document Dept.
export function ReceiveFields({ v, set, via }) {
  const tick = (k, label) => (
    <label className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-bold cursor-pointer ${v[k] ? 'border-[#933d18] bg-[#933d18]/5 text-[#933d18]' : 'border-gray-200 text-gray-700'}`}>
      <input type="checkbox" className="w-4 h-4 accent-[#933d18]" checked={!!v[k]} onChange={e => set({ [k]: e.target.checked })} /> {label}
    </label>
  )
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">{tick('scan', 'Scan')}{tick('hard', 'Hard Copy')}</div>
      {v.hard && (
        <>
          {via && (
            <div className="grid grid-cols-2 gap-2">
              <Choice on={v.via === 'HAND'} onClick={() => set({ via: 'HAND' })} title="In Hand" />
              <Choice on={v.via === 'COURIER'} onClick={() => set({ via: 'COURIER' })} title="By Courier" />
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Labeled label="Receiver Name" required><input className={fieldCls} value={v.receiver} onChange={e => set({ receiver: e.target.value })} /></Labeled>
            <Labeled label="Date" required><DateInput value={v.receivedOn} onChange={e => set({ receivedOn: e.target.value })} /></Labeled>
          </div>
        </>
      )}
    </div>
  )
}
// Students list → Action: the office records a document it has received itself.
export function OfficePendingDocsModal({ student, onClose, onDone }) {
  const { info, err: loadErr, load } = useSent(student)
  const blank = { scan: false, hard: false, receiver: '', receivedOn: todayLocal() }
  const [document, setDocument] = useState('')
  const [v, setV] = useState(blank)
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [done, setDone] = useState('')

  async function submit() {
    const bad = !document ? 'Choose the document.' : receiveError(v)
    setErr(bad)
    if (bad) return
    setBusy(true)
    try {
      await receivePendingDoc({ ...v, student: student.id, document, scanUrl: v.scan && file ? await uploadFile('doc', file) : null })
      setDone(`${pendingDocLabel(document)} recorded.`)
      setDocument(''); setV(blank); setFile(null)
      await load()
      onDone?.()
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  return (
    <Modal isOpen onClose={onClose} title={`Pending Documents — ${student.student_name}`} size="lg">
      {!info ? (loadErr ? <Notice>{loadErr}</Notice> : <p className="text-sm text-gray-400 py-6 text-center">Loading…</p>) : (
        <div className="space-y-4">
          {done && <Notice tone="ok">{done}</Notice>}
          <Labeled label="Document" required>
            <select className={fieldCls} value={document} onChange={e => { setDocument(e.target.value); setErr(''); setDone('') }}>
              <option value="">Choose the document</option>
              {PENDING_DOCS.map(([k, l]) => <option key={k} value={k}>{optionText(info, k, l)}</option>)}
            </select>
          </Labeled>
          <ReceiveFields v={v} set={x => { setV(p => ({ ...p, ...x })); setErr(''); setDone('') }} />
          {v.scan && <Labeled label="Scan file (optional)"><FilePick file={file} onPick={setFile} /></Labeled>}
          {err && <Notice>{err}</Notice>}
          <div className="flex justify-end"><Button onClick={submit} disabled={busy}>{busy ? 'Submitting…' : 'Submit'}</Button></div>
          <SentList info={info} />
        </div>
      )}
    </Modal>
  )
}
