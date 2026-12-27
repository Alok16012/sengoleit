-- One email, one center. The email is a center's login: with two centers on the
-- same one the portal cannot tell which to open, and shows neither.
--
-- Checked only when an email is set or changed, so rows that already share one
-- can still be edited until they are put right.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run.

CREATE OR REPLACE FUNCTION check_center_email_unique() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE e text := lower(btrim(COALESCE(NEW.email, '')));
BEGIN
  IF e = '' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND e = lower(btrim(COALESCE(OLD.email, ''))) THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('center_email:' || e));
  IF EXISTS (SELECT 1 FROM centers c WHERE lower(btrim(c.email)) = e AND c.id <> NEW.id) THEN
    RAISE EXCEPTION 'This email is already registered for another center. Please use a different email.';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION check_center_email_unique() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_unique_center_email ON centers;
CREATE TRIGGER trg_unique_center_email BEFORE INSERT OR UPDATE OF email ON centers
  FOR EACH ROW EXECUTE FUNCTION check_center_email_unique();

SELECT 'one center per email' AS result;
