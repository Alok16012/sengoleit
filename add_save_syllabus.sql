-- ============================================================================
-- Saving a syllabus keeps the scheme and the students' marks attached.
-- Run once in Supabase → SQL Editor. Safe to re-run.
--
-- The scheme's maximum marks (scheme_papers) and the marks a student obtained
-- (student_paper_marks) are filed under a paper's key: "code|name". Changing
-- BOPT-101 to BOPT 101 in the Main Syllabus made a new key, so the scheme went
-- blank and the marksheet printed empty columns, although nothing was deleted.
--
-- This function saves the whole syllabus in one transaction:
--   * a paper that already exists is UPDATED, so it keeps its id (admit cards
--     store these ids) and its exam date;
--   * when its code or name changes, its scheme row and its students' marks
--     move to the new key;
--   * papers taken out of the list are deleted, new ones are added.
-- ============================================================================

CREATE OR REPLACE FUNCTION syllabus_paper_key(p_code text, p_paper_no text, p_name text)
RETURNS text LANGUAGE sql IMMUTABLE AS $$
  -- Must match paperKeyOf() in src/utils/fetchSyllabus.js.
  SELECT COALESCE(NULLIF(btrim(p_code), ''), btrim(COALESCE(p_paper_no, ''))) || '|' || btrim(COALESCE(p_name, ''))
$$;

