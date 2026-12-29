import { formatDate } from './formatDate'
import { supabase } from '../lib/supabase'
import { computeSemesterFeeStatus } from './courseFee'
import { recordFeeDeduction } from './feeLedger'
import { admitCardsForMany } from './semesterAdmitCards'
import { fetchDeclaredSemesters } from './semesterResults'
import { examEndDateFor, fetchExamEndDates, fetchAdmitIssueDates, dateReached } from './examSettings'
import { isPhdStudent } from './isPhdStudent'

// Re-Registration — moving a student into their next semester / year.
// The centre raises the request, and the fee is held from its wallet there and
// then; the admin's approval credits that money to the student and advances the
// term, and a rejection puts it back. The hold used to wait for approval while
// the centre's modal already said the money was held, so a centre that raised a
// batch of requests watched its balance not move and had no way to tell whether
// the deduction was broken or simply hadn't happened yet.

const ORD = (n) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return n + (s[(v - 20) % 10] || s[v] || s[0])
}

// The term label semester N falls in for this student's course — "3rd Semester",
// or "2nd Year" for a Year-based course (two semesters to the year). Used by the
// Exam Section to move a student's term forward when it issues a card for a
// semester beyond the recorded one.
export function termForSemester(student, sem) {
  const unit = /year/i.test(String(student?.semester_year || student?.programs?.semester_year || '')) ? 'Year' : 'Semester'
  const n = unit === 'Year' ? Math.ceil(Number(sem) / 2) : Number(sem)
  return { unit, n, label: `${ORD(n)} ${unit}` }
}

// The semester a student's CURRENT term closes on — the one the Exam Section
// owes them a card for. A Year-based term covers two semesters, so Year 2
// closes on Semester 4.
export function currentSemOf(student) {
  const label = String(student?.semester_year || '')
  const n = Math.max(parseInt(label, 10) || 1, 1)
  const isYear = /year/i.test(label || String(student?.programs?.semester_year || ''))
  const total = Number(student?.programs?.duration) || 0
  const sem = isYear ? n * 2 : n
  return total ? Math.min(sem, total) : sem
}

// Has the student actually reached the term this approved request was for? A
// student moved back to an earlier term afterwards (a wrong promotion put
// right) still carries the old approved request; it no longer counts.
export function reRegDone(student, req) {
  if (req?.status !== 'Approved') return false
  const to = parseInt(String(req.to_term || ''), 10) || 0
  const now = Math.max(parseInt(String(student?.semester_year || ''), 10) || 1, 1)
  return to > 0 && now >= to
}

// The semesters the student's current registration covers. One re-registration
// can take a student through several terms at once (Semester 1 → 4), and each
// of those semesters still needs its own admit card and result. Everyone else
// has just the semester they are in.
export function spanSems(student, req) {
  const last = currentSemOf(student)
  if (!reRegDone(student, req)) return [last]
  const now = parseInt(String(student.semester_year || ''), 10) || 1
  const from = parseInt(String(req.from_term || ''), 10) || 0
  const to = parseInt(String(req.to_term || ''), 10) || 0
  if (to !== now || !from || to - from < 2) return [last]
  const per = /year/i.test(String(req.to_term)) ? 2 : 1
  return Array.from({ length: to - from }, (_, i) => Math.min((from + 1 + i) * per, last))
}

const hasCard = (admitCards, id, sem) => (admitCards?.[id] || []).some(c => Number(c.semester) === sem)
const isDeclared = (results, id, sem) => {
  const st = results?.[`${id}__${sem}`]?.status
  return !!st && st !== 'Pending'
}

// The semester the Exam Section owes an admit card for: the first one of the
// registration without a card, else the last.
export function admitSemOf(student, req, admitCards) {
  const sems = spanSems(student, req)
  return sems.find(n => !hasCard(admitCards, student.id, n)) ?? sems[sems.length - 1]
}

