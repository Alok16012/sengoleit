-- ============================================================
-- ACCOUNT DEPT — who verified a recharge, who decided a re-registration or
-- an approval code.
--
--   recharge_requests.verified_by   name of the login that verified it
--                                   (the date is the existing verified_at)
--   re_registrations.decided_by     name of the login that approved or
--                                   rejected it (date: decided_at)
--   coupons.decided_by              the same for an approval code
--                                   (date: activated_at / rejected_at)
--
-- The database fills these in from the login itself (current_login_name(),
-- from add_doc_verified_by.sql), so a screen cannot send another person's
-- name. For recharges that covers the Review button, Add Recharge, and the
-- deposit recorded when a center is approved.
-- Earlier decisions stay without a name — it was never recorded; the screen
-- shows those as Admin.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
ALTER TABLE recharge_requests ADD COLUMN IF NOT EXISTS verified_by text;
ALTER TABLE re_registrations  ADD COLUMN IF NOT EXISTS decided_by  text;
ALTER TABLE coupons           ADD COLUMN IF NOT EXISTS decided_by  text;

CREATE OR REPLACE FUNCTION stamp_recharge_verified() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;      -- SQL Editor
  IF COALESCE(NEW.status, '') <> 'verified' THEN
    NEW.verified_by := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'verified' THEN
    NEW.verified_by := current_login_name();
  ELSE
    NEW.verified_by := OLD.verified_by;               -- any other edit
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION stamp_re_registration_decided() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF COALESCE(NEW.status, '') NOT IN ('Approved', 'Rejected') THEN
    NEW.decided_by := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM NEW.status THEN
    NEW.decided_by := current_login_name();
  ELSE
    NEW.decided_by := OLD.decided_by;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION stamp_approval_code_decided() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE was_active boolean := false; was_rejected boolean := false; was_by text;
BEGIN
  IF auth.uid() IS NULL OR lower(COALESCE(NEW.coupon_type, '')) <> 'approval' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' THEN
    was_active := COALESCE(OLD.is_activated, false);
    was_rejected := COALESCE(OLD.is_rejected, false);
    was_by := OLD.decided_by;
  END IF;
  IF (COALESCE(NEW.is_activated, false) AND NOT was_active)
     OR (COALESCE(NEW.is_rejected, false) AND NOT was_rejected) THEN
    NEW.decided_by := current_login_name();
  ELSE
    NEW.decided_by := was_by;                         -- any other edit
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_stamp_approval_code_decided ON coupons;
CREATE TRIGGER trg_stamp_approval_code_decided BEFORE INSERT OR UPDATE ON coupons
  FOR EACH ROW EXECUTE FUNCTION stamp_approval_code_decided();
DROP TRIGGER IF EXISTS trg_stamp_recharge_verified ON recharge_requests;
CREATE TRIGGER trg_stamp_recharge_verified BEFORE INSERT OR UPDATE ON recharge_requests
  FOR EACH ROW EXECUTE FUNCTION stamp_recharge_verified();
DROP TRIGGER IF EXISTS trg_stamp_re_registration_decided ON re_registrations;
CREATE TRIGGER trg_stamp_re_registration_decided BEFORE INSERT OR UPDATE ON re_registrations
  FOR EACH ROW EXECUTE FUNCTION stamp_re_registration_decided();

NOTIFY pgrst, 'reload schema';
