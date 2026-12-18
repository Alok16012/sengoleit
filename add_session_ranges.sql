-- Sessions: two date ranges.
--   start_date / end_date                  = Admission range (centres can enter
--                                             students with an admission date in it)
--   session_start_date / session_end_date  = Session range (when the course runs,
--                                             e.g. July 2026 – June 2027). Semester
--                                             timing counts from its start.
-- Run once in Supabase -> SQL Editor. Safe to re-run.

ALTER TABLE academic_sessions ADD COLUMN IF NOT EXISTS session_start_date date;
ALTER TABLE academic_sessions ADD COLUMN IF NOT EXISTS session_end_date date;

NOTIFY pgrst, 'reload schema';

SELECT 'session ranges ready' AS result;
