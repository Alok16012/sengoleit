import { useEffect, useState } from 'react'
import Modal from './ui/Modal'
import { FileText, FolderDown, Eye } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { resolveStudentDocUrls } from '../utils/resolveStudentDocs'
import { generateAllDocumentsPDF, UPLOADED_DOCS } from '../utils/generateAllDocumentsPDF'
import { fetchResultsForMany } from '../utils/semesterResults'
import { fetchPrintedDocs, openPrintedDoc } from '../utils/printedDocs'
import { DOC_LABEL } from '../utils/printDocs'

function DocRow({ label, busy, onClick }) {
  return (
    <button type="button" onClick={onClick} disabled={busy}
      className="w-full flex items-center gap-3 px-4 py-2.5 text-left text-sm font-semibold text-gray-800 hover:bg-orange-50/40 disabled:opacity-50 transition-colors">
      <FileText size={15} className="text-[#933d18] shrink-0" />
      <span className="flex-1">{label}</span>
      <span className="inline-flex items-center gap-1 text-xs font-bold text-[#933d18]"><Eye size={13} /> {busy ? 'Opening…' : 'Open PDF'}</span>
    </button>
  )
}

// Every document of one student in one list, each opening as a printable sheet:
//   links     what the university issues from the Students list (form, ID card…)
//             — [{ label, onClick }], decided by the page
//   printed   what the Exam Section has printed (marksheets, certificates)
//   uploaded  what the student submitted
export default function StudentDocsModal({ student, links, showFiles, onClose }) {
  const [full, setFull] = useState(null)       // the row with signed file links
  const [printed, setPrinted] = useState([])
  const [results, setResults] = useState([])
  const [err, setErr] = useState('')
  const [opening, setOpening] = useState('')

  useEffect(() => {
    if (!showFiles) return
    let off = false
    Promise.all([
      supabase.from('students')
        .select('*, programs(program_name), academic_sessions(session_name), centers(center_name, center_code)')
        .eq('id', student.id).single()
        .then(({ data, error }) => { if (error) throw error; return resolveStudentDocUrls(data) }),
      fetchPrintedDocs([student.id]),
      fetchResultsForMany([student.id]),
    ]).then(([row, docs, byKey]) => {
      if (off) return
      setFull(row)
      setPrinted(docs[student.id] || [])
      setResults(Object.values(byKey || {}).filter(r => r.status && r.status !== 'Pending'))
    }).catch(e => { if (!off) setErr(e.message || String(e)) })
    return () => { off = true }
  }, [student.id, showFiles])

  async function openPrinted(d, key) {
    setOpening(key)
    try {
      const msg = await openPrintedDoc(student, d, results)
      if (msg) alert(msg)
    } catch (e) { alert('Could not open the document: ' + (e.message || e)) }
    setOpening('')
  }

  const uploaded = full ? UPLOADED_DOCS.filter(([f]) => full[f]) : []
  const missing = full ? [['photo_url', 'Photo'], ['signature_url', 'Signature'], ['aadhar_url', 'Aadhar'], ['tenth_marksheet_url', '10th Marksheet']].filter(([f]) => !full[f]) : []
  const box = 'border border-gray-200 rounded-xl overflow-hidden divide-y divide-gray-100'
  const head = 'text-[11px] font-bold uppercase tracking-wider text-gray-400 mb-1.5'

  return (
    <Modal isOpen onClose={onClose} size="lg" title={`Documents — ${student.student_name}`}>
      <p className="text-xs text-gray-500 mb-4">{student.enrollment_no || student.admission_number || '—'} · {student.programs?.program_name || ''}</p>
      <div className="space-y-5">
        {(links.length > 0 || printed.length > 0) && (
          <div>
            <p className={head}>Issued by the university</p>
            <div className={box}>
              {links.map(l => <DocRow key={l.label} label={l.label} onClick={l.onClick} />)}
              {printed.map(d => {
                const k = `${d.doc_type}:${d.semester}`
                return <DocRow key={k} busy={opening === k} onClick={() => openPrinted(d, k)}
                  label={d.doc_type === 'MARKSHEET' ? `Marksheet — Sem ${d.semester}` : DOC_LABEL[d.doc_type] || d.doc_type} />
              })}
            </div>
          </div>
        )}
        {showFiles && (
          <div>
            <div className="flex items-center justify-between gap-3">
              <p className={head}>Uploaded with the application</p>
              {uploaded.length > 1 && (
                <button type="button" onClick={() => generateAllDocumentsPDF(full)}
                  className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold text-white bg-[#933d18] hover:bg-[#7d3314] px-3 py-1.5 rounded-lg transition-colors">
                  <FolderDown size={13} /> All in one PDF
                </button>
              )}
            </div>
            {err ? <p className="text-sm text-red-600">Could not read the documents: {err}</p>
              : !full ? <p className="text-sm text-gray-400 py-4 text-center">Loading...</p>
                : uploaded.length ? (
                  <div className={box}>
                    {uploaded.map(([f, label]) => <DocRow key={f} label={label} onClick={() => generateAllDocumentsPDF(full, f)} />)}
                  </div>
                ) : <p className="text-sm text-gray-400">Nothing uploaded yet.</p>}
            {missing.length > 0 && <p className="text-xs text-red-600 mt-2">Not uploaded: {missing.map(([, l]) => l).join(', ')}</p>}
          </div>
        )}
      </div>
    </Modal>
  )
}
