/*
# Explicit MFA check inside data export and account deletion

## What changes
1. `export_my_data()` and `delete_my_account()` now refuse to run when the
   caller has a verified authenticator but the session has not passed the
   second factor (aal1). They raise "MFA required" (42501).
2. This sits next to the global pre-request gate
   (`enforce_mfa_on_request`) as defence in depth, because these are the two
   most sensitive self-service functions.

## Notes
1. Function bodies are otherwise unchanged; only one check is added right
   after the existing "Not authenticated" check.
2. Signatures, ownership and EXECUTE grants are preserved
   (CREATE OR REPLACE keeps the ACL).
3. Idempotent: the check is only inserted if it is not already present.
*/

DO $$
DECLARE
  f text;
  def text;
  anchor text := 'IF v_uid IS NULL THEN RAISE EXCEPTION ''Not authenticated''; END IF;';
  gate text := E'\nIF NOT public.mfa_satisfied() THEN RAISE EXCEPTION ''MFA required'' USING ERRCODE = ''42501''; END IF;';
BEGIN
  FOREACH f IN ARRAY ARRAY['export_my_data', 'delete_my_account'] LOOP
    SELECT pg_get_functiondef(p.oid) INTO def
    FROM pg_proc p
    WHERE p.proname = f AND p.pronamespace = 'public'::regnamespace;

    IF def IS NOT NULL AND position('MFA required' IN def) = 0 AND position(anchor IN def) > 0 THEN
      EXECUTE replace(def, anchor, anchor || gate);
    END IF;
  END LOOP;
END $$;
