-- ============================================================
-- Certificate applications (Apply Now) and Pending Documents
-- ------------------------------------------------------------
-- 1. other_fees            what each certificate costs (Fee Management -> Other Fee)
--    other_fee_payment     the QR / bank account it is paid into
-- 2. pending_document_submissions
--                          a document sent in later — a scan, or a scan with the
--                          hard copy by post or in hand — and what the Document
--                          Dept. received of it
-- 3. certificate_applications
--                          Provisional, Migration / TC, Degree, Transcript and
--                          Duplicate Marksheet, applied for by the student, the
--                          center or the office with a payment slip:
--                            Account Dept. -> Other Certificate verifies it,
--                            Exam Section -> Print -> Other prints it.
--
-- The conditions are checked here, not only on the screen:
--   * every certificate : the course is complete
--   * Migration / TC    : the hard copy of the student's own TC or Migration has
--                         been received by the Document Dept.
--   * Degree            : Provisional and Migration / TC already issued
--   * Transcript        : Provisional, Migration / TC and Degree already issued
--   * Duplicate Marksheet: that semester's marksheet has been issued before
-- "Issued" means printed by the Exam Section.
--
-- Nothing is written to these tables directly by a center or a student: only
-- through the functions below, which work out who is asking. The amount always
-- comes from other_fees, never from the screen.
--
-- Depends on: add_user_management.sql, student_auth.sql, add_print_documents.sql,
--             add_semester_results.sql
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================

