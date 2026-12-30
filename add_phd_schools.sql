-- One Ph.D. for many schools. Programs -> the Ph.D. -> tick the schools: each
-- school gets its own program row in the Ph.D.'s department, named by the
-- school, so Fee Management, Center Courses and the entry form list them one by
-- one, each with a fee of its own, while the rest (department, type, mode,
-- duration, eligibility ...) stays the same for all of them.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run. Creates no program itself.

-- The Ph.D. a school's copy was made from. Empty on every other program.
ALTER TABLE programs ADD COLUMN IF NOT EXISTS phd_parent_id uuid REFERENCES programs(id);
-- The school it is for: a name from phd_departments. Empty on every other program.
ALTER TABLE programs ADD COLUMN IF NOT EXISTS phd_school text;
CREATE INDEX IF NOT EXISTS programs_phd_parent_idx ON programs (phd_parent_id) WHERE phd_parent_id IS NOT NULL;

-- The copies carry the same Enrollment Code; everywhere else it stays unique.
DROP INDEX IF EXISTS idx_programs_enrollment_code_unique;
CREATE UNIQUE INDEX idx_programs_enrollment_code_unique ON programs (enrollment_code)
  WHERE enrollment_code IS NOT NULL AND enrollment_code::text <> '' AND phd_parent_id IS NULL;

-- A school renamed in Departments -> Ph.D. keeps its program.
CREATE OR REPLACE FUNCTION trg_phd_school_renamed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE programs SET phd_school = NEW.name WHERE lower(btrim(phd_school)) = lower(btrim(OLD.name));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION trg_phd_school_renamed() FROM PUBLIC, anon;
DROP TRIGGER IF EXISTS phd_school_renamed ON phd_departments;
CREATE TRIGGER phd_school_renamed AFTER UPDATE OF name ON phd_departments
  FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name) EXECUTE FUNCTION trg_phd_school_renamed();

-- p_schools: [{"school": "School of Science", "course_code": "SPR110"}, ...]
-- Gives every program of this Ph.D. the shared details of p_program, then adds
-- the schools that do not have it yet, each starting with p_program's fees, its
-- approved centers and its Research Dept fee. Returns how many were added.
CREATE OR REPLACE FUNCTION phd_save_schools(p_program uuid, p_schools jsonb DEFAULT '[]')
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  src    programs%ROWTYPE;
  root   uuid;
  sch    record;
  fs     record;
  new_p  uuid;
  new_f  uuid;
  added  integer := 0;
BEGIN
  IF NOT (is_admin() OR staff_can('programs', 'w')) THEN
    RAISE EXCEPTION 'Not allowed to change programs.';
  END IF;
  SELECT * INTO src FROM programs WHERE id = p_program;
  IF src.id IS NULL THEN RAISE EXCEPTION 'Program not found.'; END IF;
  IF src.program_name !~* 'ph\.?\s*d|doctor of philosophy|doctoral' THEN
    RAISE EXCEPTION 'Only a Ph.D. program can be given to several schools.';
  END IF;
  root := COALESCE(src.phd_parent_id, src.id);
  PERFORM 1 FROM programs WHERE id = root FOR UPDATE;

  UPDATE programs SET
    program_name = src.program_name, short_name = src.short_name, enrollment_code = src.enrollment_code,
    level = src.level, stream = src.stream, description = src.description,
    duration = src.duration, complete_duration = src.complete_duration, semester_year = src.semester_year,
    seats_limit = src.seats_limit, fees_per_year = src.fees_per_year, fees_per_semester = src.fees_per_semester,
    eligibility = src.eligibility, required_education_level = src.required_education_level,
    university_id = src.university_id, department_id = src.department_id, programme_type_id = src.programme_type_id,
    mode_id = src.mode_id, mode_of_study_id = src.mode_of_study_id, status = src.status
  WHERE (id = root OR phd_parent_id = root) AND id <> src.id;

  FOR sch IN
    SELECT DISTINCT ON (d.name) d.name, NULLIF(btrim(x.course_code), '') AS course_code
    FROM jsonb_to_recordset(COALESCE(p_schools, '[]')) AS x(school text, course_code text)
    JOIN phd_departments d ON lower(btrim(d.name)) = lower(btrim(x.school))
    WHERE NOT EXISTS (SELECT 1 FROM programs p WHERE (p.id = root OR p.phd_parent_id = root)
                      AND lower(btrim(p.phd_school)) = lower(btrim(d.name)))
  LOOP
    new_p := gen_random_uuid();
    INSERT INTO programs SELECT (jsonb_populate_record(src, jsonb_build_object(
      'id', new_p, 'phd_parent_id', root, 'phd_school', sch.name,
      'course_code', sch.course_code, 'created_at', now()))).*;

    FOR fs IN SELECT * FROM fee_structures WHERE program_id = src.id LOOP
      INSERT INTO fee_structures (program_id, session_id, total_semesters, valid_from, valid_to)
      VALUES (new_p, fs.session_id, fs.total_semesters, fs.valid_from, fs.valid_to) RETURNING id INTO new_f;
      INSERT INTO fee_items (fee_structure_id, label, category, amount, sort_order)
      SELECT new_f, label, category, amount, sort_order FROM fee_items WHERE fee_structure_id = fs.id;
      INSERT INTO center_courses (center_id, fee_structure_id, status, approved_at)
      SELECT center_id, new_f, status, approved_at FROM center_courses WHERE fee_structure_id = fs.id;
    END LOOP;

    INSERT INTO research_fees (id, program_id, session_id, fee, updated_at)
    SELECT new_p::text || ':' || COALESCE(session_id::text, 'all'), new_p, session_id, fee, now()
    FROM research_fees WHERE program_id = src.id;
    added := added + 1;
  END LOOP;
  RETURN added;
END $$;
REVOKE ALL ON FUNCTION phd_save_schools(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION phd_save_schools(uuid, jsonb) TO authenticated;

NOTIFY pgrst, 'reload schema';
SELECT 'phd schools ready' AS result;
