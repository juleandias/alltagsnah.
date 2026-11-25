/*
# Refine reused-code detection to compare sign-in sessions

## Background
The sign-in service does not keep the code itself, only when each session
passed the second factor (`auth.mfa_amr_claims`, method `totp`). A replayed
code produces a second session that passes the second factor within the same
30-second code period as the first.

## Changes
1. `public.mfa_session_block_reason()`:
   - `reused_code` now means: ANOTHER session of the same user passed the
     authenticator check within 30 seconds of this session. Both sessions are
     refused. Re-checks inside one session (e.g. confirming identity before
     turning off two-step sign-in) no longer count.
   - `too_many_attempts` unchanged: 5+ wrong codes in the 15 minutes before
     this session's verification, or 20+ in the 24 hours before it.

## Notes
1. Rare side effect: signing in on two devices within the same 30 seconds
   blocks both; signing in again shortly afterwards works.
2. A lockout can be triggered by someone who knows the password and types
   wrong codes; the waiting time limits this to 15 minutes (24 hours after
   20 failures). This is the standard trade-off of lockouts.
3. No policy is loosened; signature and grants are unchanged.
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
  IF v_sid IS NULL THEN RETURN 'reused_code'; END IF;

  SELECT min(m.created_at) INTO v_t
  FROM auth.mfa_amr_claims m
  WHERE m.session_id = v_sid AND m.authentication_method = 'totp';
  IF v_t IS NULL THEN RETURN NULL; END IF;

  IF EXISTS (
    SELECT 1 FROM auth.mfa_amr_claims m
    JOIN auth.sessions s ON s.id = m.session_id
    WHERE s.user_id = v_uid
      AND m.session_id <> v_sid
      AND m.authentication_method = 'totp'
      AND m.created_at BETWEEN v_t - interval '30 seconds' AND v_t + interval '30 seconds'
  ) THEN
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
