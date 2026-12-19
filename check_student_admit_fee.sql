-- ============================================================
-- Why did this student get these admit cards, and this fee?
-- ------------------------------------------------------------
-- READ-ONLY: changes nothing. For one student it prints, as a single JSON
-- value, everything the admit-card gate and the fee are worked out from:
--   • the student's term, the fee collected and the sharing % frozen on it
--   • the course (Semester / Year based, how many semesters)
--   • the session's dates and its Examination Calendar
--   • the centre's Center Sharing %
--   • the course's fee structure and every fee item with its category
--     (entry = once, multiply = every semester, multiply2 = from Sem 2,
--      divide = spread over all semesters)
--   • every admit card issued, and every amount taken from the centre's
--     wallet for this student, with the date
--
-- Put the Enrollment No. on the line marked below, run in Supabase -> SQL
-- Editor, and copy the result cell.
-- ============================================================

WITH s AS (
  SELECT st.* FROM students st
   WHERE upper(st.enrollment_no) = upper('EN26MPSPO0001')   -- <-- Enrollment No.
   LIMIT 1
), sj AS (
  SELECT to_jsonb(s) AS j FROM s
)
SELECT jsonb_pretty(jsonb_build_object(
  'today', now(),
  'student', (SELECT jsonb_build_object(
      'enrollment_no',          j -> 'enrollment_no',
      'semester_year',          j -> 'semester_year',
      'approval_status',        j -> 'approval_status',
      'created_at',             j -> 'created_at',
      'date_of_submission',     j -> 'date_of_submission',
      'exam_forwarded_at',      j -> 'exam_forwarded_at',
      'fee_collected',          j -> 'fee_collected',
      'fee_held',               j -> 'fee_held',
      'coupon_discount',        j -> 'coupon_discount',
      'course_coupon_discount', j -> 'course_coupon_discount',
      'fee_sharing_pct',        j -> 'fee_sharing_pct') FROM sj),
  'course', (SELECT jsonb_build_object(
      'program_name',  to_jsonb(p) -> 'program_name',
      'duration',      to_jsonb(p) -> 'duration',
      'semester_year', to_jsonb(p) -> 'semester_year')
      FROM programs p JOIN s ON p.id = s.programme_id),
  'session', (SELECT to_jsonb(a) FROM academic_sessions a JOIN s ON a.id = s.session_id),
  'centre', (SELECT jsonb_build_object(
      'center_code',     to_jsonb(c) -> 'center_code',
      'fee_sharing',     to_jsonb(c) -> 'fee_sharing',
      'virtual_balance', to_jsonb(c) -> 'virtual_balance')
      FROM centers c JOIN s ON c.id = s.center_id),
  'exam_calendar', (SELECT jsonb_agg(to_jsonb(e) - 'id' - 'session_id' - 'created_at' ORDER BY e.semester)
      FROM exam_calendar e JOIN s ON e.session_id = s.session_id),
  'fee_structures', (SELECT jsonb_agg(jsonb_build_object(
      'for_this_session', f.session_id = s.session_id,
      'structure', to_jsonb(f) - 'id' - 'program_id',
      'items', (SELECT jsonb_agg(to_jsonb(i) - 'id' - 'fee_structure_id' - 'created_at')
                  FROM fee_items i WHERE i.fee_structure_id = f.id)))
      FROM fee_structures f JOIN s ON f.program_id = s.programme_id),
  'admit_cards', (SELECT jsonb_agg(jsonb_build_object(
      'semester', c.semester, 'generated_at', c.generated_at, 'released_at', c.released_at) ORDER BY c.semester)
      FROM student_admit_cards c JOIN s ON c.student_id = s.id),
  'fee_ledger', (SELECT jsonb_agg(jsonb_build_object(
      'amount', l.amount, 'kind', l.kind, 'term', l.term, 'note', l.note, 'created_at', l.created_at) ORDER BY l.created_at)
      FROM student_fee_ledger l JOIN s ON l.student_id = s.id)
)) AS result;
