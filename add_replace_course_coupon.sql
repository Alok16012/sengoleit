-- ============================================================================
-- Replace a student's Course Coupon with another one.
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- Coupon Management → Course Coupons → Apply refused a student who already had
-- a Course Coupon. admin_replace_course_coupon() swaps it, in one transaction:
--   * the new coupon is marked used and written onto the student;
--   * the old coupon becomes Unused again for its own centre;
--   * p_refund — what the centre was charged extra because the old coupon was
--     smaller — goes back to the wallet. The page works it out
--     (src/utils/applyLateCoupon.js); here it is capped at the difference
--     between the two coupons and at what the student has paid.
--     An approved student's fee_collected goes down, with a 'coupon_refund'
--     line in the ledger; before approval it comes off the hold (fee_held).
--
-- p_old_code is the coupon the admin saw on screen: if the student's coupon has
-- changed since, nothing happens.
-- ============================================================================

CREATE OR REPLACE FUNCTION admin_replace_course_coupon(
  p_student uuid, p_coupon uuid, p_old_code text, p_refund numeric DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  st students%ROWTYPE;
  cp coupons%ROWTYPE;
  v_old text; v_old_amt numeric; v_new numeric; v_paid numeric; v_refund numeric;
  v_approved boolean;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Only the university admin can change a student''s coupon.';
  END IF;

  SELECT * INTO st FROM students WHERE id = p_student FOR UPDATE;
  IF st.id IS NULL THEN RAISE EXCEPTION 'Student not found.'; END IF;
  v_old := upper(st.course_coupon_code);
  v_old_amt := COALESCE(st.course_coupon_discount, 0);
  IF v_old IS NULL OR v_old IS DISTINCT FROM upper(btrim(p_old_code)) THEN
    RAISE EXCEPTION 'This student''s Course Coupon has changed (now %). Check again.', COALESCE(v_old, 'none');
  END IF;

  SELECT * INTO cp FROM coupons WHERE id = p_coupon FOR UPDATE;
  IF cp.id IS NULL THEN RAISE EXCEPTION 'Coupon not found.'; END IF;
  IF cp.coupon_type IS DISTINCT FROM 'course' THEN
    RAISE EXCEPTION 'Only a Course Coupon can replace a Course Coupon.';
  END IF;
  IF COALESCE(cp.is_used, false) OR cp.used_at IS NOT NULL THEN
    RAISE EXCEPTION 'Coupon % is already used.', cp.coupon_code;
  END IF;
  IF COALESCE(cp.is_disabled, false) THEN
    RAISE EXCEPTION 'Coupon % is disabled.', cp.coupon_code;
  END IF;
  IF cp.center_id IS DISTINCT FROM st.center_id THEN
    RAISE EXCEPTION 'Coupon % belongs to a different centre than this student.', cp.coupon_code;
  END IF;
  IF cp.program_id IS NOT NULL AND cp.program_id IS DISTINCT FROM st.programme_id THEN
    RAISE EXCEPTION 'Course Coupon % is for a different course than this student.', cp.coupon_code;
  END IF;
  v_new := round(COALESCE(cp.face_value, 0));
  IF v_new <= 0 THEN RAISE EXCEPTION 'Coupon % has no amount.', cp.coupon_code; END IF;

  v_approved := COALESCE(st.status, '') = 'Approved';
  v_paid := COALESCE(CASE WHEN v_approved THEN st.fee_collected ELSE st.fee_held END, 0);
  v_refund := GREATEST(LEAST(round(COALESCE(p_refund, 0)), v_new - v_old_amt, v_paid), 0);

  UPDATE coupons SET is_used = false, used_at = NULL, application_id = NULL
   WHERE upper(COALESCE(coupon_code, '')) = v_old AND coupon_type = 'course';
  UPDATE coupons SET is_used = true, used_at = now() WHERE id = cp.id;
  UPDATE students SET course_coupon_code = upper(cp.coupon_code), course_coupon_discount = v_new,
                      course_coupon_program_id = programme_id
   WHERE id = st.id;

  IF v_refund > 0 THEN
    PERFORM set_config('app.wallet_write', 'on', true);
    UPDATE centers SET virtual_balance = COALESCE(virtual_balance, 0) + v_refund WHERE id = st.center_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'The student''s centre was not found. Nothing was changed.'; END IF;
    PERFORM set_config('app.wallet_write', 'off', true);
    IF v_approved THEN
      UPDATE students SET fee_collected = fee_collected - v_refund WHERE id = st.id;
      INSERT INTO student_fee_ledger (student_id, center_id, amount, kind, term, note)
      VALUES (st.id, st.center_id, -v_refund, 'coupon_refund', st.semester_year,
              'Course Coupon ' || v_old || ' (₹' || v_old_amt || ') replaced by ' || upper(cp.coupon_code)
              || ' (₹' || v_new || ') — ₹' || v_refund || ' returned to the centre wallet.');
    ELSE
      UPDATE students SET fee_held = fee_held - v_refund WHERE id = st.id;
    END IF;
  END IF;

  RETURN jsonb_build_object('refund', v_refund, 'code', upper(cp.coupon_code), 'freed', v_old);
END $$;

REVOKE ALL ON FUNCTION admin_replace_course_coupon(uuid, uuid, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_replace_course_coupon(uuid, uuid, text, numeric) TO authenticated;
NOTIFY pgrst, 'reload schema';
