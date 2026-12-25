-- ============================================================
-- SECURITY — a public sign-up must not choose its own role.
--
-- handle_new_user() gave every new login the role named in the sign-up
-- request itself. Sign-up is open and the site's key is public, so anybody
-- could have asked for 'admin' and been given it.
--
-- Now only 'center' and 'student' are taken from the request. Staff and
-- Master Center logins are unaffected: the admin-users edge function writes
-- their role with the service key after creating them.
-- Run once in Supabase -> SQL Editor. Safe to re-run.
-- ============================================================
CREATE OR REPLACE FUNCTION public.handle_new_user() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role text := COALESCE(NEW.raw_user_meta_data->>'role', 'center');
BEGIN
  -- Any other value (a super center's included, as before) gets no profile.
  IF v_role IN ('center', 'student') THEN
    INSERT INTO public.profiles (id, role) VALUES (NEW.id, v_role) ON CONFLICT (id) DO NOTHING;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END $$;
