-- Every approval code carries the center code its center will get.
--
-- * The code (SIU053, SIU054 …) is set aside the moment the approval code is
--   generated, always the lowest one free.
-- * The center made with that approval code gets it on approval.
-- * Deleting or rejecting an unused approval code frees its center code; the next approval
--   code, or the next center approved without one, takes it.
--
-- Also: the office can make the center for a paid approval code itself
-- (Coupon Management -> Approval Codes -> To Verify -> Create Center).
--
-- Run once in Supabase -> SQL Editor, before the site that uses it. Safe to re-run.

ALTER TABLE coupons ADD COLUMN IF NOT EXISTS reserved_center_code text;

-- The lowest center code neither in use nor set aside. A used approval code
-- holds its center code until its center is approved.
CREATE OR REPLACE FUNCTION _next_center_code(p_prefix text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('center_code'));
  WITH taken AS (
    SELECT center_code AS code FROM centers WHERE center_code IS NOT NULL
    UNION
    SELECT k.reserved_center_code FROM coupons k
     WHERE k.coupon_type = 'approval' AND k.reserved_center_code IS NOT NULL
       AND (NOT COALESCE(k.is_used, false)
            OR EXISTS (SELECT 1 FROM centers z WHERE upper(btrim(z.utr_number)) = upper(k.coupon_code)
                         AND COALESCE(btrim(z.center_code), '') = ''))
  ), nums AS (
    SELECT substring(upper(btrim(code)) FROM '^' || p_prefix || '(\d{1,6})$')::int AS num FROM taken
  )
  SELECT min(g) INTO n FROM generate_series(1, (SELECT count(*)::int + 1 FROM nums WHERE num IS NOT NULL)) g
   WHERE NOT EXISTS (SELECT 1 FROM nums WHERE num = g);
  RETURN p_prefix || lpad(n::text, GREATEST(3, length(n::text)), '0');
END $$;
REVOKE ALL ON FUNCTION _next_center_code(text) FROM PUBLIC, anon, authenticated;

-- 1. An approval code is generated, rejected, or taken back from rejection.
CREATE OR REPLACE FUNCTION reserve_center_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.coupon_type IS DISTINCT FROM 'approval' OR COALESCE(NEW.is_used, false) THEN RETURN NEW; END IF;
  IF COALESCE(NEW.is_rejected, false) THEN
    NEW.reserved_center_code := NULL;          -- a rejected code opens no center
  ELSIF TG_OP = 'INSERT' OR NEW.reserved_center_code IS NULL THEN
    NEW.reserved_center_code := _next_center_code('SIU');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION reserve_center_code() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_reserve_center_code ON coupons;
CREATE TRIGGER trg_reserve_center_code BEFORE INSERT OR UPDATE OF is_rejected, is_used ON coupons
  FOR EACH ROW EXECUTE FUNCTION reserve_center_code();

-- 2. A center is approved.
CREATE OR REPLACE FUNCTION assign_center_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE mine text;
BEGIN
  IF NEW.approval_status IS DISTINCT FROM 'approved' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND COALESCE(btrim(OLD.center_code), '') <> '' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('center_code'));

  IF NEW.center_type = 'super_center' THEN
    IF COALESCE(btrim(NEW.center_code), '') = '' THEN NEW.center_code := _next_center_code('CTR'); END IF;
    RETURN NEW;
  END IF;

  -- The one set aside with the approval code this center was made with.
  SELECT k.reserved_center_code INTO mine FROM coupons k
   WHERE k.coupon_type = 'approval' AND k.reserved_center_code IS NOT NULL
     AND upper(k.coupon_code) = upper(btrim(NEW.utr_number))
     AND k.center_id = NEW.super_center_id
     AND NOT EXISTS (SELECT 1 FROM centers z WHERE z.id <> NEW.id AND z.center_code = k.reserved_center_code);
  IF mine IS NOT NULL THEN
    NEW.center_code := mine;
  ELSIF COALESCE(btrim(NEW.center_code), '') = ''
     OR EXISTS (SELECT 1 FROM centers z WHERE z.id <> NEW.id AND z.center_code = NEW.center_code)
     OR EXISTS (SELECT 1 FROM coupons k WHERE k.coupon_type = 'approval' AND k.reserved_center_code = NEW.center_code
                  AND (NOT COALESCE(k.is_used, false)
                       OR EXISTS (SELECT 1 FROM centers z WHERE z.id <> NEW.id AND upper(btrim(z.utr_number)) = upper(k.coupon_code)
                                    AND COALESCE(btrim(z.center_code), '') = ''))) THEN
    NEW.center_code := _next_center_code('SIU');
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION assign_center_code() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS trg_zz_assign_center_code ON centers;
-- Last of the BEFORE triggers, after the ones that may put the status back.
CREATE TRIGGER trg_zz_assign_center_code BEFORE INSERT OR UPDATE OF approval_status, center_code ON centers
  FOR EACH ROW EXECUTE FUNCTION assign_center_code();

