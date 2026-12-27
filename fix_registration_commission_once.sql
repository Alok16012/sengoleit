-- A center's registration fee earns its commission once.
--
-- Approving a center into its Wallet records the registration fee as a recharge
-- too ("Center registration deposit"). The Commission Wallet then listed the
-- same money twice, as the Registration row and as a recharge, and commission
-- could be generated and paid on both.
--
-- Nothing already generated or paid is changed here.
--
-- Run once in Supabase -> SQL Editor. Safe to re-run. Needs
-- add_commission_payout.sql and add_registration_commission.sql.

-- Is this recharge the center's registration fee? By the note the approval
-- writes, or by carrying the fee's own UTR and amount.
-- CommissionWallet.jsx (isRegistrationDeposit) decides it the same way.
CREATE OR REPLACE FUNCTION is_registration_deposit(p_recharge uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE((
    SELECT COALESCE(c.amount_paid, 0) > 0
       AND (lower(btrim(COALESCE(r.notes, ''))) = 'center registration deposit'
            OR (r.amount = c.amount_paid AND length(btrim(COALESCE(r.utr_number, ''))) >= 6
                AND upper(btrim(r.utr_number)) <> 'NOT FOUND'
                AND upper(btrim(r.utr_number)) = upper(btrim(c.utr_number))))
      FROM recharge_requests r JOIN centers c ON c.id = r.center_id WHERE r.id = p_recharge), false)
$$;
REVOKE ALL ON FUNCTION is_registration_deposit(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION generate_commission_payables(p_recharge uuid)
 RETURNS TABLE(super_center_id uuid, super_center_name text, amount numeric, percent numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r      record;
  rec    record;
  v_amt  numeric;
  v_made int := 0;
BEGIN
  IF NOT has_perm('coupons.commission') THEN
    RAISE EXCEPTION 'Only the university admin can generate commission.';
  END IF;

  -- Qualified on purpose: `amount` and `percent` are OUT parameters as well as
  -- columns here, and unqualified they would match both.
  SELECT rr.id, rr.center_id, rr.amount, rr.status INTO r
    FROM recharge_requests rr WHERE rr.id = p_recharge FOR UPDATE;

  IF r.id IS NULL THEN RAISE EXCEPTION 'Recharge not found.'; END IF;
  IF COALESCE(r.status, '') <> 'verified' THEN
    RAISE EXCEPTION 'Commission can only be generated on a verified recharge (this one is %).',
      COALESCE(NULLIF(r.status, ''), 'pending');
  END IF;

  -- The registration fee itself: its commission is on the Registration row.
  PERFORM 1 FROM centers ctr WHERE ctr.id = r.center_id FOR UPDATE;
  IF is_registration_deposit(r.id) THEN
    RAISE EXCEPTION 'This recharge is the center''s registration fee. Its commission is generated once, on the Registration row.';
  END IF;

  FOR rec IN
    SELECT cc.super_center_id AS sc_id, cc.percent AS pct, s.center_name AS sc_name
      FROM center_commissions cc
      JOIN centers s ON s.id = cc.super_center_id
     WHERE cc.center_id = r.center_id
       AND NOT EXISTS (SELECT 1 FROM recharge_commissions rc
                        WHERE rc.recharge_id = r.id AND rc.super_center_id = cc.super_center_id)
     ORDER BY s.center_name
  LOOP
    v_amt := round(COALESCE(r.amount, 0) * rec.pct / 100.0);
    CONTINUE WHEN v_amt < 1;

    INSERT INTO recharge_commissions (recharge_id, super_center_id, percent, amount)
    VALUES (r.id, rec.sc_id, rec.pct, v_amt);

    INSERT INTO commission_ledger (super_center_id, center_id, amount, base_fee, charged_amount, kind, note)
    VALUES (rec.sc_id, r.center_id, v_amt, 0, COALESCE(r.amount, 0), 'recharge',
            format('%s%% commission on recharge', rec.pct));

    v_made := v_made + 1;

    super_center_id   := rec.sc_id;
    super_center_name := rec.sc_name;
    amount            := v_amt;
    percent           := rec.pct;
    RETURN NEXT;
  END LOOP;

  IF v_made = 0 THEN
    RAISE EXCEPTION 'Nothing to generate: this centre has no commission recipients left to pay for this recharge.';
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION generate_registration_commission(p_center uuid)
 RETURNS TABLE(super_center_id uuid, super_center_name text, amount numeric, percent numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c      record;
  rec    record;
  v_amt  numeric;
  v_made int := 0;
BEGIN
  IF NOT has_perm('coupons.commission') THEN
    RAISE EXCEPTION 'Only the university admin can generate commission.';
  END IF;

  -- Locked before reading, so two clicks cannot both get past the "already
  -- paid?" test below.
  SELECT ctr.id, ctr.center_name, ctr.amount_paid INTO c
    FROM centers ctr WHERE ctr.id = p_center FOR UPDATE;

  IF c.id IS NULL THEN
    RAISE EXCEPTION 'Centre not found.';
  END IF;
  IF COALESCE(c.amount_paid, 0) <= 0 THEN
    RAISE EXCEPTION 'No registration fee is recorded for this centre.';
  END IF;

  FOR rec IN
    SELECT cc.super_center_id AS sc_id, cc.percent AS pct, s.center_name AS sc_name
      FROM center_commissions cc
      JOIN centers s ON s.id = cc.super_center_id
     WHERE cc.center_id = c.id
       AND NOT EXISTS (
         SELECT 1 FROM recharge_commissions rc
          WHERE rc.source = 'registration'
            AND rc.center_id = c.id
            AND rc.super_center_id = cc.super_center_id
       )
       -- or already made on the recharge that put the same fee in the wallet
       AND NOT EXISTS (
         SELECT 1 FROM recharge_commissions rc JOIN recharge_requests rr ON rr.id = rc.recharge_id
          WHERE rr.center_id = c.id
            AND rc.super_center_id = cc.super_center_id
            AND is_registration_deposit(rr.id)
       )
     ORDER BY s.center_name
  LOOP
    v_amt := round(c.amount_paid * rec.pct / 100.0);
    -- A rate so small it rounds to nothing is skipped rather than failing the
    -- whole run; the other recipients still get paid.
    CONTINUE WHEN v_amt < 1;

    INSERT INTO recharge_commissions (recharge_id, center_id, source, super_center_id, percent, amount)
    VALUES (NULL, c.id, 'registration', rec.sc_id, rec.pct, v_amt);

    -- base_fee is NOT NULL and has no meaning here, so it records 0;
    -- charged_amount carries the registration fee it was worked out on.
    INSERT INTO commission_ledger (super_center_id, center_id, amount, base_fee, charged_amount, kind, note)
    VALUES (rec.sc_id, c.id, v_amt, 0, c.amount_paid, 'registration',
            format('%s%% commission on centre registration fee', rec.pct));

    v_made := v_made + 1;

    super_center_id   := rec.sc_id;
    super_center_name := rec.sc_name;
    amount            := v_amt;
    percent           := rec.pct;
    RETURN NEXT;
  END LOOP;

  IF v_made = 0 THEN
    RAISE EXCEPTION 'Nothing to generate: this centre has no commission recipients left to pay for its registration.';
  END IF;
END $function$;

CREATE OR REPLACE FUNCTION commission_set_sent(p_id uuid, p_sent boolean)
 RETURNS TABLE(amount numeric, wallet_before numeric, wallet_after numeric, sent boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  rc    record;
  v_bal numeric;
  v_new numeric;
BEGIN
  IF NOT has_perm('coupons.commission') THEN
    RAISE EXCEPTION 'Only the university admin can pay commission.';
  END IF;

  SELECT r.id, r.super_center_id, r.amount, r.sent_at INTO rc
    FROM recharge_commissions r WHERE r.id = p_id FOR UPDATE;
  IF rc.id IS NULL THEN RAISE EXCEPTION 'Commission entry not found.'; END IF;

  IF p_sent AND rc.sent_at IS NOT NULL THEN
    RAISE EXCEPTION 'This commission has already been paid.';
  END IF;
  IF NOT p_sent AND rc.sent_at IS NULL THEN
    RAISE EXCEPTION 'This commission has not been paid yet.';
  END IF;

  SELECT c.virtual_balance INTO v_bal FROM centers c WHERE c.id = rc.super_center_id FOR UPDATE;
  IF v_bal IS NULL THEN RAISE EXCEPTION 'Super centre not found.'; END IF;

  -- The same registration fee, commissioned twice before this was stopped: only
  -- one of the two is paid.
  IF p_sent AND EXISTS (
    SELECT 1
      FROM recharge_commissions me LEFT JOIN recharge_requests mr ON mr.id = me.recharge_id,
           recharge_commissions tw LEFT JOIN recharge_requests tr ON tr.id = tw.recharge_id
     WHERE me.id = p_id AND tw.id <> me.id AND tw.sent_at IS NOT NULL
       AND tw.super_center_id = me.super_center_id
       AND COALESCE(tw.center_id, tr.center_id) = COALESCE(me.center_id, mr.center_id)
       AND (me.source = 'registration' OR is_registration_deposit(me.recharge_id))
       AND (tw.source = 'registration' OR is_registration_deposit(tw.recharge_id))
  ) THEN
    RAISE EXCEPTION 'The commission on this registration fee has already been paid.';
  END IF;

  v_new := v_bal + (CASE WHEN p_sent THEN COALESCE(rc.amount, 0) ELSE -COALESCE(rc.amount, 0) END);
  IF v_new < 0 THEN
    RAISE EXCEPTION 'Taking this commission back would leave the wallet at %, below zero. It holds % and the payment was %.',
      v_new, v_bal, COALESCE(rc.amount, 0);
  END IF;

  PERFORM set_config('app.wallet_write', 'on', true);
  UPDATE centers SET virtual_balance = v_new WHERE id = rc.super_center_id;
  UPDATE recharge_commissions SET sent_at = CASE WHEN p_sent THEN now() ELSE NULL END WHERE id = rc.id;

  RETURN QUERY SELECT COALESCE(rc.amount, 0), v_bal, v_new, p_sent;
END $function$;

NOTIFY pgrst, 'reload schema';
SELECT 'registration commission is made once' AS result;
