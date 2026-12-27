-- Two changes to Apply Now.
--
-- 1. A Provisional Certificate that was issued before its payment was entered
--    can still have the payment detail added. The Accounts Department verifies
--    it like any other; the certificate does not come to Print again. Such a
--    row is an application whose first_printed_at is before its created_at.
--
-- 2. Coupon Management -> Others: discount coupons for a center, each for one
--    certificate (coupons.coupon_type = 'other', coupons.document). Used once,
--    from the center login; a rejected application gives its coupon back.
--
-- Run once in Supabase -> SQL Editor, before the site that uses it. Safe to
-- re-run. Needs add_certificates_and_pending_documents.sql.

ALTER TABLE coupons ADD COLUMN IF NOT EXISTS document text REFERENCES other_fees(key);

ALTER TABLE certificate_applications
  ADD COLUMN IF NOT EXISTS coupon_id   uuid REFERENCES coupons(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS coupon_code text,
  ADD COLUMN IF NOT EXISTS discount    numeric NOT NULL DEFAULT 0;   -- amount is what is left to pay

-- Issued, has a fee, and no payment entered (or the last one was rejected).
CREATE OR REPLACE FUNCTION public._certificate_payment_due(p_student uuid, p_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_key = 'PROVISIONAL'
     AND _certificate_issued(p_student, p_key) IS NOT NULL
     AND EXISTS (SELECT 1 FROM other_fees f WHERE f.key = p_key AND f.amount > 0)
     AND NOT EXISTS (SELECT 1 FROM certificate_applications a
                      WHERE a.student_id = p_student AND a.certificate = p_key AND a.status <> 'Rejected')
$$;
REVOKE ALL ON FUNCTION public._certificate_payment_due(uuid, text) FROM PUBLIC, anon, authenticated;

-- Creates the coupons of the Others tab.
CREATE OR REPLACE FUNCTION public.admin_create_document_coupons(p_center_id uuid, p_document text, p_face_value numeric, p_quantity integer DEFAULT 1)
RETURNS TABLE(id uuid, coupon_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE fee numeric; i int;
BEGIN
  IF NOT has_perm('coupons.generate') THEN RAISE EXCEPTION 'You are not allowed to create coupons.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM centers c WHERE c.id = p_center_id) THEN RAISE EXCEPTION 'Center is required.'; END IF;
  SELECT f.amount INTO fee FROM other_fees f WHERE f.key = p_document;
  IF NOT FOUND THEN RAISE EXCEPTION 'Document is required.'; END IF;
  IF COALESCE(fee, 0) <= 0 THEN RAISE EXCEPTION 'The fee of this document has not been set. Set it in Fee Management first.'; END IF;
  IF p_face_value IS NULL OR p_face_value < 1 OR p_face_value <> round(p_face_value) THEN RAISE EXCEPTION 'Enter the discount in whole rupees.'; END IF;
  IF p_face_value > fee THEN RAISE EXCEPTION 'The discount cannot be more than the fee of this document (₹%).', round(fee); END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 500 THEN RAISE EXCEPTION 'Quantity must be between 1 and 500.'; END IF;
  FOR i IN 1..p_quantity LOOP
    INSERT INTO coupons AS k (center_id, document, face_value, coupon_type, coupon_code)
    VALUES (p_center_id, p_document, p_face_value, 'other', substr(upper(replace(gen_random_uuid()::text, '-', '')), 1, 8))
    RETURNING k.id, k.coupon_code INTO id, coupon_code;
    RETURN NEXT;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.admin_create_document_coupons(uuid, text, numeric, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_create_document_coupons(uuid, text, numeric, integer) TO authenticated;

-- An application deleted with its student gives its coupon back.
CREATE OR REPLACE FUNCTION public.release_certificate_coupon() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF OLD.coupon_id IS NOT NULL AND OLD.status <> 'Rejected' THEN
    UPDATE coupons SET is_used = false, used_at = NULL WHERE id = OLD.coupon_id;
  END IF;
  RETURN OLD;
END $$;
DROP TRIGGER IF EXISTS trg_release_certificate_coupon ON certificate_applications;
CREATE TRIGGER trg_release_certificate_coupon AFTER DELETE ON certificate_applications
  FOR EACH ROW EXECUTE FUNCTION release_certificate_coupon();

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
                'issued_at', CASE WHEN f.key <> 'DUPLICATE_MARKSHEET' THEN _certificate_issued(c.sid, f.key) END,
                'payment_due', _certificate_payment_due(c.sid, f.key),
                'application', (SELECT jsonb_build_object('status', a.status, 'created_at', a.created_at,
                                        'amount', a.amount + CASE WHEN c.who = 'Student' THEN a.discount ELSE 0 END, 'admin_remarks', a.admin_remarks,
                                        'semesters', a.semesters, 'printed_at', a.first_printed_at)
                                  FROM certificate_applications a
                                 WHERE a.student_id = c.sid AND a.certificate = f.key
                                 ORDER BY a.created_at DESC LIMIT 1)
              ) ORDER BY f.sort) FROM other_fees f));
END $function$;

-- Replaced, not overloaded: two versions would leave the API unable to choose.
DROP FUNCTION IF EXISTS public.certificate_apply(text, uuid, text, integer[], text, text, text, date, text, text);
CREATE OR REPLACE FUNCTION public.certificate_apply(p_certificate text, p_student uuid DEFAULT NULL::uuid, p_token text DEFAULT NULL::text, p_semesters integer[] DEFAULT NULL::integer[], p_mode text DEFAULT NULL::text, p_utr text DEFAULT NULL::text, p_paid_by text DEFAULT NULL::text, p_paid_on date DEFAULT NULL::date, p_slip text DEFAULT NULL::text, p_remarks text DEFAULT NULL::text, p_coupon uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c record; why text; fee numeric; sems int[]; utr text; new_id uuid; late timestamptz;
  cp coupons%ROWTYPE; disc numeric := 0;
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
                                        coupon_id, coupon_code, discount)
  SELECT c.sid, s.center_id, p_certificate, sems, fee,
         CASE WHEN fee > 0 THEN p_mode END, CASE WHEN fee > 0 THEN utr END,
         CASE WHEN fee > 0 THEN btrim(p_paid_by) END, CASE WHEN fee > 0 THEN p_paid_on END,
         CASE WHEN fee > 0 THEN p_slip END, NULLIF(btrim(p_remarks), ''), c.who, c.who_name,
         -- Counted as printed, so that it does not come to Print again.
         CASE WHEN late IS NULL THEN 0 ELSE 1 END, late, late,
         cp.id, cp.coupon_code, disc
    FROM students s WHERE s.id = c.sid
  RETURNING id INTO new_id;
  RETURN new_id;
END $function$;
REVOKE ALL ON FUNCTION public.certificate_apply(text, uuid, text, integer[], text, text, text, date, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.certificate_apply(text, uuid, text, integer[], text, text, text, date, text, text, uuid) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.certificate_decide(p_id uuid, p_approve boolean, p_remarks text DEFAULT NULL::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- A rejected application gives its discount coupon back.
  IF NOT p_approve AND a.coupon_id IS NOT NULL THEN
    UPDATE coupons SET is_used = false, used_at = NULL WHERE id = a.coupon_id;
  END IF;
END $function$;

NOTIFY pgrst, 'reload schema';
SELECT 'certificate coupons and late payment ready' AS result;
