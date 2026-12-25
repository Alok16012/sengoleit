-- ============================================================
-- MASTER CENTER — a login above the super centers.
--
--   master_centers         name, e-mail (login), mobile
--   master_center_supers   which super centers sit under it. A super center
--                          has one master at most; its centers come with it.
--
-- The logins are made by the admin-users edge function (it holds the key that
-- can create logins). A Master Center login only READS, and only through the
-- two master_portal functions below — which return names, codes and students,
-- never passwords, bank or Aadhaar details. Needs add_user_management.sql.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
CREATE TABLE IF NOT EXISTS master_centers (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name       text NOT NULL,
  email      text NOT NULL UNIQUE,
  phone      text,
  user_id    uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS master_center_supers (
  super_center_id  uuid PRIMARY KEY REFERENCES centers(id) ON DELETE CASCADE,
  master_center_id uuid NOT NULL REFERENCES master_centers(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS master_center_supers_master_idx ON master_center_supers(master_center_id);

ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_role_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_role_check
  CHECK (role IN ('admin', 'center', 'student', 'document_dept', 'staff', 'master_center'));

-- Read by the university only; every write goes through the function below or
-- the edge function.
ALTER TABLE master_centers ENABLE ROW LEVEL SECURITY;
ALTER TABLE master_center_supers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON master_centers, master_center_supers FROM anon, authenticated;
GRANT SELECT ON master_centers, master_center_supers TO authenticated;
DROP POLICY IF EXISTS master_centers_read ON master_centers;
CREATE POLICY master_centers_read ON master_centers FOR SELECT TO authenticated
  USING (has_any_perm(ARRAY['master_centers.view', 'super_centers.view']));
DROP POLICY IF EXISTS master_center_supers_read ON master_center_supers;
CREATE POLICY master_center_supers_read ON master_center_supers FOR SELECT TO authenticated
  USING (has_any_perm(ARRAY['master_centers.view', 'super_centers.view']));

-- ------------------------------------------------------------
-- The university's side
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION master_centers_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT has_perm('master_centers.view') THEN RAISE EXCEPTION 'Not allowed.'; END IF;
  RETURN jsonb_build_object(
    'masters', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'email', m.email,
                  'phone', m.phone, 'is_active', m.is_active, 'created_at', m.created_at) ORDER BY m.created_at), '[]')
                FROM master_centers m),
    'supers',  (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.center_name, 'code', c.center_code,
                  'status', c.status, 'master_id', l.master_center_id) ORDER BY c.center_name), '[]')
                FROM centers c LEFT JOIN master_center_supers l ON l.super_center_id = c.id
                WHERE c.center_type = 'super_center'),
    'centers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.center_name, 'code', c.center_code,
                  'status', c.status, 'super_id', c.super_center_id,
                  'students', (SELECT count(*) FROM students s WHERE s.center_id = c.id)) ORDER BY c.center_name), '[]')
                FROM centers c WHERE c.center_type = 'center'));
END $$;

-- Put exactly these super centers under a master. One that was under another
-- master moves here.
CREATE OR REPLACE FUNCTION set_master_supers(p_master uuid, p_supers uuid[]) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ids uuid[] := coalesce(p_supers, '{}');
BEGIN
  IF NOT has_perm('master_centers.manage') THEN RAISE EXCEPTION 'You are not allowed to change Master Centers.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM master_centers WHERE id = p_master) THEN RAISE EXCEPTION 'Master Center not found.'; END IF;
  IF EXISTS (SELECT 1 FROM unnest(ids) x WHERE NOT EXISTS
             (SELECT 1 FROM centers c WHERE c.id = x AND c.center_type = 'super_center')) THEN
    RAISE EXCEPTION 'Only super centers can be placed under a Master Center.';
  END IF;
  DELETE FROM master_center_supers WHERE master_center_id = p_master AND NOT (super_center_id = ANY (ids));
  INSERT INTO master_center_supers (super_center_id, master_center_id)
    SELECT DISTINCT x, p_master FROM unnest(ids) x
    ON CONFLICT (super_center_id) DO UPDATE SET master_center_id = EXCLUDED.master_center_id;
  RETURN coalesce(array_length(ids, 1), 0);
END $$;

-- ------------------------------------------------------------
-- The Master Center's own portal — its super centers, their centers and
-- students. An inactive master gets nothing.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION master_portal() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH me AS (SELECT * FROM master_centers WHERE user_id = auth.uid() AND is_active),
  sup AS (SELECT c.* FROM centers c JOIN master_center_supers l ON l.super_center_id = c.id JOIN me ON me.id = l.master_center_id),
  ctr AS (SELECT c.* FROM centers c JOIN sup ON sup.id = c.super_center_id WHERE c.center_type = 'center')
  SELECT jsonb_build_object(
    'me', (SELECT jsonb_build_object('name', name, 'email', email, 'phone', phone) FROM me),
    'supers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', center_name, 'code', center_code,
        'contact', contact_person, 'phone', phone, 'status', status) ORDER BY center_name), '[]') FROM sup),
    'centers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', center_name, 'code', center_code,
        'contact', contact_person, 'phone', phone, 'city', city, 'status', status, 'approval', approval_status,
        'super_id', super_center_id) ORDER BY center_name), '[]') FROM ctr))
  FROM (SELECT 1) one WHERE EXISTS (SELECT 1 FROM me)
$$;

CREATE OR REPLACE FUNCTION master_portal_students() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.student_name, 'father', s.fathers_name, 'mobile', s.mobile_no,
      'enrollment_no', s.enrollment_no, 'admission_number', s.admission_number,
      'program', p.program_name, 'session', a.session_name, 'semester', s.semester_year,
      'center_id', s.center_id, 'status', s.status, 'forwarded', s.forwarded_at IS NOT NULL,
      'doc_verified', s.doc_verified_at IS NOT NULL, 'created_at', s.created_at)
    ORDER BY s.created_at DESC), '[]'::jsonb)
  FROM master_centers m
  JOIN master_center_supers l ON l.master_center_id = m.id
  JOIN centers c ON c.id = l.super_center_id OR c.super_center_id = l.super_center_id
  JOIN students s ON s.center_id = c.id
  LEFT JOIN programs p ON p.id = s.programme_id
  LEFT JOIN academic_sessions a ON a.id = s.session_id
  WHERE m.user_id = auth.uid() AND m.is_active AND NOT coalesce(s.is_hidden, false)
$$;

REVOKE ALL ON FUNCTION master_centers_overview(), set_master_supers(uuid, uuid[]), master_portal(), master_portal_students() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION master_centers_overview(), set_master_supers(uuid, uuid[]), master_portal(), master_portal_students() TO authenticated;

NOTIFY pgrst, 'reload schema';
