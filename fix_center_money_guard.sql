-- Wallets, fee sharing and approval: only the university can change them.
--
-- guard_center_money() was SECURITY DEFINER and let `current_user = postgres`
-- through. Inside a SECURITY DEFINER function current_user IS the owner
-- (postgres), so it let everyone through: a center could write its own wallet.
-- The guards below are SECURITY INVOKER, so current_user is the real caller:
--   authenticated / anon  -> a direct write from the browser; checked here
--   postgres              -> the SQL editor, or one of the RPCs that has already
--                            checked who is asking (forward, re-register, ...)
--
-- Run once in Supabase -> SQL Editor, AFTER add_redeem_approval_code.sql and
-- after the site that uses it is live. Safe to re-run.

-- 1) The wallet columns ------------------------------------------------------
CREATE OR REPLACE FUNCTION guard_center_money() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF NEW.virtual_balance IS NOT DISTINCT FROM OLD.virtual_balance
     AND NEW.coupon_wallet_balance IS NOT DISTINCT FROM OLD.coupon_wallet_balance
     AND NEW.commission_balance IS NOT DISTINCT FROM OLD.commission_balance THEN
    RETURN NEW;
  END IF;
  IF has_any_perm(ARRAY['account_dept.students','account_dept.recharge_verify','account_dept.recharge_edit',
       'account_dept.recharge_delete','account_dept.re_registration','account_dept.centers',
       'account_dept.approval_codes','exam_section.admit_cards','coupons.generate','coupons.commission',
       'students.re_register']) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'The wallet balance can only be changed by the university. Refresh the page and try again.';
END $$;

DROP TRIGGER IF EXISTS trg_guard_center_money ON centers;
CREATE TRIGGER trg_guard_center_money BEFORE UPDATE ON centers
  FOR EACH ROW EXECUTE FUNCTION guard_center_money();

-- 2) What the office sets on a center ----------------------------------------
-- A center's own login, its super center and the public form may write a center
-- row, but not these. They are put back rather than refused: the forms send the
-- whole row, and an old value in it must not stop an honest edit.
CREATE OR REPLACE FUNCTION guard_center_office_fields() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF is_admin() OR is_doc_dept() OR staff_can('centers', 'w') THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.virtual_balance       := 0;
    NEW.coupon_wallet_balance := 0;
    NEW.commission_balance    := 0;
    NEW.fee_sharing           := 0;
    NEW.commission            := 0;
    NEW.with_letter_price     := 0;
    NEW.without_letter_price  := 0;
    NEW.entry_types           := NULL;
    NEW.adm_sessions          := NULL;
    NEW.is_staging            := false;
    NEW.center_type           := 'center';
    NEW.approval_status       := 'pending';
    NEW.status                := 'Pending';
    NEW.kyc_status            := 'Pending';
    RETURN NEW;
  END IF;

  NEW.fee_sharing          := OLD.fee_sharing;
  NEW.commission           := OLD.commission;
  NEW.with_letter_price    := OLD.with_letter_price;
  NEW.without_letter_price := OLD.without_letter_price;
  NEW.entry_types          := OLD.entry_types;
  NEW.adm_sessions         := OLD.adm_sessions;
  NEW.staff_name           := OLD.staff_name;
  NEW.is_staging           := OLD.is_staging;
  NEW.center_type          := OLD.center_type;
  NEW.super_center_id      := OLD.super_center_id;
  NEW.status               := OLD.status;
  NEW.kyc_status           := OLD.kyc_status;

  -- An application may only be sent back for checking, never moved ahead.
  IF NEW.approval_status IS DISTINCT FROM OLD.approval_status
     AND NOT (NEW.approval_status = 'pending' AND COALESCE(OLD.approval_status, 'pending') IN ('pending', 'hold', 'rejected'))
     AND NOT (NEW.approval_status = 'doc_verified' AND OLD.approval_status = 'account_hold') THEN
    RAISE EXCEPTION 'Only the university can change the status of a center.';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_guard_center_office_fields ON centers;
