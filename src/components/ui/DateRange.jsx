const cls = 'py-2.5 px-3 border border-gray-200 rounded-xl text-sm font-semibold text-gray-700 bg-white focus:outline-none focus:border-[#933d18] focus:ring-2 focus:ring-[#933d18]/15 w-full'

// From / To boxes for a list. value = { from, to }, 'YYYY-MM-DD' or ''.
export default function DateRange({ label = 'From', value, onChange }) {
  return (
    <div className="flex items-end gap-2">
      {[['from', label], ['to', 'To']].map(([k, text]) => (
        <label key={k} className="flex flex-col w-[148px] shrink-0">
          <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 mb-1 ml-1">{text}</span>
          <input type="date" value={value[k]} onChange={e => onChange({ ...value, [k]: e.target.value })} className={cls} />
        </label>
      ))}
      {(value.from || value.to) && (
        <button type="button" onClick={() => onChange({ from: '', to: '' })}
          className="py-2.5 text-xs font-bold text-gray-500 hover:text-[#933d18] underline whitespace-nowrap">Clear dates</button>
      )}
    </div>
  )
}
