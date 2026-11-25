/*
# Core schema for the everyday assistance platform (MVP 0.1)

## Plain-English summary
Creates the foundation for one platform with four user worlds: relatives/seniors, providers,
helpers (and later admins). Data is separated per provider organization (multi-tenant) and
per care recipient. Status changes for bookings, appointments and service records are NOT
writable from the browser; they go through dedicated server functions (next migration).

## 1. New tables
- `profiles` – one row per account (full_name, phone, account_type = which interface the user uses)
- `organizations` – provider organizations (public profile + private join_code for helpers)
- `organization_members` – who belongs to which provider (owner, staff, helper)
- `service_categories` – the public service catalog
- `provider_services` – which categories a provider offers, at which hourly price
- `care_recipients` – the people receiving support (address and notes are protected)
- `recipient_access` – additional relatives / the senior themself with `manage` or `view` rights
- `recipient_invites` – single-use invite codes to grant access to a care recipient
- `bookings` – structured booking requests with a status model
- `appointments` – concrete dated appointments of a booking, incl. assigned helper
- `service_records` – documentation of a performed assignment, released by the provider
- `booking_events` – audit trail of every booking status change

## 2. Security
- RLS enabled on every table.
- Organizations are publicly readable (only active ones, and NOT the join_code column).
- Care recipients readable only by their creator, people with granted access, and providers
  that received a booking for them. Helpers do not read care recipients directly.
- Providers only see bookings/appointments/records of their own organization.
- Helpers only see appointments assigned to them.
- Relatives only see service records once the provider has released them.
- Column-level grants prevent the browser from writing status, owner or tenant columns.

## 3. Important notes
1. Account creation automatically creates a profile via a trigger.
2. Helper functions (is_org_admin, can_access_recipient, ...) are SECURITY DEFINER to avoid
   policy recursion and are only executable by signed-in users.
*/

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  account_type text NOT NULL DEFAULT 'family' CHECK (account_type IN ('family','provider','helper')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  description text NOT NULL DEFAULT '',
  street text NOT NULL DEFAULT '',
  postal_code text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT 'Rheine',
  service_area text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  join_code text NOT NULL UNIQUE DEFAULT upper(substr(md5(gen_random_uuid()::text), 1, 8)),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','suspended')),
  created_by uuid REFERENCES profiles(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS organization_members (
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner','staff','helper')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, user_id)
);
CREATE INDEX IF NOT EXISTS organization_members_user_idx ON organization_members(user_id);

CREATE TABLE IF NOT EXISTS service_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'heart-handshake',
  sort_order int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS provider_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES service_categories(id) ON DELETE CASCADE,
  price_per_hour numeric(8,2) NOT NULL CHECK (price_per_hour >= 0 AND price_per_hour <= 500),
  description text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, category_id)
);
CREATE INDEX IF NOT EXISTS provider_services_category_idx ON provider_services(category_id);

CREATE TABLE IF NOT EXISTS care_recipients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name text NOT NULL,
  birth_year int CHECK (birth_year IS NULL OR (birth_year BETWEEN 1900 AND 2030)),
  street text NOT NULL DEFAULT '',
  postal_code text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT 'Rheine',
  phone text NOT NULL DEFAULT '',
  care_level text NOT NULL DEFAULT 'none' CHECK (care_level IN ('none','1','2','3','4','5')),
  notes text NOT NULL DEFAULT '',
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS care_recipients_created_by_idx ON care_recipients(created_by);

CREATE TABLE IF NOT EXISTS recipient_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES care_recipients(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  permission text NOT NULL CHECK (permission IN ('manage','view')),
  granted_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (recipient_id, user_id)
);
CREATE INDEX IF NOT EXISTS recipient_access_user_idx ON recipient_access(user_id);

CREATE TABLE IF NOT EXISTS recipient_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  recipient_id uuid NOT NULL REFERENCES care_recipients(id) ON DELETE CASCADE,
  permission text NOT NULL CHECK (permission IN ('manage','view')),
  created_by uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  used_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES care_recipients(id) ON DELETE RESTRICT,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE RESTRICT,
  category_id uuid NOT NULL REFERENCES service_categories(id) ON DELETE RESTRICT,
  requested_by uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  frequency text NOT NULL DEFAULT 'once' CHECK (frequency IN ('once','weekly','biweekly','monthly')),
  preferred_date date NOT NULL,
  time_from time NOT NULL,
  time_to time NOT NULL,
  duration_minutes int NOT NULL CHECK (duration_minutes BETWEEN 30 AND 600),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','rejected','completed','cancelled')),
  provider_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (time_to > time_from)
);
CREATE INDEX IF NOT EXISTS bookings_recipient_idx ON bookings(recipient_id);
CREATE INDEX IF NOT EXISTS bookings_org_idx ON bookings(organization_id, status);

