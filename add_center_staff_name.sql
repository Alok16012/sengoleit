-- The university's counsellor / staff member who handles a centre, typed in
-- the Add / Edit Center form and shown in the Centers and Super Centers lists.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.

ALTER TABLE centers ADD COLUMN IF NOT EXISTS staff_name text;

COMMENT ON COLUMN centers.staff_name IS 'Counsellor / staff member of the university who handles this centre.';

NOTIFY pgrst, 'reload schema';

SELECT 'centers.staff_name ready' AS result;
