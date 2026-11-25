/*
# Make audit logging safe during cascading deletes

1. Problem
- When an organization (or a user account) is removed, cascading deletes of
  organization_members / recipient_access fire audit triggers. log_audit then
  inserted a row referencing the organization or actor that was just deleted,
  violating audit_logs foreign keys and aborting the whole delete.

2. Changes
- `log_audit` now stores `organization_id` / `actor_id` only if the referenced
  row still exists. The original ids are always preserved inside `details`
  (`org_ref`, `actor_ref`), so no audit information is lost.

3. Security
- Function remains SECURITY DEFINER with fixed search_path.
- EXECUTE stays revoked from PUBLIC, anon and authenticated (internal helper only).
*/

CREATE OR REPLACE FUNCTION public.log_audit(p_action text, p_entity_type text, p_entity_id uuid, p_org uuid, p_details jsonb)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, organization_id, details)
VALUES (
  (SELECT id FROM auth.users WHERE id = auth.uid()),
  p_action, p_entity_type, p_entity_id,
  (SELECT id FROM organizations WHERE id = p_org),
  coalesce(p_details, '{}'::jsonb)
    || CASE WHEN p_org IS NOT NULL THEN jsonb_build_object('org_ref', p_org) ELSE '{}'::jsonb END
    || CASE WHEN auth.uid() IS NOT NULL THEN jsonb_build_object('actor_ref', auth.uid()) ELSE '{}'::jsonb END
);
$$;

REVOKE EXECUTE ON FUNCTION public.log_audit(text, text, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;