-- ── 1. Fees and where to pay them ───────────────────────────
CREATE TABLE IF NOT EXISTS other_fees (
  key        text PRIMARY KEY,
  label      text NOT NULL,
  amount     numeric CHECK (amount IS NULL OR amount >= 0),   -- NULL = not set yet
  sort       int NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO other_fees (key, label, sort) VALUES
  ('PROVISIONAL',         'Provisional Certificate',          1),
  ('MIGRATION_TC',        'Migration / Transfer Certificate', 2),
  ('DEGREE',              'Degree Certificate',               3),
  ('TRANSCRIPT',          'Transcript Certificate',           4),
  ('DUPLICATE_MARKSHEET', 'Duplicate Marksheet',              5)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS other_fee_payment (
  id           boolean PRIMARY KEY DEFAULT true CHECK (id),    -- one row only
  qr_url       text,
  upi_id       text,
  account_name text,
  account_no   text,
  ifsc         text,
  bank_name    text,
  branch       text,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
INSERT INTO other_fee_payment (id) VALUES (true) ON CONFLICT DO NOTHING;

-- ── 2. Documents sent in later ──────────────────────────────
CREATE TABLE IF NOT EXISTS pending_document_submissions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id       uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  center_id        uuid REFERENCES centers(id) ON DELETE SET NULL,
  document         text NOT NULL,                  -- the students column it belongs to
  with_hard_copy   boolean NOT NULL DEFAULT false,
  scan_url         text,
  delivery         text CHECK (delivery IN ('POST', 'HAND')),
  docket_no        text,                           -- by post
  given_to         text,                           -- in hand
  given_on         date,
  remarks          text,
  submitted_by     text NOT NULL,                  -- Student | Center | Office
  submitted_name   text,
  status           text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Received', 'Rejected')),
  scan_received_at timestamptz,
  hard_received_at timestamptz,
  received_via     text CHECK (received_via IN ('HAND', 'COURIER')),
  receiver_name    text,
  received_on      date,
  admin_remarks    text,
  decided_by       text,
  decided_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pending_docs_student_idx ON pending_document_submissions (student_id);
CREATE UNIQUE INDEX IF NOT EXISTS pending_docs_one_open
  ON pending_document_submissions (student_id, document) WHERE status = 'Pending';

-- ── 3. Applications ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS certificate_applications (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id       uuid NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  center_id        uuid REFERENCES centers(id) ON DELETE SET NULL,
  certificate      text NOT NULL REFERENCES other_fees(key),
  semesters        int[],                          -- Duplicate Marksheet only
  amount           numeric NOT NULL DEFAULT 0,
  payment_mode     text CHECK (payment_mode IN ('QR', 'BANK')),
  utr_number       text,
  paid_by          text,
  paid_on          date,
  slip_url         text,
  remarks          text,
  applied_by       text NOT NULL,                  -- Student | Center | Office
  applied_name     text,
  status           text NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Rejected')),
  admin_remarks    text,
  decided_by       text,
  decided_at       timestamptz,
  print_count      int NOT NULL DEFAULT 0,
  first_printed_at timestamptz,
  last_printed_at  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cert_app_student_idx ON certificate_applications (student_id);
CREATE INDEX IF NOT EXISTS cert_app_status_idx  ON certificate_applications (status);
-- One application of a kind at a time, until it is rejected or printed.
CREATE UNIQUE INDEX IF NOT EXISTS cert_app_one_open ON certificate_applications (student_id, certificate)
  WHERE status <> 'Rejected' AND print_count = 0;
-- A bank reference pays for one application only.
CREATE UNIQUE INDEX IF NOT EXISTS cert_app_utr ON certificate_applications (utr_number)
  WHERE status <> 'Rejected' AND utr_number IS NOT NULL;

-- ── Who may read ────────────────────────────────────────────
INSERT INTO perm_table_access (perm, table_name, access) VALUES
  ('fee_management.view',   'other_fees',                   'r'),
  ('fee_management.manage', 'other_fees',                   'w'),
  ('fee_management.view',   'other_fee_payment',            'r'),
  ('fee_management.manage', 'other_fee_payment',            'w'),
  ('students.view',         'certificate_applications',     'r'),
  ('account_dept.view',     'certificate_applications',     'r'),
  ('exam_section.view',     'certificate_applications',     'r'),
  ('students.view',         'pending_document_submissions', 'r'),
  ('document_dept.view',    'pending_document_submissions', 'r')
ON CONFLICT DO NOTHING;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['other_fees', 'other_fee_payment', 'certificate_applications', 'pending_document_submissions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS admin_all ON %I', t);
    EXECUTE format('CREATE POLICY admin_all ON %I FOR ALL TO authenticated USING (is_admin()) WITH CHECK (is_admin())', t);
    EXECUTE format('DROP POLICY IF EXISTS staff_read ON %I', t);
    EXECUTE format('CREATE POLICY staff_read ON %I FOR SELECT TO authenticated USING (staff_can(%L, ''r''))', t, t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['other_fees', 'other_fee_payment'] LOOP
    EXECUTE format('DROP POLICY IF EXISTS staff_write ON %I', t);
    EXECUTE format('CREATE POLICY staff_write ON %I FOR ALL TO authenticated USING (staff_can(%L, ''w'')) WITH CHECK (staff_can(%L, ''w''))', t, t, t);
  END LOOP;
END $$;

-- ── Uploads from the student portal (no login of its own) ───
-- The portal has only the public key. It may ADD a file to these two folders,
-- and nothing else: not read, not replace, not delete. Scans of a student's
-- papers go to the private bucket.
DROP POLICY IF EXISTS "Student portal uploads certificate slips" ON storage.objects;
CREATE POLICY "Student portal uploads certificate slips" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = 'certificate-slips'
    AND lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp', 'pdf')
  );
DROP POLICY IF EXISTS "Student portal uploads pending documents" ON storage.objects;
CREATE POLICY "Student portal uploads pending documents" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (
    bucket_id = 'student-docs'
    AND (storage.foldername(name))[1] = 'pending-docs'
    AND lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp', 'pdf')
  );

-- ── Helpers (not callable from outside) ─────────────────────
-- Who is asking about this student: 'Student' (portal session), 'Office',
-- 'Center' (the student's own center, or its super center), else an error.
CREATE OR REPLACE FUNCTION _student_caller(p_student uuid, p_token text, p_perms text[],
                                           OUT sid uuid, OUT who text, OUT who_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE mail text := lower(COALESCE(auth.jwt() ->> 'email', ''));
BEGIN
  IF COALESCE(p_token, '') <> '' THEN
    SELECT s.id, 'Student', s.student_name INTO sid, who, who_name
      FROM student_sessions ss JOIN students s ON s.id = ss.student_id
     WHERE ss.token_hash = encode(digest(p_token, 'sha256'), 'hex') AND ss.expires_at > now()
     LIMIT 1;
    IF sid IS NULL THEN RAISE EXCEPTION 'Your session has ended. Please sign in again.'; END IF;
    RETURN;
  END IF;
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Please sign in.'; END IF;
  SELECT s.id INTO sid FROM students s WHERE s.id = p_student;
  IF sid IS NULL THEN RAISE EXCEPTION 'Student not found.'; END IF;
  IF has_any_perm(p_perms) THEN
    who := 'Office';
    SELECT COALESCE(NULLIF(btrim(p.full_name), ''), CASE WHEN p.role = 'admin' THEN 'Admin' END, mail)
      INTO who_name FROM profiles p WHERE p.id = auth.uid();
    RETURN;
  END IF;
  SELECT 'Center', c.center_name INTO who, who_name
    FROM students s JOIN centers c ON c.id = s.center_id
    LEFT JOIN centers sc ON sc.id = c.super_center_id
   WHERE s.id = sid AND mail <> '' AND (lower(c.email) = mail OR lower(sc.email) = mail);
  IF who IS NULL THEN RAISE EXCEPTION 'This student is not of your center.'; END IF;
END $$;

-- Every semester declared and passed. A lateral entry starts at the first
-- semester it has a result for.
CREATE OR REPLACE FUNCTION _course_complete(p_student uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE total int; prog text; st text; from_sem int := 1;
BEGIN
  SELECT p.duration::int, p.program_name, s.status INTO total, prog, st
    FROM students s JOIN programs p ON p.id = s.programme_id WHERE s.id = p_student;
  IF st IS DISTINCT FROM 'Approved' OR COALESCE(total, 0) < 1 THEN RETURN false; END IF;
  IF prog ~* 'lateral|\(\s*l\.?\s*e\.?\s*\)' THEN
    SELECT LEAST(COALESCE(min(semester), total), total) INTO from_sem
      FROM student_results WHERE student_id = p_student AND status <> 'Pending';
  END IF;
  RETURN NOT EXISTS (
    SELECT 1 FROM generate_series(from_sem, total) g(n)
     WHERE NOT EXISTS (SELECT 1 FROM student_results r
                        WHERE r.student_id = p_student AND r.semester = g.n
                          AND COALESCE(r.status, 'Pending') <> 'Pending' AND r.status !~* 'fail'));
END $$;

CREATE OR REPLACE FUNCTION _hard_copy_received(p_student uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM pending_document_submissions
                  WHERE student_id = p_student AND document IN ('tc_url', 'migration_url')
                    AND hard_received_at IS NOT NULL AND status <> 'Rejected')
$$;

-- When a certificate was issued (first printed), or NULL.
CREATE OR REPLACE FUNCTION _certificate_issued(p_student uuid, p_key text) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT min(t) FROM (
    SELECT COALESCE(d.first_printed_at, d.created_at) AS t FROM print_documents d
     WHERE d.student_id = p_student AND d.print_count > 0
       AND d.doc_type = CASE p_key WHEN 'MIGRATION_TC' THEN 'MIGRATION' ELSE p_key END
    UNION ALL
    SELECT a.first_printed_at FROM certificate_applications a
     WHERE a.student_id = p_student AND a.certificate = p_key AND a.print_count > 0
  ) x
$$;

-- Why this certificate cannot be applied for now, or NULL when it can.
CREATE OR REPLACE FUNCTION _certificate_blocked(p_student uuid, p_key text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE missing text[] := '{}'; fee numeric; app certificate_applications%ROWTYPE;
BEGIN
  IF NOT _course_complete(p_student) THEN RETURN 'The course is not complete yet.'; END IF;
  SELECT * INTO app FROM certificate_applications
   WHERE student_id = p_student AND certificate = p_key AND status <> 'Rejected' AND print_count = 0 LIMIT 1;
  IF app.id IS NOT NULL THEN
    RETURN CASE app.status WHEN 'Pending' THEN 'Applied — waiting for payment verification.'
                           ELSE 'Applied and verified — waiting to be printed.' END;
  END IF;
  IF p_key <> 'DUPLICATE_MARKSHEET' AND _certificate_issued(p_student, p_key) IS NOT NULL THEN
    RETURN 'Already issued.';
  END IF;
  IF p_key = 'MIGRATION_TC' AND NOT _hard_copy_received(p_student) THEN
    RETURN 'The hard copy of your TC / Migration has not been received by the university yet. Send it from Pending Documents first.';
  END IF;
  IF p_key IN ('DEGREE', 'TRANSCRIPT') THEN
    IF _certificate_issued(p_student, 'PROVISIONAL') IS NULL THEN missing := missing || 'Provisional Certificate'::text; END IF;
    IF _certificate_issued(p_student, 'MIGRATION_TC') IS NULL THEN missing := missing || 'Migration / Transfer Certificate'::text; END IF;
  END IF;
  IF p_key = 'TRANSCRIPT' AND _certificate_issued(p_student, 'DEGREE') IS NULL THEN
    missing := missing || 'Degree Certificate'::text;
  END IF;
  IF array_length(missing, 1) > 0 THEN
    RETURN array_to_string(missing, ', ') || ' must be issued first.';
  END IF;
  IF p_key = 'DUPLICATE_MARKSHEET' AND NOT EXISTS (
    SELECT 1 FROM print_documents WHERE student_id = p_student AND doc_type = 'MARKSHEET' AND print_count > 0) THEN
    RETURN 'No marksheet of this student has been issued yet.';
  END IF;
  SELECT amount INTO fee FROM other_fees WHERE key = p_key;
  IF fee IS NULL THEN RETURN 'The university has not set the fee of this certificate yet.'; END IF;
  RETURN NULL;
END $$;

REVOKE ALL ON FUNCTION _student_caller(uuid, text, text[])  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION _course_complete(uuid)               FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION _hard_copy_received(uuid)            FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION _certificate_issued(uuid, text)      FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION _certificate_blocked(uuid, text)     FROM PUBLIC, anon, authenticated;

-- ── Apply Now ───────────────────────────────────────────────
-- Everything the Apply Now window shows. p_token for the student portal,
-- p_student for a center or the office.
CREATE OR REPLACE FUNCTION certificate_options(p_student uuid DEFAULT NULL, p_token text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; pay jsonb;
BEGIN
  SELECT * INTO c FROM _student_caller(p_student, p_token, ARRAY['students.view']);
  SELECT to_jsonb(p) - 'id' - 'updated_at' INTO pay FROM other_fee_payment p;
  RETURN jsonb_build_object(
    'student_id', c.sid,
    'complete', _course_complete(c.sid),
    'payment', COALESCE(pay, '{}'::jsonb),
    'marksheets', (SELECT COALESCE(jsonb_agg(d.semester ORDER BY d.semester), '[]'::jsonb) FROM print_documents d
                    WHERE d.student_id = c.sid AND d.doc_type = 'MARKSHEET' AND d.print_count > 0),
    'items', (SELECT jsonb_agg(jsonb_build_object(
                'key', f.key, 'label', f.label, 'amount', f.amount,
                'blocked', _certificate_blocked(c.sid, f.key),
                'issued_at', CASE WHEN f.key <> 'DUPLICATE_MARKSHEET' THEN _certificate_issued(c.sid, f.key) END,
                'application', (SELECT jsonb_build_object('status', a.status, 'created_at', a.created_at,
                                        'amount', a.amount, 'admin_remarks', a.admin_remarks,
                                        'semesters', a.semesters, 'printed_at', a.first_printed_at)
                                  FROM certificate_applications a
                                 WHERE a.student_id = c.sid AND a.certificate = f.key
                                 ORDER BY a.created_at DESC LIMIT 1)
              ) ORDER BY f.sort) FROM other_fees f));
END $$;

CREATE OR REPLACE FUNCTION certificate_apply(
  p_certificate text, p_student uuid DEFAULT NULL, p_token text DEFAULT NULL,
  p_semesters int[] DEFAULT NULL, p_mode text DEFAULT NULL, p_utr text DEFAULT NULL,
  p_paid_by text DEFAULT NULL, p_paid_on date DEFAULT NULL, p_slip text DEFAULT NULL,
  p_remarks text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  c record; why text; fee numeric; sems int[]; utr text; new_id uuid;
BEGIN
  SELECT * INTO c FROM _student_caller(p_student, p_token, ARRAY['students.edit', 'account_dept.students']);
  PERFORM pg_advisory_xact_lock(hashtext('cert:' || c.sid));
  why := _certificate_blocked(c.sid, p_certificate);
  IF why IS NOT NULL THEN RAISE EXCEPTION '%', why; END IF;
  SELECT amount INTO fee FROM other_fees WHERE key = p_certificate;
  IF fee IS NULL THEN RAISE EXCEPTION 'Unknown certificate.'; END IF;

  IF p_certificate = 'DUPLICATE_MARKSHEET' THEN
    SELECT array_agg(DISTINCT d.semester ORDER BY d.semester) INTO sems FROM print_documents d
     WHERE d.student_id = c.sid AND d.doc_type = 'MARKSHEET' AND d.print_count > 0
       AND d.semester = ANY (COALESCE(p_semesters, '{}'));
    IF sems IS NULL THEN RAISE EXCEPTION 'Choose the semester whose marksheet is needed.'; END IF;
    fee := fee * array_length(sems, 1);
  END IF;

  IF fee > 0 THEN
    utr := upper(regexp_replace(COALESCE(p_utr, ''), '[^A-Za-z0-9]', '', 'g'));
    IF COALESCE(p_mode, '') NOT IN ('QR', 'BANK') THEN RAISE EXCEPTION 'Choose how the fee was paid.'; END IF;
    IF length(utr) < 6 THEN RAISE EXCEPTION 'Enter the UTR / transaction number of the payment.'; END IF;
    IF btrim(COALESCE(p_paid_by, '')) = '' THEN RAISE EXCEPTION 'Enter the name the payment was made from.'; END IF;
    IF p_paid_on IS NULL OR p_paid_on > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
      RAISE EXCEPTION 'Enter the date of the payment.';
    END IF;
    IF COALESCE(p_slip, '') !~ '^https://[A-Za-z0-9.-]+/storage/v1/object/public/documents/certificate-slips/[A-Za-z0-9_/-]+\.(jpg|jpeg|png|webp|pdf)$' THEN
      RAISE EXCEPTION 'Upload the payment slip.';
    END IF;
    IF EXISTS (SELECT 1 FROM certificate_applications a WHERE a.utr_number = utr AND a.status <> 'Rejected')
       OR EXISTS (SELECT 1 FROM recharge_requests r WHERE r.status <> 'rejected'
                   AND upper(regexp_replace(COALESCE(r.utr_number, ''), '[^A-Za-z0-9]', '', 'g')) = utr) THEN
      RAISE EXCEPTION 'This UTR / transaction number has already been used for another payment.';
    END IF;
  END IF;

  INSERT INTO certificate_applications (student_id, center_id, certificate, semesters, amount, payment_mode,
                                        utr_number, paid_by, paid_on, slip_url, remarks, applied_by, applied_name)
  SELECT c.sid, s.center_id, p_certificate, sems, fee,
         CASE WHEN fee > 0 THEN p_mode END, CASE WHEN fee > 0 THEN utr END,
         CASE WHEN fee > 0 THEN btrim(p_paid_by) END, CASE WHEN fee > 0 THEN p_paid_on END,
         CASE WHEN fee > 0 THEN p_slip END, NULLIF(btrim(p_remarks), ''), c.who, c.who_name
    FROM students s WHERE s.id = c.sid
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;

-- Account Dept.: the payment is right, or it is not.
CREATE OR REPLACE FUNCTION certificate_decide(p_id uuid, p_approve boolean, p_remarks text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE a certificate_applications%ROWTYPE;
BEGIN
  IF NOT has_perm('account_dept.other_certificates') THEN
    RAISE EXCEPTION 'You are not allowed to verify certificate payments.';
  END IF;
  SELECT * INTO a FROM certificate_applications WHERE id = p_id FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'Application not found.'; END IF;
  IF a.status <> 'Pending' THEN RAISE EXCEPTION 'This application has already been decided.'; END IF;
  IF NOT p_approve AND btrim(COALESCE(p_remarks, '')) = '' THEN
    RAISE EXCEPTION 'Write why it is rejected.';
  END IF;
  UPDATE certificate_applications
     SET status = CASE WHEN p_approve THEN 'Approved' ELSE 'Rejected' END,
         admin_remarks = NULLIF(btrim(p_remarks), ''),
         decided_by = COALESCE((SELECT COALESCE(NULLIF(btrim(full_name), ''), CASE WHEN role = 'admin' THEN 'Admin' END)
                                  FROM profiles WHERE id = auth.uid()), auth.jwt() ->> 'email'),
         decided_at = now()
   WHERE id = p_id;
END $$;

-- Exam Section -> Print -> Other: these were printed. The document is counted
-- in the ordinary print record too, so its number and history stay in one place.
CREATE OR REPLACE FUNCTION certificate_record_prints(p_ids uuid[], p_job uuid DEFAULT NULL)
RETURNS int
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a certificate_applications%ROWTYPE; d print_documents%ROWTYPE; x record; n int := 0;
  v_by text := COALESCE(NULLIF(auth.jwt() ->> 'email', ''), 'admin');
BEGIN
  IF NOT has_perm('exam_section.print') THEN RAISE EXCEPTION 'You are not allowed to record prints.'; END IF;
  FOR a IN SELECT * FROM certificate_applications WHERE id = ANY (p_ids) ORDER BY id FOR UPDATE LOOP
    IF a.status <> 'Approved' THEN RAISE EXCEPTION 'The payment of this application has not been verified.'; END IF;
    UPDATE certificate_applications
       SET print_count = print_count + 1, first_printed_at = COALESCE(first_printed_at, now()), last_printed_at = now()
     WHERE id = a.id;
    FOR x IN
      SELECT CASE a.certificate WHEN 'MIGRATION_TC' THEN 'MIGRATION' WHEN 'DUPLICATE_MARKSHEET' THEN 'MARKSHEET'
                                ELSE a.certificate END AS doc, s.sem
        FROM unnest(CASE WHEN a.certificate = 'DUPLICATE_MARKSHEET' THEN a.semesters ELSE ARRAY[0] END) AS s(sem)
       WHERE a.certificate <> 'TRANSCRIPT'          -- kept on the application only
    LOOP
      INSERT INTO print_documents AS p (student_id, doc_type, semester, print_count, first_printed_at, first_printed_by, last_printed_at)
      VALUES (a.student_id, x.doc, x.sem, 1, now(), v_by, now())
      ON CONFLICT (student_id, doc_type, semester) DO UPDATE
         SET print_count       = p.print_count + 1,
             first_printed_at  = COALESCE(p.first_printed_at, now()),
             first_printed_by  = COALESCE(p.first_printed_by, v_by),
             last_printed_at   = now(),
             last_reprinted_at = CASE WHEN p.print_count >= 1 THEN now() ELSE p.last_reprinted_at END,
             last_reprinted_by = CASE WHEN p.print_count >= 1 THEN v_by  ELSE p.last_reprinted_by END,
             updated_at        = now()
      RETURNING p.* INTO d;
      INSERT INTO print_history (document_id, student_id, doc_type, semester, action, print_number, printed_by, job_id)
      VALUES (d.id, a.student_id, x.doc, x.sem,
              CASE WHEN d.print_count = 1 THEN 'FIRST_PRINT' ELSE 'REPRINT' END, d.print_count, v_by, p_job);
    END LOOP;
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'Nothing to record.'; END IF;
  RETURN n;
END $$;

-- ── Pending Documents ───────────────────────────────────────
-- The documents that can be sent in later: the students columns they belong to.
CREATE OR REPLACE FUNCTION _pending_doc_ok(p_doc text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_doc IN ('photo_url', 'signature_url', 'aadhar_url', 'aadhar_back_url', 'declaration_url',
                   'tenth_marksheet_url', 'twelfth_marksheet_url', 'tc_url', 'migration_url')
$$;

-- What has been sent in for a student, and which documents have a scan on record.
CREATE OR REPLACE FUNCTION pending_doc_list(p_student uuid DEFAULT NULL, p_token text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; st jsonb;
BEGIN
  SELECT * INTO c FROM _student_caller(p_student, p_token, ARRAY['students.view', 'document_dept.view']);
  SELECT to_jsonb(s) INTO st FROM students s WHERE s.id = c.sid;
  RETURN jsonb_build_object(
    'student_id', c.sid,
    'on_record', (SELECT COALESCE(jsonb_agg(k), '[]'::jsonb) FROM jsonb_object_keys(st) k
                   WHERE _pending_doc_ok(k) AND COALESCE(st ->> k, '') <> ''),
    'sent', (SELECT COALESCE(jsonb_agg(to_jsonb(p) - 'scan_url' - 'decided_by' ORDER BY p.created_at DESC), '[]'::jsonb)
               FROM pending_document_submissions p WHERE p.student_id = c.sid));
END $$;

-- Sent by the student or the center: a scan, or a scan and the hard copy.
CREATE OR REPLACE FUNCTION pending_doc_submit(
  p_document text, p_scan_url text, p_hard boolean, p_student uuid DEFAULT NULL, p_token text DEFAULT NULL,
  p_delivery text DEFAULT NULL, p_docket text DEFAULT NULL, p_given_to text DEFAULT NULL,
  p_given_on date DEFAULT NULL, p_remarks text DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record; new_id uuid;
BEGIN
  SELECT * INTO c FROM _student_caller(p_student, p_token, ARRAY['students.upload_docs', 'document_dept.verify']);
  IF NOT _pending_doc_ok(p_document) THEN RAISE EXCEPTION 'Choose the document.'; END IF;
  IF COALESCE(p_scan_url, '') !~ '^https://[A-Za-z0-9.-]+/storage/v1/object/public/student-docs/pending-docs/[A-Za-z0-9_/-]+\.(jpg|jpeg|png|webp|pdf)$' THEN
    RAISE EXCEPTION 'Upload the scan of the document.';
  END IF;
  IF p_hard THEN
    IF COALESCE(p_delivery, '') NOT IN ('POST', 'HAND') THEN RAISE EXCEPTION 'Choose By Post or In Hand.'; END IF;
    IF p_delivery = 'POST' AND btrim(COALESCE(p_docket, '')) = '' THEN RAISE EXCEPTION 'Enter the docket number.'; END IF;
    IF p_delivery = 'HAND' AND (btrim(COALESCE(p_given_to, '')) = '' OR p_given_on IS NULL) THEN
      RAISE EXCEPTION 'Enter the name of the person it was given to and the date.';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM pending_document_submissions WHERE student_id = c.sid AND document = p_document AND status = 'Pending') THEN
    RAISE EXCEPTION 'This document has already been sent and is waiting for the Document Department.';
  END IF;
  INSERT INTO pending_document_submissions (student_id, center_id, document, with_hard_copy, scan_url, delivery,
                                            docket_no, given_to, given_on, remarks, submitted_by, submitted_name)
  SELECT c.sid, s.center_id, p_document, COALESCE(p_hard, false), p_scan_url,
         CASE WHEN p_hard THEN p_delivery END,
         CASE WHEN p_hard AND p_delivery = 'POST' THEN btrim(p_docket) END,
         CASE WHEN p_hard AND p_delivery = 'HAND' THEN btrim(p_given_to) END,
         CASE WHEN p_hard AND p_delivery = 'HAND' THEN p_given_on END,
         NULLIF(btrim(p_remarks), ''), c.who, c.who_name
    FROM students s WHERE s.id = c.sid
  RETURNING id INTO new_id;
  RETURN new_id;
END $$;

-- The Document Dept. received it. p_id: something that was sent in; without it,
-- p_student + p_document: the office records what it has received itself.
-- With the hard copy still on its way only the scan is ticked, and it stays in
-- Pending until the hard copy is received too.
CREATE OR REPLACE FUNCTION pending_doc_receive(
  p_id uuid DEFAULT NULL, p_student uuid DEFAULT NULL, p_document text DEFAULT NULL,
  p_scan boolean DEFAULT false, p_scan_url text DEFAULT NULL, p_hard boolean DEFAULT false,
  p_via text DEFAULT NULL, p_receiver text DEFAULT NULL, p_received_on date DEFAULT NULL,
  p_remarks text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE d pending_document_submissions%ROWTYPE; v_by text;
BEGIN
  IF NOT (has_perm('document_dept.verify') OR (p_id IS NULL AND has_perm('students.upload_docs'))) THEN
    RAISE EXCEPTION 'You are not allowed to receive documents.';
  END IF;
  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), CASE WHEN p.role = 'admin' THEN 'Admin' END, auth.jwt() ->> 'email')
    INTO v_by FROM profiles p WHERE p.id = auth.uid();
  IF NOT COALESCE(p_scan, false) AND NOT COALESCE(p_hard, false) THEN
    RAISE EXCEPTION 'Tick what was received — scan or hard copy.';
  END IF;
  IF p_hard AND (btrim(COALESCE(p_receiver, '')) = '' OR p_received_on IS NULL) THEN
    RAISE EXCEPTION 'Enter the receiver''s name and the date.';
  END IF;

  IF p_id IS NOT NULL THEN
    SELECT * INTO d FROM pending_document_submissions WHERE id = p_id FOR UPDATE;
    IF d.id IS NULL THEN RAISE EXCEPTION 'Not found.'; END IF;
    IF d.status <> 'Pending' THEN RAISE EXCEPTION 'This document has already been decided.'; END IF;
  ELSE
    IF NOT _pending_doc_ok(p_document) THEN RAISE EXCEPTION 'Choose the document.'; END IF;
    SELECT * INTO d FROM pending_document_submissions
     WHERE student_id = p_student AND document = p_document AND status = 'Pending' FOR UPDATE;
    IF d.id IS NULL THEN
      INSERT INTO pending_document_submissions (student_id, center_id, document, with_hard_copy, submitted_by, submitted_name)
      SELECT s.id, s.center_id, p_document, COALESCE(p_hard, false), 'Office', v_by FROM students s WHERE s.id = p_student
      RETURNING * INTO d;
      IF d.id IS NULL THEN RAISE EXCEPTION 'Student not found.'; END IF;
    END IF;
  END IF;

  UPDATE pending_document_submissions
     SET with_hard_copy   = with_hard_copy OR COALESCE(p_hard, false),
         scan_url         = COALESCE(p_scan_url, scan_url),
         scan_received_at = CASE WHEN p_scan THEN COALESCE(scan_received_at, now()) ELSE scan_received_at END,
         hard_received_at = CASE WHEN p_hard THEN COALESCE(hard_received_at, now()) ELSE hard_received_at END,
         received_via     = CASE WHEN p_hard THEN COALESCE(p_via, 'HAND') ELSE received_via END,
         receiver_name    = CASE WHEN p_hard THEN btrim(p_receiver) ELSE receiver_name END,
         received_on      = CASE WHEN p_hard THEN p_received_on ELSE received_on END,
         admin_remarks    = COALESCE(NULLIF(btrim(p_remarks), ''), admin_remarks),
         decided_by = v_by, decided_at = now()
   WHERE id = d.id RETURNING * INTO d;

  -- Everything that was sent has arrived.
  IF NOT d.with_hard_copy OR d.hard_received_at IS NOT NULL THEN
    UPDATE pending_document_submissions SET status = 'Received' WHERE id = d.id;
    d.status := 'Received';
  END IF;
  -- A scan accepted goes onto the student's record.
  IF p_scan AND COALESCE(d.scan_url, '') <> '' THEN
    EXECUTE format('UPDATE students SET %I = $1 WHERE id = $2', d.document) USING d.scan_url, d.student_id;
  END IF;
  RETURN d.status;
END $$;

CREATE OR REPLACE FUNCTION pending_doc_reject(p_id uuid, p_remarks text)
RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF NOT has_any_perm(ARRAY['document_dept.verify', 'document_dept.reject']) THEN
    RAISE EXCEPTION 'You are not allowed to reject documents.';
  END IF;
  IF btrim(COALESCE(p_remarks, '')) = '' THEN RAISE EXCEPTION 'Write why it is rejected.'; END IF;
  UPDATE pending_document_submissions
     SET status = 'Rejected', admin_remarks = btrim(p_remarks), decided_at = now(),
         decided_by = COALESCE((SELECT COALESCE(NULLIF(btrim(full_name), ''), CASE WHEN role = 'admin' THEN 'Admin' END)
                                  FROM profiles WHERE id = auth.uid()), auth.jwt() ->> 'email')
   WHERE id = p_id AND status = 'Pending';
  GET DIAGNOSTICS n = ROW_COUNT;
  IF n = 0 THEN RAISE EXCEPTION 'This document has already been decided.'; END IF;
END $$;

-- ── Who may call what ───────────────────────────────────────
DO $$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('certificate_options', 'certificate_apply', 'pending_doc_list', 'pending_doc_submit',
                                'certificate_decide', 'certificate_record_prints', 'pending_doc_receive', 'pending_doc_reject') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    -- The student portal calls these with its own session token.
    IF f.proname IN ('certificate_options', 'certificate_apply', 'pending_doc_list', 'pending_doc_submit') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon', f.sig);
    END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';

SELECT 'certificates and pending documents ready' AS result;
