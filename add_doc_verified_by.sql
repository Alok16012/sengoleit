-- ============================================================
-- DOCUMENT DEPT — who verified an application, and when.
--
--   students.doc_verified_by   name of the login that verified the documents
--                              (the date is the existing doc_verified_at)
--   centers.doc_verified_by / doc_verified_at   the same for a center or
--                              super center application
--
-- The database fills these in from the login itself, so a screen cannot send
-- another person's name. The name is kept as it was that day: deleting the
-- login later does not blank it. Earlier verifications stay without a name —
-- it was never recorded.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
ALTER TABLE students ADD COLUMN IF NOT EXISTS doc_verified_by text;
ALTER TABLE centers  ADD COLUMN IF NOT EXISTS doc_verified_by text;
ALTER TABLE centers  ADD COLUMN IF NOT EXISTS doc_verified_at timestamptz;

CREATE OR REPLACE FUNCTION current_login_name() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(NULLIF(trim(p.full_name), ''),
                  CASE p.role WHEN 'admin' THEN 'Admin' WHEN 'document_dept' THEN 'Document Dept' END,
                  u.email)
  FROM auth.users u LEFT JOIN profiles p ON p.id = u.id
  WHERE u.id = auth.uid()
$$;
REVOKE ALL ON FUNCTION current_login_name() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION current_login_name() TO authenticated;

CREATE OR REPLACE FUNCTION stamp_student_doc_verified() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;      -- SQL Editor
  IF NEW.doc_verified_at IS NULL THEN
    NEW.doc_verified_by := NULL;                      -- sent back for correction
  ELSIF TG_OP = 'INSERT' OR OLD.doc_verified_at IS NULL THEN
    NEW.doc_verified_by := current_login_name();
  ELSE
    NEW.doc_verified_by := OLD.doc_verified_by;       -- any other edit
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION stamp_center_doc_verified() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.approval_status = 'doc_verified'
     AND (TG_OP = 'INSERT' OR OLD.approval_status IS DISTINCT FROM 'doc_verified') THEN
    NEW.doc_verified_by := current_login_name();
    NEW.doc_verified_at := now();
  ELSIF TG_OP = 'INSERT' OR COALESCE(NEW.approval_status, 'pending') IN ('pending', 'hold') THEN
    NEW.doc_verified_by := NULL;
    NEW.doc_verified_at := NULL;
  ELSE
    NEW.doc_verified_by := OLD.doc_verified_by;
    NEW.doc_verified_at := OLD.doc_verified_at;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_stamp_doc_verified ON students;
CREATE TRIGGER trg_stamp_doc_verified BEFORE INSERT OR UPDATE ON students
  FOR EACH ROW EXECUTE FUNCTION stamp_student_doc_verified();
DROP TRIGGER IF EXISTS trg_stamp_doc_verified ON centers;
CREATE TRIGGER trg_stamp_doc_verified BEFORE INSERT OR UPDATE ON centers
  FOR EACH ROW EXECUTE FUNCTION stamp_center_doc_verified();

NOTIFY pgrst, 'reload schema';
