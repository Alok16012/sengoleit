-- Re-registration only into a semester that has started.
--
-- A semester is six months: Semester 1 starts with the session, Semester 2 six
-- months later, and so on. Session July 2025 -> Semester 4 starts in January
-- 2027. A semester whose Admit Card Issue Date has come has started too.
--
-- src/utils/reRegistration.js (semesterOpensOn) works it out the same way for
-- the screen; this is what enforces it.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run. Needs
-- add_multi_semester_re_registration.sql.

CREATE OR REPLACE FUNCTION semester_opens_on(p_session uuid, p_sem int) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT (date_trunc('month', start_date) + make_interval(months => 6 * (GREATEST(p_sem, 1) - 1)))::date
    FROM academic_sessions WHERE id = p_session AND start_date IS NOT NULL
$$;
REVOKE ALL ON FUNCTION semester_opens_on(uuid, int) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION re_registration_request(
  p_student uuid, p_from text, p_to text, p_amount numeric,
  p_collected numeric, p_remarks text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s      students%ROWTYPE;
  bal    numeric;
  amt    numeric := round(COALESCE(p_amount, 0));
  cur_n  int;
  to_n   int := COALESCE(substring(p_to from '\d+')::int, 0);
  total  int;
  new_id uuid;
  first_sem int;
  opens  date;
BEGIN
  SELECT * INTO s FROM students WHERE id = p_student FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Student not found.'; END IF;

  IF NOT has_perm('students.re_register') AND NOT EXISTS (
    SELECT 1 FROM centers c
     WHERE c.id = s.center_id AND lower(c.email) = lower(auth.jwt() ->> 'email')
  ) THEN
    RAISE EXCEPTION 'You can only re-register your own center''s students.';
  END IF;

  IF s.status IS DISTINCT FROM 'Approved' THEN
    RAISE EXCEPTION 'Only an approved student can be re-registered.';
  END IF;
  IF amt < 0 THEN RAISE EXCEPTION 'The amount is not valid.'; END IF;
  IF EXISTS (SELECT 1 FROM re_registrations WHERE student_id = p_student AND status = 'Pending') THEN
    RAISE EXCEPTION 'A re-registration request of this student is already waiting for verification.';
  END IF;
  IF round(COALESCE(s.fee_collected, 0)) <> round(COALESCE(p_collected, 0)) THEN
    RAISE EXCEPTION 'The fee collected from this student has changed. Close this and open it again.';
  END IF;

  -- Forward only, and not past the end of the course.
  cur_n := GREATEST(COALESCE(substring(s.semester_year from '\d+')::int, 1), 1);
  SELECT COALESCE(duration::int, 0) INTO total FROM programs WHERE id = s.programme_id;
  IF p_to ILIKE '%year%' THEN total := CEIL(COALESCE(total, 0) / 2.0); END IF;
  IF to_n <= cur_n OR (COALESCE(total, 0) > 0 AND to_n > total) THEN
    RAISE EXCEPTION 'The student cannot be re-registered into %.', p_to;
  END IF;

  -- Not into a semester that has not started.
  first_sem := CASE WHEN p_to ILIKE '%year%' THEN (to_n - 1) * 2 + 1 ELSE to_n END;
  opens := semester_opens_on(s.session_id, first_sem);
  IF opens > (now() AT TIME ZONE 'Asia/Kolkata')::date AND NOT EXISTS (
    SELECT 1 FROM exam_calendar e WHERE e.session_id = s.session_id AND e.semester = first_sem
       AND e.admit_card_issued_on <= (now() AT TIME ZONE 'Asia/Kolkata')::date) THEN
    RAISE EXCEPTION '% has not started yet. Re-registration for it opens on %.', p_to, to_char(opens, 'DD/MM/YYYY');
  END IF;

  IF amt > 0 THEN
    SELECT virtual_balance INTO bal FROM centers WHERE id = s.center_id FOR UPDATE;
    IF bal IS NULL THEN RAISE EXCEPTION 'Center wallet not found.'; END IF;
    IF bal < amt THEN
      RAISE EXCEPTION 'The center''s wallet has ₹% — ₹% is needed.', round(bal), amt;
    END IF;
    PERFORM set_config('app.wallet_write', 'on', true);
    UPDATE centers SET virtual_balance = bal - amt WHERE id = s.center_id;
    PERFORM set_config('app.wallet_write', 'off', true);
  END IF;

  INSERT INTO re_registrations (student_id, center_id, session_id, from_term, to_term, fee_amount, remarks, held_at)
  VALUES (p_student, s.center_id, s.session_id, p_from, p_to, amt, NULLIF(btrim(p_remarks), ''),
          CASE WHEN amt > 0 THEN now() END)
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;

NOTIFY pgrst, 'reload schema';
SELECT 're-registration opens with the semester' AS result;
