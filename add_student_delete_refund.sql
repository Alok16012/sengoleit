-- ============================================================
-- Deleting a student gives the centre its money back, and leaves a record
-- ------------------------------------------------------------
-- Students → Delete removed the row and nothing else. Whatever the centre's
-- wallet had paid for that student — the hold taken when it was forwarded, or
-- the fee collected at approval, re-registration and admit card — stayed out
-- of the wallet, and the fee lines went with the student (ON DELETE CASCADE).
-- The Wallet Summary's Used Balance kept counting the money while the Payment
-- Summary, which lists students, could no longer show where it went: Aman Soft
-- GIMT ended up ₹17,000 apart with nothing on either page to explain it.
--
-- admin_delete_student() now does the delete in one transaction:
--   • the held fee always goes back to the centre's wallet (as on rejection);
--   • the collected fee goes back too unless the admin unticks it;
--   • a row in deleted_students keeps who it was, the centre, both amounts,
--     what was refunded, who deleted it and when;
--   • a coupon reserved by the application is released, as before.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================

CREATE TABLE IF NOT EXISTS deleted_students (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id       uuid NOT NULL,
  student_name     text,
  admission_number text,
  enrollment_no    text,
  status           text,
  center_id        uuid,
  programme_id     uuid,
  session_id       uuid,
  fee_held         numeric,
  fee_collected    numeric,
  refunded         numeric NOT NULL DEFAULT 0,
  wallet_after     numeric,
  deleted_by       text,
  deleted_at       timestamptz NOT NULL DEFAULT now(),
  snapshot         jsonb
);
CREATE INDEX IF NOT EXISTS idx_deleted_students_center ON deleted_students(center_id);

ALTER TABLE deleted_students ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS deleted_students_admin_read ON deleted_students;
CREATE POLICY deleted_students_admin_read ON deleted_students
  FOR SELECT TO authenticated USING (is_admin() OR has_perm('students.delete'));

CREATE OR REPLACE FUNCTION admin_delete_student(p_student uuid, p_refund_collected boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s      students%ROWTYPE;
  held   numeric;
  coll   numeric;
  refund numeric;
  bal    numeric;
  v_by   text := COALESCE(NULLIF(auth.jwt() ->> 'email', ''), auth.uid()::text, 'admin');
BEGIN
  IF NOT (is_admin() OR has_perm('students.delete')) THEN
    RAISE EXCEPTION 'You are not allowed to delete students.';
  END IF;

  SELECT * INTO s FROM students WHERE id = p_student FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Student not found — it may already have been deleted.'; END IF;

  held   := GREATEST(COALESCE(s.fee_held, 0), 0);
  coll   := GREATEST(COALESCE(s.fee_collected, 0), 0);
  refund := round(held + CASE WHEN COALESCE(p_refund_collected, true) THEN coll ELSE 0 END);

  IF refund > 0 AND s.center_id IS NOT NULL THEN
    PERFORM set_config('app.wallet_write', 'on', true);
    SELECT virtual_balance INTO bal FROM centers WHERE id = s.center_id FOR UPDATE;
    UPDATE centers SET virtual_balance = COALESCE(bal, 0) + refund WHERE id = s.center_id;
    bal := COALESCE(bal, 0) + refund;
  ELSE
    refund := 0;
    SELECT virtual_balance INTO bal FROM centers WHERE id = s.center_id;
  END IF;

  INSERT INTO deleted_students (student_id, student_name, admission_number, enrollment_no, status,
                                center_id, programme_id, session_id, fee_held, fee_collected,
                                refunded, wallet_after, deleted_by, snapshot)
  VALUES (s.id, s.student_name, s.admission_number, s.enrollment_no, s.status,
          s.center_id, s.programme_id, s.session_id, s.fee_held, s.fee_collected,
          refund, bal, v_by, to_jsonb(s));

  UPDATE coupons SET is_used = false, used_at = NULL, application_id = NULL
   WHERE application_id = s.id;

  DELETE FROM students WHERE id = s.id;

  RETURN jsonb_build_object('refunded', refund, 'wallet_after', bal);
END $$;

REVOKE ALL ON FUNCTION admin_delete_student(uuid, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_delete_student(uuid, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';

SELECT 'admin_delete_student ready' AS result;
