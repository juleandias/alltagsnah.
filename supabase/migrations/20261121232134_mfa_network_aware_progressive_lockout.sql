/*
# Network-aware, progressive two-step lockout and security notice

## Background
The previous lockout counted wrong codes for the whole account: anyone who
knew the password could lock the real owner out for 15 minutes from anywhere.

## Changes
1. `public.mfa_session_block_reason()`:
   - `reused_code`: unchanged (another session passed the code check within
     30 seconds of this one).
   - `too_many_attempts`: now evaluated per network address (the IP the
     sign-in service recorded for this session and for each code check),
     with progressive windows before this session's verification:
       * 5 or more wrong codes from that address in 15 minutes, or
       * 10 or more in 1 hour, or
       * 20 or more in 24 hours.
     A sign-in from a different address is not affected by these.
   - `too_many_attempts` (account ceiling): 50 or more wrong codes in 24 hours
     from all addresses combined. This caps distributed guessing; reaching it
     requires many different addresses.
2. New RPC `public.my_security_notice()` returns the number of wrong codes
   for the caller's account in the last 24 hours, so the app can warn the
   owner ("someone who knows your password tried to sign in").

## Security
1. Brute force remains bounded: at most 19 wrong codes per address per day
   and 49 per account per day can still lead to a usable session.
2. Only the caller's own counts are returned; EXECUTE revoked from PUBLIC/anon.
3. No policy is loosened.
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
  v_ip inet;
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

  SELECT s.ip INTO v_ip FROM auth.sessions s WHERE s.id = v_sid;

  IF EXISTS (
    SELECT 1
    FROM (
      SELECT
        count(*) FILTER (WHERE c.created_at > v_t - interval '15 minutes') AS f15,
        count(*) FILTER (WHERE c.created_at > v_t - interval '1 hour') AS f60,
        count(*) AS f24
      FROM auth.mfa_challenges c
      JOIN auth.mfa_factors f ON f.id = c.factor_id
      WHERE f.user_id = v_uid
        AND c.verified_at IS NULL
        AND c.created_at BETWEEN v_t - interval '24 hours' AND v_t
        AND (v_ip IS NULL OR c.ip_address IS NULL OR c.ip_address = v_ip)
    ) x
    WHERE x.f15 >= 5 OR x.f60 >= 10 OR x.f24 >= 20
  ) THEN
    RETURN 'too_many_attempts';
  END IF;

  IF (SELECT count(*) FROM auth.mfa_challenges c
      JOIN auth.mfa_factors f ON f.id = c.factor_id
      WHERE f.user_id = v_uid AND c.verified_at IS NULL
        AND c.created_at BETWEEN v_t - interval '24 hours' AND v_t) >= 50 THEN
    RETURN 'too_many_attempts';
  END IF;

  RETURN NULL;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.mfa_session_block_reason() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_security_notice()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  RETURN jsonb_build_object(
    'failed_mfa_24h',
    (SELECT count(*) FROM auth.mfa_challenges c
     JOIN auth.mfa_factors f ON f.id = c.factor_id
     WHERE f.user_id = auth.uid() AND c.verified_at IS NULL
       AND c.created_at > now() - interval '24 hours')
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.my_security_notice() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_security_notice() TO authenticated;
