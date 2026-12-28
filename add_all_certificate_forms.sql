-- ============================================================
-- APPLY NOW — the university's application form for every certificate, and
-- a new one: Correction in Marksheet / Certificate.
--
--   other_fees: CORRECTION, Rs 1,500 (as printed on its form; change it in
--               Fee Management -> Other Fee). No other fee is touched.
--   certificate_applications.details   what a form asks for besides the
--     student's record: the postal address and place; transcript sets and purpose; why a
--     duplicate is needed and the FIR; the document and the corrections.
--   certificate_form(..., certificate)  any certificate's form
--   A correction can be applied for once a marksheet or certificate has been
--     issued. After the payment is verified it comes to Exam Section -> Print
--     -> Other, and printing it counts as a reprint of that document.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
INSERT INTO other_fees (key, label, amount, sort) VALUES ('CORRECTION', 'Correction in Marksheet / Certificate', 1500, 6)
ON CONFLICT (key) DO NOTHING;
ALTER TABLE certificate_applications ADD COLUMN IF NOT EXISTS details jsonb;

CREATE OR REPLACE FUNCTION public._certificate_blocked(p_student uuid, p_key text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE missing text[] := '{}'; fee numeric; app certificate_applications%ROWTYPE;
BEGIN
  IF NOT _course_complete(p_student) THEN RETURN 'The course is not complete yet.'; END IF;
  SELECT * INTO app FROM certificate_applications
   WHERE student_id = p_student AND certificate = p_key AND status <> 'Rejected' AND print_count = 0 LIMIT 1;
  IF app.id IS NOT NULL THEN
    RETURN CASE app.status WHEN 'Pending' THEN 'Applied — waiting for payment verification.'
                           ELSE 'Applied and verified — waiting to be printed.' END;
  END IF;
  IF p_key NOT IN ('DUPLICATE_MARKSHEET', 'CORRECTION') AND _certificate_issued(p_student, p_key) IS NOT NULL THEN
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
  IF p_key = 'CORRECTION' AND NOT EXISTS (
    SELECT 1 FROM print_documents WHERE student_id = p_student AND print_count > 0) THEN
    RETURN 'No marksheet or certificate of this student has been issued yet.';
  END IF;
  SELECT amount INTO fee FROM other_fees WHERE key = p_key;
  IF fee IS NULL THEN RETURN 'The university has not set the fee of this certificate yet.'; END IF;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION public.certificate_options(p_student uuid DEFAULT NULL::uuid, p_token text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    -- What has been issued, for a correction, with the number printed on it.
    'documents', (SELECT COALESCE(jsonb_agg(jsonb_build_object('doc_type', d.doc_type, 'semester', d.semester,
                    'no', CASE WHEN d.doc_type = 'MARKSHEET'
                               THEN (SELECT r.dmc_no::text FROM student_results r WHERE r.student_id = d.student_id AND r.semester = d.semester LIMIT 1)
                               ELSE (SELECT n.cert_no FROM certificate_numbers n WHERE n.student_id = d.student_id AND n.doc_type = d.doc_type LIMIT 1) END)
                    ORDER BY d.doc_type, d.semester), '[]'::jsonb) FROM print_documents d
                    WHERE d.student_id = c.sid AND d.print_count > 0),
    -- The center's unused discount coupons. Never shown on the student portal.
    'coupons', CASE WHEN c.who = 'Center' THEN (
        SELECT COALESCE(jsonb_agg(jsonb_build_object('id', k.id, 'code', k.coupon_code, 'amount', k.face_value, 'document', k.document)
                                  ORDER BY k.face_value DESC, k.created_at, k.id), '[]'::jsonb)
          FROM coupons k JOIN students s ON s.id = c.sid AND s.center_id = k.center_id
         WHERE k.coupon_type = 'other' AND NOT COALESCE(k.is_used, false) AND NOT COALESCE(k.is_disabled, false)
      ) ELSE '[]'::jsonb END,
    'items', (SELECT jsonb_agg(jsonb_build_object(
                'key', f.key, 'label', f.label, 'amount', f.amount,
                'blocked', _certificate_blocked(c.sid, f.key),
                'issued_at', CASE WHEN f.key NOT IN ('DUPLICATE_MARKSHEET', 'CORRECTION') THEN _certificate_issued(c.sid, f.key) END,
                'payment_due', _certificate_payment_due(c.sid, f.key),
                'application', (SELECT jsonb_build_object('status', a.status, 'created_at', a.created_at,
                                        'amount', a.amount + CASE WHEN c.who = 'Student' THEN a.discount ELSE 0 END, 'admin_remarks', a.admin_remarks,
                                        'semesters', a.semesters, 'printed_at', a.first_printed_at)
                                  FROM certificate_applications a
                                 WHERE a.student_id = c.sid AND a.certificate = f.key
                                 ORDER BY a.created_at DESC LIMIT 1)
              ) ORDER BY f.sort) FROM other_fees f));
END $function$;

-- One more argument, so the earlier version goes first.
DROP FUNCTION IF EXISTS certificate_apply(text, uuid, text, integer[], text, text, text, date, text, text, uuid);
CREATE OR REPLACE FUNCTION public.certificate_apply(p_certificate text, p_student uuid DEFAULT NULL::uuid, p_token text DEFAULT NULL::text, p_semesters integer[] DEFAULT NULL::integer[], p_mode text DEFAULT NULL::text, p_utr text DEFAULT NULL::text, p_paid_by text DEFAULT NULL::text, p_paid_on date DEFAULT NULL::date, p_slip text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text, p_coupon uuid DEFAULT NULL::uuid, p_details jsonb DEFAULT NULL::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c record; why text; fee numeric; sems int[]; utr text; new_id uuid; late timestamptz;
  cp coupons%ROWTYPE; disc numeric := 0;
  det jsonb := '{}'; rows jsonb; doc print_documents%ROWTYPE;
BEGIN
  SELECT * INTO c FROM _student_caller(p_student, p_token, ARRAY['students.edit', 'account_dept.students']);
  PERFORM pg_advisory_xact_lock(hashtext('cert:' || c.sid));
  -- Already issued, its payment never entered: only the payment is recorded.
  IF _certificate_payment_due(c.sid, p_certificate) THEN
    late := _certificate_issued(c.sid, p_certificate);
  ELSE
    why := _certificate_blocked(c.sid, p_certificate);
    IF why IS NOT NULL THEN RAISE EXCEPTION '%', why; END IF;
  END IF;
  SELECT amount INTO fee FROM other_fees WHERE key = p_certificate;
  IF fee IS NULL THEN RAISE EXCEPTION 'Unknown certificate.'; END IF;

  IF p_certificate = 'DUPLICATE_MARKSHEET' THEN
    SELECT array_agg(DISTINCT d.semester ORDER BY d.semester) INTO sems FROM print_documents d
     WHERE d.student_id = c.sid AND d.doc_type = 'MARKSHEET' AND d.print_count > 0
       AND d.semester = ANY (COALESCE(p_semesters, '{}'));
    IF sems IS NULL THEN RAISE EXCEPTION 'Choose the semester whose marksheet is needed.'; END IF;
    fee := fee * array_length(sems, 1);
  END IF;

  -- What the application form of this certificate asks for besides the
  -- student's own record. Only these keys are kept.
  det := jsonb_strip_nulls(jsonb_build_object('place', NULLIF(left(btrim(p_details ->> 'place'), 80), ''),
    'postal_address', NULLIF(left(btrim(p_details ->> 'postal_address'), 300), '')));
  IF p_certificate = 'TRANSCRIPT' THEN
    IF COALESCE(p_details ->> 'sets', '') !~ '^[1-9][0-9]?$' THEN RAISE EXCEPTION 'Enter how many transcript sets are required.'; END IF;
    IF COALESCE(p_details ->> 'purpose', '') NOT IN ('Higher Studies', 'ECA (WES/IQAS)', 'Employment / Visa') THEN
      RAISE EXCEPTION 'Choose the purpose of the transcript.';
    END IF;
    det := det || jsonb_build_object('sets', (p_details ->> 'sets')::int, 'purpose', p_details ->> 'purpose');
  ELSIF p_certificate = 'DUPLICATE_MARKSHEET' THEN
    IF COALESCE(p_details ->> 'reason', '') NOT IN ('Lost', 'Damaged', 'Mutilated') THEN
      RAISE EXCEPTION 'Choose the reason for applying.';
    END IF;
    det := det || jsonb_build_object('reason', p_details ->> 'reason');
    IF p_details ->> 'reason' = 'Lost' THEN
      IF btrim(COALESCE(p_details ->> 'fir', '')) = '' THEN RAISE EXCEPTION 'Enter the FIR / police report number and date.'; END IF;
      det := det || jsonb_build_object('fir', left(btrim(p_details ->> 'fir'), 120));
    END IF;
  ELSIF p_certificate = 'CORRECTION' THEN
    SELECT * INTO doc FROM print_documents d
     WHERE d.student_id = c.sid AND d.print_count > 0 AND d.doc_type = p_details ->> 'doc_type'
       AND d.semester::text = COALESCE(p_details ->> 'semester', '0') LIMIT 1;
    IF doc.id IS NULL THEN RAISE EXCEPTION 'Choose the marksheet or certificate to be corrected.'; END IF;
    SELECT jsonb_agg(jsonb_build_object('particular', left(btrim(e ->> 'particular'), 80),
                                        'wrong', left(btrim(e ->> 'wrong'), 120), 'right', left(btrim(e ->> 'right'), 120)))
      INTO rows
      FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_details -> 'corrections') = 'array' THEN p_details -> 'corrections' ELSE '[]'::jsonb END) e
     WHERE btrim(concat(e ->> 'particular', e ->> 'wrong', e ->> 'right')) <> '';
    IF COALESCE(jsonb_array_length(rows), 0) NOT BETWEEN 1 AND 3
       OR EXISTS (SELECT 1 FROM jsonb_array_elements(rows) e
                   WHERE COALESCE(e ->> 'particular', '') = '' OR COALESCE(e ->> 'wrong', '') = '' OR COALESCE(e ->> 'right', '') = '') THEN
      RAISE EXCEPTION 'Fill in what is to be corrected: the particular, the entry printed and the correct entry.';
    END IF;
    det := det || jsonb_strip_nulls(jsonb_build_object('doc_type', doc.doc_type, 'semester', doc.semester,
      'original_no', NULLIF(left(btrim(p_details ->> 'original_no'), 60), ''), 'corrections', rows));
  END IF;

  IF p_coupon IS NOT NULL THEN
    IF c.who <> 'Center' THEN RAISE EXCEPTION 'A discount coupon can be used from the center login only.'; END IF;
    SELECT * INTO cp FROM coupons WHERE id = p_coupon FOR UPDATE;
    IF cp.id IS NULL OR cp.coupon_type IS DISTINCT FROM 'other' OR cp.document IS DISTINCT FROM p_certificate
       OR cp.center_id IS DISTINCT FROM (SELECT s.center_id FROM students s WHERE s.id = c.sid) THEN
      RAISE EXCEPTION 'This coupon cannot be used for this certificate.';
    END IF;
    IF COALESCE(cp.is_used, false) OR COALESCE(cp.is_disabled, false) THEN
      RAISE EXCEPTION 'Coupon % has already been used.', cp.coupon_code;
    END IF;
    disc := least(round(cp.face_value), fee);
    fee  := fee - disc;
    UPDATE coupons SET is_used = true, used_at = now() WHERE id = cp.id;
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
                                        utr_number, paid_by, paid_on, slip_url, remarks, applied_by, applied_name,
                                        print_count, first_printed_at, last_printed_at,
                                        coupon_id, coupon_code, discount, details)
  SELECT c.sid, s.center_id, p_certificate, sems, fee,
         CASE WHEN fee > 0 THEN p_mode END, CASE WHEN fee > 0 THEN utr END,
         CASE WHEN fee > 0 THEN btrim(p_paid_by) END, CASE WHEN fee > 0 THEN p_paid_on END,
         CASE WHEN fee > 0 THEN p_slip END, NULLIF(btrim(p_remarks), ''), c.who, c.who_name,
         -- Counted as printed, so that it does not come to Print again.
         CASE WHEN late IS NULL THEN 0 ELSE 1 END, late, late,
         cp.id, cp.coupon_code, disc, NULLIF(det, '{}'::jsonb)
    FROM students s WHERE s.id = c.sid
  RETURNING id INTO new_id;
  RETURN new_id;
