-- Master Setup -> Departments -> Ph.D.: the Ph.D. departments and the subjects
-- under each. The Ph.D. entry form offers them in "Department of" and
-- "Specialization". A student keeps the text chosen, so renaming or deleting
-- here never changes a student already entered.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.

CREATE TABLE IF NOT EXISTS phd_departments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (btrim(name) <> ''),
  subjects    text[] NOT NULL DEFAULT '{}',
  status      text NOT NULL DEFAULT 'Active' CHECK (status IN ('Active', 'Inactive')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS phd_departments_name_key ON phd_departments (lower(btrim(name)));

ALTER TABLE phd_departments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON phd_departments FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON phd_departments TO authenticated;

-- Centers fill the entry form too, so every login may read the list.
DROP POLICY IF EXISTS phd_departments_read ON phd_departments;
CREATE POLICY phd_departments_read ON phd_departments FOR SELECT TO authenticated
  USING (is_admin() OR staff_can('phd_departments', 'r') OR status = 'Active');
DROP POLICY IF EXISTS phd_departments_admin ON phd_departments;
CREATE POLICY phd_departments_admin ON phd_departments
  FOR ALL TO authenticated USING (is_admin()) WITH CHECK (is_admin());

INSERT INTO perm_table_access (perm, table_name, access) VALUES
  ('departments.view',   'phd_departments', 'r'),
  ('departments.manage', 'phd_departments', 'w')
ON CONFLICT DO NOTHING;
DROP POLICY IF EXISTS staff_write ON phd_departments;
CREATE POLICY staff_write ON phd_departments FOR ALL TO authenticated
  USING (staff_can('phd_departments', 'w')) WITH CHECK (staff_can('phd_departments', 'w'));

NOTIFY pgrst, 'reload schema';
SELECT 'phd departments ready' AS result;
