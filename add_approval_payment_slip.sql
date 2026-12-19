-- ============================================================
-- Approval codes paid by UPI QR on the website: the payment slip
-- ------------------------------------------------------------
-- A partner paying the Admission Partner Fee by the university's UPI QR sends
-- the UTR, their name, mobile and the payment date. The Account Department
-- then had only the UTR to check against the bank statement — the partner had
-- no way to send the screenshot of the payment.
--
-- The website now takes the payment slip (image or PDF) with those details:
--   • it is stored in the `documents` bucket under approval-slips/ — the one
--     folder the website's public key may write to, and only image / PDF
--     files;
--   • its address is kept on the approval code (coupons.payment_slip_url) by
--     approval_code_attach_slip(), which accepts only an address inside that
--     folder, only for the payment it was sent with (the same code and
--     transaction text), and only once.
-- The Account Department opens it from Approval Code Requests, beside the
-- Transaction ID.
--
-- Depends on: website_public_api.sql
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================

ALTER TABLE coupons ADD COLUMN IF NOT EXISTS payment_slip_url text;

COMMENT ON COLUMN coupons.payment_slip_url IS
  'Payment slip a partner uploaded on the website when paying an approval code by UPI QR. Set only by approval_code_attach_slip().';

-- ── 1. The website may upload slips, and nothing else ───────
-- Uploads to `documents` are otherwise for signed-in users only. This opens
-- one folder to the website's public key, for image and PDF files.
DROP POLICY IF EXISTS "Website uploads approval payment slips" ON storage.objects;
CREATE POLICY "Website uploads approval payment slips" ON storage.objects
  FOR INSERT TO anon
  WITH CHECK (
    bucket_id = 'documents'
    AND (storage.foldername(name))[1] = 'approval-slips'
    AND lower(storage.extension(name)) IN ('jpg', 'jpeg', 'png', 'webp', 'pdf')
  );

-- ── 2. Keep the slip's address on the approval code ─────────
CREATE OR REPLACE FUNCTION approval_code_attach_slip(p_code text, p_txn text, p_slip text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE n int;
BEGIN
  IF btrim(COALESCE(p_code, '')) = '' OR btrim(COALESCE(p_txn, '')) = '' THEN
    RETURN false;
  END IF;
  -- Only a file in the slips folder of the documents bucket.
  IF COALESCE(p_slip, '') !~ '^https://[A-Za-z0-9.-]+/storage/v1/object/public/documents/approval-slips/[A-Za-z0-9_/-]+\.(jpg|jpeg|png|webp|pdf)$' THEN
    RETURN false;
  END IF;
  UPDATE coupons SET payment_slip_url = p_slip
  WHERE coupon_type = 'approval'
    AND payment_txn_id = p_txn
    AND payment_slip_url IS NULL
    AND (upper(COALESCE(coupon_code, '')) = upper(btrim(p_code))
         OR left(id::text, 8) = lower(btrim(p_code)));
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n > 0;
END $$;

REVOKE ALL ON FUNCTION approval_code_attach_slip(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION approval_code_attach_slip(text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';

SELECT 'approval payment slip ready' AS result;