END $function$;
REVOKE ALL ON FUNCTION certificate_apply(text, uuid, text, integer[], text, text, text, date, text, text, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION certificate_apply(text, uuid, text, integer[], text, text, text, date, text, text, uuid, jsonb) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.certificate_record_prints(p_ids uuid[], p_job uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
                                WHEN 'CORRECTION' THEN a.details ->> 'doc_type'
                                ELSE a.certificate END AS doc, s.sem
        FROM unnest(CASE WHEN a.certificate = 'DUPLICATE_MARKSHEET' THEN a.semesters
                         WHEN a.certificate = 'CORRECTION' THEN ARRAY[(a.details ->> 'semester')::int] ELSE ARRAY[0] END) AS s(sem)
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
END $function$;

DROP FUNCTION IF EXISTS certificate_form(uuid, text, uuid);
CREATE OR REPLACE FUNCTION certificate_form(p_student uuid DEFAULT NULL, p_token text DEFAULT NULL, p_application uuid DEFAULT NULL,
                                            p_certificate text DEFAULT 'PROVISIONAL')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c record;
BEGIN
  SELECT * INTO c FROM _student_caller(p_student, p_token,
    ARRAY['students.view', 'account_dept.view', 'account_dept.other_certificates', 'exam_section.view', 'exam_section.print']);
  RETURN (
    SELECT jsonb_build_object(
      'student_name', s.student_name, 'enrollment_no', s.enrollment_no, 'registration_no', s.registration_no,
      'fathers_name', s.fathers_name, 'mothers_name', s.mothers_name,
      'program', p.program_name, 'semester_year', p.semester_year,
      'specialization', s.specialization, 'department', d.name, 'session', a.session_name,
      'mobile', s.mobile_no, 'whatsapp', s.whatsapp_no, 'email', s.email,
      'address', jsonb_build_array(s.student_pres_village_town, s.student_pres_landmark, s.student_pres_post_office,
                                   s.student_pres_city, s.student_pres_district, s.student_pres_state, s.student_pres_pin_code),
      'final_semester', r.last_sem, 'passed_on', r.passed_on, 'obtained', r.obtained, 'maximum', r.maximum,
      -- Each declared semester, for a duplicate marksheet: marks, and when it was held.
      'semesters', (SELECT COALESCE(jsonb_agg(jsonb_build_object('semester', q.semester, 'obtained', q.obtained_marks, 'maximum', q.total_marks,
                              'held_on', COALESCE((SELECT max(e.end_date)::text FROM exam_calendar e
                                                    WHERE e.session_id = s.session_id AND e.semester = q.semester), q.declared_at::text)) ORDER BY q.semester), '[]'::jsonb)
                      FROM student_results q WHERE q.student_id = s.id AND COALESCE(q.status, 'Pending') <> 'Pending'),
      'application', (SELECT jsonb_build_object('id', x.id, 'certificate', x.certificate, 'semesters', x.semesters, 'details', x.details, 'status', x.status, 'created_at', x.created_at,
                                -- As on Apply Now: a student is shown the fee, not the center's discount.
                                'amount', x.amount + CASE WHEN c.who = 'Student' THEN x.discount ELSE 0 END,
                                'fee', x.amount + x.discount, 'payment_mode', x.payment_mode,
                                'utr_number', x.utr_number, 'paid_on', x.paid_on)
                        FROM certificate_applications x
                       WHERE x.student_id = s.id
                         AND CASE WHEN p_application IS NULL THEN x.certificate = p_certificate ELSE x.id = p_application END
                       ORDER BY x.created_at DESC LIMIT 1))
      FROM students s
      LEFT JOIN programs p ON p.id = s.programme_id
      LEFT JOIN departments d ON d.id = s.department_id
      LEFT JOIN academic_sessions a ON a.id = s.session_id
      LEFT JOIN LATERAL (
        SELECT max(q.semester) AS last_sem, max(q.declared_at) AS passed_on,
               sum(NULLIF(regexp_replace(COALESCE(q.obtained_marks::text, ''), '[^0-9.]', '', 'g'), '')::numeric) AS obtained,
               sum(NULLIF(regexp_replace(COALESCE(q.total_marks::text, ''), '[^0-9.]', '', 'g'), '')::numeric) AS maximum
          FROM student_results q
         WHERE q.student_id = s.id AND COALESCE(q.status, 'Pending') <> 'Pending') r ON true
     WHERE s.id = c.sid);
END $$;
REVOKE ALL ON FUNCTION certificate_form(uuid, text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION certificate_form(uuid, text, uuid, text) TO anon, authenticated;

-- Other Coupon in the center login: the student each of the center's own
-- certificate coupons was used for.
CREATE OR REPLACE FUNCTION center_document_coupon_uses()
RETURNS TABLE(coupon_code text, student_name text, enrollment_no text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT k.coupon_code, s.student_name, s.enrollment_no
    FROM coupons k
    JOIN certificate_applications a ON a.coupon_id = k.id AND a.status <> 'Rejected'
    JOIN students s ON s.id = a.student_id
   WHERE k.coupon_type = 'other' AND k.center_id IN (SELECT my_own_center_ids())
$$;
REVOKE ALL ON FUNCTION center_document_coupon_uses() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION center_document_coupon_uses() TO authenticated;

NOTIFY pgrst, 'reload schema';