// The semester a result is owed for: the first with a card and no declared
// result, else the last one that has a card.
export function resultSemOf(student, req, admitCards, results) {
  const sems = spanSems(student, req)
  const carded = sems.filter(n => hasCard(admitCards, student.id, n))
  return carded.find(n => !isDeclared(results, student.id, n)) ?? carded[carded.length - 1] ?? sems[0]
}

// Where an enrolled student stands with re-registration:
//   'pending'  a request is waiting for the Account Dept
//   'final'    in the last term, nothing left to re-register for
//   'waiting'  the term's exams are not over
//   'blocked'  the term's admit card or result is missing
//   'due'      the term is finished and the next one is not yet requested
//
// A student is "due" again after every term — a 4-semester course re-registers
// three times — so an approved request for an earlier term does not end it.
//
// Two things have to say the term is over. The Examination Calendar's end date
// is the softer of them: no date means no signal to wait for, so it cannot be
// the only gate — a blank calendar used to make a freshly enrolled student due
// on day one. The Exam Section's own record is the real one, and that is what
// 'blocked' reads: the admit card issued for this semester and the result
// declared against it.
//
// The centre's Re-Registration page and the admin's Students → RR tab both read
// this, so the two lists cannot disagree.
export function reRegState(student, { reReg, endDates, admitCards, results } = {}) {
  if (reReg?.[student.id]?.status === 'Pending') return 'pending'
  if (nextTerm(student).atEnd) return 'final'
  const end = examEndDateFor(student, endDates)
  if (end && new Date(end) > new Date()) return 'waiting'
  if (reRegBlocker(student, { admitCards, results, reReg })) return 'blocked'
  return 'due'
}

// The semesters whose result is declared and passed, and those still to come:
// { done: [1, 2], left: [3, 4] }. null when the course length or the results
// are not known. A failed semester is still to be done. A lateral entry has no
// results for the semesters it skipped, so its own first one is where the
// count starts.
//
// With `admitCards` (the RR tab) a semester counts as done once its admit card
// is issued, result or not: every one up to the last card.
export function semesterProgress(student, results, admitCards) {
  const total = Number(student?.programs?.duration) || 0
  if (!total || !results) return null
  const lastCard = Math.max(0, ...(admitCards?.[student.id] || []).map(c => Number(c.semester) || 0))
  const passed = n => {
    if (n <= lastCard) return true
    const st = String(results[`${student.id}__${n}`]?.status || '')
    return !!st && st !== 'Pending' && !/fail/i.test(st)
  }
  let from = 1
  if (/lateral|\(\s*l\.?\s*e\.?\s*\)/i.test(student.programs?.program_name || '')) {
    while (from < total && !results[`${student.id}__${from}`]) from++
  }
  const sems = Array.from({ length: total - from + 1 }, (_, i) => from + i)
  return { done: sems.filter(passed), left: sems.filter(n => !passed(n)) }
}

// Has the student finished the course: no semester left.
export function courseComplete(student, results) {
  return student?.status === 'Approved' && semesterProgress(student, results)?.left.length === 0
}

// Why this student cannot be re-registered yet, or null when they can.
//
// A re-registration moves a student OUT of the term they are in, so that term
// has to be finished first, and the two things that say it is are the Exam
// Section's own: the admit card issued for the term's closing semester, and the
// result declared against that semester. Enrolment alone used to be enough, so
// a centre could push a student into Semester 2 before Semester 1 had been
// examined at all. And because the fee leaves the centre's wallet the moment
// the request is RAISED — while the admin's Verify button is itself held back
// until that admit card exists — the money went out against a request nobody
// could approve.
//
// `results` comes from fetchDeclaredSemesters, NOT fetchResultsForMany. What
// matters here is that the semester was declared; whether the admin has
// released the marks to the student is a separate decision and must not move
// this gate. The centre's own view of portal_results is still released-only,
// so it learns the semester is over without learning the score.
//
// `admitCards` (admitCardsForMany) and `results` are null when their migration
// has not been run or the read failed: the codebase's signal for "nothing to
// gate on". The gate stands down then rather than freezing every centre out of
// re-registration over a missing table.
//
// A student re-registered through several semesters at once has to finish every
// one of them, not only the last (`reReg`: the latest request per student).
export function reRegBlocker(student, { admitCards, results, reReg } = {}) {
  for (const sem of spanSems(student, reReg?.[student.id])) {
    if (admitCards != null && !hasCard(admitCards, student.id, sem)) {
      return { code: 'admit_card', sem, label: `Semester ${sem} admit card not issued` }
    }
    // 'Pending' is the Exam Section's own not-yet-declared marker — the same
    // test it uses to decide whether a semester's result is done.
    if (results != null && !isDeclared(results, student.id, sem)) {
      return { code: 'result', sem, label: `Semester ${sem} result not declared` }
    }
  }
  return null
}

