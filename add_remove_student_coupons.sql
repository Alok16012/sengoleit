-- ============================================================
-- Take a student's coupons off when it moves to another centre
-- ------------------------------------------------------------
-- A coupon belongs to the centre it was minted for. When the admin moved a
-- student to another centre (Edit Student → Center Name), the student kept
-- the old centre's Admission / Course Coupon: the coupon still showed as Used
-- by that student in Coupon Management, and the old centre could not use it
-- again.
--
-- admin_remove_student_coupons() takes either or both coupons off the student
-- and makes them Unused again for their own centre — in one transaction.
--
-- Only before approval. Until then no fee has been COLLECTED on the coupon's
-- discount: a hold taken at forward is topped up by the Account Dept at
-- approval (it charges whatever the hold is short of), so removing a coupon
-- from a forwarded student is still settled correctly. After approval the
-- fee already collected was priced with the coupon, so it is refused.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================

CREATE OR REPLACE FUNCTION admin_remove_student_coupons(
  p_student   uuid,
  p_admission boolean DEFAULT true,
  p_course    boolean DEFAULT true)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s   students%ROWTYPE;
  adm text; crs text;
BEGIN
  IF NOT is_admin() THEN
    RAISE EXCEPTION 'Only the university admin can remove a student''s coupon.';
  END IF;
  SELECT * INTO s FROM students WHERE id = p_student FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Student not found.'; END IF;
  IF s.status = 'Approved' THEN
    RAISE EXCEPTION 'This student is already approved and the fee was collected with the coupon — it cannot be removed now.';
  END IF;

  IF COALESCE(p_admission, false) AND s.coupon_code IS NOT NULL THEN
    adm := upper(s.coupon_code);
    UPDATE coupons SET is_used = false, used_at = NULL, application_id = NULL
     WHERE upper(COALESCE(coupon_code, '')) = adm
       AND COALESCE(coupon_type, 'discount') = 'discount';
    UPDATE students SET coupon_code = NULL, coupon_discount = NULL WHERE id = s.id;
  END IF;

  IF COALESCE(p_course, false) AND s.course_coupon_code IS NOT NULL THEN
    crs := upper(s.course_coupon_code);
    UPDATE coupons SET is_used = false, used_at = NULL, application_id = NULL
     WHERE upper(COALESCE(coupon_code, '')) = crs
       AND coupon_type = 'course';
    UPDATE students SET course_coupon_code = NULL, course_coupon_discount = NULL,
                        course_coupon_program_id = NULL
     WHERE id = s.id;
  END IF;

  RETURN jsonb_build_object('admission_coupon', adm, 'course_coupon', crs);
END $$;

REVOKE ALL ON FUNCTION admin_remove_student_coupons(uuid, boolean, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION admin_remove_student_coupons(uuid, boolean, boolean) TO authenticated;

NOTIFY pgrst, 'reload schema';

SELECT 'admin_remove_student_coupons ready' AS result;
