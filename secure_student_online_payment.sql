-- Website -> "this student fee has been paid": only the website's server may say it.
--
-- student_payment_confirm() credited the fee for anyone who had the public key.
-- It now needs a secret that only the website's server holds (ERP_PAYMENT_SECRET
-- in its Vercel settings); the database keeps just its SHA-256. Without it the
-- payment is only noted as reported, nothing is credited, and the Accounts
-- Department can credit it after checking the bank: student_payment_verify().
--
-- Run once in Supabase -> SQL Editor. Safe to re-run. Set the secret's hash with:
--   INSERT INTO app_secrets (name, sha256) VALUES ('erp_payment', '<sha256 hex>')
--   ON CONFLICT (name) DO UPDATE SET sha256 = EXCLUDED.sha256;

CREATE TABLE IF NOT EXISTS app_secrets (name text PRIMARY KEY, sha256 text NOT NULL);
ALTER TABLE app_secrets ENABLE ROW LEVEL SECURITY;      -- and no policy: nobody reads it
REVOKE ALL ON app_secrets FROM PUBLIC, anon, authenticated;

ALTER TABLE student_payment_intents ADD COLUMN IF NOT EXISTS reported_paid_at timestamptz;

-- The credit itself, once per transaction. Internal: not callable from outside.
CREATE OR REPLACE FUNCTION _student_payment_credit(p_txn text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  i        student_payment_intents%ROWTYPE;
  s        students%ROWTYPE;
  is_year  boolean;
  cur      int;
  inserted int;
BEGIN
  SELECT * INTO i FROM student_payment_intents WHERE txn_id = btrim(COALESCE(p_txn, ''));
  IF i.txn_id IS NULL THEN RETURN false; END IF;

  INSERT INTO student_online_payments (student_id, kind, amount, txn_id)
  VALUES (i.student_id, i.kind, i.amount, i.txn_id)
  ON CONFLICT (txn_id) DO NOTHING;
  GET DIAGNOSTICS inserted = ROW_COUNT;
  IF inserted = 0 THEN RETURN true; END IF;   -- already recorded: never credit twice

  UPDATE students SET fee_collected = COALESCE(fee_collected, 0) + i.amount WHERE id = i.student_id;

  IF i.kind = 're_registration' THEN
    SELECT * INTO s FROM students WHERE id = i.student_id;
    is_year := COALESCE(s.semester_year, '') ~* 'year';
    cur := GREATEST(COALESCE(NULLIF(regexp_replace(COALESCE(s.semester_year,''), '\D', '', 'g'), '')::int, 1), 1);
    INSERT INTO re_registrations (student_id, center_id, session_id, from_term, to_term, fee_amount, status, remarks)
    SELECT s.id, s.center_id, s.session_id, s.semester_year,
      ordinal(cur + 1) || CASE WHEN is_year THEN ' Year' ELSE ' Semester' END,
      i.amount, 'Pending', 'Paid online by the student · ' || i.txn_id
    WHERE NOT EXISTS (SELECT 1 FROM re_registrations r WHERE r.student_id = s.id AND r.status = 'Pending');
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION _student_payment_credit(text) FROM PUBLIC, anon, authenticated;

-- Called by the website. Returns whether the transaction is a student payment.
DROP FUNCTION IF EXISTS student_payment_confirm(text);
CREATE OR REPLACE FUNCTION student_payment_confirm(p_txn text, p_secret text DEFAULT NULL) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_secret IS NOT NULL AND EXISTS (
    SELECT 1 FROM app_secrets a WHERE a.name = 'erp_payment'
      AND a.sha256 = encode(sha256(convert_to(p_secret, 'UTF8')), 'hex')) THEN
    RETURN _student_payment_credit(p_txn);
  END IF;
  UPDATE student_payment_intents SET reported_paid_at = COALESCE(reported_paid_at, now())
   WHERE txn_id = btrim(COALESCE(p_txn, ''));
  RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION student_payment_confirm(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION student_payment_confirm(text, text) TO anon, authenticated;

-- The office credits a reported payment after seeing it in the bank / gateway.
CREATE OR REPLACE FUNCTION student_payment_verify(p_txn text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT has_any_perm(ARRAY['account_dept.recharge_verify']) THEN
    RAISE EXCEPTION 'Only the Accounts Department can verify a payment.';
  END IF;
  RETURN _student_payment_credit(p_txn);
END $$;
REVOKE ALL ON FUNCTION student_payment_verify(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION student_payment_verify(text) TO authenticated;

NOTIFY pgrst, 'reload schema';
SELECT 'student online payment secured' AS result;