// `students.semester_year` holds a label like "1st Semester" / "2nd Year".
// programs.duration is the total SEMESTER count for every programme, so a
// Year-based course has duration / 2 years.
export function nextTerm(student) {
  const label = String(student?.semester_year || '')
  const unit = /year/i.test(label) ? 'Year' : 'Semester'
  const current = Math.max(parseInt(label, 10) || 1, 1)
  const semesters = Number(student?.programs?.duration) || 0
  const total = unit === 'Year' ? Math.max(Math.round(semesters / 2), 1) : semesters
  const atEnd = total > 0 && current >= total
  return {
    unit,
    current,
    total,
    atEnd,
    currentLabel: label || `${ORD(current)} ${unit}`,
    nextLabel: `${ORD(current + 1)} ${unit}`,
  }
}

// The day a semester starts, 'YYYY-MM-01': Semester 1 with the session, each
// one after it six months later. Session July 2025 → Semester 4 in January
// 2027. '' when the session has no start date. The database refuses a request
// by the same rule (add_re_registration_semester_start.sql).
export function semesterOpensOn(sessionStart, sem) {
  const m = String(sessionStart || '').match(/^(\d{4})-(\d{2})/)
  if (!m) return ''
  const months = Number(m[1]) * 12 + Number(m[2]) - 1 + 6 * (Math.max(Number(sem) || 1, 1) - 1)
  return `${Math.floor(months / 12)}-${String(months % 12 + 1).padStart(2, '0')}-01`
}

// The terms this student can be re-registered into: the next one, up to the
// last of the course. [{ n, label, opensOn }] — opensOn is '' for a term that
// has started (or whose Admit Card Issue Date has come), else the day it does.
// `basis` comes from loadReRegBasis.
export function termChoices(student, basis) {
  const t = nextTerm(student)
  if (t.atEnd) return []
  const last = t.total || t.current + 1
  return Array.from({ length: last - t.current }, (_, i) => {
    const n = t.current + 1 + i
    const sem = t.unit === 'Year' ? (n - 1) * 2 + 1 : n
    const on = semesterOpensOn(basis?.sessionStart, sem)
    const issue = basis?.issueDates?.[sem]
    const started = !on || dateReached(on) || (!!issue && dateReached(issue))
    return { n, label: `${ORD(n)} ${t.unit}`, opensOn: started ? '' : on }
  })
}

// What the fee of a re-registration is worked out from: the course fee of every
// semester and the Examination Calendar's Admit Card Issue Dates, and the
// day the session started.
export async function loadReRegBasis(student) {
  const [fee, issueDates, session] = await Promise.all([
    computeSemesterFeeStatus({
      programme_id: student.programme_id,
      session_id: student.session_id,
      duration: Number(student?.programs?.duration) || 1,
      fee_collected: student.fee_collected,
      coupon_discount: student.coupon_discount,
      course_coupon_discount: student.course_coupon_discount,
      // The centre owes its share of the term, not the whole term — the same
      // deduction admission takes. Frozen rate first, the centre's current rate
      // only when this student predates the freeze.
      center_id: student.center_id || student.centers?.id,
      sharing_pct: student.fee_sharing_pct,
    }),
    fetchAdmitIssueDates(student.session_id),
    student.session_id
      ? supabase.from('academic_sessions').select('start_date').eq('id', student.session_id).maybeSingle()
      : { data: null },
  ])
  return { ...fee, issueDates, sessionStart: session.data?.start_date || '' }
}

