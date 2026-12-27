import { codeCenter } from '../utils/couponUsers'

// "Used For Center" of an approval code: the center it opened, or — while it is
// unused — the center code set aside for it.
export default function CodeCenter({ coupon, usedBy }) {
  const who = codeCenter(coupon, usedBy)
  if (!who) return <span className="text-gray-300">—</span>
  if (who.reserved) {
    return (
      <>
        <p className="font-mono font-bold text-gray-900 text-sm">{who.enrollment}</p>
        <span className="text-[10px] font-semibold text-amber-700">Reserved for this code</span>
      </>
    )
  }
  return (
    <>
      <p className="font-semibold text-gray-900 text-sm">{who.name}</p>
      <span className="text-[10px] text-gray-400 font-mono">{who.enrollment}</span>
    </>
  )
}