-- 3. The approval codes generated before this file, oldest first.
DO $$
DECLARE k record;
BEGIN
  FOR k IN SELECT id FROM coupons WHERE coupon_type = 'approval' AND NOT COALESCE(is_used, false)
             AND NOT COALESCE(is_rejected, false) AND reserved_center_code IS NULL ORDER BY created_at, id LOOP
    UPDATE coupons SET reserved_center_code = _next_center_code('SIU') WHERE id = k.id;
  END LOOP;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS coupons_reserved_center_code
  ON coupons (reserved_center_code) WHERE coupon_type = 'approval' AND NOT COALESCE(is_used, false);

-- 4. Using an approval code: the super center that owns it, or the office for it.
CREATE OR REPLACE FUNCTION redeem_approval_code(p_coupon uuid, p_center uuid, p_deposit text DEFAULT 'coupon')
RETURNS numeric
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  sc  uuid := my_super_center_id();
  c   coupons%ROWTYPE;
  amt numeric;
  bal numeric;
BEGIN
  IF sc IS NULL AND NOT has_perm('centers.add') THEN
    RAISE EXCEPTION 'Only a super center can use an approval code.';
  END IF;
  IF p_deposit NOT IN ('wallet', 'coupon') THEN RAISE EXCEPTION 'Choose where to deposit the amount.'; END IF;

  SELECT * INTO c FROM coupons WHERE id = p_coupon FOR UPDATE;
  IF sc IS NULL THEN sc := c.center_id; END IF;
  IF c.id IS NULL OR c.coupon_type IS DISTINCT FROM 'approval' OR c.center_id IS DISTINCT FROM sc THEN
    RAISE EXCEPTION 'This approval code does not belong to your super center.';
  END IF;
  IF COALESCE(c.is_used, false) THEN RAISE EXCEPTION 'This approval code has already been used.'; END IF;
  IF COALESCE(c.is_rejected, false) OR COALESCE(c.is_disabled, false) OR COALESCE(c.is_hold, false) THEN
    RAISE EXCEPTION 'This approval code cannot be used. Please contact the office.';
  END IF;
  IF NOT COALESCE(c.is_activated, false) OR NULLIF(btrim(COALESCE(c.payment_txn_id, '')), '') IS NULL THEN
    RAISE EXCEPTION 'The payment of this approval code has not been verified yet.';
  END IF;

  -- The center it is being used for: this super center's own, entered with this code.
  IF NOT EXISTS (SELECT 1 FROM centers z WHERE z.id = p_center AND z.super_center_id = sc
                   AND upper(btrim(COALESCE(z.utr_number, ''))) = upper(c.coupon_code)) THEN
    RAISE EXCEPTION 'The center for this approval code was not found.';
  END IF;
  -- Codes used before add_redeem_approval_code.sql were never marked used.
  IF EXISTS (SELECT 1 FROM centers z WHERE z.id <> p_center
               AND upper(btrim(COALESCE(z.utr_number, ''))) = upper(c.coupon_code)) THEN
    RAISE EXCEPTION 'This approval code has already been used for another center.';
  END IF;

  UPDATE coupons SET is_used = true, used_at = now() WHERE id = c.id;

  amt := round(COALESCE(c.face_value, 0));
  IF p_deposit = 'wallet' THEN
    UPDATE centers SET virtual_balance = COALESCE(virtual_balance, 0) + amt WHERE id = sc RETURNING virtual_balance INTO bal;
  ELSE
    UPDATE centers SET coupon_wallet_balance = COALESCE(coupon_wallet_balance, 0) + amt WHERE id = sc RETURNING coupon_wallet_balance INTO bal;
  END IF;
  RETURN bal;
END $$;
REVOKE ALL ON FUNCTION redeem_approval_code(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION redeem_approval_code(uuid, uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
SELECT coupon_code, reserved_center_code FROM coupons
 WHERE coupon_type = 'approval' AND NOT COALESCE(is_used, false) ORDER BY reserved_center_code;