// The semester-wise fee of re-registering `student` up to term `toN`.
//
//   Admit Card Issue Date come (today or earlier) → 100% of the semester's fee
//   not come yet, or no date set                  →  50%; the rest is collected
//                                                    when that admit card is made
//
// What has already been collected is taken off semester by semester, so nothing
// is charged twice: `already` is the part of the money collected so far that
// reaches into this semester, once every earlier semester is paid.
//
// Pure, so the dialog can show another choice of term without asking again.
export function planReRegistration(student, basis, toN) {
  const t = nextTerm(student)
  const per = t.unit === 'Year' ? 2 : 1
  const phd = isPhdStudent(student)
  const target = Math.max(Number(toN) || t.current + 1, t.current + 1)
  const collected = Math.round(Number(student.fee_collected) || 0)
  const last = basis?.sems?.length || 0
  const due = n => (n <= 0 ? 0 : (basis?.sems?.find(x => x.sem === Math.min(n, last))?.dueFee ?? 0))
  const rows = []
  for (let sem = t.current * per + 1; sem <= Math.min(target * per, last || target * per); sem++) {
    const fee = Math.max(due(sem) - due(sem - 1), 0)
    const already = Math.min(Math.max(collected - due(sem - 1), 0), fee)
    const issueDate = basis?.issueDates?.[phd ? 100 + Math.ceil(sem / per) : sem] || ''
    const issued = !!issueDate && dateReached(issueDate)
    const pay = Math.max((issued ? fee : Math.ceil(fee * 0.5)) - already, 0)
    rows.push({ sem, fee, already, issueDate, issued, pct: issued ? 100 : 50, pay, remaining: fee - already - pay })
  }
  const sum = k => rows.reduce((a, r) => a + r[k], 0)
  return {
    ...t,
    rows,
    toLabel: `${ORD(target)} ${t.unit}`,
    sharingPct: basis?.sharingPct || 0,
    // No course fee at all: not entered in Fee Management, or it could not be
    // read. Never a reason to re-register someone for nothing.
    noFee: !(basis?.sems || []).some(x => (x.grossFee ?? x.dueFee) > 0),
    fee: sum('fee'), already: sum('already'), pay: sum('pay'), remaining: sum('remaining'),
  }
}

// The Registration Certificate is issued once per YEAR of the course: a
// 6-semester course has three, starting at Semester 1, 3 and 5. A year opens
// once the fee up to its FIRST semester is cleared — the same rule the
// semester-wise admit card uses, applied to the year's opening semester.
// Returns [{ year, fromSem, toSem, cumFee, dueFee, cleared }].
export async function registrationYears(student) {
  const totalSems = Number(student?.programs?.duration) || 0
  if (!totalSems) return []
  const { sems } = await computeSemesterFeeStatus({
    programme_id: student.programme_id,
    session_id: student.session_id,
    duration: totalSems,
    fee_collected: student.fee_collected,
    coupon_discount: student.coupon_discount,
    course_coupon_discount: student.course_coupon_discount,
    // Same units as fee_collected, or the year gate never clears.
    center_id: student.center_id || student.centers?.id,
    sharing_pct: student.fee_sharing_pct,
  })
  const years = []
  for (let y = 1; (y - 1) * 2 + 1 <= totalSems; y++) {
    const fromSem = (y - 1) * 2 + 1
    const toSem = Math.min(fromSem + 1, totalSems)
    const gate = sems.find(x => x.sem === fromSem)
    years.push({ year: y, fromSem, toSem, cumFee: gate?.cumFee ?? 0, dueFee: gate?.dueFee ?? 0, cleared: !!gate?.cleared })
  }
  return years
}

