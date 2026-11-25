/*
# Server-side protection against reused and guessed authenticator codes

## Background
Testing showed two weaknesses in the hosted sign-in service:
1. A 6-digit code that was just accepted could be used again in a second
   session (same 30-second window).
2. Wrong codes could be tried repeatedly without the sign-in service blocking.
The sign-in service records every code check (`auth.mfa_challenges`: created,
verified or not) and when each session passed the second factor
(`auth.mfa_amr_claims`). This migration uses that evidence so the database
refuses such sessions, even though the sign-in service marked them as aal2.

## Changes
1. New function `public.mfa_session_block_reason()` (internal):
   - `reused_code`: more than one successful code check for the user within
     90 seconds of this session's verification (a code is valid for at most
     about 90 seconds including clock skew). BOTH sessions are refused, so an
     attacker who replays a code gains nothing; the real user simply signs in
     again with a new code.
   - `too_many_attempts`: 5 or more wrong codes in the 15 minutes before this
     session's verification, or 20 or more in the preceding 24 hours
     (progressive lockout). A lucky guess after many wrong attempts is useless.
   - NULL: no problem.
   The decision is based on immutable timestamps, so a blocked session stays
   blocked; signing out and in again after the waiting time creates a new,
   clean session.
2. `public.mfa_satisfied()` now also requires `mfa_session_block_reason()` to
   be NULL for aal2 sessions. Because every restrictive policy, storage policy,
   the per-request gate and the admin check use `mfa_satisfied()`, the
   protection applies everywhere at once.
3. New RPC `public.my_mfa_session_status()` returns only the caller's own
   status ('none', 'pending', 'ok', 'reused_code', 'too_many_attempts') so the
   app can explain a lock instead of showing empty pages. The per-request gate
   lets exactly this one call through.

## Security
1. No policy is loosened. Only additional refusals are introduced.
2. Internal function is not executable by anon/authenticated; the status RPC
   is executable by authenticated only.
3. Users without an authenticator are unaffected.
*/

CREATE OR REPLACE FUNCTION public.mfa_session_block_reason()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sid uuid;
  v_t timestamptz;
BEGIN
  IF v_uid IS NULL THEN RETURN NULL; END IF;
  BEGIN
    v_sid := nullif(auth.jwt()->>'session_id', '')::uuid;
  EXCEPTION WHEN others THEN
    RETURN 'reused_code';
  END;
  SELECT min(m.created_at) INTO v_t
  FROM auth.mfa_amr_claims m
  WHERE m.session_id = v_sid AND m.authentication_method = 'totp';
  IF v_t IS NULL THEN RETURN NULL; END IF;

  IF (SELECT count(*) FROM auth.mfa_challenges c
      JOIN auth.mfa_factors f ON f.id = c.factor_id
      WHERE f.user_id = v_uid
        AND c.verified_at BETWEEN v_t - interval '90 seconds' AND v_t + interval '90 seconds') > 1 THEN
    RETURN 'reused_code';
  END IF;

  IF (SELECT count(*) FROM auth.mfa_challenges c
      JOIN auth.mfa_factors f ON f.id = c.factor_id
      WHERE f.user_id = v_uid AND c.verified_at IS NULL
        AND c.created_at BETWEEN v_t - interval '15 minutes' AND v_t) >= 5
  OR (SELECT count(*) FROM auth.mfa_challenges c
      JOIN auth.mfa_factors f ON f.id = c.factor_id
      WHERE f.user_id = v_uid AND c.verified_at IS NULL
        AND c.created_at BETWEEN v_t - interval '24 hours' AND v_t) >= 20 THEN
    RETURN 'too_many_attempts';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mfa_session_block_reason() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.mfa_satisfied()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified') THEN
    RETURN true;
  END IF;
  IF coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' THEN
    RETURN false;
  END IF;
  RETURN public.mfa_session_block_reason() IS NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.my_mfa_session_status()
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified') THEN
    RETURN 'none';
  END IF;
  IF coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' THEN
    RETURN 'pending';
  END IF;
  RETURN coalesce(public.mfa_session_block_reason(), 'ok');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.my_mfa_session_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_mfa_session_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.enforce_mfa_on_request()
RETURNS void
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR coalesce(auth.role(), '') <> 'authenticated' THEN
    RETURN;
  END IF;
  IF current_setting('request.path', true) = '/rpc/my_mfa_session_status' THEN
    RETURN;
  END IF;
  IF NOT public.mfa_satisfied() THEN
    RAISE EXCEPTION 'MFA required' USING ERRCODE = '42501';
  END IF;
END;
$$;
