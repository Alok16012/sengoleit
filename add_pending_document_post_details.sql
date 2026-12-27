-- Pending Documents. By Post: courier name, date of post and the address it was
-- sent to, beside the docket number. In Hand: the location it was given at.
--
-- Run once in Supabase -> SQL Editor, before the site that uses it. Safe to
-- re-run. Needs add_certificates_and_pending_documents.sql.

ALTER TABLE pending_document_submissions
  ADD COLUMN IF NOT EXISTS courier_name text,
  ADD COLUMN IF NOT EXISTS posted_on    date,
  ADD COLUMN IF NOT EXISTS to_address   text,
  ADD COLUMN IF NOT EXISTS given_location text;

-- Replaced, not overloaded: two versions would leave the API unable to choose.
DROP FUNCTION IF EXISTS pending_doc_submit(text, text, boolean, uuid, text, text, text, text, date, text);

CREATE OR REPLACE FUNCTION public.pending_doc_submit(p_document text, p_scan_url text, p_hard boolean, p_student uuid DEFAULT NULL::uuid, p_token text DEFAULT NULL::text, p_delivery text DEFAULT NULL::text, p_docket text DEFAULT NULL::text, p_given_to text DEFAULT NULL::text, p_given_on date DEFAULT NULL::date, p_remarks text DEFAULT NULL::text,
  p_courier text DEFAULT NULL::text, p_posted_on date DEFAULT NULL::date, p_to_address text DEFAULT NULL::text,
  p_location text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    IF p_delivery = 'POST' AND (btrim(COALESCE(p_courier, '')) = '' OR p_posted_on IS NULL OR btrim(COALESCE(p_to_address, '')) = '') THEN
      RAISE EXCEPTION 'Enter the courier name, the date of post and the address it was sent to. If these boxes are not shown, refresh the page.';
    END IF;
    IF p_delivery = 'POST' AND p_posted_on > (now() AT TIME ZONE 'Asia/Kolkata')::date THEN
      RAISE EXCEPTION 'The date of post cannot be in the future.';
    END IF;
    IF p_delivery = 'HAND' AND (btrim(COALESCE(p_given_to, '')) = '' OR p_given_on IS NULL) THEN
      RAISE EXCEPTION 'Enter the name of the person it was given to and the date.';
    END IF;
    IF p_delivery = 'HAND' AND btrim(COALESCE(p_location, '')) = '' THEN
      RAISE EXCEPTION 'Enter the location where it was given. If this box is not shown, refresh the page.';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM pending_document_submissions WHERE student_id = c.sid AND document = p_document AND status = 'Pending') THEN
    RAISE EXCEPTION 'This document has already been sent and is waiting for the Document Department.';
  END IF;
  INSERT INTO pending_document_submissions (student_id, center_id, document, with_hard_copy, scan_url, delivery,
                                            docket_no, given_to, given_on, remarks, submitted_by, submitted_name,
                                            courier_name, posted_on, to_address, given_location)
  SELECT c.sid, s.center_id, p_document, COALESCE(p_hard, false), p_scan_url,
         CASE WHEN p_hard THEN p_delivery END,
         CASE WHEN p_hard AND p_delivery = 'POST' THEN btrim(p_docket) END,
         CASE WHEN p_hard AND p_delivery = 'HAND' THEN btrim(p_given_to) END,
         CASE WHEN p_hard AND p_delivery = 'HAND' THEN p_given_on END,
         NULLIF(btrim(p_remarks), ''), c.who, c.who_name,
         CASE WHEN p_hard AND p_delivery = 'POST' THEN left(btrim(p_courier), 100) END,
         CASE WHEN p_hard AND p_delivery = 'POST' THEN p_posted_on END,
         CASE WHEN p_hard AND p_delivery = 'POST' THEN left(btrim(p_to_address), 500) END,
         CASE WHEN p_hard AND p_delivery = 'HAND' THEN left(btrim(p_location), 200) END
    FROM students s WHERE s.id = c.sid
  RETURNING id INTO new_id;
  RETURN new_id;
END $function$;
REVOKE ALL ON FUNCTION pending_doc_submit(text, text, boolean, uuid, text, text, text, text, date, text, text, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION pending_doc_submit(text, text, boolean, uuid, text, text, text, text, date, text, text, date, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
SELECT 'post details ready' AS result;