// Re-read the request straight from the table. held_at decides whether the fee
// is already out of the wallet, and a caller that did not select that column
// looks exactly like a request that was never held — so the Account Department,
// whose own query omitted it, charged the centre a second time at verification:
// 50% when the centre raised the request, the other 50% when the fee was
// verified. Reading it here means no caller has to remember.
async function liveRequest(req) {
  const { data, error } = await supabase
    .from('re_registrations')
    .select('id, student_id, center_id, from_term, to_term, fee_amount, status, held_at')
    .eq('id', req?.id).maybeSingle()
  // No held_at column at all — nothing is held at request time either, so the
  // caller's own view is right.
  if (error || !data) return req
  return { ...req, ...data }
}

// Take `amount` from a centre's wallet, or put it back with a negative amount.
// The balance is read and written rather than incremented in place, so the write
// is conditional on the value just read: a second request from the same centre
// landing in between changes the balance, the update matches no row, and the
// caller is told to retry instead of silently overwriting the other deduction.
async function moveWallet(centerId, amount) {
  if (!centerId || !amount) return {}
  const { data: ctr, error } = await supabase
    .from('centers').select('virtual_balance').eq('id', centerId).maybeSingle()
  if (error) return { error }
  const balance = Math.round(Number(ctr?.virtual_balance || 0))
  if (amount > 0 && balance < amount) {
    return { error: { message: `The centre's wallet has ₹${balance.toLocaleString('en-IN')} — ₹${amount.toLocaleString('en-IN')} is needed.` } }
  }
  const { data: rows, error: wErr } = await supabase.from('centers')
    .update({ virtual_balance: balance - amount })
    .eq('id', centerId).eq('virtual_balance', ctr?.virtual_balance ?? balance)
    .select('id')
  if (wErr) return { error: wErr }
  if (!rows || !rows.length) {
    return { error: { message: 'The centre wallet changed while this was being saved. Please try again.' } }
  }
  return {}
}

// Whether re_registrations carries held_at yet. Without the column there is
// nowhere to record that the money was taken, so the old behaviour — charge at
// approval — stays in force rather than risking a hold nothing can refund.
async function canHoldAtRequest() {
  const { error } = await supabase.from('re_registrations').select('held_at').limit(1)
  return !error
}

// The university's function that takes the fee and records the request together.
const missingFn = (e) => /PGRST202|42883|schema cache/i.test(`${e?.code || ''} ${e?.message || ''}`)

