import { useEffect, useState } from 'react'
import Modal from './ui/Modal'
import { FileText, Paperclip, Truck } from 'lucide-react'
import { formatDate } from '../utils/formatDate'
import { fetchResultsForMany } from '../utils/semesterResults'
import { fetchPrintedDocs, openStatementOfGrades, openFinalCertificate } from '../utils/printedDocs'
import { DOC_LABEL } from '../utils/printDocs'

// What went to a student by courier, packet by packet: each document opens as
// the sheet the Exam Section printed (to view, print or save as PDF), and the
// courier's receipts open as uploaded — the same ones the centre sees.
export default function CourierDocsModal({ student, entry, onClose }) {
  const [results, setResults] = useState(null)   // null while reading
  const [printed, setPrinted] = useState([])
  const [opening, setOpening] = useState('')

  useEffect(() => {
    let off = false
    Promise.all([fetchResultsForMany([student.id]), fetchPrintedDocs([student.id])]).then(([byKey, docs]) => {
      if (off) return
      setPrinted(docs[student.id] || [])
      setResults(Object.values(byKey || {}).filter(r => r.status && r.status !== 'Pending'))
    }).catch(() => { if (!off) setResults([]) })
    return () => { off = true }
  }, [student.id])

  // One entry per sheet: a Marksheet is one per semester sent.
  const sheetsOf = c => c.types.flatMap(t => {
    if (t === 'Marksheet') {
      return (c.sems.length ? [...c.sems].sort((a, b) => a - b) : [null]).map(n => ({
        key: `M${n}`, label: n ? `Marksheet — Sem ${n}` : 'Marksheet',
        result: n && results?.find(r => Number(r.semester) === Number(n)),
      }))
    }
    const type = t.toUpperCase()
    return [{
      key: t, label: DOC_LABEL[type] || (t === 'Other' ? c.docs.split(', ').find(x => x.startsWith('Other')) || t : t),
      record: printed.find(d => d.doc_type === type),
    }]
  })

  async function open(key, d) {
    setOpening(key)
    try {
      const err = d.result ? await openStatementOfGrades(student, d.result)
        : await openFinalCertificate(student, d.record, results)
      if (err) alert(err)
    } catch (e) { alert('Could not open the document: ' + (e.message || e)) }
    setOpening('')
  }

  return (
    <Modal isOpen onClose={onClose} size="lg" title={`Courier Documents — ${student.student_name}`}>
      <p className="text-xs text-gray-500 mb-3">{student.enrollment_no || '—'} · {student.programs?.program_name || ''}</p>
      <div className="space-y-3">
        {[...entry.couriers].reverse().map((c, i) => (
          <div key={`${c.id}-${i}`} className="border border-gray-200 rounded-xl p-4">
            <p className="text-sm font-bold text-gray-800 flex items-center gap-2 mb-2.5">
              <Truck size={14} className="text-[#933d18]" /> {c.date ? formatDate(c.date) : 'No date'}
              {c.tracking_no && <span className="text-xs font-normal text-gray-500">Tracking <span className="font-mono">{c.tracking_no}</span></span>}
            </p>
            <div className="flex flex-wrap gap-2">
              {results === null ? <span className="text-xs text-gray-400">Loading...</span> : sheetsOf(c).map(d => {
                const k = `${i}:${d.key}`
                return d.result || d.record ? (
                  <button key={k} onClick={() => open(k, d)} disabled={!!opening}
                    title="Open — print it or save it as PDF"
                    className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 disabled:opacity-50 transition-colors">
                    <FileText size={13} /> {opening === k ? 'Opening…' : d.label}
                  </button>
                ) : (
                  <span key={k} title="Not made in the Exam Section, so there is no sheet to open"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg bg-gray-100 text-gray-400">
                    <FileText size={13} /> {d.label} · no copy
                  </span>
                )
              })}
              {c.receipts.map((f, n) => (
                <a key={f.url} href={f.url} target="_blank" rel="noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-[#933d18]/8 text-[#933d18] hover:bg-[#933d18]/15 transition-colors">
                  <Paperclip size={13} /> Courier Receipt{c.receipts.length > 1 ? ` ${n + 1}` : ''}
                </a>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}
