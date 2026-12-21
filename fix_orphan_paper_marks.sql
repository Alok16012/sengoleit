-- ============================================================================
-- Reattach marks that lost their paper when its code was edited, before
-- save_syllabus() existed. No mark is changed, only the paper it is filed under.
-- Safe to re-run: a second run finds nothing.
--
--   EN25DPHM0001  Golu Kumar    Diploma in Hotel Management, Semester 1
--   EN25MLIBS0001 Rakesh Kumar  M.Lis, Semester 1
--
-- Matched by subject name, or by the code without spaces and hyphens
-- (DHM103 → DHM 103), and only when exactly one paper fits.
-- ============================================================================
WITH paper AS (
  SELECT program_id, semester, subject_code, btrim(subject_name) AS name,
         COALESCE(NULLIF(btrim(subject_code), ''), btrim(COALESCE(paper_no, ''))) || '|' || btrim(COALESCE(subject_name, '')) AS key
  FROM syllabus_subjects WHERE session_id IS NULL
), orphan AS (
  SELECT m.id, m.student_id, m.semester, m.paper_key, s.programme_id
  FROM student_paper_marks m JOIN students s ON s.id = m.student_id
  WHERE s.enrollment_no IN ('EN25DPHM0001', 'EN25MLIBS0001')
    AND NOT EXISTS (SELECT 1 FROM paper p WHERE p.program_id = s.programme_id AND p.semester = m.semester AND p.key = m.paper_key)
), hit AS (
  SELECT o.id, min(p.key) AS key
  FROM orphan o JOIN paper p ON p.program_id = o.programme_id AND p.semester = o.semester
   AND (lower(p.name) = lower(split_part(o.paper_key, '|', 2))
     OR regexp_replace(upper(p.subject_code), '[^A-Z0-9]', '', 'g') = regexp_replace(upper(split_part(o.paper_key, '|', 1)), '[^A-Z0-9]', '', 'g'))
  WHERE NOT EXISTS (SELECT 1 FROM student_paper_marks x WHERE x.student_id = o.student_id AND x.semester = o.semester AND x.paper_key = p.key)
  GROUP BY o.id HAVING count(DISTINCT p.key) = 1
)
UPDATE student_paper_marks m SET paper_key = hit.key FROM hit WHERE hit.id = m.id
RETURNING m.student_id, m.semester, m.paper_key, m.theory_obtained, m.internal_obtained;
