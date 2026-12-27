-- The office changes the password of a center's or super center's login.
--
-- The site has only the public key, which can create a login but not change
-- one, so "Edit password" worked once and then never again for that email. It
-- also stored the new password on the center before finding that out, and showed
-- a password that did not work.
--
-- Only the login of a center: never one of the office.
--
-- Run once in Supabase -> SQL Editor, before the site that uses it. Safe to re-run.

CREATE OR REPLACE FUNCTION admin_set_center_password(p_center uuid, p_password text)
RETURNS text   -- 'updated', or 'no_login' when this email has no login yet
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE c centers%ROWTYPE; uid uuid; pw text := btrim(COALESCE(p_password, ''));
BEGIN
  SELECT * INTO c FROM centers WHERE id = p_center;
  IF NOT has_any_perm(ARRAY['account_dept.centers',
       CASE WHEN c.center_type = 'super_center' THEN 'super_centers.edit' ELSE 'centers.edit' END]) THEN
    RAISE EXCEPTION 'You are not allowed to change this password.';
  END IF;
  IF c.id IS NULL THEN RAISE EXCEPTION 'Center not found.'; END IF;
  IF COALESCE(btrim(c.email), '') = '' THEN RAISE EXCEPTION 'This center has no email address.'; END IF;
  IF c.approval_status IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'A login can only be given after the center is approved.';
  END IF;
  IF length(pw) < 6 THEN RAISE EXCEPTION 'The password must be at least 6 characters.'; END IF;
  IF octet_length(pw) > 72 THEN RAISE EXCEPTION 'The password is too long.'; END IF;

  SELECT u.id INTO uid FROM auth.users u
   WHERE lower(u.email) = lower(btrim(c.email)) AND NOT COALESCE(u.is_sso_user, false) LIMIT 1;
  IF uid IS NULL THEN RETURN 'no_login'; END IF;
  IF EXISTS (SELECT 1 FROM profiles p WHERE p.id = uid
               AND (COALESCE(p.role, 'center') NOT IN ('center', 'super_center') OR p.app_role_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'This email is the login of an office user. Change that password in User Management.';
  END IF;

  -- Every open session of this login ends with it (revoke_sessions_on_password_change).
  UPDATE auth.users
     SET encrypted_password = crypt(pw, gen_salt('bf', 10)),
         email_confirmed_at = COALESCE(email_confirmed_at, now()), updated_at = now()
   WHERE id = uid;
  UPDATE centers SET generated_password = pw WHERE id = p_center;
  RETURN 'updated';
END $$;
REVOKE ALL ON FUNCTION admin_set_center_password(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_center_password(uuid, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
SELECT 'center password reset ready' AS result;
