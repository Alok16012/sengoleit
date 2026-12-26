-- ADM-2025-00499: the course was changed after the centre forwarded it, but
-- the hold stayed at the old course's amount — before
-- add_change_student_course.sql existed.
--   Old course: 51,000 -> 50% sharing 25,500 -> half 12,750 - coupon 1,500 = 11,250 held
--   New course: 32,000 -> 50% sharing 16,000 -> half  8,000 - coupon 1,500 =  6,500
-- Returns 4,750 to the centre's wallet. Runs once: the second time the hold is
-- no longer 11,250 and nothing happens.

WITH s AS (
  UPDATE students
     SET fee_held = 6500, original_fee = 32000, center_share = 16000, university_payable = 16000
   WHERE admission_number = 'ADM-2025-00499' AND fee_held = 11250 AND status <> 'Approved'
     AND programme_id = (SELECT id FROM programs WHERE program_name = 'Executive MBA In Marketing Management')
  RETURNING center_id)
UPDATE centers c SET virtual_balance = c.virtual_balance + 4750
  FROM s WHERE c.id = s.center_id
RETURNING c.center_name, c.virtual_balance;
