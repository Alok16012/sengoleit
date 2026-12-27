-- Approval code -> new center, done by the database instead of the browser.
--
-- The super center's form used to mark the code used and add its amount to the
-- super center's own wallet itself. The first half never worked (a super center
-- cannot update coupons, so the code stayed unused and could be used again) and
-- the second half needed the wallet to be open to its own login. Both now happen
-- here together, once per code.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run. Needs security_hardening
-- (my_super_center_id) and add_approval_code_review.sql.

CREATE OR REPLACE FUNCTION redeem_approval_code(p_coupon uuid, p_center uuid, p_deposit text DEFAULT 'coupon')
RETURNS numeric
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  sc  uuid := my_super_center_id();
  c   coupons%ROWTYPE;
  amt numeric;
  bal numeric;
BEGIN
  IF sc IS NULL THEN RAISE EXCEPTION 'Only a super center can use an approval code.'; END IF;
  IF p_deposit NOT IN ('wallet', 'coupon') THEN RAISE EXCEPTION 'Choose where to deposit the amount.'; END IF;

  SELECT * INTO c FROM coupons WHERE id = p_coupon FOR UPDATE;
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
  -- Codes used before this file were never marked used.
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
SELECT 'approval code redeem ready' AS result;
