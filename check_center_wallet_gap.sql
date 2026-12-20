-- ============================================================
-- Where did a centre's wallet money go?
-- ------------------------------------------------------------
-- READ-ONLY: changes nothing.
--
-- The centre's Wallet Summary works out
--     Used Balance = verified recharges (+ spent wallet coupons) − wallet balance now
-- while the Payment Summary adds up fee_collected of the centre's APPROVED
-- students only. Anything else that took money out of the wallet makes the two
-- disagree. This lists, for one centre, every place the money can be:
--
--   1  verified recharges + spent ADMISSION coupons (money in)
--   2  wallet balance now
--   3  used = 1 − 2                                  (Wallet Summary card)
--   4  fee_collected of Approved students            (Payment Summary card)
--   5  fee_held of students not approved yet         (forwarded, waiting)
--   6  fee_collected of students who are NOT Approved now
--      (approved once, then put on Hold / Rejected / Pending — Payment
--       Summary stops counting them, the wallet never got it back)
--   7  re-registration fees held for requests still Pending
--   8  fee lines charged to THIS centre for students now under another centre
--   9  admission charged twice: ledger lines beyond the student's fee_collected
--  10  NOT EXPLAINED = 3 − (4 + 5 + 6 + 7 + 8)
--
-- Money taken for a student who was later DELETED cannot be seen here (the
-- student and its fee lines are gone) — that is the usual reason for a
-- remainder on line 10. Admin hand-edits of the balance are the other.
--
-- Put the centre's code or part of its name on the line marked below, run in
-- Supabase -> SQL Editor. The `details` column lists the students behind each
-- line.
-- ============================================================

WITH c AS (
  SELECT * FROM centers
   WHERE center_code ILIKE 'GIMT'                              -- <-- centre code, or
      OR center_name ILIKE '%Aman Soft GIMT%'                  -- <-- part of its name
   ORDER BY created_at
   LIMIT 1
),
recharged AS (
  SELECT COALESCE(SUM(r.amount), 0) AS amt
    FROM recharge_requests r JOIN c ON r.center_id = c.id
   WHERE lower(COALESCE(r.status, '')) = 'verified'
),
coupons_spent AS (
  SELECT COALESCE(SUM(k.face_value), 0) AS amt
    FROM coupons k JOIN c ON k.center_id = c.id
   WHERE lower(COALESCE(k.coupon_type, 'discount')) = 'discount'   -- admission coupons only, as the Wallet Summary
     AND (k.is_used OR k.used_at IS NOT NULL)
),
st AS (
  SELECT s.* FROM students s JOIN c ON s.center_id = c.id
),
approved AS (
  SELECT COALESCE(SUM(fee_collected), 0) AS amt FROM st WHERE status = 'Approved'
),
held AS (
  SELECT COALESCE(SUM(fee_held), 0) AS amt,
         jsonb_agg(jsonb_build_object('student', student_name, 'admission_no', admission_number,
                   'status', status, 'held', fee_held)) AS det
    FROM st WHERE COALESCE(fee_held, 0) > 0 AND status IS DISTINCT FROM 'Approved'
),
unapproved_collected AS (
  SELECT COALESCE(SUM(fee_collected), 0) AS amt,
         jsonb_agg(jsonb_build_object('student', student_name, 'admission_no', admission_number,
                   'enrollment_no', enrollment_no, 'status', status, 'fee_collected', fee_collected)) AS det
    FROM st WHERE COALESCE(fee_collected, 0) > 0 AND status IS DISTINCT FROM 'Approved'
),
rereg_held AS (
  SELECT COALESCE(SUM(r.fee_amount), 0) AS amt,
         jsonb_agg(jsonb_build_object('student', s.student_name, 'enrollment_no', s.enrollment_no,
                   'to_term', r.to_term, 'held', r.fee_amount, 'requested_at', r.requested_at)) AS det
    FROM re_registrations r
    JOIN c ON r.center_id = c.id
    LEFT JOIN students s ON s.id = r.student_id
   WHERE r.status = 'Pending' AND (to_jsonb(r) ->> 'held_at') IS NOT NULL
),
moved_away AS (
  SELECT COALESCE(SUM(l.amount), 0) AS amt,
         jsonb_agg(jsonb_build_object('student', s.student_name, 'enrollment_no', s.enrollment_no,
                   'kind', l.kind, 'amount', l.amount, 'on', l.created_at)) AS det
    FROM student_fee_ledger l
    JOIN c ON l.center_id = c.id
    JOIN students s ON s.id = l.student_id
   WHERE s.center_id IS DISTINCT FROM c.id
),
ledger_extra AS (
  SELECT COALESCE(SUM(x.extra), 0) AS amt,
         jsonb_agg(jsonb_build_object('student', x.student_name, 'enrollment_no', x.enrollment_no,
                   'ledger_total', x.ledger_total, 'fee_collected', x.fee_collected, 'extra', x.extra)) AS det
    FROM (
      SELECT s.student_name, s.enrollment_no, s.fee_collected,
             SUM(l.amount) AS ledger_total,
             SUM(l.amount) - COALESCE(s.fee_collected, 0) AS extra
        FROM st s JOIN student_fee_ledger l ON l.student_id = s.id
       WHERE s.status = 'Approved'
       GROUP BY s.id, s.student_name, s.enrollment_no, s.fee_collected
      HAVING SUM(l.amount) > COALESCE(s.fee_collected, 0)
    ) x
),
n AS (
  SELECT (SELECT amt FROM recharged) + (SELECT amt FROM coupons_spent) AS money_in,
         (SELECT virtual_balance FROM c)                               AS balance,
         (SELECT amt FROM approved)                                    AS approved,
         (SELECT amt FROM held)                                        AS held,
         (SELECT amt FROM unapproved_collected)                        AS unapproved,
         (SELECT amt FROM rereg_held)                                  AS rereg,
         (SELECT amt FROM moved_away)                                  AS moved
)
SELECT line, what, amount, details FROM (
  SELECT 0  AS line, 'Centre' AS what, NULL::numeric AS amount,
         (SELECT jsonb_build_object('center_name', center_name, 'center_code', center_code) FROM c) AS details
  UNION ALL SELECT 1,  'Verified recharges (+ spent wallet coupons)', money_in, NULL FROM n
  UNION ALL SELECT 2,  'Wallet balance now', balance, NULL FROM n
  UNION ALL SELECT 3,  'USED (Wallet Summary)', money_in - balance, NULL FROM n
  UNION ALL SELECT 4,  'Fee collected — Approved students (Payment Summary)', approved, NULL FROM n
  UNION ALL SELECT 5,  'Held — forwarded, not approved yet', held, (SELECT det FROM held) FROM n
  UNION ALL SELECT 6,  'Collected from students who are NOT Approved now', unapproved, (SELECT det FROM unapproved_collected) FROM n
  UNION ALL SELECT 7,  'Re-registration fee held — request still Pending', rereg, (SELECT det FROM rereg_held) FROM n
  UNION ALL SELECT 8,  'Charged here for students now under another centre', moved, (SELECT det FROM moved_away) FROM n
  UNION ALL SELECT 9,  '(check) Fee lines beyond fee_collected — possible double charge', (SELECT amt FROM ledger_extra), (SELECT det FROM ledger_extra) FROM n
  UNION ALL SELECT 10, 'NOT EXPLAINED = 3 − (4+5+6+7+8)', (money_in - balance) - (approved + held + unapproved + rereg + moved), NULL FROM n
) t
ORDER BY line;
