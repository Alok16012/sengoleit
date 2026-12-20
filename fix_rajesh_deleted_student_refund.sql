-- ============================================================
-- Rajesh Study Center (SIU002): ₹2,150 back to the wallet
-- ------------------------------------------------------------
-- A student the centre entered on 4 Dec 2026 (the day of its ₹7,500 "New
-- payment" recharge) was deleted before deleting refunded anything. Its photo
-- is still in storage with no student behind it, and the wallet is ₹2,150
-- short of what its one remaining student (Pascal Mary B, ₹24,000) accounts
-- for (check_center_wallet_gap.sql, line 10). The university decided on
-- 20 Dec 2026 to return it; a line in deleted_students records it.
--
-- Acts only while the unexplained amount is exactly ₹2,150, so a second run —
-- or a run after the figures change — changes nothing.
-- Run in Supabase -> SQL Editor.
-- ============================================================

DO $$
DECLARE
  c        centers%ROWTYPE;
  money_in numeric;
  accounted numeric;
  gap      numeric;
BEGIN
  PERFORM set_config('app.wallet_write', 'on', true);

  SELECT * INTO c FROM centers WHERE center_code = 'SIU002' FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Centre SIU002 not found.'; END IF;

  -- ── 1. ₹2,150 back to the wallet ─────────────────────────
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
    IF gap <> 2150 THEN
      RAISE EXCEPTION 'Nothing changed: the unexplained amount is now ₹% (it was ₹2,150). Run check_center_wallet_gap.sql and check again.', gap;
    END IF;

    UPDATE centers SET virtual_balance = virtual_balance + 2150 WHERE id = c.id;
    c.virtual_balance := c.virtual_balance + 2150;
    INSERT INTO deleted_students (student_id, student_name, admission_number, center_id,
                                  fee_collected, refunded, wallet_after, deleted_by)
    VALUES (gen_random_uuid(), 'Student entered 4 Dec 2026 and deleted before refunds existed (not identifiable)',
            'WALLET-GAP-2026-12', c.id, 2150, 2150, c.virtual_balance,
            'Refund decided by the university, 20 Dec 2026');
    RAISE NOTICE '1. ₹2,150 returned. Wallet now ₹%.', c.virtual_balance;
  END IF;

END $$;

SELECT c.center_name, c.virtual_balance AS wallet,
       (SELECT SUM(amount) FROM recharge_requests r WHERE r.center_id = c.id AND lower(COALESCE(r.status, '')) = 'verified')
         - c.virtual_balance AS used_balance,
       (SELECT SUM(fee_collected) FROM students s WHERE s.center_id = c.id AND s.status = 'Approved') AS payment_summary_total
FROM centers c WHERE c.center_code = 'SIU002';
