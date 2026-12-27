-- Research Dept -> Honorary Ph.D.: people the university honours with a
-- doctorate. They are not students: no admission, exam or fee.
-- The certificate number is given by itself (SIU/HON/<year>/001) when left empty.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.

CREATE TABLE IF NOT EXISTS honorary_phds (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name       text NOT NULL CHECK (btrim(full_name) <> ''),
  mobile          text,
  photo_url       text,
  award_title     text NOT NULL DEFAULT 'Doctor of Philosophy (Honoris Causa)' CHECK (btrim(award_title) <> ''),
  field           text NOT NULL CHECK (btrim(field) <> ''),
  contribution    text,
  awarded_on      date NOT NULL,
  certificate_no  text NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS honorary_phds_certificate_no_key ON honorary_phds (upper(certificate_no));

CREATE OR REPLACE FUNCTION honorary_phd_before_save() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE pre text; n int;
BEGIN
  NEW.certificate_no := NULLIF(btrim(COALESCE(NEW.certificate_no, '')), '');
  NEW.updated_at := now();
  -- A certificate already printed keeps its number when the box is emptied.
  IF NEW.certificate_no IS NULL AND TG_OP = 'UPDATE' THEN NEW.certificate_no := OLD.certificate_no; END IF;
  IF NEW.certificate_no IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('honorary_phds.certificate_no'));
    pre := 'SIU/HON/' || extract(year FROM NEW.awarded_on)::int || '/';
    SELECT COALESCE(max(substr(certificate_no, length(pre) + 1)::int), 0) + 1 INTO n
      FROM honorary_phds
     WHERE upper(left(certificate_no, length(pre))) = pre AND substr(certificate_no, length(pre) + 1) ~ '^\d{1,6}$';
    NEW.certificate_no := pre || CASE WHEN n < 1000 THEN lpad(n::text, 3, '0') ELSE n::text END;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_honorary_phd_before_save ON honorary_phds;
CREATE TRIGGER trg_honorary_phd_before_save BEFORE INSERT OR UPDATE ON honorary_phds
  FOR EACH ROW EXECUTE FUNCTION honorary_phd_before_save();

ALTER TABLE honorary_phds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON honorary_phds FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON honorary_phds TO authenticated;

DROP POLICY IF EXISTS honorary_phds_admin ON honorary_phds;
CREATE POLICY honorary_phds_admin ON honorary_phds
  FOR ALL TO authenticated USING (is_admin()) WITH CHECK (is_admin());

INSERT INTO perm_table_access (perm, table_name, access) VALUES
  ('research_dept.view',   'honorary_phds', 'r'),
  ('research_dept.manage', 'honorary_phds', 'w')
ON CONFLICT DO NOTHING;

DROP POLICY IF EXISTS staff_read ON honorary_phds;
CREATE POLICY staff_read ON honorary_phds FOR SELECT TO authenticated
  USING (staff_can('honorary_phds', 'r'));
DROP POLICY IF EXISTS staff_write ON honorary_phds;
CREATE POLICY staff_write ON honorary_phds FOR ALL TO authenticated
  USING (staff_can('honorary_phds', 'w')) WITH CHECK (staff_can('honorary_phds', 'w'));

NOTIFY pgrst, 'reload schema';
SELECT 'honorary phd ready' AS result;
