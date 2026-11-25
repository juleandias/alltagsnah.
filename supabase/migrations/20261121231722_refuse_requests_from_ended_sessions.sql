/*
# Refuse requests from ended sign-in sessions

## Background
Testing showed that an access token (short-lived JWT, valid for up to one
hour) kept working for database AND file access after:
- logging out,
- "sign out all other devices",
- a password change followed by signing out other devices.
The sign-in service deletes the session when it is ended, but a JWT is
self-contained, so the database accepted it until it expired.

## Changes
1. New function `public.session_is_active()`:
   true only when the token's `session_id` still exists in `auth.sessions`
   and that session has not reached its `not_after` time limit.
2. `public.mfa_satisfied()` now first requires `session_is_active()`.
   `mfa_satisfied()` is already used by:
   - the restrictive `mfa_required_*` policies on every public table,
   - the restrictive policies on `storage.objects` (photos, documents),
   - the per-request gate `enforce_mfa_on_request` (covers every RPC),
   - `export_my_data` / `delete_my_account`.
   So an ended session now loses database, RPC and file access immediately.

## Security
1. Only additional refusals; no policy is loosened.
2. Function is SECURITY DEFINER with fixed search_path; EXECUTE revoked from
   PUBLIC and anon, granted to authenticated (policies run as that role).
3. Visitors without sign-in (anon) are unaffected; their access is governed
   by the existing public-read policies.
*/

CREATE OR REPLACE FUNCTION public.session_is_active()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sid uuid;
BEGIN
  BEGIN
    v_sid := nullif(auth.jwt()->>'session_id', '')::uuid;
  EXCEPTION WHEN others THEN
    RETURN false;
  END;
  IF v_sid IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM auth.sessions s
    WHERE s.id = v_sid
      AND s.user_id = auth.uid()
      AND (s.not_after IS NULL OR s.not_after > now())
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.session_is_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.session_is_active() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mfa_satisfied()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.session_is_active() THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified') THEN
    RETURN true;
  END IF;
  IF coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' THEN
    RETURN false;
  END IF;
  RETURN public.mfa_session_block_reason() IS NULL;
END;
$$;
