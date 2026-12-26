-- ============================================================================
-- Change the course / session of a student whose fee is already on hold.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
--
-- When a centre forwards a student, the fee is held from its wallet
-- (students.fee_held). When the university then edited the student and changed
-- the course, session or semester, the hold stayed at the OLD course's amount.
--
-- admin_change_student_course() changes the course and the hold together, in
-- one transaction: a dearer course takes the difference from the centre's
-- wallet, a cheaper one returns it. If the wallet is short nothing changes —
-- neither the course nor the money.
--
-- p_hold is worked out by the page from the fee structure, like the hold taken
-- at forward. p_expected is the hold the admin was shown: if it has changed
-- since (another tab, an approval), nothing happens.
--
-- A Course Coupon belongs to one course, so it comes off when the course
-- changes and goes back to Unused for its centre.
--
-- Not for an approved student: its hold has become fee_collected.
-- ============================================================================

CREATE OR REPLACE FUNCTION admin_change_student_course(
  p_student uuid, p_programme uuid, p_session uuid, p_semester text,
  p_hold numeric, p_expected numeric)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s      students%ROWTYPE;
  v_new  numeric := round(p_hold);
  v_diff numeric;
  v_bal  numeric;
  v_freed text;
BEGIN
  IF NOT has_perm('students.edit') THEN
    RAISE EXCEPTION 'Only the university can change the course of a forwarded student.';
  END IF;
  IF p_programme IS NULL OR p_session IS NULL THEN
    RAISE EXCEPTION 'Choose a course and a session.';
  END IF;
  IF v_new IS NULL OR v_new < 0 THEN
    RAISE EXCEPTION 'The fee to hold could not be worked out.';
  END IF;

  SELECT * INTO s FROM students WHERE id = p_student FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Student not found.'; END IF;
  IF s.status = 'Approved' THEN
    RAISE EXCEPTION 'This student is already approved — the fee has been collected.';
  END IF;
  IF s.fee_held IS NULL THEN RAISE EXCEPTION 'No fee is on hold for this student.'; END IF;
  IF s.fee_held IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'The fee on hold has changed since this page was opened. Open the student again.';
  END IF;

  v_diff := v_new - s.fee_held;
  IF v_diff <> 0 THEN
    SELECT virtual_balance INTO v_bal FROM centers WHERE id = s.center_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'The student''s centre was not found.'; END IF;
    v_bal := COALESCE(v_bal, 0);
    IF v_bal < v_diff THEN
      RAISE EXCEPTION 'Insufficient wallet balance: % available, % more needed.', v_bal, v_diff;
    END IF;
    PERFORM set_config('app.wallet_write', 'on', true);
    UPDATE centers SET virtual_balance = v_bal - v_diff WHERE id = s.center_id;
    PERFORM set_config('app.wallet_write', 'off', true);
  END IF;

  IF p_programme IS DISTINCT FROM s.programme_id
     AND (s.course_coupon_code IS NOT NULL OR COALESCE(s.course_coupon_discount, 0) > 0) THEN
    v_freed := upper(s.course_coupon_code);
    UPDATE coupons SET is_used = false, used_at = NULL, application_id = NULL
     WHERE upper(COALESCE(coupon_code, '')) = v_freed AND coupon_type = 'course';
    UPDATE students SET course_coupon_code = NULL, course_coupon_discount = NULL,
                        course_coupon_program_id = NULL
     WHERE id = s.id;
  END IF;

  UPDATE students
     SET programme_id = p_programme, session_id = p_session,
         semester_year = COALESCE(NULLIF(p_semester, ''), semester_year),
         fee_held = v_new
   WHERE id = s.id;

  RETURN jsonb_build_object('held_before', s.fee_held, 'held_now', v_new, 'freed_coupon', v_freed);
END $$;

REVOKE ALL ON FUNCTION admin_change_student_course(uuid, uuid, uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_change_student_course(uuid, uuid, uuid, text, numeric, numeric) TO authenticated;

NOTIFY pgrst, 'reload schema';

SELECT 'admin_change_student_course ready' AS result;
