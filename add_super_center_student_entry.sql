-- Super Centers -> Student Entry: which super centers may add students
-- themselves. Off for every super center until the office switches it on.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.

ALTER TABLE centers ADD COLUMN IF NOT EXISTS student_entry boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN centers.student_entry IS
  'Super center only: may add student entries from its own login. Switched on in Admin -> Super Centers.';

-- A center's own login may edit its row; this switch is the office's.
CREATE OR REPLACE FUNCTION guard_center_student_entry() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT has_any_perm(ARRAY['super_centers.add', 'super_centers.edit']) THEN NEW.student_entry := false; END IF;
    RETURN NEW;
  END IF;
  IF NEW.student_entry IS DISTINCT FROM OLD.student_entry
     AND auth.uid() IS NOT NULL AND NOT has_any_perm(ARRAY['super_centers.status', 'super_centers.edit']) THEN
    RAISE EXCEPTION 'Student Entry can only be switched on or off by the university.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_guard_center_student_entry ON centers;
CREATE TRIGGER trg_guard_center_student_entry BEFORE INSERT OR UPDATE OF student_entry ON centers
  FOR EACH ROW EXECUTE FUNCTION guard_center_student_entry();

NOTIFY pgrst, 'reload schema';

SELECT 'super center student entry ready' AS result;
