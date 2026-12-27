import { Upload, CheckCircle2, AlertTriangle } from 'lucide-react'

// Small form pieces shared by the certificate and pending-document windows.
export const fieldCls = 'w-full px-3 py-2 border border-gray-200 rounded-xl text-sm bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15'

export function Labeled({ label, required, children }) {
  return (
    <label className="block">
      <span className="block text-[11px] font-semibold text-gray-500 mb-1">{label}{required && <span className="text-red-500"> *</span>}</span>
      {children}
    </label>
  )
}

export function FilePick({ file, onPick, text = 'Choose a photo or PDF', accept = 'image/jpeg,image/png,image/webp,application/pdf' }) {
  return (
    <label className={`flex items-center gap-2 px-3 py-2.5 border border-dashed rounded-xl text-sm cursor-pointer ${file ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-gray-300 text-gray-500 hover:border-[#933d18]/50'}`}>
      {file ? <CheckCircle2 size={15} className="shrink-0" /> : <Upload size={15} className="shrink-0" />}
      <span className="truncate">{file ? file.name : text}</span>
      <input type="file" className="sr-only" accept={accept}
        onChange={e => { onPick(e.target.files?.[0] || null); e.target.value = '' }} />
    </label>
  )
}

export function Choice({ on, onClick, title, text }) {
  return (
    <button type="button" onClick={onClick}
      className={`text-left rounded-xl border px-3 py-2.5 transition-colors ${on ? 'border-[#933d18] bg-[#933d18]/5' : 'border-gray-200 hover:border-[#933d18]/40'}`}>
      <span className={`block text-sm font-bold ${on ? 'text-[#933d18]' : 'text-gray-800'}`}>{title}</span>
      {text && <span className="block text-[11px] text-gray-500 mt-0.5">{text}</span>}
    </button>
  )
}

export function Notice({ tone = 'error', children }) {
  const c = tone === 'ok' ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
    : tone === 'warn' ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-red-50 border-red-200 text-red-700'
  return (
    <div className={`flex items-start gap-2 border rounded-xl p-3 text-sm ${c}`}>
      {tone === 'ok' ? <CheckCircle2 size={15} className="mt-0.5 shrink-0" /> : <AlertTriangle size={15} className="mt-0.5 shrink-0" />}
      <span>{children}</span>
    </div>
  )
}