CREATE OR REPLACE FUNCTION save_syllabus(p_program uuid, p_session uuid, p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  v_dup    text;
  v_scheme int := 0;
  v_marks  int := 0;
BEGIN
  -- Add for a course with no syllabus yet, Edit for one that has.
  IF NOT has_any_perm(ARRAY[CASE WHEN EXISTS (SELECT 1 FROM syllabus_subjects x WHERE x.program_id = p_program AND x.session_id IS NOT DISTINCT FROM p_session) THEN 'syllabus.edit' ELSE 'syllabus.add' END]) THEN
    RAISE EXCEPTION 'You do not have permission to edit the syllabus.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('save_syllabus' || p_program::text));

  DROP TABLE IF EXISTS _new, _move;
  CREATE TEMP TABLE _new ON COMMIT DROP AS
  SELECT NULLIF(r->>'id', '')::uuid            AS id,
         NULLIF(r->>'semester', '')::int       AS semester,
         NULLIF(btrim(r->>'paper_no'), '')     AS paper_no,
         NULLIF(btrim(r->>'subject_code'), '') AS subject_code,
         NULLIF(btrim(r->>'subject_name'), '') AS subject_name,
         NULLIF(btrim(r->>'criteria'), '')     AS criteria,
         NULLIF(btrim(r->>'pdf_url'), '')      AS pdf_url,
         (o - 1)::int                          AS sort_order
  FROM jsonb_array_elements(COALESCE(p_rows, '[]'::jsonb)) WITH ORDINALITY AS t(r, o);

  -- Someone else saved this course after it was opened: do not overwrite them.
  IF EXISTS (SELECT 1 FROM _new n WHERE n.id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM syllabus_subjects s
       WHERE s.id = n.id AND s.program_id = p_program AND s.session_id IS NOT DISTINCT FROM p_session)) THEN
    RAISE EXCEPTION 'This syllabus was changed after you opened it. Go back, open the course again and redo the edit.';
  END IF;

  SELECT 'Semester ' || COALESCE(semester::text, '?') || ': ' || concat_ws(' ', COALESCE(subject_code, paper_no), subject_name)
    INTO v_dup FROM _new
   GROUP BY semester, syllabus_paper_key(subject_code, paper_no, subject_name), concat_ws(' ', COALESCE(subject_code, paper_no), subject_name)
  HAVING count(*) > 1 LIMIT 1;
  IF v_dup IS NOT NULL THEN
    RAISE EXCEPTION 'The same paper is listed twice (%).', v_dup;
  END IF;

  -- Papers whose key (or semester) is about to change.
  CREATE TEMP TABLE _move ON COMMIT DROP AS
  SELECT * FROM (
    SELECT DISTINCT ON (s.semester, syllabus_paper_key(s.subject_code, s.paper_no, s.subject_name))
           s.semester AS old_sem, syllabus_paper_key(s.subject_code, s.paper_no, s.subject_name) AS old_key,
           n.semester AS new_sem, syllabus_paper_key(n.subject_code, n.paper_no, n.subject_name) AS new_key
    FROM _new n JOIN syllabus_subjects s ON s.id = n.id
    ORDER BY 1, 2, n.sort_order
  ) m WHERE (old_sem, old_key) IS DISTINCT FROM (new_sem, new_key);

  IF EXISTS (SELECT 1 FROM _move) THEN
    -- Scheme. Two steps through a temporary key, so two papers can swap codes.
    UPDATE scheme_papers sp SET paper_key = '~moving~' || m.new_sem || '~' || m.new_key
      FROM _move m
     WHERE sp.program_id = p_program AND sp.session_id IS NOT DISTINCT FROM p_session
       AND sp.semester = m.old_sem AND sp.paper_key = m.old_key;
    -- A leftover row already under the new key belongs to no current paper.
    DELETE FROM scheme_papers sp USING _move m, scheme_papers mv
     WHERE sp.program_id = p_program AND sp.session_id IS NOT DISTINCT FROM p_session
       AND sp.semester = m.new_sem AND sp.paper_key = m.new_key
       AND mv.program_id = p_program AND mv.session_id IS NOT DISTINCT FROM p_session
       AND mv.semester = m.old_sem AND mv.paper_key = '~moving~' || m.new_sem || '~' || m.new_key;
    UPDATE scheme_papers sp SET paper_key = m.new_key, semester = m.new_sem
      FROM _move m
     WHERE sp.program_id = p_program AND sp.session_id IS NOT DISTINCT FROM p_session
       AND sp.semester = m.old_sem AND sp.paper_key = '~moving~' || m.new_sem || '~' || m.new_key;
    GET DIAGNOSTICS v_scheme = ROW_COUNT;

    -- Students' marks. Only a new code or name moves them: marks stay in the
    -- semester they were entered for. They follow the all-sessions syllabus,
    -- which is the one the marksheet reads.
    IF p_session IS NULL THEN
      UPDATE student_paper_marks pm SET paper_key = '~moving~' || m.new_key
        FROM _move m, students st
       WHERE st.id = pm.student_id AND st.programme_id = p_program
         AND m.new_sem = m.old_sem AND pm.semester = m.old_sem AND pm.paper_key = m.old_key;
      DELETE FROM student_paper_marks pm USING _move m, student_paper_marks mv
       WHERE m.new_sem = m.old_sem AND pm.semester = m.old_sem AND pm.paper_key = m.new_key
         AND mv.student_id = pm.student_id AND mv.semester = pm.semester AND mv.paper_key = '~moving~' || m.new_key;
      UPDATE student_paper_marks pm SET paper_key = m.new_key
        FROM _move m, students st
       WHERE st.id = pm.student_id AND st.programme_id = p_program
         AND m.new_sem = m.old_sem AND pm.semester = m.old_sem AND pm.paper_key = '~moving~' || m.new_key;
      GET DIAGNOSTICS v_marks = ROW_COUNT;
    END IF;
  END IF;

  DELETE FROM syllabus_subjects s
   WHERE s.program_id = p_program AND s.session_id IS NOT DISTINCT FROM p_session
     AND NOT EXISTS (SELECT 1 FROM _new n WHERE n.id = s.id);

  UPDATE syllabus_subjects s
     SET semester = n.semester, paper_no = n.paper_no, subject_code = n.subject_code,
         subject_name = n.subject_name, criteria = n.criteria, pdf_url = n.pdf_url, sort_order = n.sort_order
    FROM _new n WHERE s.id = n.id;

  INSERT INTO syllabus_subjects (program_id, session_id, semester, paper_no, subject_code, subject_name, criteria, pdf_url, sort_order)
  SELECT p_program, p_session, semester, paper_no, subject_code, subject_name, criteria, pdf_url, sort_order
    FROM _new WHERE id IS NULL;

  RETURN jsonb_build_object('scheme_moved', v_scheme, 'marks_moved', v_marks);
END $$;

REVOKE ALL ON FUNCTION save_syllabus(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION save_syllabus(uuid, uuid, jsonb) TO authenticated;
NOTIFY pgrst, 'reload schema';
