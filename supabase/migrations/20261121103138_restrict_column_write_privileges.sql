/*
# Restrict direct write privileges to intended columns

1. Changes
- Revokes table-wide INSERT/UPDATE from `authenticated` (and `anon`) on all app tables.
- Re-grants only the user-editable columns:
  - profiles: UPDATE (full_name, phone)
  - organizations: UPDATE public profile fields (no status, slug, join_code, created_by)
  - provider_services: INSERT/UPDATE (organization_id, category_id, price_per_hour, description, active) - org-admin RLS still applies
  - care_recipients: INSERT/UPDATE personal fields only
  - bookings: INSERT request fields only (status, requested_by, provider_note are server-controlled)
2. Security
- Status, ownership and tenant columns can now only change through the SECURITY DEFINER workflow functions.
- appointments, service_records, booking_events, organization_members, recipient_access, recipient_invites, service_categories get no direct INSERT/UPDATE.
*/

REVOKE INSERT, UPDATE ON profiles, organizations, organization_members, service_categories, provider_services,
  care_recipients, recipient_access, recipient_invites, bookings, appointments, service_records, booking_events
  FROM authenticated, anon;

GRANT UPDATE (full_name, phone) ON profiles TO authenticated;
GRANT UPDATE (name, description, street, postal_code, city, service_area, phone, email) ON organizations TO authenticated;
GRANT INSERT (organization_id, category_id, price_per_hour, description, active),
      UPDATE (price_per_hour, description, active) ON provider_services TO authenticated;
GRANT INSERT (full_name, birth_year, street, postal_code, city, phone, care_level, notes),
      UPDATE (full_name, birth_year, street, postal_code, city, phone, care_level, notes) ON care_recipients TO authenticated;
GRANT INSERT (recipient_id, organization_id, category_id, frequency, preferred_date, time_from, time_to, duration_minutes, notes) ON bookings TO authenticated;
