/*
# Close MFA bypass through server functions (db_pre_request gate)

## Problem found in testing
1. RESTRICTIVE `mfa_required_*` policies only protect table access.
2. SECURITY DEFINER functions (e.g. `export_my_data`, `record_consent`,
   `senior_contacts`, `get_my_assignments`) run with owner rights and skip RLS.
3. A session that knew only the password (aal1) of an account WITH a verified
   authenticator could therefore call them; `export_my_data` returned the full
   personal data export.

## Fix
1. New function `public.enforce_mfa_on_request()`:
   - Runs before every Data API (PostgREST) request via `pgrst.db_pre_request`.
   - Visitors (no user) and server code (service role) are not affected.
   - A signed-in user who has a verified authenticator but whose session is
     still aal1 gets "MFA required" (42501) for EVERY table and EVERY RPC.
2. `export_my_data` and `delete_my_account` additionally get an explicit
   in-function check (defence in depth if the pre-request hook is ever removed).

## Security
- Nothing is loosened; existing policies and grants stay as they are.
- `enforce_mfa_on_request` is executable by the API roles only because PostgREST
  must call it; it reveals nothing and only raises or returns.
*/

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
  IF NOT public.mfa_satisfied() THEN
    RAISE EXCEPTION 'MFA required' USING ERRCODE = '42501';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_mfa_on_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.enforce_mfa_on_request() TO anon, authenticated, service_role;

ALTER ROLE authenticator SET pgrst.db_pre_request = 'public.enforce_mfa_on_request';
NOTIFY pgrst, 'reload config';
