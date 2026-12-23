-- ============================================================================
-- Deleting an admit card returns the fee collected for it to the centre wallet.
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- The Exam Section collects the rest of a semester's fee just before it issues
-- that semester's card ("Collect ₹2,250"). Deleting a card issued by mistake
-- removed the card and left the money taken.
--
-- admin_delete_admit_card() does both in one transaction:
--   * the card is deleted;
--   * what the Exam Section collected for THAT semester goes back to the
--     wallet of the centre that paid it, comes off the student's
--     fee_collected, and is written in the fee ledger as 'admit_card_refund'.
-- The admission and re-registration halves are not touched. Issuing the card
-- again asks for the same amount again.
--
-- The card is deleted WITHOUT a refund when the semester's result is declared
-- or a later semester's card exists: the exam was taken, so it is no mistake.
--
-- p_preview = true changes nothing and only says what would be returned.
-- ============================================================================

CREATE OR REPLACE FUNCTION admin_delete_admit_card(p_student uuid, p_semester int, p_preview boolean DEFAULT false)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s        students%ROWTYPE;
  r        record;
  v_total  numeric := 0;
  v_reason text;
BEGIN
  IF NOT has_any_perm(ARRAY['exam_section.admit_cards']) THEN
    RAISE EXCEPTION 'You are not allowed to delete admit cards.';
  END IF;

  SELECT * INTO s FROM students WHERE id = p_student FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Student not found.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM student_admit_cards WHERE student_id = p_student AND semester = p_semester) THEN
    RAISE EXCEPTION 'Semester % admit card is not there — it may already have been deleted.', p_semester;
  END IF;

  IF EXISTS (SELECT 1 FROM student_results WHERE student_id = p_student AND semester = p_semester
              AND COALESCE(status, 'Pending') <> 'Pending') THEN
    v_reason := 'result_declared';
  ELSIF EXISTS (SELECT 1 FROM student_admit_cards WHERE student_id = p_student AND semester > p_semester) THEN
    v_reason := 'later_card';
  ELSE
    -- Collected for this semester less anything already returned, per centre
    -- that paid. Never more than the student is recorded as having paid.
    FOR r IN
      SELECT COALESCE(l.center_id, s.center_id) AS center_id, sum(l.amount) AS net
        FROM student_fee_ledger l
       WHERE l.student_id = p_student AND l.term = 'Semester ' || p_semester
         AND l.kind IN ('exam_balance', 'admit_card_refund')
       GROUP BY 1 HAVING sum(l.amount) > 0
    LOOP
      r.net := LEAST(r.net, COALESCE(s.fee_collected, 0) - v_total);
      CONTINUE WHEN r.net <= 0 OR r.center_id IS NULL;
      v_total := v_total + r.net;
      IF NOT p_preview THEN
        PERFORM set_config('app.wallet_write', 'on', true);
        UPDATE centers SET virtual_balance = COALESCE(virtual_balance, 0) + r.net WHERE id = r.center_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'The centre that paid this fee was not found. Nothing was changed.'; END IF;
        INSERT INTO student_fee_ledger (student_id, center_id, amount, kind, term, note)
        VALUES (p_student, r.center_id, -r.net, 'admit_card_refund', 'Semester ' || p_semester,
                'Admit card deleted — fee returned to the wallet');
      END IF;
    END LOOP;
    IF v_total = 0 THEN v_reason := 'nothing_collected'; END IF;
  END IF;

  IF NOT p_preview THEN
    IF v_total > 0 THEN
      UPDATE students SET fee_collected = COALESCE(fee_collected, 0) - v_total WHERE id = p_student;
      PERFORM set_config('app.wallet_write', 'off', true);
    END IF;
    DELETE FROM student_admit_cards WHERE student_id = p_student AND semester = p_semester;
  END IF;

  RETURN jsonb_build_object('refund', v_total, 'reason', v_reason,
                            'fee_collected', COALESCE(s.fee_collected, 0) - v_total);
END $$;

REVOKE ALL ON FUNCTION admin_delete_admit_card(uuid, int, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_delete_admit_card(uuid, int, boolean) TO authenticated;
NOTIFY pgrst, 'reload schema';