CREATE TRIGGER trg_guard_center_office_fields BEFORE INSERT OR UPDATE ON centers
  FOR EACH ROW EXECUTE FUNCTION guard_center_office_fields();

-- 3) What the office sets on a student ---------------------------------------
-- fee_held is money taken from the wallet, and rejecting a student pays it back:
-- a center that could write it could mint a balance.
CREATE OR REPLACE FUNCTION guard_student_office_fields() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
DECLARE rate numeric;
BEGIN
  IF current_user NOT IN ('anon', 'authenticated') THEN RETURN NEW; END IF;
  IF is_admin() OR is_doc_dept() OR staff_can('students', 'w') THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.status              := 'Pending';
    NEW.fee_held            := NULL;
    NEW.fee_collected       := NULL;
    NEW.forwarded_at        := NULL;
    NEW.doc_verified_at     := NULL;
    NEW.account_approved_at := NULL;
    NEW.exam_forwarded_at   := NULL;
    NEW.enrollment_no       := NULL;
    NEW.registration_no     := NULL;
    -- The form freezes the center's sharing rate on the admission; never more
    -- than the center really has.
    IF NEW.fee_sharing_pct IS NOT NULL THEN
      SELECT LEAST(GREATEST(COALESCE(c.fee_sharing, 0), 0), 100) INTO rate FROM centers c WHERE c.id = NEW.center_id;
      NEW.fee_sharing_pct := LEAST(NEW.fee_sharing_pct, COALESCE(rate, 0));
    END IF;
    RETURN NEW;
  END IF;

  NEW.fee_held            := OLD.fee_held;
  NEW.fee_collected       := OLD.fee_collected;
  NEW.fee_sharing_pct     := OLD.fee_sharing_pct;
  NEW.forwarded_at        := OLD.forwarded_at;
  NEW.doc_verified_at     := OLD.doc_verified_at;
  NEW.account_approved_at := OLD.account_approved_at;
  NEW.exam_forwarded_at   := OLD.exam_forwarded_at;
  NEW.enrollment_no       := OLD.enrollment_no;
  NEW.registration_no     := OLD.registration_no;
  -- A corrected application goes back to Pending; nothing else moves it.
  IF NEW.status IS DISTINCT FROM OLD.status
     AND NOT (NEW.status = 'Pending' AND (OLD.status = 'Rejected' OR (OLD.status = 'Hold' AND OLD.doc_verified_at IS NULL))) THEN
    NEW.status := OLD.status;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_a_guard_student_office_fields ON students;
CREATE TRIGGER trg_a_guard_student_office_fields BEFORE INSERT OR UPDATE ON students
  FOR EACH ROW EXECUTE FUNCTION guard_student_office_fields();

-- 4) Paying a hold back is the office's act (Document / Account Dept reject).
--    It asked nobody who they were, and the public key could call it.
CREATE OR REPLACE FUNCTION student_release_hold(p_student uuid)
RETURNS numeric
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  held numeric;
  ctr  uuid;
BEGIN
  IF NOT (is_admin() OR is_doc_dept() OR has_any_perm(ARRAY['document_dept.reject', 'account_dept.students'])) THEN
    RAISE EXCEPTION 'Only the university can return a held fee.';
  END IF;

  SELECT fee_held, center_id INTO held, ctr FROM students WHERE id = p_student FOR UPDATE;
  IF held IS NULL OR held <= 0 OR ctr IS NULL THEN
    UPDATE students SET fee_held = NULL WHERE id = p_student;
    RETURN 0;
  END IF;

  UPDATE centers SET virtual_balance = COALESCE(virtual_balance, 0) + held WHERE id = ctr;
  UPDATE students SET fee_held = NULL WHERE id = p_student;
  RETURN held;
END $$;
REVOKE ALL ON FUNCTION student_release_hold(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION student_release_hold(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
SELECT 'center money guard ready' AS result;
