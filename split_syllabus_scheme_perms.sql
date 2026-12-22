-- ============================================================================
-- User Management: Syllabus and Schemes get separate Add and Edit permissions.
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
--   syllabus.manage  →  syllabus.add + syllabus.edit
--   schemes.manage   →  schemes.add  + schemes.edit
--
-- "Add, edit syllabus" let a staff role open only a course with no syllabus;
-- a saved one opened for the admin alone, so Edit did nothing for staff.
-- A role that had the old permission gets both new ones (what its label
-- promised); untick Edit in User Management where it should not have it.
-- ============================================================================

-- 1. Tables each new permission may write — the same as the old one.
INSERT INTO perm_table_access (perm, table_name, access)
SELECT n.perm, a.table_name, a.access
  FROM perm_table_access a
  JOIN (VALUES ('syllabus.manage', 'syllabus.add'), ('syllabus.manage', 'syllabus.edit'),
               ('schemes.manage',  'schemes.add'),  ('schemes.manage',  'schemes.edit')) AS n(old, perm)
    ON n.old = a.perm
ON CONFLICT DO NOTHING;
DELETE FROM perm_table_access WHERE perm IN ('syllabus.manage', 'schemes.manage');

-- 2. Roles.
UPDATE app_roles r
   SET permissions = ARRAY(
         SELECT DISTINCT x FROM unnest(
           array_remove(array_remove(r.permissions, 'syllabus.manage'), 'schemes.manage')
           || CASE WHEN 'syllabus.manage' = ANY (r.permissions) THEN ARRAY['syllabus.add', 'syllabus.edit'] ELSE '{}' END
           || CASE WHEN 'schemes.manage'  = ANY (r.permissions) THEN ARRAY['schemes.add',  'schemes.edit']  ELSE '{}' END
         ) AS x ORDER BY x)
 WHERE r.permissions && ARRAY['syllabus.manage', 'schemes.manage'];

-- 3. Saving a syllabus: Add for a course that has none yet, Edit for one that has.
DO $$
DECLARE def text;
BEGIN
  SELECT pg_get_functiondef('save_syllabus(uuid,uuid,jsonb)'::regprocedure) INTO def;
  IF position('has_any_perm(ARRAY[''syllabus.manage''])' IN def) > 0 THEN
    def := replace(def, 'has_any_perm(ARRAY[''syllabus.manage''])',
      'has_any_perm(ARRAY[CASE WHEN EXISTS (SELECT 1 FROM syllabus_subjects x WHERE x.program_id = p_program AND x.session_id IS NOT DISTINCT FROM p_session) THEN ''syllabus.edit'' ELSE ''syllabus.add'' END])');
    EXECUTE def;
  END IF;
END $$;

SELECT name, array(SELECT x FROM unnest(permissions) x WHERE x LIKE 'syllabus.%' OR x LIKE 'schemes.%') AS syllabus_scheme_perms FROM app_roles ORDER BY name;
