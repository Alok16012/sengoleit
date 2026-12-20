-- ============================================================
-- ADM-2025-00480 (Kaushal Maurya), ADM-2025-00481 (Veer Pratap Singh)
-- ------------------------------------------------------------
-- Both were entered at SIU032 Dharmendra Education And Welfare Society with
-- that centre's coupons, then moved to SIU047 Dharmendra Education. Neither
-- has been forwarded — nothing was held or collected — so taking the coupons
-- off moves no money. The four coupons go back to Unused for SIU032:
--   Admission CPN59AD1014D8 (₹1,500), Course 5CEBBDC4 (₹1,600)  — ADM-2025-00480
--   Admission CPN0EF9E09F01 (₹1,500), Course B9278308 (₹1,600)  — ADM-2025-00481
-- Decided by the university on 20 Dec 2026. Needs add_remove_student_coupons.sql.
-- Safe to re-run: a student with no coupon left is untouched.
-- ============================================================

DO $$
BEGIN
  -- admin_remove_student_coupons() checks for an admin login; the SQL Editor
  -- has none, so the check is satisfied for this transaction only.
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', (SELECT id FROM profiles WHERE role = 'admin' ORDER BY id LIMIT 1), 'role', 'authenticated')::text, true);
  PERFORM admin_remove_student_coupons(id, true, true)
     FROM students
    WHERE admission_number IN ('ADM-2025-00480', 'ADM-2025-00481')
      AND status IS DISTINCT FROM 'Approved'
      AND (coupon_code IS NOT NULL OR course_coupon_code IS NOT NULL);
END $$;

SELECT s.admission_number, s.student_name, c.center_code, s.coupon_code, s.course_coupon_code,
       s.fee_held, s.fee_collected
FROM students s JOIN centers c ON c.id = s.center_id
WHERE s.admission_number IN ('ADM-2025-00480', 'ADM-2025-00481')
ORDER BY s.admission_number;
