-- ============================================================
-- Aman Soft GIMT (SIU013): ₹17,000 back to the wallet;
-- EN26MPSPO0001 (Priya Kumari): Sem 1 balance ₹3,000, term back to 1st Semester
-- ------------------------------------------------------------
-- Decided by the university on 20 Dec 2026.
--
-- 1. The centre's wallet had ₹17,000 more taken out than its students account
--    for (check_center_wallet_gap.sql, line 10). Students deleted before
--    deleting refunded anything are the likely cause. The money goes back,
--    and a line in deleted_students records it.
--    Used Balance then equals the Payment Summary: ₹80,400.
--
-- 2. Priya Kumari's course is ₹15,000 a semester for the centre (₹37,500 less
--    its 60% share). Only ₹12,000 was taken — October's re-registration and
--    exam balance were worked out on the wrong fee structure. Sem 1's
--    remaining ₹3,000 is taken now, from the refunded wallet.
--
-- 3. Her re-registration to the 2nd Semester was approved in October, before
--    Sem 1's exams (27 Dec 2026). She goes back to the 1st Semester; the centre
--    re-registers her once Sem 1's result is declared.
--
-- All in one transaction, and each step checks the figures first: if anything
-- has changed since 20 Dec, NOTHING is changed and the message says why.
-- Running it a second time does nothing.
-- Run in Supabase -> SQL Editor.
-- ============================================================

DO $$
DECLARE
  c        centers%ROWTYPE;
  st       students%ROWTYPE;
  money_in numeric;
  accounted numeric;
  gap      numeric;
BEGIN
  PERFORM set_config('app.wallet_write', 'on', true);

  SELECT * INTO c FROM centers WHERE center_code = 'SIU013' FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Centre SIU013 not found.'; END IF;

  -- ── 1. ₹17,000 back to the wallet ─────────────────────────
  IF EXISTS (SELECT 1 FROM deleted_students
              WHERE center_id = c.id AND admission_number = 'WALLET-GAP-2026-12') THEN
    RAISE NOTICE '1. Already refunded — skipped.';
  ELSE
    SELECT COALESCE(SUM(amount), 0) INTO money_in
      FROM recharge_requests WHERE center_id = c.id AND lower(COALESCE(status, '')) = 'verified';
    SELECT COALESCE(SUM(CASE WHEN status = 'Approved' THEN COALESCE(fee_collected, 0) ELSE 0 END), 0)
         + COALESCE(SUM(CASE WHEN status IS DISTINCT FROM 'Approved' THEN COALESCE(fee_held, 0) + COALESCE(fee_collected, 0) ELSE 0 END), 0)
      INTO accounted FROM students WHERE center_id = c.id;
    accounted := accounted + COALESCE((SELECT SUM(fee_amount) FROM re_registrations
                                        WHERE center_id = c.id AND status = 'Pending' AND held_at IS NOT NULL), 0);
    gap := money_in - c.virtual_balance - accounted;
    IF gap <> 17000 THEN
      RAISE EXCEPTION 'Nothing changed: the unexplained amount is now ₹% (it was ₹17,000). Run check_center_wallet_gap.sql and check again.', gap;
    END IF;

    UPDATE centers SET virtual_balance = virtual_balance + 17000 WHERE id = c.id;
    c.virtual_balance := c.virtual_balance + 17000;
    INSERT INTO deleted_students (student_id, student_name, admission_number, center_id,
                                  fee_collected, refunded, wallet_after, deleted_by)
    VALUES (gen_random_uuid(), 'Students deleted before refunds existed (not identifiable)',
            'WALLET-GAP-2026-12', c.id, 17000, 17000, c.virtual_balance,
            'Refund decided by the university, 20 Dec 2026');
    RAISE NOTICE '1. ₹17,000 returned. Wallet now ₹%.', c.virtual_balance;
  END IF;

  -- ── 2. Priya Kumari: Sem 1 balance ₹3,000 ─────────────────
  SELECT * INTO st FROM students WHERE enrollment_no = 'EN26MPSPO0001' FOR UPDATE;
  IF st.id IS NULL THEN RAISE EXCEPTION 'Student EN26MPSPO0001 not found.'; END IF;

  IF EXISTS (SELECT 1 FROM student_fee_ledger WHERE student_id = st.id AND note LIKE 'Sem 1 balance on the corrected fee%') THEN
    RAISE NOTICE '2. Already collected — skipped.';
  ELSE
    IF COALESCE(st.fee_collected, 0) <> 12000 THEN
      RAISE EXCEPTION 'Nothing changed: her fee collected is now ₹% (it was ₹12,000).', st.fee_collected;
    END IF;
    IF c.virtual_balance < 3000 THEN
      RAISE EXCEPTION 'Nothing changed: the wallet holds ₹%, ₹3,000 is needed.', c.virtual_balance;
    END IF;
    UPDATE centers SET virtual_balance = virtual_balance - 3000 WHERE id = c.id;
    c.virtual_balance := c.virtual_balance - 3000;
    UPDATE students SET fee_collected = 15000 WHERE id = st.id;
    INSERT INTO student_fee_ledger (student_id, center_id, amount, kind, term, note)
    VALUES (st.id, c.id, 3000, 'exam_balance', 'Semester 1',
            'Sem 1 balance on the corrected fee (₹15,000 a semester) — taken by the university, 20 Dec 2026');
    RAISE NOTICE '2. ₹3,000 taken for Sem 1. Fee collected ₹15,000; wallet ₹%.', c.virtual_balance;
  END IF;

  -- ── 3. Back to the 1st Semester ──────────────────────────
  IF st.semester_year = '1st Semester' THEN
    RAISE NOTICE '3. Already 1st Semester — skipped.';
  ELSE
    UPDATE students SET semester_year = '1st Semester' WHERE id = st.id;
    RAISE NOTICE '3. Term set to 1st Semester (was %).', st.semester_year;
  END IF;
END $$;

-- What it looks like now.
SELECT c.center_name, c.virtual_balance AS wallet,
       (SELECT SUM(amount) FROM recharge_requests r WHERE r.center_id = c.id AND lower(COALESCE(r.status, '')) = 'verified')
         - c.virtual_balance AS used_balance,
       (SELECT SUM(fee_collected) FROM students s WHERE s.center_id = c.id AND s.status = 'Approved') AS payment_summary_total,
       (SELECT fee_collected || ' · ' || semester_year FROM students WHERE enrollment_no = 'EN26MPSPO0001') AS priya
FROM centers c WHERE c.center_code = 'SIU013';
