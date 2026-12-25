import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'

// One "Action" button that opens a row's actions as a list. The list is drawn
// on the page itself, not inside the table, whose edges would cut it off.
//   items: [{ label, icon, onClick, tone: 'danger', disabled, note }] — falsy
//   entries are skipped; `note` is the small line under a label.
const ROW = 38, NOTE = 15, WIDTH = 250

export default function ActionMenu({ items, label = 'Action' }) {
  const [at, setAt] = useState(null)
  const btn = useRef(null)
  const list = items.filter(Boolean)

  function toggle() {
    if (at) { setAt(null); return }
    const r = btn.current.getBoundingClientRect()
    const h = list.reduce((a, i) => a + ROW + (i.note ? NOTE : 0), 12)
    // Below the button, or above it when the screen ends first.
    const below = r.bottom + 4 + h <= window.innerHeight
    setAt({
      top: below ? r.bottom + 4 : Math.max(r.top - h - 4, 8),
      left: Math.max(Math.min(r.right - WIDTH, window.innerWidth - WIDTH - 8), 8),
    })
  }

  useEffect(() => {
    if (!at) return
    const close = () => setAt(null)
    const key = e => { if (e.key === 'Escape') close() }
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('keydown', key)
    }
  }, [at])

  if (!list.length) return <span className="text-gray-300 text-xs">—</span>
  return (
    <>
      <button ref={btn} type="button" onClick={toggle} aria-haspopup="menu" aria-expanded={!!at}
        className={`inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border whitespace-nowrap transition-colors ${at ? 'bg-[#933d18] text-white border-[#933d18]' : 'bg-white text-[#933d18] border-[#933d18]/30 hover:bg-[#933d18]/5'}`}>
        {label} <ChevronDown size={13} />
      </button>
      {at && createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setAt(null)} />
          <div role="menu" style={{ top: at.top, left: at.left, width: WIDTH, maxHeight: 'calc(100vh - 16px)' }}
            className="fixed z-50 bg-white rounded-xl shadow-xl border border-gray-200 py-1.5 overflow-y-auto">
            {list.map(i => (
              <button key={i.label} type="button" role="menuitem" disabled={i.disabled}
                onClick={() => { setAt(null); i.onClick?.() }}
                className={`w-full flex items-center gap-2.5 px-3.5 py-2 text-left text-sm font-medium transition-colors ${
                  i.disabled ? 'text-gray-400 cursor-default' : i.tone === 'danger' ? 'text-red-600 hover:bg-red-50' : 'text-gray-700 hover:bg-gray-50'}`}>
                <span className="shrink-0">{i.icon}</span>
                <span>{i.label}{i.note && <span className="block text-[11px] font-normal text-gray-400 leading-tight">{i.note}</span>}</span>
              </button>
            ))}
          </div>
        </>, document.body)}
    </>
  )
}