// Centre → request, for one term or several at once. One open request per
// student (enforced by a unique index).
//
// The amount is worked out again here, from the student as they are now, and
// compared with `quoted` — what the dialog showed: the Exam Section may have
// collected part of the fee meanwhile, or an issue date may have come. Nobody
// is charged a figure they did not see.
export async function requestReRegistration({ student, toN, quoted, remarks }) {
  const { data: live } = await supabase.from('students')
    .select('semester_year, fee_collected, coupon_discount, course_coupon_discount, fee_sharing_pct, center_id')
    .eq('id', student.id).maybeSingle()
  const st = { ...student, ...(live || {}) }
  const t = nextTerm(st)
  const centerId = st.center_id || student.centers?.id || null

  // The buttons that open the modal are gated already, but this is where the
  // money moves — re-check here rather than trust the screen it was raised
  // from, since a stale list is enough to take a fee for a term the student
  // has not finished.
  const [admitCards, results, endDates, reReg, basis] = await Promise.all([
    admitCardsForMany([st.id]),
    fetchDeclaredSemesters([st.id]),
    fetchExamEndDates([st.session_id]),
    fetchReRegistrations([st.id]),
    loadReRegBasis(st),
  ])
  const end = examEndDateFor(st, endDates)
  if (end && new Date(end) > new Date()) {
    return { error: { message: `The ${t.currentLabel} exams are not over yet. A student can be re-registered only after the term's exams end and its result is declared.` } }
  }
  const blocked = reRegBlocker(st, { admitCards, results, reReg })
  if (blocked) {
    return { error: { message: `${blocked.label}. A student can be re-registered only after the Exam Section has issued the current semester's admit card and declared its result.` } }
  }
  const target = termChoices(st, basis).find(c => c.n === Math.max(Number(toN) || t.current + 1, t.current + 1))
  if (target?.opensOn) {
    return { error: { message: `The ${target.label} has not started yet. Re-registration for it opens on ${formatDate(target.opensOn)}.` } }
  }
  const plan = planReRegistration(st, basis, toN)
  if (plan.noFee) return { error: { message: 'The course fee of this program is not set in Fee Management, or it could not be read.' } }
  if (quoted != null && Number(quoted) !== plan.pay) {
    return { error: { message: `The fee has changed since this was opened: ₹${plan.pay.toLocaleString('en-IN')} now. Close and open it again.` } }
  }

  const { error: rpcErr } = await supabase.rpc('re_registration_request', {
    p_student: st.id, p_from: t.currentLabel, p_to: plan.toLabel, p_amount: plan.pay,
    p_collected: Number(st.fee_collected) || 0, p_remarks: remarks || null,
  })
  if (!rpcErr) return { held: plan.pay }
  if (!missingFn(rpcErr)) return { error: rpcErr }

  // add_multi_semester_re_registration.sql not run yet — the earlier way.
  const holding = plan.pay > 0 && centerId && (await canHoldAtRequest())
  if (holding) {
    const { error } = await moveWallet(centerId, plan.pay)
    if (error) return { error }
  }
  const { error } = await supabase.from('re_registrations').insert({
    student_id: st.id,
    center_id: centerId,
    session_id: st.session_id || null,
    from_term: t.currentLabel,
    to_term: plan.toLabel,
    fee_amount: plan.pay,
    remarks: remarks || null,
    ...(holding ? { held_at: new Date().toISOString() } : {}),
  })
  // The money is out but the request never landed — put it back, or the centre
  // is short with nothing on record to explain it.
  if (error && holding) await moveWallet(centerId, -plan.pay)
  return { error, held: holding ? plan.pay : 0 }
}

