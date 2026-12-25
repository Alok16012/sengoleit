import { useEffect, useState } from 'react'
import { Send, Lock, X } from 'lucide-react'
import { supabase } from '../lib/supabase'
import Button from './ui/Button'
import { computeCumulativeCourseFee, holdAmount } from '../utils/courseFee'

// Compute the FULL course fee for the semester/year this student is admitted
// into, minus any reserved coupon, plus the center's live wallet balance.
// Mirrors the calculation in StudentForm / AccountDepartment.
async function computeNetFee(student) {
  // Same cumulative course fee the center saw on the entry form (shared util).
  const { courseFee, entryHold } = await computeCumulativeCourseFee({
    programme_id: student.programme_id,
    session_id: student.session_id,
    semester_year: student.semester_year,
    semYear: student.programs?.semester_year,
    duration: student.programs?.duration,
    programName: student.programs?.program_name,
    center_id: student.center_id || student.centers?.id,
    // The rate frozen when this admission was taken. Without it, changing a
    // centre's sharing would silently re-price every student it ever admitted.
    sharing_pct: student.fee_sharing_pct,
  })

  // Coupon discount applied at submission. Prefer the value stored on the
  // student row; fall back to the coupons-table linkage for older records.
  let discount = Number(student.coupon_discount || 0)
  if (!discount) {
    const { data: cpn } = await supabase
      .from('coupons')
      .select('face_value')
      .eq('application_id', student.id)
      .maybeSingle()
    discount = Number(cpn?.face_value || 0)
  }

  // Course Coupon — comes off the course fee itself; no legacy coupons-table
  // fallback needed, this field didn't exist before the split.
  const courseDiscount = Number(student.course_coupon_discount || 0)
  const courseCouponCode = student.course_coupon_code || ''

  // Fresh wallet balance for the center.
  let balance = Number(student.centers?.virtual_balance || 0)
  if (student.centers?.id) {
    const { data: ctr } = await supabase
      .from('centers').select('virtual_balance').eq('id', student.centers.id).maybeSingle()
    if (ctr) balance = Number(ctr.virtual_balance || 0)
  }

  // Hold 50% of the course fee at forward, minus any coupon — matches the
  // "50% Required" the center saw in the entry wallet check.
  const net = holdAmount(courseFee, discount, courseDiscount, entryHold)
  return { courseFee, discount, courseDiscount, courseCouponCode, net, balance, entryHold }
}