CREATE TABLE IF NOT EXISTS appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  helper_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','assigned','done','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX IF NOT EXISTS appointments_booking_idx ON appointments(booking_id);
CREATE INDEX IF NOT EXISTS appointments_org_idx ON appointments(organization_id, starts_at);
CREATE INDEX IF NOT EXISTS appointments_helper_idx ON appointments(helper_id, starts_at);

CREATE TABLE IF NOT EXISTS service_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL UNIQUE REFERENCES appointments(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  helper_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL,
  ended_at timestamptz NOT NULL,
  tasks text[] NOT NULL DEFAULT '{}',
  notes text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','returned','released')),
  provider_comment text NOT NULL DEFAULT '',
  submitted_at timestamptz NOT NULL DEFAULT now(),
  released_at timestamptz,
  released_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  CHECK (ended_at > started_at)
);
CREATE INDEX IF NOT EXISTS service_records_org_idx ON service_records(organization_id, status);

CREATE TABLE IF NOT EXISTS booking_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  event text NOT NULL,
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_events_booking_idx ON booking_events(booking_id, created_at);

-- Profile on signup
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_type text := coalesce(NEW.raw_user_meta_data->>'account_type', 'family');
BEGIN
  IF v_type NOT IN ('family','provider','helper') THEN
    v_type := 'family';
  END IF;
  INSERT INTO public.profiles (id, full_name, account_type)
  VALUES (NEW.id, left(coalesce(NEW.raw_user_meta_data->>'full_name', ''), 120), v_type)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION handle_new_user() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- Access helper functions
CREATE OR REPLACE FUNCTION is_org_admin(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM organization_members
    WHERE organization_id = p_org AND user_id = auth.uid() AND role IN ('owner','staff'));
$$;

