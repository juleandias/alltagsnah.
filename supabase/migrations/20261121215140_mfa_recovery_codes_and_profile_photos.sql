/*
# MFA recovery codes and private profile photos

## What this adds
1. New table `mfa_recovery_codes`
   - `id` uuid, `user_id` (owner, deleted with the account), `code_hash` (bcrypt hash; plaintext is
     never stored), `used_at` (set once when a code is redeemed), `created_at`.
2. New table `mfa_recovery_attempts`
   - `id`, `user_id`, `success`, `created_at`. Used to rate-limit recovery attempts (5 failures per
     15 minutes per account).
3. New column `profiles.avatar_path` (text, nullable): storage path of the optional profile photo.
4. New private storage bucket `avatars` (2 MB, JPEG/PNG/WebP only).
5. Functions
   - `generate_mfa_recovery_codes()`: requires a completed second factor; replaces the caller's codes
     with 10 new single-use codes and returns them once.
   - `mfa_recovery_codes_remaining()`: number of unused codes for the caller.
   - `clear_mfa_recovery_codes()`: removes the caller's codes once no authenticator is active.
   - `consume_mfa_recovery_code(user, code)`: service role only (called by the recovery edge
     function after it validated the caller). Atomically marks one matching code as used.
   - `avatar_owner(path)`: extracts the owner id from an avatar path.
   - `set_my_avatar(path)`: sets or clears the caller's photo; only paths in the caller's own folder
     that actually exist are accepted. Returns the previous path so the app can delete it.

## Security
1. RLS enabled on both new tables with NO policies and no grants for anon/authenticated: they are
   reachable only through the functions above.
2. Storage: users may upload/delete only inside their own `avatars/<user id>/` folder; photos are
   readable only by people who may already see that profile. No update policy (files are replaced
   by uploading a new file).
3. All functions are SECURITY DEFINER with a fixed search_path; EXECUTE revoked from PUBLIC/anon.
*/

CREATE TABLE IF NOT EXISTS public.mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_recovery_codes_user_idx ON public.mfa_recovery_codes (user_id);
ALTER TABLE public.mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mfa_recovery_codes FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.mfa_recovery_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  success boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_recovery_attempts_user_idx ON public.mfa_recovery_attempts (user_id, created_at);
ALTER TABLE public.mfa_recovery_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mfa_recovery_attempts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.generate_mfa_recovery_codes()
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_uid uuid := auth.uid();
v_codes text[] := '{}';
v_raw text;
BEGIN
IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(auth.jwt()->>'aal', '') <> 'aal2' THEN RAISE EXCEPTION 'Second factor required'; END IF;
IF NOT EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = v_uid AND status = 'verified') THEN
RAISE EXCEPTION 'No authenticator';
END IF;
DELETE FROM mfa_recovery_codes WHERE user_id = v_uid;
FOR i IN 1..10 LOOP
v_raw := upper(encode(extensions.gen_random_bytes(6), 'hex'));
INSERT INTO mfa_recovery_codes (user_id, code_hash)
VALUES (v_uid, extensions.crypt(v_raw, extensions.gen_salt('bf', 8)));
v_codes := v_codes || (substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4) || '-' || substr(v_raw, 9, 4));
END LOOP;
PERFORM log_audit('mfa_recovery_codes_generated', 'profile', v_uid, NULL, '{}'::jsonb);
RETURN v_codes;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.generate_mfa_recovery_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_mfa_recovery_codes() TO authenticated;

CREATE OR REPLACE FUNCTION public.mfa_recovery_codes_remaining()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT count(*)::int FROM mfa_recovery_codes WHERE user_id = auth.uid() AND used_at IS NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.mfa_recovery_codes_remaining() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mfa_recovery_codes_remaining() TO authenticated;

CREATE OR REPLACE FUNCTION public.clear_mfa_recovery_codes()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = auth.uid() AND status = 'verified') THEN
RAISE EXCEPTION 'Authenticator still active';
END IF;
DELETE FROM mfa_recovery_codes WHERE user_id = auth.uid();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.clear_mfa_recovery_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_mfa_recovery_codes() TO authenticated;

CREATE OR REPLACE FUNCTION public.consume_mfa_recovery_code(p_user uuid, p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
v_id uuid;
BEGIN
IF p_user IS NULL THEN RAISE EXCEPTION 'Invalid user'; END IF;
IF (SELECT count(*) FROM mfa_recovery_attempts
    WHERE user_id = p_user AND NOT success AND created_at > now() - interval '15 minutes') >= 5 THEN
RAISE EXCEPTION 'Too many attempts';
END IF;
IF length(v_norm) = 12 THEN
UPDATE mfa_recovery_codes SET used_at = now()
WHERE id = (SELECT c.id FROM mfa_recovery_codes c
            WHERE c.user_id = p_user AND c.used_at IS NULL AND c.code_hash = extensions.crypt(v_norm, c.code_hash)
            LIMIT 1)
AND used_at IS NULL
RETURNING id INTO v_id;
END IF;
INSERT INTO mfa_recovery_attempts (user_id, success) VALUES (p_user, v_id IS NOT NULL);
IF v_id IS NULL THEN RETURN false; END IF;
DELETE FROM mfa_recovery_codes WHERE user_id = p_user;
INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
VALUES (p_user, 'mfa_recovery_code_used', 'profile', p_user, jsonb_build_object('actor_ref', p_user));
RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.consume_mfa_recovery_code(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_mfa_recovery_code(uuid, text) TO service_role;

DO $$
BEGIN
IF NOT EXISTS (SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'avatar_path') THEN
ALTER TABLE public.profiles ADD COLUMN avatar_path text;
END IF;
END $$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', false, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2097152,
allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

CREATE OR REPLACE FUNCTION public.avatar_owner(p_name text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE v_folder text := split_part(coalesce(p_name, ''), '/', 1);
BEGIN
IF v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
RETURN v_folder::uuid;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.avatar_owner(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avatar_owner(text) TO authenticated;

DROP POLICY IF EXISTS avatars_upload_own_folder ON storage.objects;
CREATE POLICY avatars_upload_own_folder ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'avatars'
  AND public.avatar_owner(name) = auth.uid()
  AND name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
);

DROP POLICY IF EXISTS avatars_read_visible_profiles ON storage.objects;
CREATE POLICY avatars_read_visible_profiles ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'avatars' AND public.can_view_profile(public.avatar_owner(name)));

DROP POLICY IF EXISTS avatars_delete_own ON storage.objects;
CREATE POLICY avatars_delete_own ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'avatars' AND public.avatar_owner(name) = auth.uid());

CREATE OR REPLACE FUNCTION public.set_my_avatar(p_path text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old text;
BEGIN
IF auth.uid() IS NULL OR NOT mfa_satisfied() THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF p_path IS NOT NULL THEN
IF public.avatar_owner(p_path) IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Invalid path'; END IF;
IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'avatars' AND name = p_path) THEN
RAISE EXCEPTION 'File missing';
END IF;
END IF;
SELECT avatar_path INTO v_old FROM profiles WHERE id = auth.uid();
UPDATE profiles SET avatar_path = p_path WHERE id = auth.uid();
RETURN v_old;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_my_avatar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_avatar(text) TO authenticated;