// "Forward this student?" — shows the fee that will be held and, on Yes, sends
// the application to the Document Dept. Opened by the Forward button of the
// centre's Student Status List and of the Pending list, so one click asks and
// one more forwards.
//   student: the list row, with programs, centers and the coupon columns.
export default function ForwardStudentModal({ student, onClose, onDone }) {
  // For a Staging center the wallet balance is the TARGET center's (picked
  // here); for a normal center it is the student's own center's.
  const staging = !!student.centers?.is_staging
  const [info, setInfo] = useState({ loading: true, courseFee: 0, discount: 0, net: 0, balance: 0, targetId: '' })
  const [forwarding, setForwarding] = useState(false)
  // Target centers for a Staging-center transfer (super center → center cascade).
  const [allCenters, setAllCenters] = useState([])
  const [superCentersList, setSuperCentersList] = useState([])
  const [targetSuper, setTargetSuper] = useState('all')

  useEffect(() => {
    let off = false
    computeNetFee(student).then(
      f => { if (!off) setInfo({ loading: false, targetId: '', ...f, balance: staging ? 0 : f.balance }) },
      e => { if (!off) setInfo(m => ({ ...m, loading: false, error: e?.message || 'please try again.' })) })
    return () => { off = true }
  }, [student, staging])

  // Real (non-staging) centers a Staging center can transfer students into.
  useEffect(() => {
    if (!staging) return
    supabase.from('centers')
      .select('id, center_name, center_code, center_type, super_center_id, virtual_balance, is_staging')
      .in('center_type', ['center', 'super_center'])
      .order('center_name')
      .then(({ data }) => {
        const rows = (data || []).filter(c => !c.is_staging)
        setAllCenters(rows.filter(c => c.center_type === 'center'))
        setSuperCentersList(rows.filter(c => c.center_type === 'super_center'))
      })
  }, [staging])

  // Staging transfer: pick the destination center; its wallet balance drives the
  // sufficiency check.
  function pickTarget(centerId) {
    const target = allCenters.find(c => c.id === centerId)
    setInfo(m => ({ ...m, targetId: centerId, balance: Number(target?.virtual_balance || 0) }))
  }

  // Move the student to the Document Dept and HOLD the full net fee: deduct it
  // from the center wallet and record it in students.fee_held.
  async function confirmForward() {
    if (info.loading || info.error) return
    const { net, balance, targetId } = info
    // Staging transfer must have a destination center.
    if (staging && !targetId) { alert('Please select the center to transfer this student to.'); return }
    if (net > 0 && balance < net) {
      alert(
        `Insufficient wallet balance.\n\n` +
        `Fee to hold: ₹${net.toLocaleString('en-IN')}\n` +
        `Available balance: ₹${Number(balance).toLocaleString('en-IN')}\n\n` +
        `Please recharge the ${staging ? 'destination center' : ''} wallet before forwarding this student.`
      )
      return
    }
    setForwarding(true)
    try {
      // The debit and the stamp happen together inside student_forward_hold.
      // They used to be two separate writes from here, and the wallet one was
      // rejected outright for a centre login (wallets are admin-only) while its
      // error went unchecked — so the student was forwarded, fee_held was
      // recorded, and the money never actually left the wallet.
      // On a Staging transfer the destination centre is charged and the student
      // moves to it; the super centre follows from that centre's own row.
      const { error } = await supabase.rpc('student_forward_hold', {
        p_student: student.id,
        p_amount: net,
        p_target_center: staging ? targetId : null,
      })
      if (error) {
        alert(
          error.message?.includes('function')
            ? 'Forwarding needs a database update. Please ask the university to run fix_wallet_writes.sql.'
            : 'Could not forward this student:\n\n' + error.message
        )
        return
      }
      onDone()
    } finally {
      setForwarding(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
      <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h3 className="font-bold text-gray-900 flex items-center gap-2">
            <Send size={16} className="text-blue-600" /> {staging ? 'Transfer & Forward' : 'Forward this student?'}
          </h3>
          <button onClick={() => !forwarding && onClose()} className="text-gray-400 hover:text-gray-600">
            <X size={18} />
          </button>
        </div>
        <div className="p-5">
          <p className="text-sm text-gray-600 mb-4">
            {staging ? (
              <>Transfer <span className="font-semibold text-gray-900">{student.student_name}</span> to a
              center — the form data moves as-is, <span className="font-semibold text-blue-700">{info.entryHold != null ? "the first document's Payment Condition amount" : '50% of the fee'} is held
              from that center's wallet</span>, and the application goes to the Document Department.</>
            ) : (
              <>Forwarding <span className="font-semibold text-gray-900">{student.student_name}</span> will
              send the application to the Document Department and <span className="font-semibold text-blue-700">hold {info.entryHold != null ? "the first document's Payment Condition amount" : '50% of the fee'}</span> from the center wallet. The hold is released if the application is rejected.</>
            )}
          </p>

          {staging && (
            <div className="grid grid-cols-2 gap-3 mb-4">
              <div>
                <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wide block mb-1">Super Center</label>
                <select
                  className="w-full py-2 px-2.5 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-[#933d18]"
                  value={targetSuper}
                  onChange={e => { setTargetSuper(e.target.value); setInfo(m => ({ ...m, targetId: '', balance: 0 })) }}>
                  <option value="all">All Super Centers</option>
                  {superCentersList.map(sc => <option key={sc.id} value={sc.id}>{sc.center_name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-[11px] font-bold text-gray-400 uppercase tracking-wide block mb-1">Center *</label>
                <select
                  className="w-full py-2 px-2.5 text-sm border border-gray-200 rounded-lg bg-white focus:outline-none focus:border-[#933d18]"
                  value={info.targetId}
                  onChange={e => pickTarget(e.target.value)}>
                  <option value="">Select Center</option>
                  {allCenters
                    .filter(c => targetSuper === 'all' || c.super_center_id === targetSuper)
                    .map(c => <option key={c.id} value={c.id}>{c.center_name}{c.center_code ? ` (${c.center_code})` : ''}</option>)}
                </select>
              </div>
            </div>
          )}

          {info.loading ? (
            <div className="py-6 text-center text-sm text-gray-400">Calculating fee…</div>
          ) : info.error ? (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-700">Could not work out the fee: {info.error}</div>
          ) : (
            <div className="bg-gray-50 rounded-xl p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-gray-500">Course Fee</span>
                <span className="font-semibold text-gray-800">₹{Number(info.courseFee).toLocaleString('en-IN')}</span>
              </div>
              {info.courseDiscount > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-500">
                    Course Coupon
                    {info.courseCouponCode && <span className="ml-1 font-mono text-[11px] text-emerald-700">({info.courseCouponCode})</span>}
                  </span>
                  <span className="font-semibold text-emerald-600">− ₹{Number(info.courseDiscount).toLocaleString('en-IN')}</span>
                </div>
              )}
              {info.discount > 0 && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Coupon Discount</span>
                  <span className="font-semibold text-emerald-600">− ₹{Number(info.discount).toLocaleString('en-IN')}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-gray-200 pt-2">
                <span className="text-gray-700 font-semibold flex items-center gap-1"><Lock size={12} /> Amount to Hold</span>
                <span className="font-black text-blue-700">₹{Number(info.net).toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Wallet Balance</span>
                <span className={`font-semibold ${info.balance < info.net ? 'text-red-600' : 'text-gray-800'}`}>
                  ₹{Number(info.balance).toLocaleString('en-IN')}
                </span>
              </div>
              {info.balance < info.net && (
                <p className="text-xs text-red-600 font-medium pt-1">
                  Insufficient balance — please recharge the wallet before forwarding.
                </p>
              )}
            </div>
          )}
        </div>
        <div className="px-5 py-4 border-t border-gray-100 flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={forwarding}>No</Button>
          <Button
            onClick={confirmForward}
            disabled={forwarding || info.loading || !!info.error || info.balance < info.net || (staging && !info.targetId)}
          >
            {forwarding ? (staging ? 'Transferring…' : 'Forwarding…') : (staging ? 'Transfer & Forward' : 'Yes, Forward')}
          </Button>
        </div>
      </div>
    </div>
  )
}