CREATE OR REPLACE FUNCTION is_org_member(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM organization_members
    WHERE organization_id = p_org AND user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION can_access_recipient(p_recipient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND created_by = auth.uid())
      OR EXISTS (SELECT 1 FROM recipient_access WHERE recipient_id = p_recipient AND user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION can_manage_recipient(p_recipient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND created_by = auth.uid())
      OR EXISTS (SELECT 1 FROM recipient_access WHERE recipient_id = p_recipient AND user_id = auth.uid() AND permission = 'manage');
$$;

CREATE OR REPLACE FUNCTION provider_has_recipient(p_recipient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM bookings b
    JOIN organization_members m ON m.organization_id = b.organization_id
    WHERE b.recipient_id = p_recipient AND m.user_id = auth.uid() AND m.role IN ('owner','staff'));
$$;

CREATE OR REPLACE FUNCTION can_view_booking(p_booking uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM bookings b WHERE b.id = p_booking
    AND (can_access_recipient(b.recipient_id) OR is_org_admin(b.organization_id)));
$$;

CREATE OR REPLACE FUNCTION can_view_profile(p_profile uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p_profile = auth.uid()
    OR EXISTS (SELECT 1 FROM organization_members them
      JOIN organization_members me ON me.organization_id = them.organization_id
      WHERE them.user_id = p_profile AND me.user_id = auth.uid() AND me.role IN ('owner','staff'))
    OR EXISTS (SELECT 1 FROM bookings b
      JOIN organization_members me ON me.organization_id = b.organization_id
      WHERE b.requested_by = p_profile AND me.user_id = auth.uid() AND me.role IN ('owner','staff'))
    OR EXISTS (SELECT 1 FROM appointments a JOIN bookings b ON b.id = a.booking_id
      WHERE a.helper_id = p_profile AND can_access_recipient(b.recipient_id))
    OR EXISTS (SELECT 1 FROM recipient_access ra JOIN care_recipients cr ON cr.id = ra.recipient_id
      WHERE (ra.user_id = p_profile AND cr.created_by = auth.uid())
         OR (cr.created_by = p_profile AND ra.user_id = auth.uid()));
$$;

REVOKE EXECUTE ON FUNCTION is_org_admin(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION is_org_member(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION can_access_recipient(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION can_manage_recipient(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION provider_has_recipient(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION can_view_booking(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION can_view_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_org_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION is_org_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION can_access_recipient(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION can_manage_recipient(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION provider_has_recipient(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION can_view_booking(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION can_view_profile(uuid) TO authenticated;

-- RLS
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organization_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE provider_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE care_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipient_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE recipient_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE booking_events ENABLE ROW LEVEL SECURITY;

-- profiles
GRANT SELECT ON profiles TO authenticated;
GRANT UPDATE (full_name, phone) ON profiles TO authenticated;
DROP POLICY IF EXISTS "Profiles visible to related users" ON profiles;
CREATE POLICY "Profiles visible to related users" ON profiles FOR SELECT TO authenticated
USING (can_view_profile(id));
DROP POLICY IF EXISTS "Users update own profile" ON profiles;
CREATE POLICY "Users update own profile" ON profiles FOR UPDATE TO authenticated
USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- organizations (join_code intentionally not granted)
GRANT SELECT (id, name, slug, description, street, postal_code, city, service_area, phone, email, status, created_at) ON organizations TO anon, authenticated;
GRANT UPDATE (name, description, street, postal_code, city, service_area, phone, email) ON organizations TO authenticated;
DROP POLICY IF EXISTS "Active organizations are public" ON organizations;
CREATE POLICY "Active organizations are public" ON organizations FOR SELECT TO anon, authenticated
USING (status = 'active' OR (auth.uid() IS NOT NULL AND is_org_member(id)));
DROP POLICY IF EXISTS "Org admins update organization" ON organizations;
CREATE POLICY "Org admins update organization" ON organizations FOR UPDATE TO authenticated
USING (is_org_admin(id)) WITH CHECK (is_org_admin(id));

-- organization_members
GRANT SELECT ON organization_members TO authenticated;
DROP POLICY IF EXISTS "Members see own membership, admins see team" ON organization_members;
CREATE POLICY "Members see own membership, admins see team" ON organization_members FOR SELECT TO authenticated
USING (user_id = auth.uid() OR is_org_admin(organization_id));

-- service_categories (public catalog)
GRANT SELECT ON service_categories TO anon, authenticated;
DROP POLICY IF EXISTS "Service catalog is public" ON service_categories;
CREATE POLICY "Service catalog is public" ON service_categories FOR SELECT TO anon, authenticated
USING (true);

-- provider_services
GRANT SELECT ON provider_services TO anon, authenticated;
GRANT INSERT (organization_id, category_id, price_per_hour, description, active) ON provider_services TO authenticated;
GRANT UPDATE (price_per_hour, description, active) ON provider_services TO authenticated;
GRANT DELETE ON provider_services TO authenticated;
DROP POLICY IF EXISTS "Active provider services are public" ON provider_services;
CREATE POLICY "Active provider services are public" ON provider_services FOR SELECT TO anon, authenticated
USING (
  (active AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = organization_id AND o.status = 'active'))
  OR (auth.uid() IS NOT NULL AND is_org_admin(organization_id))
);
DROP POLICY IF EXISTS "Org admins add services" ON provider_services;
CREATE POLICY "Org admins add services" ON provider_services FOR INSERT TO authenticated
WITH CHECK (is_org_admin(organization_id));
DROP POLICY IF EXISTS "Org admins update services" ON provider_services;
CREATE POLICY "Org admins update services" ON provider_services FOR UPDATE TO authenticated
USING (is_org_admin(organization_id)) WITH CHECK (is_org_admin(organization_id));
DROP POLICY IF EXISTS "Org admins delete services" ON provider_services;
CREATE POLICY "Org admins delete services" ON provider_services FOR DELETE TO authenticated
USING (is_org_admin(organization_id));

-- care_recipients
GRANT SELECT, DELETE ON care_recipients TO authenticated;
GRANT INSERT (full_name, birth_year, street, postal_code, city, phone, care_level, notes) ON care_recipients TO authenticated;
GRANT UPDATE (full_name, birth_year, street, postal_code, city, phone, care_level, notes) ON care_recipients TO authenticated;
DROP POLICY IF EXISTS "Family and booked providers read recipients" ON care_recipients;
CREATE POLICY "Family and booked providers read recipients" ON care_recipients FOR SELECT TO authenticated
USING (created_by = auth.uid() OR can_access_recipient(id) OR provider_has_recipient(id));
DROP POLICY IF EXISTS "Users create own recipients" ON care_recipients;
CREATE POLICY "Users create own recipients" ON care_recipients FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid());
DROP POLICY IF EXISTS "Managers update recipients" ON care_recipients;
CREATE POLICY "Managers update recipients" ON care_recipients FOR UPDATE TO authenticated
USING (can_manage_recipient(id)) WITH CHECK (can_manage_recipient(id));
DROP POLICY IF EXISTS "Creators delete recipients" ON care_recipients;
CREATE POLICY "Creators delete recipients" ON care_recipients FOR DELETE TO authenticated
USING (created_by = auth.uid());

-- recipient_access
GRANT SELECT, DELETE ON recipient_access TO authenticated;
DROP POLICY IF EXISTS "See own or granted access" ON recipient_access;
CREATE POLICY "See own or granted access" ON recipient_access FOR SELECT TO authenticated
USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM care_recipients cr WHERE cr.id = recipient_id AND cr.created_by = auth.uid()));
DROP POLICY IF EXISTS "Creators or self revoke access" ON recipient_access;
CREATE POLICY "Creators or self revoke access" ON recipient_access FOR DELETE TO authenticated
USING (user_id = auth.uid() OR EXISTS (SELECT 1 FROM care_recipients cr WHERE cr.id = recipient_id AND cr.created_by = auth.uid()));

-- recipient_invites
GRANT SELECT, DELETE ON recipient_invites TO authenticated;
DROP POLICY IF EXISTS "Creators see invites" ON recipient_invites;
CREATE POLICY "Creators see invites" ON recipient_invites FOR SELECT TO authenticated
USING (created_by = auth.uid());
DROP POLICY IF EXISTS "Creators delete invites" ON recipient_invites;
CREATE POLICY "Creators delete invites" ON recipient_invites FOR DELETE TO authenticated
USING (created_by = auth.uid());

-- bookings
GRANT SELECT ON bookings TO authenticated;
GRANT INSERT (recipient_id, organization_id, category_id, frequency, preferred_date, time_from, time_to, duration_minutes, notes) ON bookings TO authenticated;
DROP POLICY IF EXISTS "Family and provider read bookings" ON bookings;
CREATE POLICY "Family and provider read bookings" ON bookings FOR SELECT TO authenticated
USING (can_access_recipient(recipient_id) OR is_org_admin(organization_id));
DROP POLICY IF EXISTS "Managers create booking requests" ON bookings;
CREATE POLICY "Managers create booking requests" ON bookings FOR INSERT TO authenticated
WITH CHECK (
  requested_by = auth.uid()
  AND status = 'requested'
  AND can_manage_recipient(recipient_id)
  AND EXISTS (SELECT 1 FROM provider_services ps JOIN organizations o ON o.id = ps.organization_id
    WHERE ps.organization_id = bookings.organization_id AND ps.category_id = bookings.category_id
      AND ps.active AND o.status = 'active')
);

-- appointments
GRANT SELECT ON appointments TO authenticated;
DROP POLICY IF EXISTS "Provider, assigned helper and family read appointments" ON appointments;
CREATE POLICY "Provider, assigned helper and family read appointments" ON appointments FOR SELECT TO authenticated
USING (is_org_admin(organization_id) OR helper_id = auth.uid() OR can_view_booking(booking_id));

-- service_records
GRANT SELECT ON service_records TO authenticated;
DROP POLICY IF EXISTS "Provider, helper and family (released) read records" ON service_records;
CREATE POLICY "Provider, helper and family (released) read records" ON service_records FOR SELECT TO authenticated
USING (
  is_org_admin(organization_id) OR helper_id = auth.uid()
  OR (status = 'released' AND EXISTS (SELECT 1 FROM appointments a WHERE a.id = appointment_id AND can_view_booking(a.booking_id)))
);

-- booking_events
GRANT SELECT ON booking_events TO authenticated;
DROP POLICY IF EXISTS "Booking participants read events" ON booking_events;
CREATE POLICY "Booking participants read events" ON booking_events FOR SELECT TO authenticated
USING (can_view_booking(booking_id));
