-- Coupon Management -> Approval Codes: only for super centers, several at once.
--
-- Run once in Supabase -> SQL Editor, before the site that uses it. Safe to re-run.

CREATE OR REPLACE FUNCTION admin_create_approval_codes(p_center_id uuid, p_face_value numeric, p_quantity int DEFAULT 1)
RETURNS TABLE(id uuid, coupon_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i int;
BEGIN
  IF NOT has_perm('coupons.generate') THEN
    RAISE EXCEPTION 'Only the university admin can create approval codes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM centers c WHERE c.id = p_center_id AND c.center_type = 'super_center') THEN
    RAISE EXCEPTION 'An approval code can only be given to a super center.';
  END IF;
  IF p_face_value IS NULL OR p_face_value < 1 THEN RAISE EXCEPTION 'Amount must be at least ₹1.'; END IF;
  IF p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 100 THEN
    RAISE EXCEPTION 'Enter a quantity from 1 to 100.';
  END IF;

  FOR i IN 1..p_quantity LOOP
    RETURN QUERY
      INSERT INTO coupons AS k (center_id, face_value, coupon_type, coupon_code)
      VALUES (p_center_id, round(p_face_value), 'approval', upper(left(replace(gen_random_uuid()::text, '-', ''), 8)))
      RETURNING k.id, k.coupon_code;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION admin_create_approval_codes(uuid, numeric, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_create_approval_codes(uuid, numeric, int) TO authenticated;

-- The one-at-a-time function still makes admission coupons; an approval code for
-- an ordinary center is refused there too.
CREATE OR REPLACE FUNCTION admin_create_single_coupon(p_center_id uuid, p_face_value numeric, p_coupon_type text DEFAULT 'discount')
RETURNS TABLE(id uuid, coupon_code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text;
BEGIN
  IF NOT has_perm('coupons.generate') THEN
    RAISE EXCEPTION 'Only the university admin can create coupons.';
  END IF;
  IF p_center_id IS NULL THEN RAISE EXCEPTION 'Center is required.'; END IF;
  IF p_face_value IS NULL OR p_face_value < 1 THEN RAISE EXCEPTION 'Face value must be at least ₹1.'; END IF;
  IF p_coupon_type NOT IN ('discount', 'approval', 'course') THEN
    RAISE EXCEPTION 'Unknown coupon type %.', p_coupon_type;
  END IF;
  IF p_coupon_type = 'approval'
     AND NOT EXISTS (SELECT 1 FROM centers c WHERE c.id = p_center_id AND c.center_type = 'super_center') THEN
    RAISE EXCEPTION 'An approval code can only be given to a super center.';
  END IF;

  v_code := substr(upper(md5(random()::text || clock_timestamp()::text)), 1, 8);
  INSERT INTO coupons (center_id, face_value, coupon_type, coupon_code)
  VALUES (p_center_id, p_face_value, p_coupon_type, v_code)
  RETURNING coupons.id, coupons.coupon_code INTO id, coupon_code;
  RETURN NEXT;
END $$;

NOTIFY pgrst, 'reload schema';
SELECT 'approval code batch ready' AS result;
