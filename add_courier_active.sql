-- Courier Details: Activate / Deactivate.
--
-- An active courier is seen by the centre and super centre it was sent to; a
-- deactivated one only by the university. Every existing and new courier is
-- active, as before. The centres' read policy checks it, so a deactivated
-- courier never reaches their login at all.
--
-- Run once in Supabase -> SQL Editor, after add_courier_center_read.sql.
-- Safe to re-run.

ALTER TABLE courier_details ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

DROP POLICY IF EXISTS courier_details_center_read ON courier_details;
CREATE POLICY courier_details_center_read ON courier_details
  FOR SELECT TO authenticated
  USING (
    is_active AND (
      center_id IN (SELECT * FROM my_courier_center_ids())
      OR super_center_id IN (SELECT * FROM my_courier_center_ids())
    )
  );

NOTIFY pgrst, 'reload schema';

SELECT 'couriers can be activated and deactivated' AS result;
