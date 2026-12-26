-- Which admission sessions a centre may enter students in.
--
-- centers.adm_sessions holds the sessions the centre is offered in Student
-- Entry. NULL or empty (every existing centre) = all active sessions, the same
-- way centers.entry_types works. Set in Centers -> Action -> Adm Session.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.

ALTER TABLE centers ADD COLUMN IF NOT EXISTS adm_sessions uuid[];

COMMENT ON COLUMN centers.adm_sessions IS
  'academic_sessions.id this centre may admit in. NULL or empty = all of them.';

NOTIFY pgrst, 'reload schema';

SELECT 'centers.adm_sessions ready' AS result;
