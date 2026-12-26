-- ============================================================================
-- Student entry: no duplicates, one running course per student.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
--
-- A student is recognised by Aadhaar number. Across ALL centres:
--   1. the same student is not entered twice for a course;
--   2. nor in two courses of the same session;
--   3. nor in another course until the present one is complete (every
--      semester's result declared and passed);
--   4. two different students may not share a mobile number;
--   5. nor an Aadhaar number (same number, another date of birth).
-- A rejected application does not count, so the student can apply again.
--
-- The form asks student_entry_check() on the Personal Info step; the trigger
-- applies the same rules when the row is saved, so they hold even if the form
-- is by-passed or two entries arrive together. Students already in the table
-- are not touched: an edit is checked only for the number it changes.
-- ============================================================================

-- Every semester's result declared and none failed — the same test as
-- courseComplete() in src/utils/reRegistration.js.
CREATE OR REPLACE FUNCTION student_course_complete(p_student uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH st AS (
    SELECT s.id, s.status, COALESCE(p.duration, 0) AS total,
           CASE WHEN p.program_name ~* 'lateral|\(\s*l\.?\s*e\.?\s*\)'
                THEN COALESCE((SELECT min(r.semester) FROM student_results r
                               WHERE r.student_id = s.id AND r.status <> 'Pending'), 1)
                ELSE 1 END AS first_sem
    FROM students s LEFT JOIN programs p ON p.id = s.programme_id
    WHERE s.id = p_student)
  SELECT COALESCE((
    SELECT st.status = 'Approved' AND st.total > 0 AND NOT EXISTS (
      SELECT 1 FROM generate_series(st.first_sem, st.total) n
      WHERE NOT EXISTS (
        SELECT 1 FROM student_results r
        WHERE r.student_id = st.id AND r.semester = n
          AND COALESCE(r.status, '') NOT IN ('', 'Pending') AND r.status !~* 'fail'))
    FROM st), false)
$$;

-- Why this entry is not allowed, or NULL when it is.
--   p_full    false = only the session of an existing student changed
-- Another centre's student is not named, only that the number is taken.
CREATE OR REPLACE FUNCTION student_entry_problem(
  p_id uuid, p_aadhar text, p_mobile text, p_dob date, p_session uuid, p_programme uuid,
  p_full boolean DEFAULT true)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o      record;
  v_all  boolean := has_any_perm(ARRAY['students.view']);
  v_who  text;
  v_aad  text := NULLIF(btrim(p_aadhar), '');
  v_mob  text := NULLIF(btrim(p_mobile), '');
BEGIN
  IF v_aad IS NOT NULL THEN
    FOR o IN
      SELECT s.id, s.student_name, s.date_of_birth, s.session_id, s.programme_id,
             COALESCE(NULLIF(s.enrollment_no, ''), NULLIF(s.admission_number, '')) AS no, s.center_id,
             p.program_name, a.session_name
      FROM students s
      LEFT JOIN programs p ON p.id = s.programme_id
      LEFT JOIN academic_sessions a ON a.id = s.session_id
      WHERE btrim(s.aadhar_no) = v_aad AND s.id IS DISTINCT FROM p_id
        AND COALESCE(s.status, '') <> 'Rejected'
      ORDER BY s.created_at DESC
    LOOP
      v_who := CASE WHEN v_all OR o.center_id IN (SELECT my_center_scope())
        THEN format('%s (%s) — %s, %s', o.student_name, COALESCE(o.no, 'no number yet'),
                    COALESCE(o.program_name, 'course not set'), COALESCE(o.session_name, 'session not set'))
        ELSE 'a student of another center' END;
      IF p_full AND o.date_of_birth IS DISTINCT FROM p_dob THEN
        RETURN 'This Aadhaar number is already registered to another student: ' || v_who || '.';
      END IF;
      IF o.session_id IS NOT DISTINCT FROM p_session THEN
        RETURN 'This student already has an admission in this session: ' || v_who
          || '. Two admissions in the same session are not allowed.';
      END IF;
      IF p_full AND o.programme_id IS NOT DISTINCT FROM p_programme THEN
        RETURN 'This student is already entered for this course: ' || v_who || '.';
      END IF;
      IF p_full AND NOT student_course_complete(o.id) THEN
        RETURN 'This student''s present course is not complete yet: ' || v_who
          || '. A new admission can be taken only after it is complete.';
      END IF;
    END LOOP;
  END IF;

  IF v_mob IS NOT NULL THEN
    SELECT s.student_name, COALESCE(NULLIF(s.enrollment_no, ''), NULLIF(s.admission_number, '')) AS no, s.center_id INTO o
    FROM students s
    WHERE btrim(s.mobile_no) = v_mob AND s.id IS DISTINCT FROM p_id
      AND COALESCE(s.status, '') <> 'Rejected'
      AND btrim(COALESCE(s.aadhar_no, '')) IS DISTINCT FROM COALESCE(v_aad,
            (SELECT btrim(me.aadhar_no) FROM students me WHERE me.id = p_id), '-')
    ORDER BY s.created_at DESC LIMIT 1;
    IF FOUND THEN
      RETURN 'This mobile number is already registered to another student: '
        || CASE WHEN v_all OR o.center_id IN (SELECT my_center_scope())
             THEN format('%s (%s)', o.student_name, COALESCE(o.no, 'no number yet'))
             ELSE 'a student of another center' END || '.';
    END IF;
  END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION student_course_complete(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION student_entry_problem(uuid, text, text, date, uuid, uuid, boolean) FROM PUBLIC, anon, authenticated;

-- What the form asks before it goes on. For an existing student pass NULL for
-- a number that has not changed.
CREATE OR REPLACE FUNCTION student_entry_check(
  p_student uuid, p_aadhar text, p_mobile text, p_dob date, p_session uuid, p_programme uuid)
RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Only those who enter students: the university's logins and the centres.
  IF NOT has_any_perm(ARRAY['students.view', 'students.edit', 'students.add'])
     AND NOT EXISTS (SELECT 1 FROM my_center_scope()) THEN
    RAISE EXCEPTION 'Not allowed.';
  END IF;
  RETURN student_entry_problem(p_student, p_aadhar, p_mobile, p_dob, p_session, p_programme);
END $$;

REVOKE ALL ON FUNCTION student_entry_check(uuid, text, text, date, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION student_entry_check(uuid, text, text, date, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION enforce_student_entry()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  fresh   boolean := TG_OP = 'INSERT';
  aad     boolean;
  mob     boolean;
  problem text;
BEGIN
  IF NEW.status = 'Rejected' THEN RETURN NEW; END IF;
  -- A rejected application taken up again counts as new.
  IF NOT fresh THEN fresh := COALESCE(OLD.status, '') = 'Rejected'; END IF;
  aad := fresh OR NEW.aadhar_no IS DISTINCT FROM OLD.aadhar_no;
  mob := fresh OR NEW.mobile_no IS DISTINCT FROM OLD.mobile_no;
  IF NOT aad AND NOT mob AND NEW.session_id IS NOT DISTINCT FROM OLD.session_id THEN RETURN NEW; END IF;

  -- Two entries for one person at the same moment: the second waits here, then
  -- sees the first.
  PERFORM pg_advisory_xact_lock(hashtext('student-entry'));

  problem := student_entry_problem(NEW.id, NEW.aadhar_no, CASE WHEN mob THEN NEW.mobile_no END,
                                   NEW.date_of_birth, NEW.session_id, NEW.programme_id, aad);
  IF problem IS NOT NULL THEN RAISE EXCEPTION '%', problem; END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_enforce_student_entry ON students;
CREATE TRIGGER trg_enforce_student_entry
  BEFORE INSERT OR UPDATE OF aadhar_no, mobile_no, session_id, status ON students
  FOR EACH ROW EXECUTE FUNCTION enforce_student_entry();

NOTIFY pgrst, 'reload schema';

SELECT 'student entry checks ready' AS result;