// Admin → approve. Credits the held fee to the student, advances the term and
// closes the request.
//
// A request raised since holds moved to request time already has its money out
// of the wallet (held_at is set) — approving must not take it a second time.
// The amount credited to the student is recalculated from scratch as the
// target term's remaining balance after everything collected so far, so the
// Exam Section's admit-card collection is never counted twice.
export async function approveReRegistration(req) {
  const req2 = await liveRequest(req)
  const { data: st } = await supabase
    .from('students')
    .select('fee_collected, coupon_discount, course_coupon_discount, programme_id, session_id, semester_year, center_id, fee_sharing_pct, programs(duration, semester_year)')
    .eq('id', req2.student_id).maybeSingle()
  const collectedNow = Number(st?.fee_collected || 0)

  const termN = parseInt(String(req2.to_term || ''), 10)
  const toSem = /year/i.test(req2.to_term) ? termN * 2 : termN

  // Recalculate the target term's remaining balance from scratch. This is the
  // authoritative amount — it accounts for admission, any previous
  // re-registration, AND any exam-shortfall collection that happened while
  // this request was pending.
  const { sems } = await computeSemesterFeeStatus({
    programme_id: st.programme_id,
    session_id: st.session_id,
    duration: Number(st.programs?.duration) || 1,
    fee_collected: collectedNow,
    coupon_discount: st.coupon_discount,
    course_coupon_discount: st.course_coupon_discount,
    // Must match what was quoted and held at request time, or approval credits
    // a different number than the centre actually paid.
    center_id: st.center_id || req2.center_id,
    sharing_pct: st.fee_sharing_pct,
  })
  const termDue = sems.find(s => s.sem === toSem)?.dueFee ?? 0
  const remaining = Math.max(termDue - collectedNow, 0)

  if (!req2.held_at) {
    // Old flow: charge at approval. Cap at what the term still lacks.
    const charge = Math.min(Number(req2.fee_amount || 0), remaining)
    if (charge > 0) {
      const { error } = await moveWallet(req2.center_id, charge)
      if (error) return { error }
    }
    // Credit the student.
    if (charge > 0) {
      const { error: sErr } = await supabase.from('students')
        .update({ fee_collected: collectedNow + charge }).eq('id', req2.student_id)
      if (sErr) return { error: sErr }
    }
  } else {
    // New flow: money already left the wallet at request time. Credit only
    // what the term still lacks — the Exam Section may have collected part
    // of it from the same wallet while the request was pending.
    const held = Math.round(Number(req2.fee_amount || 0))
    const credit = Math.min(remaining, held)
    if (credit > 0) {
      const { error: sErr } = await supabase.from('students')
        .update({ fee_collected: collectedNow + credit }).eq('id', req2.student_id)
      if (sErr) return { error: sErr }
    }
    // Whatever was held but is not owed goes back. The centre had it taken at
    // request time, so keeping the excess would charge for nothing — it happens
    // when the Exam Section collected part of the term meanwhile, and for every
    // request raised before the fee was corrected to the centre's SHARE of the
    // term rather than the university's whole fee.
    const refund = held - credit
    if (refund > 0) {
      const { error: rErr } = await moveWallet(req2.center_id, -refund)
      if (rErr) return { error: rErr }
    }
  }

  // Advance the term (only forward — Exam Section may already be ahead).
  const curN = parseInt(String(st?.semester_year || ''), 10) || 0
  const advance = termN && termN > curN ? { semester_year: req2.to_term } : {}
  if (Object.keys(advance).length) {
    const { error: aErr } = await supabase.from('students')
      .update(advance).eq('id', req2.student_id)
    if (aErr) return { error: aErr }
  }

  // Itemise the charge for the Payment Summary (best-effort — the money has
  // already moved and fee_collected is authoritative).
  const finalAmount = !req2.held_at
    ? Math.min(Number(req2.fee_amount || 0), remaining)
    : Math.min(remaining, Number(req2.fee_amount || 0))
  await recordFeeDeduction({
    studentId: req2.student_id,
    centerId: req2.center_id,
    amount: finalAmount,
    kind: 're_registration',
    term: req2.to_term,
    note: `Re-Registration ${req2.from_term} → ${req2.to_term}`,
  })

  const { error } = await supabase.from('re_registrations')
    .update({ status: 'Approved', decided_at: new Date().toISOString() })
    .eq('id', req2.id)
  return { error }
}

// Admin → reject. Whatever was held when the centre raised this goes back to
// its wallet; a request that never held anything just closes.
export async function rejectReRegistration(req, remarks) {
  const req2 = await liveRequest(req)
  const held = req2.held_at ? Math.round(Number(req2.fee_amount) || 0) : 0
  if (held > 0) {
    const { error } = await moveWallet(req2.center_id, -held)
    if (error) return { error }
  }
  const { error } = await supabase.from('re_registrations')
    .update({
      status: 'Rejected',
      decided_at: new Date().toISOString(),
      remarks: remarks || req.remarks,
      ...(held > 0 ? { held_at: null } : {}),
    })
    .eq('id', req.id)
  return { error }
}

// Open + decided requests for a set of students, keyed by student id.
// Returns null when the table hasn't been created yet, so callers can hide
// the feature instead of erroring.
export async function fetchReRegistrations(studentIds) {
  if (!studentIds?.length) return {}
  const cols = 'id, student_id, center_id, from_term, to_term, fee_amount, status, remarks, requested_at, decided_at'
  const load = (c) => supabase.from('re_registrations').select(c)
    .in('student_id', studentIds).order('requested_at', { ascending: false })
  // held_at arrives with add_re_registration_hold.sql — retry without it so the
  // page keeps working on a database that has not run the migration.
  let { data, error } = await load(`${cols}, held_at`)
  if (error) ({ data, error } = await load(cols))
  if (error) return null
  const byStudent = {}
  for (const r of data || []) if (!byStudent[r.student_id]) byStudent[r.student_id] = r
  return byStudent
}
