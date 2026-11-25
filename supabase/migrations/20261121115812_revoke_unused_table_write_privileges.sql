/*
# Revoke unused table write privileges (defense in depth)

1. Background
- Supabase grants broad default table privileges to the `anon` and `authenticated`
  roles. Row level security already blocked every one of these writes (no matching
  policy), but relying on a single layer is fragile: one future permissive policy
  would silently open a table.

2. Changes
- `anon` (logged-out visitors): all INSERT / UPDATE / DELETE / TRUNCATE revoked on
  every public table. The public site is read-only.
- `authenticated`: TRUNCATE revoked everywhere. DELETE revoked on tables that have no
  DELETE policy. INSERT / UPDATE revoked on tables that are written only through
  server-side functions: audit_logs, care_requests, care_request_offers, consents,
  platform_admins, retention_policies.
- Kept (each backed by an ownership policy): DELETE on care_recipients,
  provider_services, recipient_access, recipient_invites; existing column-level
  INSERT/UPDATE grants on profiles, organizations, care_recipients, provider_services,
  bookings.

3. Effect
- No change for the app. audit_logs becomes unmodifiable for every client role,
  including platform administrators (they only read it via admin_audit_log()).
*/

REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon;
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM authenticated;

REVOKE DELETE ON public.appointments, public.booking_events, public.bookings,
  public.organization_members, public.organizations, public.profiles,
  public.service_categories, public.service_records FROM authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.audit_logs, public.care_requests,
  public.care_request_offers, public.consents, public.platform_admins,
  public.retention_policies FROM authenticated;
