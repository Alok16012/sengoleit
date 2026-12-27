-- ============================================================
-- Re-Registration: several semesters at once, fee and request together
-- ------------------------------------------------------------
-- The screen used to take the fee from the wallet and then record the request,
-- as two separate writes made by the center's own login. This function does
-- both in one step: either both happen or neither does, and never when the
-- balance is short.
--
-- The amount is worked out by the app from the Examination Calendar's Admit
-- Card Issue Dates (100% of a semester whose date has come, 50% otherwise) and
-- shown to the center before it is sent; the Account Dept. sees the same
-- working beside the request before approving it. p_collected is the fee the
-- app counted as already collected: if it has changed meanwhile, nothing is
-- taken and the center is asked to open the request again.
--
-- Centers can no longer insert into re_registrations directly: a row marked as
-- held without the money having been taken would be "refunded" on rejection.
--
-- Depends on: add_re_registration.sql, add_re_registration_hold.sql,
--             fix_wallet_writes.sql, add_user_management.sql
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================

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

REVOKE ALL ON FUNCTION re_registration_request(uuid, text, text, numeric, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION re_registration_request(uuid, text, text, numeric, numeric, text) TO authenticated;

DROP POLICY IF EXISTS rereg_center_insert_own ON re_registrations;

NOTIFY pgrst, 'reload schema';

SELECT 'multi-semester re-registration ready' AS result;
