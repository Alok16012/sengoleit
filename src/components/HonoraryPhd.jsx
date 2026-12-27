import { useEffect, useState } from 'react'
import { Plus, Search, Printer, Pencil, Trash2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { fetchAllRows } from '../utils/fetchAllRows'
import { uploadFile, todayLocal } from '../utils/certificates'
import { resolveStudentDocUrls } from '../utils/resolveStudentDocs'
import { openHonoraryCertificate, HONORARY_TITLE } from '../utils/honoraryCertificate'
import { formatDate } from '../utils/formatDate'
import { Table, Thead, Tbody, Th, Td, Tr } from './ui/Table'
import { Labeled, FilePick, Notice, fieldCls } from './ui/FormBits'
import ExportButtons from './ExportButtons'
import DateInput from './ui/DateInput'
import Button from './ui/Button'
import Modal from './ui/Modal'

const problem = e => (/honorary_phds.*(does not exist|schema cache)|could not find the table/i.test(e.message || '')
  ? 'Honorary Ph.D. needs a database update — run add_honorary_phds.sql in Supabase → SQL Editor.'
  : /honorary_phds_certificate_no_key/.test(e.message || '') ? 'This certificate number is already used. Enter another, or leave it empty.' : e.message)

const fetchRows = () => fetchAllRows(() => supabase.from('honorary_phds').select('*').order('awarded_on', { ascending: false }).order('id'))
const signedPhoto = async url => (url ? (await resolveStudentDocUrls({ photo_url: url })).photo_url : '')

const blank = () => ({ full_name: '', mobile: '', award_title: HONORARY_TITLE, field: '', contribution: '', awarded_on: todayLocal(), certificate_no: '', photo_url: null })

// Research Dept → Honorary Ph.D.: people honoured with a doctorate, entered
// here directly — they are not students — and their certificate.
export default function HonoraryPhd({ canEdit }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')
  const [q, setQ] = useState('')
  const [f, setF] = useState(null)          // the form; f.id when editing
  const [photo, setPhoto] = useState(null)
  const [busy, setBusy] = useState(false)
  const [formErr, setFormErr] = useState('')

  const take = ({ data, error }) => { setErr(error ? problem(error) : ''); setRows(data || []) }
  useEffect(() => { fetchRows().then(take) }, [])

  const text = q.trim().toLowerCase()
  const list = (rows || []).filter(r => !text || [r.full_name, r.mobile, r.field, r.award_title, r.certificate_no].filter(Boolean).join(' ').toLowerCase().includes(text))

  const put = (k, v) => { setF(p => ({ ...p, [k]: v })); setFormErr('') }
  const open = r => { setF(r ? { ...blank(), ...Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v ?? ''])) } : blank()); setPhoto(null); setFormErr('') }

  async function save() {
    const bad = !f.full_name.trim() ? 'Enter the name.'
      : f.mobile && f.mobile.length !== 10 ? 'Enter a 10-digit mobile number.'
        : !f.award_title.trim() ? 'Enter the degree.'
          : !f.field.trim() ? 'Enter the subject / field.'
            : !f.awarded_on ? 'Enter the date of award.'
              : photo && !/^image\//.test(photo.type) ? 'The photo must be a JPG, PNG or WEBP picture.' : ''
    if (bad) { setFormErr(bad); return }
    setBusy(true); setFormErr('')
    try {
      const row = {
        full_name: f.full_name.trim(), mobile: f.mobile || null, award_title: f.award_title.trim(), field: f.field.trim(),
        contribution: f.contribution.trim() || null, awarded_on: f.awarded_on, certificate_no: f.certificate_no.trim() || null,
        photo_url: photo ? await uploadFile('honorary', photo) : f.photo_url || null,
      }
      const t = supabase.from('honorary_phds')
      const { data, error } = await (f.id ? t.update(row).eq('id', f.id) : t.insert(row)).select('id')
      if (error) throw new Error(problem(error))
      if (!data?.length) throw new Error('Not saved — your login may not have permission.')
      setF(null); take(await fetchRows())
    } catch (e) { setFormErr(e.message) }
    setBusy(false)
  }

  async function remove(r) {
    if (!confirm(`Delete ${r.full_name} (${r.certificate_no}) from Honorary Ph.D.?\n\nThis cannot be undone.`)) return
    const { data, error } = await supabase.from('honorary_phds').delete().eq('id', r.id).select('id')
    if (error || !data?.length) { alert(error ? problem(error) : 'Not deleted — your login may not have permission.'); return }
    take(await fetchRows())
  }

  async function print(r) {
    openHonoraryCertificate(r, await signedPhoto(r.photo_url))
  }

  if (!rows) return <p className="text-center text-gray-400 py-12 text-sm">Loading…</p>

  return (
    <div className="space-y-4">
      {err && <Notice tone="warn">{err}</Notice>}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name / mobile / field / certificate no..."
              className="pl-9 pr-3 py-2 border border-gray-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-[#933d18]/30 w-80" />
          </div>
          <ExportButtons title="Honorary Ph.D." filename="honorary-phd" rows={list} meta={q ? [`Search: ${q}`] : []}
            columns={[
              { header: 'Certificate No', value: r => r.certificate_no },
              { header: 'Name', value: r => r.full_name },
              { header: 'Mobile', value: r => r.mobile || '' },
              { header: 'Degree', value: r => r.award_title },
              { header: 'Subject / Field', value: r => r.field },
              { header: 'In Recognition Of', value: r => r.contribution || '' },
              { header: 'Date of Award', value: r => formatDate(r.awarded_on) },
            ]} />
        </div>
        {canEdit && <Button onClick={() => open(null)}><Plus size={15} /> Add Honorary Ph.D.</Button>}
      </div>

      <Table stickyScroll>
        <Thead><tr><Th>#</Th><Th>Name</Th><Th>Certificate No</Th><Th>Degree</Th><Th>Subject / Field</Th><Th>Date of Award</Th><Th>Actions</Th></tr></Thead>
        <Tbody>
          {list.length === 0 ? (
            <Tr><Td colSpan={7} className="text-center text-gray-400 py-12">{q ? 'Nothing matches your search' : 'No Honorary Ph.D. added yet'}</Td></Tr>
          ) : list.map((r, i) => (
            <Tr key={r.id}>
              <Td className="text-gray-400 text-xs w-10">{i + 1}</Td>
              <Td><p className="font-semibold text-gray-900">{r.full_name}</p><p className="text-xs text-gray-400">{r.mobile || ''}</p></Td>
              <Td className="font-mono text-xs text-gray-600 whitespace-nowrap">{r.certificate_no}</Td>
              <Td className="text-xs text-gray-600">{r.award_title}</Td>
              <Td className="text-sm text-gray-700">{r.field}</Td>
              <Td className="text-sm text-gray-600 whitespace-nowrap">{formatDate(r.awarded_on)}</Td>
              <Td>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="secondary" onClick={() => print(r)}><Printer size={13} /> Print</Button>
                  {canEdit && <button title="Edit" onClick={() => open(r)} className="p-1.5 rounded-lg text-gray-400 hover:text-[#933d18] hover:bg-gray-100"><Pencil size={14} /></button>}
                  {canEdit && <button title="Delete" onClick={() => remove(r)} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50"><Trash2 size={14} /></button>}
                </div>
              </Td>
            </Tr>
          ))}
        </Tbody>
      </Table>

      <Modal isOpen={!!f} onClose={() => !busy && setF(null)} title={f?.id ? 'Edit Honorary Ph.D.' : 'Add Honorary Ph.D.'} size="lg">
        {f && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Labeled label="Name (as it prints)" required><input className={fieldCls} maxLength={120} value={f.full_name} onChange={e => put('full_name', e.target.value)} /></Labeled>
              <Labeled label="Mobile No."><input className={fieldCls} inputMode="numeric" value={f.mobile} onChange={e => put('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} /></Labeled>
              <Labeled label="Degree" required><input className={fieldCls} maxLength={100} value={f.award_title} onChange={e => put('award_title', e.target.value)} /></Labeled>
              <Labeled label="Subject / Field" required><input className={fieldCls} maxLength={100} value={f.field} onChange={e => put('field', e.target.value)} placeholder="Social Work" /></Labeled>
              <Labeled label="Date of Award" required><DateInput value={f.awarded_on} onChange={e => put('awarded_on', e.target.value)} /></Labeled>
              <Labeled label="Certificate No."><input className={fieldCls} maxLength={50} value={f.certificate_no} onChange={e => put('certificate_no', e.target.value)} placeholder="Leave empty — given by itself" /></Labeled>
            </div>
            <Labeled label="In recognition of"><textarea className={fieldCls} rows={2} maxLength={300} value={f.contribution} onChange={e => put('contribution', e.target.value)} placeholder="distinguished contribution to the field" /></Labeled>
            <div>
              <p className="text-[11px] font-semibold text-gray-500 mb-1">Photo</p>
              <FilePick file={photo} accept="image/jpeg,image/png,image/webp" onPick={p => { setPhoto(p); setFormErr('') }}
                text={f.photo_url ? 'Photo on record — choose another to change it' : 'Choose a photo'} />
            </div>
            {formErr && <Notice>{formErr}</Notice>}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setF(null)} disabled={busy}>Cancel</Button>
              <Button onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save'}</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
