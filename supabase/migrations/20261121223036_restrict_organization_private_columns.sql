/*
# Hide private organization fields from the public and from team members

## Problem found in testing
1. The "Public reads active organizations" policy is correct at row level, but
   `anon` and `authenticated` held SELECT on EVERY column of `organizations`.
2. Any visitor could therefore read, for each approved provider:
   - `join_code` (lets anyone register as a helper and join the provider team),
   - `verification_note`, `verified_by`, `verified_at` (internal admin review data),
   - `created_by` (the owner's user id).
3. Helpers could also read their organization's join code directly, although
   only organization admins are meant to see it (via `get_org_join_code`).

## Fix
1. Revoke table-wide SELECT on `organizations` from `anon` and `authenticated`.
2. Grant SELECT only on the public profile columns the app displays:
   id, name, slug, description, street, postal_code, city, service_area,
   phone, email, status, created_at.
3. Private columns stay reachable only through the existing SECURITY DEFINER
   functions (`get_org_join_code`, `regenerate_join_code`, admin RPCs), which
   check the caller themselves.

## Notes
1. Row-level policies are unchanged; this only narrows columns.
2. Existing column-level UPDATE grants are unchanged.
3. Idempotent: REVOKE/GRANT can be re-run safely.
*/

REVOKE SELECT ON public.organizations FROM anon, authenticated;
GRANT SELECT (id, name, slug, description, street, postal_code, city, service_area, phone, email, status, created_at)
  ON public.organizations TO anon, authenticated;
