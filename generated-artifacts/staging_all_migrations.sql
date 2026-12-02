-- All Alltagsnah migrations in order, for a FRESH staging project only. Generated 2026-12-01.

-- ===== 20261121101308_create_core_platform_schema.sql =====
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


-- ===== 20261121101428_create_workflow_functions.sql =====
/*
# Workflow functions for the booking and assignment process

## Plain-English summary
All status changes run through these server functions. Each function checks WHO is calling
(from the session, never from a parameter) and whether the transition is allowed from the
current status. Every change is written to the booking audit trail.

## 1. Functions
- `create_organization` – a signed-in user registers a provider organization and becomes owner
- `get_org_join_code` / `regenerate_join_code` – provider admins manage the helper join code
- `join_organization` – a helper joins a provider using the join code
- `remove_org_member` – provider admins remove a helper (never the owner)
- `create_recipient_invite` / `accept_recipient_invite` – share a care recipient with another relative (single-use code, atomic claim)
- `respond_to_booking` – provider accepts or rejects a request (requested -> confirmed/rejected)
- `cancel_booking` – family managers or provider cancel (requested/confirmed -> cancelled)
- `schedule_appointment` – provider creates a dated appointment, optionally assigning a helper
- `assign_helper` / `cancel_appointment` – provider manages appointments
- `get_my_assignments` – helpers get ONLY the data needed for their assigned appointments
- `submit_service_record` – assigned helper documents the assignment
- `release_service_record` / `return_service_record` – provider releases or returns documentation
- `log_booking_event` (internal) + insert trigger on bookings

## 2. Security
- All SECURITY DEFINER with fixed search_path; EXECUTE revoked from PUBLIC/anon.
- Released service records can no longer be changed by anyone.
*/

CREATE OR REPLACE FUNCTION log_booking_event(p_booking uuid, p_event text, p_detail text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO booking_events (booking_id, actor_id, event, detail)
  VALUES (p_booking, auth.uid(), p_event, coalesce(p_detail, ''));
$$;
REVOKE EXECUTE ON FUNCTION log_booking_event(uuid, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION on_booking_created()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM log_booking_event(NEW.id, 'requested', '');
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION on_booking_created() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bookings_log_created ON bookings;
CREATE TRIGGER bookings_log_created AFTER INSERT ON bookings
FOR EACH ROW EXECUTE FUNCTION on_booking_created();

CREATE OR REPLACE FUNCTION create_organization(
  p_name text, p_description text, p_street text, p_postal_code text, p_city text,
  p_service_area text, p_phone text, p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_base text;
  v_slug text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF EXISTS (SELECT 1 FROM organization_members WHERE user_id = v_uid AND role = 'owner') THEN
    RAISE EXCEPTION 'Already owns an organization';
  END IF;
  IF p_name IS NULL OR char_length(trim(p_name)) < 2 OR char_length(p_name) > 120 THEN
    RAISE EXCEPTION 'Invalid name';
  END IF;
  v_base := lower(trim(p_name));
  v_base := replace(replace(replace(replace(v_base, 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss');
  v_base := trim(both '-' from regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'));
  IF v_base = '' THEN v_base := 'anbieter'; END IF;
  v_slug := v_base;
  WHILE EXISTS (SELECT 1 FROM organizations WHERE slug = v_slug) LOOP
    v_slug := v_base || '-' || substr(md5(gen_random_uuid()::text), 1, 4);
  END LOOP;
  INSERT INTO organizations (name, slug, description, street, postal_code, city, service_area, phone, email, created_by)
  VALUES (trim(p_name), v_slug, left(coalesce(p_description, ''), 2000), left(coalesce(p_street, ''), 200),
    left(coalesce(p_postal_code, ''), 10), coalesce(nullif(trim(p_city), ''), 'Rheine'),
    left(coalesce(p_service_area, ''), 300), left(coalesce(p_phone, ''), 40), left(coalesce(p_email, ''), 200), v_uid)
  RETURNING id INTO v_id;
  INSERT INTO organization_members (organization_id, user_id, role) VALUES (v_id, v_uid, 'owner');
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION get_org_join_code(p_org uuid)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text;
BEGIN
  IF NOT is_org_admin(p_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT join_code INTO v_code FROM organizations WHERE id = p_org;
  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION regenerate_join_code(p_org uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text;
BEGIN
  IF NOT is_org_admin(p_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  v_code := upper(substr(md5(gen_random_uuid()::text), 1, 8));
  UPDATE organizations SET join_code = v_code WHERE id = p_org;
  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION join_organization(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT id INTO v_org FROM organizations
  WHERE join_code = upper(trim(p_code)) AND status = 'active';
  IF v_org IS NULL THEN RAISE EXCEPTION 'Invalid code'; END IF;
  INSERT INTO organization_members (organization_id, user_id, role)
  VALUES (v_org, auth.uid(), 'helper')
  ON CONFLICT (organization_id, user_id) DO NOTHING;
  RETURN v_org;
END;
$$;

CREATE OR REPLACE FUNCTION remove_org_member(p_org uuid, p_user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_org_admin(p_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  DELETE FROM organization_members
  WHERE organization_id = p_org AND user_id = p_user AND role <> 'owner';
END;
$$;

CREATE OR REPLACE FUNCTION create_recipient_invite(p_recipient uuid, p_permission text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_code text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND created_by = auth.uid()) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_permission NOT IN ('manage','view') THEN RAISE EXCEPTION 'Invalid permission'; END IF;
  v_code := upper(substr(md5(gen_random_uuid()::text), 1, 10));
  INSERT INTO recipient_invites (code, recipient_id, permission, created_by)
  VALUES (v_code, p_recipient, p_permission, auth.uid());
  RETURN v_code;
END;
$$;

CREATE OR REPLACE FUNCTION accept_recipient_invite(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_recipient uuid;
  v_permission text;
  v_creator uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  UPDATE recipient_invites SET used_at = now(), used_by = auth.uid()
  WHERE code = upper(trim(p_code)) AND used_at IS NULL AND expires_at > now() AND created_by <> auth.uid()
  RETURNING recipient_id, permission, created_by INTO v_recipient, v_permission, v_creator;
  IF v_recipient IS NULL THEN RAISE EXCEPTION 'Invite invalid'; END IF;
  INSERT INTO recipient_access (recipient_id, user_id, permission, granted_by)
  VALUES (v_recipient, auth.uid(), v_permission, v_creator)
  ON CONFLICT (recipient_id, user_id) DO UPDATE SET permission = EXCLUDED.permission;
  RETURN v_recipient;
END;
$$;

CREATE OR REPLACE FUNCTION respond_to_booking(p_booking uuid, p_accept boolean, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_status text;
BEGIN
  SELECT organization_id, status INTO v_org, v_status FROM bookings WHERE id = p_booking FOR UPDATE;
  IF v_org IS NULL OR NOT is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status <> 'requested' THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  UPDATE bookings SET status = CASE WHEN p_accept THEN 'confirmed' ELSE 'rejected' END,
    provider_note = left(coalesce(p_note, ''), 1000)
  WHERE id = p_booking;
  PERFORM log_booking_event(p_booking, CASE WHEN p_accept THEN 'confirmed' ELSE 'rejected' END, left(coalesce(p_note, ''), 1000));
END;
$$;

CREATE OR REPLACE FUNCTION cancel_booking(p_booking uuid, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_recipient uuid; v_status text;
BEGIN
  SELECT organization_id, recipient_id, status INTO v_org, v_recipient, v_status
  FROM bookings WHERE id = p_booking FOR UPDATE;
  IF v_org IS NULL OR NOT (can_manage_recipient(v_recipient) OR is_org_admin(v_org)) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF v_status NOT IN ('requested','confirmed') THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  UPDATE bookings SET status = 'cancelled' WHERE id = p_booking;
  UPDATE appointments SET status = 'cancelled'
  WHERE booking_id = p_booking AND status IN ('scheduled','assigned');
  PERFORM log_booking_event(p_booking, 'cancelled', left(coalesce(p_reason, ''), 1000));
END;
$$;

CREATE OR REPLACE FUNCTION schedule_appointment(p_booking uuid, p_starts timestamptz, p_ends timestamptz, p_helper uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_status text; v_id uuid;
BEGIN
  SELECT organization_id, status INTO v_org, v_status FROM bookings WHERE id = p_booking;
  IF v_org IS NULL OR NOT is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status <> 'confirmed' THEN RAISE EXCEPTION 'Booking not confirmed'; END IF;
  IF p_ends <= p_starts OR p_ends - p_starts > interval '12 hours' THEN RAISE EXCEPTION 'Invalid time'; END IF;
  IF p_helper IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM organization_members WHERE organization_id = v_org AND user_id = p_helper) THEN
    RAISE EXCEPTION 'Helper not in organization';
  END IF;
  INSERT INTO appointments (booking_id, organization_id, helper_id, starts_at, ends_at, status)
  VALUES (p_booking, v_org, p_helper, p_starts, p_ends, CASE WHEN p_helper IS NULL THEN 'scheduled' ELSE 'assigned' END)
  RETURNING id INTO v_id;
  PERFORM log_booking_event(p_booking, 'appointment_scheduled', to_char(p_starts AT TIME ZONE 'Europe/Berlin', 'DD.MM.YYYY HH24:MI'));
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION assign_helper(p_appointment uuid, p_helper uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_status text; v_booking uuid;
BEGIN
  SELECT organization_id, status, booking_id INTO v_org, v_status, v_booking FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF v_org IS NULL OR NOT is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status NOT IN ('scheduled','assigned') THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  IF NOT EXISTS (SELECT 1 FROM organization_members WHERE organization_id = v_org AND user_id = p_helper) THEN
    RAISE EXCEPTION 'Helper not in organization';
  END IF;
  UPDATE appointments SET helper_id = p_helper, status = 'assigned' WHERE id = p_appointment;
  PERFORM log_booking_event(v_booking, 'helper_assigned', '');
END;
$$;

CREATE OR REPLACE FUNCTION cancel_appointment(p_appointment uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_status text; v_booking uuid;
BEGIN
  SELECT organization_id, status, booking_id INTO v_org, v_status, v_booking FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF v_org IS NULL OR NOT is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status NOT IN ('scheduled','assigned') THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  UPDATE appointments SET status = 'cancelled' WHERE id = p_appointment;
  PERFORM log_booking_event(v_booking, 'appointment_cancelled', '');
END;
$$;

CREATE OR REPLACE FUNCTION get_my_assignments()
RETURNS TABLE (
  appointment_id uuid, starts_at timestamptz, ends_at timestamptz, appointment_status text,
  service_name text, organization_name text, recipient_name text, recipient_street text,
  recipient_postal_code text, recipient_city text, recipient_phone text, booking_notes text,
  record_status text, record_comment text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.id, a.starts_at, a.ends_at, a.status, sc.name, o.name, cr.full_name, cr.street,
    cr.postal_code, cr.city, cr.phone, b.notes, sr.status, sr.provider_comment
  FROM appointments a
  JOIN bookings b ON b.id = a.booking_id
  JOIN care_recipients cr ON cr.id = b.recipient_id
  JOIN service_categories sc ON sc.id = b.category_id
  JOIN organizations o ON o.id = a.organization_id
  LEFT JOIN service_records sr ON sr.appointment_id = a.id
  WHERE a.helper_id = auth.uid() AND a.status <> 'cancelled'
  ORDER BY a.starts_at;
$$;

CREATE OR REPLACE FUNCTION submit_service_record(p_appointment uuid, p_started timestamptz, p_ended timestamptz, p_tasks text[], p_notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid; v_status text; v_booking uuid; v_helper uuid;
  v_record uuid; v_record_status text;
BEGIN
  SELECT organization_id, status, booking_id, helper_id INTO v_org, v_status, v_booking, v_helper
  FROM appointments WHERE id = p_appointment FOR UPDATE;
  IF v_helper IS NULL OR v_helper <> auth.uid() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_ended <= p_started OR p_ended - p_started > interval '12 hours' THEN RAISE EXCEPTION 'Invalid time'; END IF;
  IF coalesce(array_length(p_tasks, 1), 0) > 20 THEN RAISE EXCEPTION 'Too many tasks'; END IF;
  SELECT id, status INTO v_record, v_record_status FROM service_records WHERE appointment_id = p_appointment;
  IF v_record IS NULL THEN
    IF v_status <> 'assigned' THEN RAISE EXCEPTION 'Invalid transition'; END IF;
    INSERT INTO service_records (appointment_id, organization_id, helper_id, started_at, ended_at, tasks, notes)
    VALUES (p_appointment, v_org, auth.uid(), p_started, p_ended, coalesce(p_tasks, '{}'), left(coalesce(p_notes, ''), 2000))
    RETURNING id INTO v_record;
  ELSIF v_record_status = 'returned' THEN
    UPDATE service_records SET started_at = p_started, ended_at = p_ended, tasks = coalesce(p_tasks, '{}'),
      notes = left(coalesce(p_notes, ''), 2000), status = 'submitted', submitted_at = now()
    WHERE id = v_record;
  ELSE
    RAISE EXCEPTION 'Record already submitted';
  END IF;
  UPDATE appointments SET status = 'done' WHERE id = p_appointment;
  PERFORM log_booking_event(v_booking, 'record_submitted', '');
  RETURN v_record;
END;
$$;

CREATE OR REPLACE FUNCTION release_service_record(p_record uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_status text; v_appointment uuid; v_booking uuid; v_frequency text;
BEGIN
  SELECT organization_id, status, appointment_id INTO v_org, v_status, v_appointment
  FROM service_records WHERE id = p_record FOR UPDATE;
  IF v_org IS NULL OR NOT is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status <> 'submitted' THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  UPDATE service_records SET status = 'released', released_at = now(), released_by = auth.uid() WHERE id = p_record;
  SELECT a.booking_id, b.frequency INTO v_booking, v_frequency
  FROM appointments a JOIN bookings b ON b.id = a.booking_id WHERE a.id = v_appointment;
  PERFORM log_booking_event(v_booking, 'record_released', '');
  IF v_frequency = 'once' THEN
    UPDATE bookings SET status = 'completed' WHERE id = v_booking AND status = 'confirmed';
    PERFORM log_booking_event(v_booking, 'completed', '');
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION return_service_record(p_record uuid, p_comment text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid; v_status text; v_appointment uuid; v_booking uuid;
BEGIN
  SELECT organization_id, status, appointment_id INTO v_org, v_status, v_appointment
  FROM service_records WHERE id = p_record FOR UPDATE;
  IF v_org IS NULL OR NOT is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status <> 'submitted' THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  UPDATE service_records SET status = 'returned', provider_comment = left(coalesce(p_comment, ''), 1000) WHERE id = p_record;
  SELECT booking_id INTO v_booking FROM appointments WHERE id = v_appointment;
  PERFORM log_booking_event(v_booking, 'record_returned', '');
END;
$$;

REVOKE EXECUTE ON FUNCTION create_organization(text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_org_join_code(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION regenerate_join_code(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION join_organization(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION remove_org_member(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION create_recipient_invite(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION accept_recipient_invite(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION respond_to_booking(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION cancel_booking(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION schedule_appointment(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION assign_helper(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION cancel_appointment(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION get_my_assignments() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION submit_service_record(uuid, timestamptz, timestamptz, text[], text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION release_service_record(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION return_service_record(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION create_organization(text, text, text, text, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION get_org_join_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION regenerate_join_code(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION join_organization(text) TO authenticated;
GRANT EXECUTE ON FUNCTION remove_org_member(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION create_recipient_invite(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION accept_recipient_invite(text) TO authenticated;
GRANT EXECUTE ON FUNCTION respond_to_booking(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION cancel_booking(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION schedule_appointment(uuid, timestamptz, timestamptz, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION assign_helper(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION cancel_appointment(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION get_my_assignments() TO authenticated;
GRANT EXECUTE ON FUNCTION submit_service_record(uuid, timestamptz, timestamptz, text[], text) TO authenticated;
GRANT EXECUTE ON FUNCTION release_service_record(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION return_service_record(uuid, text) TO authenticated;

-- Service catalog seed (stable slugs)
INSERT INTO service_categories (slug, name, description, icon, sort_order) VALUES
  ('haushalt', 'Hilfe im Haushalt', 'Putzen, Wäsche, Aufräumen und kleine Arbeiten rund ums Zuhause.', 'sparkles', 1),
  ('einkauf', 'Einkaufen & Besorgungen', 'Wocheneinkauf, Apotheke, Post und Erledigungen in Rheine.', 'shopping-basket', 2),
  ('begleitung', 'Begleitung & Termine', 'Begleitung zu Ärzten, Behörden oder zum Friseur.', 'footprints', 3),
  ('gesellschaft', 'Gesellschaft & Freizeit', 'Gespräche, Spaziergänge, Vorlesen und gemeinsame Aktivitäten.', 'coffee', 4),
  ('entlastung', 'Entlastung für Angehörige', 'Stundenweise Betreuung, damit pflegende Angehörige durchatmen können.', 'heart-handshake', 5),
  ('garten', 'Garten & Kleinreparaturen', 'Rasenmähen, Laub, Glühbirnen wechseln und kleine Handgriffe.', 'flower', 6)
ON CONFLICT (slug) DO NOTHING;


-- ===== 20261121103138_restrict_column_write_privileges.sql =====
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


-- ===== 20261121110743_platform_admin_verification_audit.sql =====
/*
# Platform administration, provider verification and platform-wide audit log

## Plain-English summary
Introduces a platform operator role ("platform admin") that is granted only server-side (never
from the browser). New provider organizations now start as "pending" and only become publicly
visible and bookable after a platform admin verifies them. Every admin action and every
security-relevant change (team membership, family access) is written to an append-only audit log.

## 1. New tables
- `platform_admins` (user_id PK -> profiles, created_at, note) – operators of the platform.
  Rows are inserted only by the operator via SQL; there is no client write path.
- `audit_logs` (id bigint identity, actor_id, action, entity_type, entity_id, organization_id,
  details jsonb, created_at) – append-only record of security-relevant actions.

## 2. Modified tables
- `organizations`: new columns `verified_at`, `verified_by`, `verification_note`.
  Default `status` changes from 'active' to 'pending'. Existing rows are NOT changed.

## 3. New functions
- `is_platform_admin()` – true if the caller is a platform admin.
- `log_audit(...)` – internal writer for audit_logs (not callable by clients).
- `admin_set_organization_status(p_org, p_status, p_note)` – verify / suspend / reactivate.
- `admin_list_organizations()` – organization overview incl. owner contact for verification.
- `admin_overview()` – aggregated platform counts (no personal or health data).
- `admin_audit_log(p_limit)` – latest audit entries with actor names.
- Trigger functions logging membership and recipient-access changes.

## 4. Modified functions
- `join_organization` – helpers may also join a 'pending' organization so providers can set
  up their team while verification is in progress. Suspended organizations stay closed.

## 5. Security
- RLS enabled on both new tables. platform_admins: users see only their own row.
  audit_logs: SELECT for platform admins only; no INSERT/UPDATE/DELETE grants for any client role.
- Organizations: additional SELECT policy so platform admins can review pending organizations.
- All new functions are SECURITY DEFINER with fixed search_path, EXECUTE revoked from PUBLIC/anon.

## 6. Rollback
Additive only. To revert verification: `ALTER TABLE organizations ALTER COLUMN status SET DEFAULT 'active'`.
*/

CREATE TABLE IF NOT EXISTS platform_admins (
  user_id uuid PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE platform_admins ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON platform_admins TO authenticated;
DROP POLICY IF EXISTS "Admins see own admin row" ON platform_admins;
CREATE POLICY "Admins see own admin row" ON platform_admins FOR SELECT TO authenticated
USING (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES profiles(id) ON DELETE SET NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  organization_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_entity_idx ON audit_logs(entity_type, entity_id);
CREATE INDEX IF NOT EXISTS audit_logs_org_idx ON audit_logs(organization_id, created_at DESC);
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='organizations' AND column_name='verified_at') THEN
    ALTER TABLE organizations ADD COLUMN verified_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='organizations' AND column_name='verified_by') THEN
    ALTER TABLE organizations ADD COLUMN verified_by uuid REFERENCES profiles(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name='organizations' AND column_name='verification_note') THEN
    ALTER TABLE organizations ADD COLUMN verification_note text NOT NULL DEFAULT '';
  END IF;
END $$;
ALTER TABLE organizations ALTER COLUMN status SET DEFAULT 'pending';
GRANT SELECT (verified_at, verification_note) ON organizations TO authenticated;

CREATE OR REPLACE FUNCTION is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id = auth.uid());
$$;
REVOKE EXECUTE ON FUNCTION is_platform_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_platform_admin() TO authenticated;

DROP POLICY IF EXISTS "Platform admins read audit log" ON audit_logs;
CREATE POLICY "Platform admins read audit log" ON audit_logs FOR SELECT TO authenticated
USING (is_platform_admin());
GRANT SELECT ON audit_logs TO authenticated;

DROP POLICY IF EXISTS "Platform admins review organizations" ON organizations;
CREATE POLICY "Platform admins review organizations" ON organizations FOR SELECT TO authenticated
USING (is_platform_admin());

CREATE OR REPLACE FUNCTION log_audit(p_action text, p_entity_type text, p_entity_id uuid, p_org uuid, p_details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, organization_id, details)
  VALUES (auth.uid(), p_action, p_entity_type, p_entity_id, p_org, coalesce(p_details, '{}'::jsonb));
$$;
REVOKE EXECUTE ON FUNCTION log_audit(text, text, uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION admin_set_organization_status(p_org uuid, p_status text, p_note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old text;
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_status NOT IN ('pending','active','suspended') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  SELECT status INTO v_old FROM organizations WHERE id = p_org FOR UPDATE;
  IF v_old IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  UPDATE organizations SET
    status = p_status,
    verification_note = left(coalesce(p_note, ''), 1000),
    verified_at = CASE WHEN p_status = 'active' THEN coalesce(verified_at, now()) ELSE verified_at END,
    verified_by = CASE WHEN p_status = 'active' THEN coalesce(verified_by, auth.uid()) ELSE verified_by END
  WHERE id = p_org;
  PERFORM log_audit('organization.status_changed', 'organization', p_org, p_org,
    jsonb_build_object('from', v_old, 'to', p_status, 'note', left(coalesce(p_note, ''), 1000)));
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_set_organization_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_set_organization_status(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION admin_list_organizations()
RETURNS TABLE (id uuid, name text, slug text, city text, postal_code text, service_area text,
  phone text, email text, status text, verification_note text, verified_at timestamptz,
  created_at timestamptz, owner_name text, owner_email text, service_count bigint, member_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT o.id, o.name, o.slug, o.city, o.postal_code, o.service_area, o.phone, o.email, o.status,
    o.verification_note, o.verified_at, o.created_at,
    (SELECT p.full_name FROM organization_members m JOIN profiles p ON p.id = m.user_id
      WHERE m.organization_id = o.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1),
    (SELECT u.email::text FROM organization_members m JOIN auth.users u ON u.id = m.user_id
      WHERE m.organization_id = o.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1),
    (SELECT count(*) FROM provider_services ps WHERE ps.organization_id = o.id AND ps.active),
    (SELECT count(*) FROM organization_members m WHERE m.organization_id = o.id)
  FROM organizations o
  ORDER BY (o.status = 'pending') DESC, o.created_at DESC;
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_list_organizations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_list_organizations() TO authenticated;

CREATE OR REPLACE FUNCTION admin_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN jsonb_build_object(
    'accounts', (SELECT count(*) FROM profiles),
    'families', (SELECT count(*) FROM profiles WHERE account_type = 'family'),
    'providers_active', (SELECT count(*) FROM organizations WHERE status = 'active'),
    'providers_pending', (SELECT count(*) FROM organizations WHERE status = 'pending'),
    'providers_suspended', (SELECT count(*) FROM organizations WHERE status = 'suspended'),
    'helpers', (SELECT count(DISTINCT user_id) FROM organization_members WHERE role = 'helper'),
    'bookings_open', (SELECT count(*) FROM bookings WHERE status IN ('requested','confirmed')),
    'bookings_completed', (SELECT count(*) FROM bookings WHERE status = 'completed'),
    'appointments_next_7_days', (SELECT count(*) FROM appointments
      WHERE status IN ('scheduled','assigned') AND starts_at BETWEEN now() AND now() + interval '7 days')
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_overview() TO authenticated;

CREATE OR REPLACE FUNCTION admin_audit_log(p_limit int)
RETURNS TABLE (id bigint, created_at timestamptz, action text, entity_type text, entity_id uuid,
  organization_name text, actor_name text, details jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT l.id, l.created_at, l.action, l.entity_type, l.entity_id, o.name, p.full_name, l.details
  FROM audit_logs l
  LEFT JOIN organizations o ON o.id = l.organization_id
  LEFT JOIN profiles p ON p.id = l.actor_id
  ORDER BY l.created_at DESC, l.id DESC
  LIMIT least(greatest(coalesce(p_limit, 100), 1), 500);
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_audit_log(int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_audit_log(int) TO authenticated;

CREATE OR REPLACE FUNCTION audit_membership_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM log_audit('organization.member_added', 'profile', NEW.user_id, NEW.organization_id,
      jsonb_build_object('role', NEW.role));
    RETURN NEW;
  END IF;
  PERFORM log_audit('organization.member_removed', 'profile', OLD.user_id, OLD.organization_id,
    jsonb_build_object('role', OLD.role));
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION audit_membership_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS audit_organization_members ON organization_members;
CREATE TRIGGER audit_organization_members AFTER INSERT OR DELETE ON organization_members
FOR EACH ROW EXECUTE FUNCTION audit_membership_change();

CREATE OR REPLACE FUNCTION audit_recipient_access_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM log_audit('recipient.access_granted', 'care_recipient', NEW.recipient_id, NULL,
      jsonb_build_object('user_id', NEW.user_id, 'permission', NEW.permission));
    RETURN NEW;
  END IF;
  PERFORM log_audit('recipient.access_revoked', 'care_recipient', OLD.recipient_id, NULL,
    jsonb_build_object('user_id', OLD.user_id, 'permission', OLD.permission));
  RETURN OLD;
END;
$$;
REVOKE EXECUTE ON FUNCTION audit_recipient_access_change() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS audit_recipient_access ON recipient_access;
CREATE TRIGGER audit_recipient_access AFTER INSERT OR DELETE ON recipient_access
FOR EACH ROW EXECUTE FUNCTION audit_recipient_access_change();

CREATE OR REPLACE FUNCTION join_organization(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT id INTO v_org FROM organizations
  WHERE join_code = upper(trim(p_code)) AND status IN ('pending','active');
  IF v_org IS NULL THEN RAISE EXCEPTION 'Invalid code'; END IF;
  INSERT INTO organization_members (organization_id, user_id, role)
  VALUES (v_org, auth.uid(), 'helper')
  ON CONFLICT (organization_id, user_id) DO NOTHING;
  RETURN v_org;
END;
$$;
REVOKE EXECUTE ON FUNCTION join_organization(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION join_organization(text) TO authenticated;

-- ===== 20261121110816_fix_public_directory_anon_access.sql =====
/*
# Fix public provider directory for logged-out visitors

## Plain-English summary
The public provider list and provider service prices were unreadable for visitors who are not
signed in: the existing read rules called membership-check functions that anonymous visitors are
(correctly) not allowed to execute, so every anonymous read failed with a permission error.

## Changes
- `organizations`: the combined SELECT policy is replaced by two policies:
  - "Public reads active organizations" (anon + authenticated): status = 'active'
  - "Members read own organization" (authenticated): is_org_member(id)
- `provider_services`: same split:
  - "Public reads active services" (anon + authenticated): active service of an active organization
  - "Org admins read own services" (authenticated): is_org_admin(organization_id)

## Security
Visibility is unchanged for every role; only the evaluation is fixed. Membership-check
functions remain non-executable for anonymous visitors.
*/

DROP POLICY IF EXISTS "Active organizations are public" ON organizations;
DROP POLICY IF EXISTS "Public reads active organizations" ON organizations;
CREATE POLICY "Public reads active organizations" ON organizations FOR SELECT TO anon, authenticated
USING (status = 'active');
DROP POLICY IF EXISTS "Members read own organization" ON organizations;
CREATE POLICY "Members read own organization" ON organizations FOR SELECT TO authenticated
USING (is_org_member(id));

DROP POLICY IF EXISTS "Active provider services are public" ON provider_services;
DROP POLICY IF EXISTS "Public reads active services" ON provider_services;
CREATE POLICY "Public reads active services" ON provider_services FOR SELECT TO anon, authenticated
USING (active AND EXISTS (SELECT 1 FROM organizations o WHERE o.id = organization_id AND o.status = 'active'));
DROP POLICY IF EXISTS "Org admins read own services" ON provider_services;
CREATE POLICY "Org admins read own services" ON provider_services FOR SELECT TO authenticated
USING (is_org_admin(organization_id));

-- ===== 20261121111015_create_care_requests_layer.sql =====
/*
# Central care request layer (provider-independent intake)

## Plain-English summary
A care request is "someone needs help" – independent of any provider. Requests can come from the
website, the family portal, the senior portal, a phone/voice assistant or an external API. Once
confirmed, the platform offers the request to suitable verified providers. The first provider
that accepts gets a regular booking created automatically; the request then links to that
booking (`booking_id`) so data is not duplicated and the existing booking workflow (scheduling,
helpers, service records) continues unchanged.

## 1. New tables
- `care_requests`
  - recipient_id (nullable: phone requests may not be linked to a person yet)
  - category_id, description, requirements text[] (required assistance)
  - preferred_date, time_from, time_to, duration_minutes, frequency
  - postal_code, city (copied from the recipient for matching)
  - source: web | family_portal | senior_portal | voice | api
  - source_reference + UNIQUE(source, source_reference): idempotency for integrations
  - ai_extraction jsonb: raw structured AI output (reserved for voice/AI intake)
  - confirmation_status: pending | confirmed | declined
  - matching_status: unmatched | offered | accepted | no_match | cancelled
  - organization_id (assigned provider), booking_id (resulting booking, unique)
  - created_by, confirmed_by, confirmed_at, created_at, updated_at
- `care_request_offers` – which provider was offered which request and how it responded
  (offered | accepted | declined | withdrawn), unique per request + provider.

## 2. Modified tables
- `bookings.requested_by` becomes nullable with ON DELETE SET NULL (was NOT NULL + CASCADE).
  Required because requests from phone/API have no web account, and so that deleting an account
  never deletes a provider's booking history.

## 3. Functions (all SECURITY DEFINER, caller checked via auth.uid())
- create_care_request(...) – family / senior / web intake, confirmed immediately, auto-matched
- confirm_care_request(p_request, p_confirm) – confirm or decline a pending (e.g. phone) request
- cancel_care_request(p_request)
- respond_to_care_request_offer(p_offer, p_accept, p_note) – provider accepts (creates booking
  atomically, first acceptance wins) or declines
- admin_offer_care_request(p_request, p_org) – manual matching by platform admins
- admin_list_care_requests(p_status) – admin matching queue (no recipient names/addresses)
- match_care_request(p_request) – internal rule-based matching (not client-callable)

## 4. Security
- RLS on both tables; NO client INSERT/UPDATE/DELETE grants – every change goes through functions.
- Requesters (recipient managers/viewers, creator) see their requests.
- Providers see only requests offered to or assigned to them; recipient name/address stay hidden
  until a booking exists (protected by the existing care_recipients policy).
- Platform admins see requests for manual matching.

## 5. Rollback
Additive. The new tables can be ignored by the app; bookings keep working without them.
*/

CREATE TABLE IF NOT EXISTS care_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid REFERENCES care_recipients(id) ON DELETE CASCADE,
  category_id uuid REFERENCES service_categories(id) ON DELETE RESTRICT,
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  requirements text[] NOT NULL DEFAULT '{}' CHECK (cardinality(requirements) <= 20),
  preferred_date date,
  time_from time,
  time_to time,
  duration_minutes int CHECK (duration_minutes IS NULL OR duration_minutes BETWEEN 30 AND 600),
  frequency text NOT NULL DEFAULT 'once' CHECK (frequency IN ('once','weekly','biweekly','monthly')),
  postal_code text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  source text NOT NULL CHECK (source IN ('web','family_portal','senior_portal','voice','api')),
  source_reference text,
  ai_extraction jsonb,
  confirmation_status text NOT NULL DEFAULT 'pending' CHECK (confirmation_status IN ('pending','confirmed','declined')),
  matching_status text NOT NULL DEFAULT 'unmatched' CHECK (matching_status IN ('unmatched','offered','accepted','no_match','cancelled')),
  organization_id uuid REFERENCES organizations(id) ON DELETE RESTRICT,
  booking_id uuid UNIQUE REFERENCES bookings(id) ON DELETE SET NULL,
  created_by uuid DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE SET NULL,
  confirmed_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (time_from IS NULL OR time_to IS NULL OR time_to > time_from),
  UNIQUE (source, source_reference)
);
CREATE INDEX IF NOT EXISTS care_requests_recipient_idx ON care_requests(recipient_id);
CREATE INDEX IF NOT EXISTS care_requests_created_by_idx ON care_requests(created_by);
CREATE INDEX IF NOT EXISTS care_requests_matching_idx ON care_requests(matching_status, created_at DESC);
CREATE INDEX IF NOT EXISTS care_requests_org_idx ON care_requests(organization_id);

CREATE TABLE IF NOT EXISTS care_request_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES care_requests(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'offered' CHECK (status IN ('offered','accepted','declined','withdrawn')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  responded_by uuid REFERENCES profiles(id) ON DELETE SET NULL,
  UNIQUE (request_id, organization_id)
);
CREATE INDEX IF NOT EXISTS care_request_offers_org_idx ON care_request_offers(organization_id, status);

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'bookings_requested_by_fkey'
             AND confdeltype = 'c') THEN
    ALTER TABLE bookings DROP CONSTRAINT bookings_requested_by_fkey;
    ALTER TABLE bookings ADD CONSTRAINT bookings_requested_by_fkey
      FOREIGN KEY (requested_by) REFERENCES profiles(id) ON DELETE SET NULL;
  END IF;
END $$;
ALTER TABLE bookings ALTER COLUMN requested_by DROP NOT NULL;

CREATE OR REPLACE FUNCTION is_care_request_party(p_request uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM care_requests r WHERE r.id = p_request AND (
    r.created_by = auth.uid()
    OR (r.recipient_id IS NOT NULL AND can_access_recipient(r.recipient_id))));
$$;
CREATE OR REPLACE FUNCTION org_admin_has_offer(p_request uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM care_request_offers o WHERE o.request_id = p_request AND is_org_admin(o.organization_id));
$$;
REVOKE EXECUTE ON FUNCTION is_care_request_party(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION org_admin_has_offer(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION is_care_request_party(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION org_admin_has_offer(uuid) TO authenticated;

ALTER TABLE care_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE care_request_offers ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON care_requests TO authenticated;
GRANT SELECT ON care_request_offers TO authenticated;

DROP POLICY IF EXISTS "Parties, offered providers and admins read requests" ON care_requests;
CREATE POLICY "Parties, offered providers and admins read requests" ON care_requests FOR SELECT TO authenticated
USING (
  is_care_request_party(id)
  OR (organization_id IS NOT NULL AND is_org_admin(organization_id))
  OR org_admin_has_offer(id)
  OR is_platform_admin()
);

DROP POLICY IF EXISTS "Providers, requesters and admins read offers" ON care_request_offers;
CREATE POLICY "Providers, requesters and admins read offers" ON care_request_offers FOR SELECT TO authenticated
USING (is_org_admin(organization_id) OR is_care_request_party(request_id) OR is_platform_admin());

CREATE OR REPLACE FUNCTION touch_updated_at()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END;
$$;
REVOKE EXECUTE ON FUNCTION touch_updated_at() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS care_requests_touch ON care_requests;
CREATE TRIGGER care_requests_touch BEFORE UPDATE ON care_requests
FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE OR REPLACE FUNCTION match_care_request(p_request uuid)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r care_requests%ROWTYPE; v_count int;
BEGIN
  SELECT * INTO r FROM care_requests WHERE id = p_request FOR UPDATE;
  IF r.id IS NULL OR r.confirmation_status <> 'confirmed'
     OR r.matching_status NOT IN ('unmatched','no_match') OR r.category_id IS NULL THEN
    RETURN 0;
  END IF;
  INSERT INTO care_request_offers (request_id, organization_id)
  SELECT r.id, o.id
  FROM organizations o
  JOIN provider_services ps ON ps.organization_id = o.id AND ps.category_id = r.category_id AND ps.active
  WHERE o.status = 'active'
    AND (
      (r.city <> '' AND (lower(o.city) = lower(r.city) OR o.service_area ILIKE '%' || r.city || '%'))
      OR (r.postal_code <> '' AND (o.postal_code = r.postal_code OR o.service_area ILIKE '%' || r.postal_code || '%'))
    )
  ORDER BY (r.postal_code <> '' AND o.postal_code = r.postal_code) DESC, ps.price_per_hour ASC, o.created_at
  LIMIT 5
  ON CONFLICT (request_id, organization_id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  UPDATE care_requests SET matching_status = CASE WHEN v_count > 0 THEN 'offered' ELSE 'no_match' END
  WHERE id = r.id;
  PERFORM log_audit('care_request.matched', 'care_request', r.id, NULL, jsonb_build_object('offers', v_count));
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION match_care_request(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION create_care_request(
  p_recipient uuid, p_category uuid, p_description text, p_preferred_date date,
  p_time_from time, p_time_to time, p_duration int, p_frequency text, p_requirements text[], p_source text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid; v_postal text; v_city text; v_recent int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_source NOT IN ('web','family_portal','senior_portal') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  IF p_recipient IS NULL OR NOT can_manage_recipient(p_recipient) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF NOT EXISTS (SELECT 1 FROM service_categories WHERE id = p_category) THEN RAISE EXCEPTION 'Invalid category'; END IF;
  IF p_preferred_date IS NULL OR p_preferred_date < current_date OR p_preferred_date > current_date + 365 THEN
    RAISE EXCEPTION 'Invalid date';
  END IF;
  IF p_time_from IS NULL OR p_time_to IS NULL OR p_time_to <= p_time_from THEN RAISE EXCEPTION 'Invalid time'; END IF;
  IF p_duration IS NULL OR p_duration NOT BETWEEN 30 AND 600 THEN RAISE EXCEPTION 'Invalid duration'; END IF;
  IF coalesce(p_frequency, 'once') NOT IN ('once','weekly','biweekly','monthly') THEN RAISE EXCEPTION 'Invalid frequency'; END IF;
  IF cardinality(coalesce(p_requirements, '{}')) > 20 THEN RAISE EXCEPTION 'Too many requirements'; END IF;

  SELECT count(*) INTO v_recent FROM care_requests
  WHERE created_by = auth.uid() AND created_at > now() - interval '1 day';
  IF v_recent >= 20 THEN RAISE EXCEPTION 'Rate limit'; END IF;

  SELECT postal_code, city INTO v_postal, v_city FROM care_recipients WHERE id = p_recipient;

  INSERT INTO care_requests (recipient_id, category_id, description, requirements, preferred_date,
    time_from, time_to, duration_minutes, frequency, postal_code, city, source,
    confirmation_status, confirmed_by, confirmed_at, created_by)
  VALUES (p_recipient, p_category, left(coalesce(p_description, ''), 2000),
    (SELECT coalesce(array_agg(left(x, 120)), '{}') FROM unnest(coalesce(p_requirements, '{}')) x),
    p_preferred_date, p_time_from, p_time_to, p_duration, coalesce(p_frequency, 'once'),
    coalesce(v_postal, ''), coalesce(v_city, ''), p_source,
    'confirmed', auth.uid(), now(), auth.uid())
  RETURNING id INTO v_id;

  PERFORM log_audit('care_request.created', 'care_request', v_id, NULL, jsonb_build_object('source', p_source));
  PERFORM match_care_request(v_id);
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION create_care_request(uuid, uuid, text, date, time, time, int, text, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION create_care_request(uuid, uuid, text, date, time, time, int, text, text[], text) TO authenticated;

CREATE OR REPLACE FUNCTION confirm_care_request(p_request uuid, p_confirm boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r care_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM care_requests WHERE id = p_request FOR UPDATE;
  IF r.id IS NULL OR r.recipient_id IS NULL OR NOT can_manage_recipient(r.recipient_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF r.confirmation_status <> 'pending' THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  UPDATE care_requests SET
    confirmation_status = CASE WHEN p_confirm THEN 'confirmed' ELSE 'declined' END,
    matching_status = CASE WHEN p_confirm THEN matching_status ELSE 'cancelled' END,
    confirmed_by = auth.uid(), confirmed_at = now()
  WHERE id = p_request;
  PERFORM log_audit(CASE WHEN p_confirm THEN 'care_request.confirmed' ELSE 'care_request.declined' END,
    'care_request', p_request, NULL, '{}'::jsonb);
  IF p_confirm THEN PERFORM match_care_request(p_request); END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION confirm_care_request(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION confirm_care_request(uuid, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION cancel_care_request(p_request uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r care_requests%ROWTYPE;
BEGIN
  SELECT * INTO r FROM care_requests WHERE id = p_request FOR UPDATE;
  IF r.id IS NULL OR NOT (r.created_by = auth.uid()
     OR (r.recipient_id IS NOT NULL AND can_manage_recipient(r.recipient_id))) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF r.matching_status IN ('accepted','cancelled') THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  UPDATE care_requests SET matching_status = 'cancelled' WHERE id = p_request;
  UPDATE care_request_offers SET status = 'withdrawn', responded_at = now()
  WHERE request_id = p_request AND status = 'offered';
  PERFORM log_audit('care_request.cancelled', 'care_request', p_request, NULL, '{}'::jsonb);
END;
$$;
REVOKE EXECUTE ON FUNCTION cancel_care_request(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION cancel_care_request(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION respond_to_care_request_offer(p_offer uuid, p_accept boolean, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o care_request_offers%ROWTYPE; r care_requests%ROWTYPE; v_booking uuid; v_note text := left(coalesce(p_note, ''), 1000);
BEGIN
  SELECT * INTO o FROM care_request_offers WHERE id = p_offer FOR UPDATE;
  IF o.id IS NULL OR NOT is_org_admin(o.organization_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF o.status <> 'offered' THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  SELECT * INTO r FROM care_requests WHERE id = o.request_id FOR UPDATE;

  IF NOT p_accept THEN
    UPDATE care_request_offers SET status = 'declined', note = v_note, responded_at = now(), responded_by = auth.uid()
    WHERE id = o.id;
    IF r.matching_status = 'offered' AND NOT EXISTS (
      SELECT 1 FROM care_request_offers WHERE request_id = r.id AND status = 'offered') THEN
      UPDATE care_requests SET matching_status = 'no_match' WHERE id = r.id;
    END IF;
    PERFORM log_audit('care_request.offer_declined', 'care_request', r.id, o.organization_id, '{}'::jsonb);
    RETURN NULL;
  END IF;

  IF r.matching_status <> 'offered' OR r.booking_id IS NOT NULL OR r.confirmation_status <> 'confirmed' THEN
    RAISE EXCEPTION 'No longer available';
  END IF;
  IF r.recipient_id IS NULL OR r.category_id IS NULL OR r.preferred_date IS NULL
     OR r.time_from IS NULL OR r.time_to IS NULL OR r.duration_minutes IS NULL THEN
    RAISE EXCEPTION 'Request incomplete';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = o.organization_id AND status = 'active') THEN
    RAISE EXCEPTION 'Organization not verified';
  END IF;

  INSERT INTO bookings (recipient_id, organization_id, category_id, requested_by, frequency,
    preferred_date, time_from, time_to, duration_minutes, notes, status, provider_note)
  VALUES (r.recipient_id, o.organization_id, r.category_id, r.created_by, r.frequency,
    r.preferred_date, r.time_from, r.time_to, r.duration_minutes, r.description, 'confirmed', v_note)
  RETURNING id INTO v_booking;
  PERFORM log_booking_event(v_booking, 'confirmed', v_note);

  UPDATE care_requests SET matching_status = 'accepted', organization_id = o.organization_id, booking_id = v_booking
  WHERE id = r.id;
  UPDATE care_request_offers SET status = 'accepted', note = v_note, responded_at = now(), responded_by = auth.uid()
  WHERE id = o.id;
  UPDATE care_request_offers SET status = 'withdrawn', responded_at = now()
  WHERE request_id = r.id AND id <> o.id AND status = 'offered';
  PERFORM log_audit('care_request.accepted', 'care_request', r.id, o.organization_id,
    jsonb_build_object('booking_id', v_booking));
  RETURN v_booking;
END;
$$;
REVOKE EXECUTE ON FUNCTION respond_to_care_request_offer(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION respond_to_care_request_offer(uuid, boolean, text) TO authenticated;

CREATE OR REPLACE FUNCTION admin_offer_care_request(p_request uuid, p_org uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r care_requests%ROWTYPE;
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT * INTO r FROM care_requests WHERE id = p_request FOR UPDATE;
  IF r.id IS NULL OR r.confirmation_status <> 'confirmed' OR r.matching_status NOT IN ('unmatched','offered','no_match') THEN
    RAISE EXCEPTION 'Invalid transition';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations o JOIN provider_services ps ON ps.organization_id = o.id
    WHERE o.id = p_org AND o.status = 'active' AND ps.category_id = r.category_id AND ps.active) THEN
    RAISE EXCEPTION 'Provider does not offer this service';
  END IF;
  INSERT INTO care_request_offers (request_id, organization_id) VALUES (r.id, p_org)
  ON CONFLICT (request_id, organization_id) DO UPDATE SET status = 'offered', responded_at = NULL, responded_by = NULL, note = ''
    WHERE care_request_offers.status IN ('declined','withdrawn');
  UPDATE care_requests SET matching_status = 'offered' WHERE id = r.id;
  PERFORM log_audit('care_request.offered_by_admin', 'care_request', r.id, p_org, '{}'::jsonb);
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_offer_care_request(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_offer_care_request(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION admin_list_care_requests(p_status text)
RETURNS TABLE (id uuid, created_at timestamptz, source text, category_name text, category_id uuid,
  postal_code text, city text, preferred_date date, confirmation_status text, matching_status text,
  offers_open bigint, offers_declined bigint, provider_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN QUERY
  SELECT r.id, r.created_at, r.source, c.name, r.category_id, r.postal_code, r.city, r.preferred_date,
    r.confirmation_status, r.matching_status,
    (SELECT count(*) FROM care_request_offers x WHERE x.request_id = r.id AND x.status = 'offered'),
    (SELECT count(*) FROM care_request_offers x WHERE x.request_id = r.id AND x.status = 'declined'),
    o.name
  FROM care_requests r
  LEFT JOIN service_categories c ON c.id = r.category_id
  LEFT JOIN organizations o ON o.id = r.organization_id
  WHERE p_status IS NULL OR r.matching_status = p_status
  ORDER BY r.created_at DESC
  LIMIT 200;
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_list_care_requests(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_list_care_requests(text) TO authenticated;

-- ===== 20261121111300_privacy_foundations.sql =====
/*
# Privacy foundations: consents, retention, data export, account deletion, helper data minimization

## Plain-English summary
Adds the technical building blocks for GDPR obligations that a privacy policy alone cannot fulfil:
explicit, versioned and revocable consent records; documented retention rules that are enforced by
a daily cleanup job; a self-service data export (Art. 15/20); a self-service account deletion with
anonymization (Art. 17) that keeps provider records required by law; and limits on how long
helpers can see customer addresses and phone numbers.

## 1. New tables
- `consents` – append-only consent history (user, optional care recipient, consent_type, granted,
  policy_version, source, recorded_by, created_at). The latest row per type is the current state.
- `retention_policies` – one row per data category (retention_days, auto_delete, legal_basis,
  description). Publicly readable for transparency, changeable only by platform admins.

## 2. Modified tables
- `care_recipients.created_by` becomes nullable with ON DELETE SET NULL (was NOT NULL + CASCADE),
  so deleting a family account no longer deletes (or blocks on) records that providers must retain.

## 3. Functions
- record_consent(p_type, p_granted, p_version, p_recipient, p_source)
- export_my_data() – JSON export of everything stored about / by the caller; audited
- delete_my_account() – anonymizes and deletes the caller's account; audited
- admin_update_retention(p_category, p_days) – platform admins only; audited
- apply_retention_policies() – internal; scheduled daily via pg_cron at 03:15
- get_my_assignments() – now hides address, phone and notes once a visit is older than the
  `helper_address_access` retention window, and returns nothing for teams the helper has left.
  New column `details_hidden`.
- admin_overview() – adds care request counts.

## 4. Security
- RLS on both new tables. consents: own rows or rows for recipients the caller manages;
  no direct writes. retention_policies: SELECT for everyone (no personal data), no direct writes.

## 5. Rollback
Additive. Unschedule the job with `SELECT cron.unschedule('apply-retention-policies')`.
*/

CREATE TABLE IF NOT EXISTS consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_id uuid REFERENCES care_recipients(id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (consent_type IN ('terms','privacy_policy','health_data','ai_processing','voice_recording','proactive_contact','marketing')),
  granted boolean NOT NULL,
  policy_version text NOT NULL DEFAULT '1.0',
  source text NOT NULL DEFAULT 'web' CHECK (source IN ('web','senior_portal','voice','paper')),
  recorded_by uuid DEFAULT auth.uid() REFERENCES profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS consents_user_idx ON consents(user_id, consent_type, created_at DESC);
CREATE INDEX IF NOT EXISTS consents_recipient_idx ON consents(recipient_id, consent_type, created_at DESC);
ALTER TABLE consents ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON consents TO authenticated;
DROP POLICY IF EXISTS "Own consents or managed recipients" ON consents;
CREATE POLICY "Own consents or managed recipients" ON consents FOR SELECT TO authenticated
USING (user_id = auth.uid() OR (recipient_id IS NOT NULL AND can_manage_recipient(recipient_id)));

CREATE TABLE IF NOT EXISTS retention_policies (
  data_category text PRIMARY KEY,
  retention_days int NOT NULL CHECK (retention_days BETWEEN 1 AND 3650),
  auto_delete boolean NOT NULL DEFAULT true,
  legal_basis text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE retention_policies ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON retention_policies TO anon, authenticated;
DROP POLICY IF EXISTS "Retention rules are public documentation" ON retention_policies;
CREATE POLICY "Retention rules are public documentation" ON retention_policies FOR SELECT TO anon, authenticated
USING (true);

INSERT INTO retention_policies (data_category, retention_days, auto_delete, legal_basis, description) VALUES
 ('helper_address_access', 2, false, 'Art. 5 Abs. 1 lit. c DSGVO (Datenminimierung)', 'Helfer sehen Adresse, Telefon und Hinweise nur bis zu dieser Anzahl Tage nach einem Einsatz.'),
 ('recipient_invites', 30, true, 'Art. 5 Abs. 1 lit. e DSGVO (Speicherbegrenzung)', 'Abgelaufene oder eingelöste Einladungscodes werden nach dieser Frist gelöscht.'),
 ('closed_care_requests', 365, true, 'Art. 5 Abs. 1 lit. e DSGVO', 'Abgebrochene oder nicht vermittelte Anfragen ohne Auftrag werden nach dieser Frist gelöscht.'),
 ('audit_logs', 1095, true, 'Art. 5 Abs. 2 DSGVO (Rechenschaftspflicht)', 'Sicherheitsprotokolle werden nach dieser Frist gelöscht.'),
 ('service_records', 3650, false, '§ 147 AO / § 257 HGB (Aufbewahrungspflichten des Anbieters)', 'Leistungsnachweise bleiben für Anbieter erhalten; Löschung erfolgt nicht automatisch.')
ON CONFLICT (data_category) DO NOTHING;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'care_recipients_created_by_fkey' AND confdeltype = 'c') THEN
    ALTER TABLE care_recipients DROP CONSTRAINT care_recipients_created_by_fkey;
    ALTER TABLE care_recipients ADD CONSTRAINT care_recipients_created_by_fkey
      FOREIGN KEY (created_by) REFERENCES profiles(id) ON DELETE SET NULL;
  END IF;
END $$;
ALTER TABLE care_recipients ALTER COLUMN created_by DROP NOT NULL;

CREATE OR REPLACE FUNCTION record_consent(p_type text, p_granted boolean, p_version text, p_recipient uuid, p_source text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_type NOT IN ('terms','privacy_policy','health_data','ai_processing','voice_recording','proactive_contact','marketing') THEN
    RAISE EXCEPTION 'Invalid consent type';
  END IF;
  IF coalesce(p_source, 'web') NOT IN ('web','senior_portal') THEN RAISE EXCEPTION 'Invalid source'; END IF;
  IF p_recipient IS NOT NULL AND NOT can_manage_recipient(p_recipient) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  INSERT INTO consents (user_id, recipient_id, consent_type, granted, policy_version, source, recorded_by)
  VALUES (auth.uid(), p_recipient, p_type, p_granted, left(coalesce(nullif(p_version, ''), '1.0'), 20), coalesce(p_source, 'web'), auth.uid())
  RETURNING id INTO v_id;
  PERFORM log_audit(CASE WHEN p_granted THEN 'consent.granted' ELSE 'consent.revoked' END, 'consent', v_id, NULL,
    jsonb_build_object('type', p_type, 'recipient_id', p_recipient));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION record_consent(text, boolean, text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION record_consent(text, boolean, text, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION export_my_data()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  WITH recs AS (
    SELECT cr.* FROM care_recipients cr WHERE cr.created_by = v_uid
      OR EXISTS (SELECT 1 FROM recipient_access ra WHERE ra.recipient_id = cr.id AND ra.user_id = v_uid)
  ), bks AS (
    SELECT b.* FROM bookings b WHERE b.requested_by = v_uid OR b.recipient_id IN (SELECT id FROM recs)
  )
  SELECT jsonb_build_object(
    'exported_at', now(),
    'account', (SELECT jsonb_build_object('id', p.id, 'email', u.email, 'full_name', p.full_name, 'phone', p.phone,
       'account_type', p.account_type, 'created_at', p.created_at)
       FROM profiles p JOIN auth.users u ON u.id = p.id WHERE p.id = v_uid),
    'consents', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at) FROM consents c WHERE c.user_id = v_uid), '[]'),
    'organization_memberships', coalesce((SELECT jsonb_agg(jsonb_build_object('organization', o.name, 'role', m.role, 'since', m.created_at))
       FROM organization_members m JOIN organizations o ON o.id = m.organization_id WHERE m.user_id = v_uid), '[]'),
    'care_recipients', coalesce((SELECT jsonb_agg(to_jsonb(r)) FROM recs r), '[]'),
    'recipient_access', coalesce((SELECT jsonb_agg(jsonb_build_object('recipient_id', ra.recipient_id, 'permission', ra.permission, 'since', ra.created_at))
       FROM recipient_access ra WHERE ra.user_id = v_uid), '[]'),
    'care_requests', coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM care_requests q
       WHERE q.created_by = v_uid OR q.recipient_id IN (SELECT id FROM recs)), '[]'),
    'bookings', coalesce((SELECT jsonb_agg(to_jsonb(b)) FROM bks b), '[]'),
    'appointments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'booking_id', a.booking_id, 'starts_at', a.starts_at,
       'ends_at', a.ends_at, 'status', a.status)) FROM appointments a
       WHERE a.booking_id IN (SELECT id FROM bks) OR a.helper_id = v_uid), '[]'),
    'service_records', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'appointment_id', s.appointment_id, 'started_at', s.started_at,
       'ended_at', s.ended_at, 'tasks', s.tasks, 'notes', s.notes, 'status', s.status))
       FROM service_records s JOIN appointments a ON a.id = s.appointment_id
       WHERE s.helper_id = v_uid OR (s.status = 'released' AND a.booking_id IN (SELECT id FROM bks))), '[]'),
    'activity_log', coalesce((SELECT jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'entity', l.entity_type))
       FROM audit_logs l WHERE l.actor_id = v_uid), '[]')
  ) INTO v;
  PERFORM log_audit('privacy.data_exported', 'profile', v_uid, NULL, '{}'::jsonb);
  RETURN v;
END;
$$;
REVOKE EXECUTE ON FUNCTION export_my_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION export_my_data() TO authenticated;

CREATE OR REPLACE FUNCTION delete_my_account()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); rec record; v_heir uuid; v_deleted int := 0; v_kept int := 0; v_transferred int := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF EXISTS (SELECT 1 FROM organization_members WHERE user_id = v_uid AND role = 'owner') THEN
    RAISE EXCEPTION 'Organization owner';
  END IF;

  UPDATE care_requests SET matching_status = 'cancelled'
  WHERE created_by = v_uid AND matching_status NOT IN ('accepted','cancelled');
  UPDATE care_request_offers SET status = 'withdrawn', responded_at = now()
  WHERE status = 'offered' AND request_id IN (SELECT id FROM care_requests WHERE created_by = v_uid AND matching_status = 'cancelled');

  FOR rec IN SELECT id FROM care_recipients WHERE created_by = v_uid FOR UPDATE LOOP
    SELECT user_id INTO v_heir FROM recipient_access
    WHERE recipient_id = rec.id AND permission = 'manage' AND user_id <> v_uid ORDER BY created_at LIMIT 1;
    IF v_heir IS NOT NULL THEN
      UPDATE care_recipients SET created_by = v_heir WHERE id = rec.id;
      DELETE FROM recipient_access WHERE recipient_id = rec.id AND user_id = v_heir;
      v_transferred := v_transferred + 1;
    ELSIF EXISTS (SELECT 1 FROM bookings WHERE recipient_id = rec.id) THEN
      UPDATE care_recipients SET created_by = NULL WHERE id = rec.id;
      v_kept := v_kept + 1;
    ELSE
      DELETE FROM care_recipients WHERE id = rec.id;
      v_deleted := v_deleted + 1;
    END IF;
  END LOOP;

  UPDATE appointments SET helper_id = NULL, status = 'scheduled'
  WHERE helper_id = v_uid AND status = 'assigned' AND starts_at > now();

  PERFORM log_audit('account.deleted', 'profile', v_uid, NULL, jsonb_build_object(
    'recipients_deleted', v_deleted, 'recipients_kept_for_provider_retention', v_kept, 'recipients_transferred', v_transferred));
  UPDATE profiles SET full_name = 'Gelöschtes Konto', phone = '' WHERE id = v_uid;
  DELETE FROM auth.users WHERE id = v_uid;
END;
$$;
REVOKE EXECUTE ON FUNCTION delete_my_account() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION delete_my_account() TO authenticated;

CREATE OR REPLACE FUNCTION admin_update_retention(p_category text, p_days int)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old int;
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 3650 THEN RAISE EXCEPTION 'Invalid value'; END IF;
  SELECT retention_days INTO v_old FROM retention_policies WHERE data_category = p_category FOR UPDATE;
  IF v_old IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  UPDATE retention_policies SET retention_days = p_days, updated_at = now() WHERE data_category = p_category;
  PERFORM log_audit('retention.updated', 'retention_policy', NULL, NULL,
    jsonb_build_object('category', p_category, 'from', v_old, 'to', p_days));
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_update_retention(text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_update_retention(text, int) TO authenticated;

CREATE OR REPLACE FUNCTION retention_days_for(p_category text, p_default int)
RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT retention_days FROM retention_policies WHERE data_category = p_category), p_default);
$$;
REVOKE EXECUTE ON FUNCTION retention_days_for(text, int) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION apply_retention_policies()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_inv int := 0; v_req int := 0; v_log int := 0;
BEGIN
  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'recipient_invites') THEN
    DELETE FROM recipient_invites
    WHERE coalesce(used_at, expires_at) < now() - make_interval(days => retention_days_for('recipient_invites', 30));
    GET DIAGNOSTICS v_inv = ROW_COUNT;
  END IF;
  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'closed_care_requests') THEN
    DELETE FROM care_requests
    WHERE booking_id IS NULL AND matching_status IN ('cancelled','no_match')
      AND updated_at < now() - make_interval(days => retention_days_for('closed_care_requests', 365));
    GET DIAGNOSTICS v_req = ROW_COUNT;
  END IF;
  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'audit_logs') THEN
    DELETE FROM audit_logs WHERE created_at < now() - make_interval(days => retention_days_for('audit_logs', 1095));
    GET DIAGNOSTICS v_log = ROW_COUNT;
  END IF;
  INSERT INTO audit_logs (actor_id, action, entity_type, details)
  VALUES (NULL, 'retention.applied', 'system', jsonb_build_object('invites', v_inv, 'care_requests', v_req, 'audit_logs', v_log));
  RETURN jsonb_build_object('invites', v_inv, 'care_requests', v_req, 'audit_logs', v_log);
END;
$$;
REVOKE EXECUTE ON FUNCTION apply_retention_policies() FROM PUBLIC, anon, authenticated;

CREATE EXTENSION IF NOT EXISTS pg_cron;
DO $$ BEGIN
  PERFORM cron.schedule('apply-retention-policies', '15 3 * * *', 'SELECT public.apply_retention_policies()');
END $$;

DROP FUNCTION IF EXISTS get_my_assignments();
CREATE FUNCTION get_my_assignments()
RETURNS TABLE (
  appointment_id uuid, starts_at timestamptz, ends_at timestamptz, appointment_status text,
  service_name text, organization_name text, recipient_name text, recipient_street text,
  recipient_postal_code text, recipient_city text, recipient_phone text, booking_notes text,
  record_status text, record_comment text, details_hidden boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH base AS (
    SELECT a.*, b.notes AS b_notes, b.category_id, b.recipient_id,
      (a.ends_at < now() - make_interval(days => retention_days_for('helper_address_access', 2))) AS old_visit
    FROM appointments a JOIN bookings b ON b.id = a.booking_id
    WHERE a.helper_id = auth.uid() AND a.status <> 'cancelled'
      AND EXISTS (SELECT 1 FROM organization_members m WHERE m.organization_id = a.organization_id AND m.user_id = auth.uid())
  )
  SELECT x.id, x.starts_at, x.ends_at, x.status, sc.name, o.name, cr.full_name,
    CASE WHEN h.hide THEN '' ELSE cr.street END,
    CASE WHEN h.hide THEN '' ELSE cr.postal_code END,
    cr.city,
    CASE WHEN h.hide THEN '' ELSE cr.phone END,
    CASE WHEN h.hide THEN '' ELSE x.b_notes END,
    sr.status, sr.provider_comment, h.hide
  FROM base x
  JOIN care_recipients cr ON cr.id = x.recipient_id
  JOIN service_categories sc ON sc.id = x.category_id
  JOIN organizations o ON o.id = x.organization_id
  LEFT JOIN service_records sr ON sr.appointment_id = x.id
  CROSS JOIN LATERAL (SELECT (x.old_visit AND coalesce(sr.status, '') <> 'returned') AS hide) h
  ORDER BY x.starts_at;
$$;
REVOKE EXECUTE ON FUNCTION get_my_assignments() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION get_my_assignments() TO authenticated;

CREATE OR REPLACE FUNCTION admin_overview()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  RETURN jsonb_build_object(
    'accounts', (SELECT count(*) FROM profiles),
    'families', (SELECT count(*) FROM profiles WHERE account_type = 'family'),
    'providers_active', (SELECT count(*) FROM organizations WHERE status = 'active'),
    'providers_pending', (SELECT count(*) FROM organizations WHERE status = 'pending'),
    'providers_suspended', (SELECT count(*) FROM organizations WHERE status = 'suspended'),
    'helpers', (SELECT count(DISTINCT user_id) FROM organization_members WHERE role = 'helper'),
    'bookings_open', (SELECT count(*) FROM bookings WHERE status IN ('requested','confirmed')),
    'bookings_completed', (SELECT count(*) FROM bookings WHERE status = 'completed'),
    'appointments_next_7_days', (SELECT count(*) FROM appointments
      WHERE status IN ('scheduled','assigned') AND starts_at BETWEEN now() AND now() + interval '7 days'),
    'requests_open', (SELECT count(*) FROM care_requests WHERE matching_status IN ('unmatched','offered')),
    'requests_no_match', (SELECT count(*) FROM care_requests WHERE matching_status = 'no_match'),
    'requests_accepted', (SELECT count(*) FROM care_requests WHERE matching_status = 'accepted')
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION admin_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION admin_overview() TO authenticated;

-- ===== 20261121115725_fix_offer_response_lock_order.sql =====
/*
# Fix lock ordering in respond_to_care_request_offer

1. Problem
- The function locked the offer row first and the care request second, while the
  accepting provider then updates the other providers' offers. Two providers accepting
  at the same time could deadlock (each holding a lock the other needs). Postgres would
  abort one with a deadlock error after ~1s: still only one booking, but an unclear error.

2. Fix
- Lock order is now: care request -> all its offers (in id order) -> work.
  This is the same order used by cancel_care_request, admin_offer_care_request and
  match_care_request, so concurrent calls queue up instead of deadlocking.
- The loser now receives the clear 'No longer available' error.

3. Security
- Unchanged: caller must be an admin of the offer's organization, organization must be
  active (verified), request must still be open. EXECUTE remains authenticated-only.
*/

CREATE OR REPLACE FUNCTION public.respond_to_care_request_offer(p_offer uuid, p_accept boolean, p_note text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_request uuid;
  o care_request_offers%ROWTYPE;
  r care_requests%ROWTYPE;
  v_booking uuid;
  v_note text := left(coalesce(p_note, ''), 1000);
BEGIN
  SELECT request_id INTO v_request FROM care_request_offers WHERE id = p_offer;
  IF v_request IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;

  SELECT * INTO r FROM care_requests WHERE id = v_request FOR UPDATE;
  PERFORM 1 FROM care_request_offers WHERE request_id = v_request ORDER BY id FOR UPDATE;
  SELECT * INTO o FROM care_request_offers WHERE id = p_offer;

  IF o.id IS NULL OR NOT is_org_admin(o.organization_id) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF o.status <> 'offered' THEN RAISE EXCEPTION 'No longer available'; END IF;

  IF NOT p_accept THEN
    UPDATE care_request_offers SET status = 'declined', note = v_note, responded_at = now(), responded_by = auth.uid()
    WHERE id = o.id;
    IF r.matching_status = 'offered' AND NOT EXISTS (
      SELECT 1 FROM care_request_offers WHERE request_id = r.id AND status = 'offered') THEN
      UPDATE care_requests SET matching_status = 'no_match' WHERE id = r.id;
    END IF;
    PERFORM log_audit('care_request.offer_declined', 'care_request', r.id, o.organization_id, '{}'::jsonb);
    RETURN NULL;
  END IF;

  IF r.matching_status <> 'offered' OR r.booking_id IS NOT NULL OR r.confirmation_status <> 'confirmed' THEN
    RAISE EXCEPTION 'No longer available';
  END IF;
  IF r.recipient_id IS NULL OR r.category_id IS NULL OR r.preferred_date IS NULL
     OR r.time_from IS NULL OR r.time_to IS NULL OR r.duration_minutes IS NULL THEN
    RAISE EXCEPTION 'Request incomplete';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = o.organization_id AND status = 'active') THEN
    RAISE EXCEPTION 'Organization not verified';
  END IF;

  INSERT INTO bookings (recipient_id, organization_id, category_id, requested_by, frequency,
    preferred_date, time_from, time_to, duration_minutes, notes, status, provider_note)
  VALUES (r.recipient_id, o.organization_id, r.category_id, r.created_by, r.frequency,
    r.preferred_date, r.time_from, r.time_to, r.duration_minutes, r.description, 'confirmed', v_note)
  RETURNING id INTO v_booking;
  PERFORM log_booking_event(v_booking, 'confirmed', v_note);

  UPDATE care_requests SET matching_status = 'accepted', organization_id = o.organization_id, booking_id = v_booking
  WHERE id = r.id;
  UPDATE care_request_offers SET status = 'accepted', note = v_note, responded_at = now(), responded_by = auth.uid()
  WHERE id = o.id;
  UPDATE care_request_offers SET status = 'withdrawn', responded_at = now()
  WHERE request_id = r.id AND id <> o.id AND status = 'offered';
  PERFORM log_audit('care_request.accepted', 'care_request', r.id, o.organization_id,
    jsonb_build_object('booking_id', v_booking));
  RETURN v_booking;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.respond_to_care_request_offer(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_care_request_offer(uuid, boolean, text) TO authenticated;


-- ===== 20261121115812_revoke_unused_table_write_privileges.sql =====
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


-- ===== 20261121120500_fix_audit_log_on_cascading_deletes.sql =====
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

-- ===== 20261121121649_feature_flags_and_platform_events.sql =====
/*
# Feature flags and internal platform event log

1. New Tables
- `feature_flags`: switches for unfinished modules.
  - `key` (text, pk), `enabled` (bool), `maturity` (live | beta | demo | planned),
    `label`, `description`, `updated_at`, `updated_by`.
  - Modules with maturity `planned` cannot be switched on (nothing behind them yet).
- `platform_events`: append-only outbox of domain events (versioned envelope).
  - `id` (uuid, event id), `event_type`, `version`, `entity_type`, `entity_id`,
    `organization_id` (tenant routing, no FK so history survives deletes),
    `occurred_at`, `dedupe_key` (unique -> duplicate events are impossible),
    `data` (ids / statuses only, never names, addresses, phone numbers or notes),
    delivery bookkeeping: `delivery_status`, `attempts`, `last_error`, `delivered_at`, `locked_until`.

2. Event producers (database triggers, backend is the source of truth)
- care_requests: request.created, request.withdrawn, request.accepted
- care_request_offers: request.offered, request.declined
- bookings: booking.created
- appointments: appointment.scheduled, appointment.changed, helper.assigned, visit.completed
- organizations: provider.approved, provider.suspended
- Reserved in the catalog (no producer yet): request.expired, visit.started,
  document.uploaded and reminder.due get producers in the next migration.

3. Functions
- `feature_enabled(key)`: helper for server-side checks.
- `admin_set_feature_flag(key, enabled)`: platform admins only, audited.
- `emit_platform_event(...)`: internal only, idempotent via dedupe_key.
- `admin_list_platform_events(limit, type)`: platform admins only.
- `integration_claim_events(limit)` / `integration_ack_events(ids, ok, error)`:
  service_role only (used by the server-side integration feed). Claiming locks rows
  for 5 minutes with SKIP LOCKED, so retries and parallel consumers are safe.

4. Security
- feature_flags: RLS on, readable by everyone (non-sensitive), no client writes.
- platform_events: RLS on, no policies and no grants for anon/authenticated.
- All functions SECURITY DEFINER with fixed search_path;
 EXECUTE revoked from PUBLIC/anon.
*/

CREATE TABLE IF NOT EXISTS feature_flags (
  key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  maturity text NOT NULL DEFAULT 'planned' CHECK (maturity IN ('live','beta','demo','planned')),
  label text NOT NULL DEFAULT '',
  description text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE feature_flags ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON feature_flags FROM anon, authenticated;

GRANT SELECT ON feature_flags TO anon, authenticated;


DROP POLICY IF EXISTS "Feature flags are public" ON feature_flags;

CREATE POLICY "Feature flags are public" ON feature_flags FOR SELECT TO anon, authenticated USING (true);


INSERT INTO feature_flags (key, enabled, maturity, label, description) VALUES
  ('senior_portal', true, 'beta', 'Senioren-Bereich', 'Eigener, besonders einfacher Bereich für Seniorinnen und Senioren.'),
  ('personal_assistant', true, 'demo', 'Persönlicher Assistent', 'Wandelt freie Texte in Aufgaben um. Derzeit Demo mit festen Regeln, keine KI angebunden.'),
  ('family_assistant', true, 'beta', 'Familien-Assistent', 'Vorschläge und Aktivitätsübersicht im Familienbereich.'),
  ('recurring_tasks', true, 'beta', 'Wiederkehrende Erinnerungen', 'Erinnerungen täglich, wöchentlich oder monatlich wiederholen.'),
  ('advanced_matching', false, 'beta', 'Erweiterte Vermittlung', 'Bewertete Anbieter-Vorschläge für das Plattform-Team. Erstellt niemals selbst Buchungen.'),
  ('document_assistant', false, 'planned', 'Dokumenten-Assistent', 'Automatisches Auslesen von Dokumenten. Noch nicht verfügbar.'),
  ('voice_assistant', false, 'planned', 'Telefon-Assistent', 'Anfragen per Telefon aufnehmen. Noch nicht verfügbar.'),
  ('n8n_automation', false, 'beta', 'Automatisierung (n8n)', 'Gibt den gesicherten Ereignis-Feed für externe Automatisierung frei.')
ON CONFLICT (key) DO NOTHING;


CREATE OR REPLACE FUNCTION feature_enabled(p_key text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT enabled FROM feature_flags WHERE key = p_key), false);

$$;

REVOKE EXECUTE ON FUNCTION feature_enabled(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION feature_enabled(text) TO authenticated, service_role;


CREATE OR REPLACE FUNCTION admin_set_feature_flag(p_key text, p_enabled boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE f feature_flags%ROWTYPE;

BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized';
 END IF;

  SELECT * INTO f FROM feature_flags WHERE key = p_key FOR UPDATE;

  IF f.key IS NULL THEN RAISE EXCEPTION 'Not found';
 END IF;

  IF p_enabled AND f.maturity = 'planned' THEN RAISE EXCEPTION 'Not available';
 END IF;

  IF f.enabled = p_enabled THEN RETURN;
 END IF;

  UPDATE feature_flags SET enabled = p_enabled, updated_at = now(), updated_by = auth.uid() WHERE key = p_key;

  PERFORM log_audit('feature_flag.changed', 'feature_flag', NULL, NULL,
    jsonb_build_object('key', p_key, 'enabled', p_enabled));

END;

$$;

REVOKE EXECUTE ON FUNCTION admin_set_feature_flag(text, boolean) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION admin_set_feature_flag(text, boolean) TO authenticated;


CREATE TABLE IF NOT EXISTS platform_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL CHECK (event_type IN (
    'request.created','request.withdrawn','request.offered','request.accepted','request.declined','request.expired',
    'booking.created','appointment.scheduled','appointment.changed','helper.assigned','visit.started','visit.completed',
    'document.uploaded','reminder.due','provider.approved','provider.suspended')),
  version smallint NOT NULL DEFAULT 1,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  organization_id uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  dedupe_key text NOT NULL UNIQUE,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending','delivered','failed')),
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  delivered_at timestamptz,
  locked_until timestamptz
);

CREATE INDEX IF NOT EXISTS platform_events_pending_idx ON platform_events (occurred_at) WHERE delivery_status <> 'delivered';

CREATE INDEX IF NOT EXISTS platform_events_type_idx ON platform_events (event_type, occurred_at DESC);

ALTER TABLE platform_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON platform_events FROM anon, authenticated;


CREATE OR REPLACE FUNCTION emit_platform_event(p_type text, p_entity_type text, p_entity uuid, p_org uuid, p_data jsonb, p_dedupe text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO platform_events (event_type, entity_type, entity_id, organization_id, data, dedupe_key)
  VALUES (p_type, p_entity_type, p_entity, p_org, coalesce(p_data, '{}'::jsonb), p_dedupe)
  ON CONFLICT (dedupe_key) DO NOTHING;

$$;

REVOKE EXECUTE ON FUNCTION emit_platform_event(text, text, uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION events_from_care_requests()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM emit_platform_event('request.created', 'care_request', NEW.id, NULL,
      jsonb_build_object('source', NEW.source, 'category_id', NEW.category_id, 'preferred_date', NEW.preferred_date),
      'request.created:' || NEW.id);

  ELSIF NEW.matching_status IS DISTINCT FROM OLD.matching_status THEN
    IF NEW.matching_status = 'cancelled' THEN
      PERFORM emit_platform_event('request.withdrawn', 'care_request', NEW.id, NULL, '{}'::jsonb, 'request.withdrawn:' || NEW.id);

    ELSIF NEW.matching_status = 'accepted' THEN
      PERFORM emit_platform_event('request.accepted', 'care_request', NEW.id, NEW.organization_id,
        jsonb_build_object('booking_id', NEW.booking_id), 'request.accepted:' || NEW.id);

    END IF;

  END IF;

  RETURN NULL;

END;

$$;

DROP TRIGGER IF EXISTS care_requests_events ON care_requests;

CREATE TRIGGER care_requests_events AFTER INSERT OR UPDATE OF matching_status ON care_requests
  FOR EACH ROW EXECUTE FUNCTION events_from_care_requests();


CREATE OR REPLACE FUNCTION events_from_offers()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM emit_platform_event('request.offered', 'care_request', NEW.request_id, NEW.organization_id,
      jsonb_build_object('offer_id', NEW.id), 'request.offered:' || NEW.id);

  ELSIF NEW.status = 'declined' AND OLD.status IS DISTINCT FROM 'declined' THEN
    PERFORM emit_platform_event('request.declined', 'care_request', NEW.request_id, NEW.organization_id,
      jsonb_build_object('offer_id', NEW.id), 'request.declined:' || NEW.id);

  END IF;

  RETURN NULL;

END;

$$;

DROP TRIGGER IF EXISTS care_request_offers_events ON care_request_offers;

CREATE TRIGGER care_request_offers_events AFTER INSERT OR UPDATE OF status ON care_request_offers
  FOR EACH ROW EXECUTE FUNCTION events_from_offers();


CREATE OR REPLACE FUNCTION events_from_bookings()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM emit_platform_event('booking.created', 'booking', NEW.id, NEW.organization_id,
    jsonb_build_object('category_id', NEW.category_id, 'status', NEW.status), 'booking.created:' || NEW.id);

  RETURN NULL;

END;

$$;

DROP TRIGGER IF EXISTS bookings_events ON bookings;

CREATE TRIGGER bookings_events AFTER INSERT ON bookings FOR EACH ROW EXECUTE FUNCTION events_from_bookings();


CREATE OR REPLACE FUNCTION events_from_appointments()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM emit_platform_event('appointment.scheduled', 'appointment', NEW.id, NEW.organization_id,
      jsonb_build_object('booking_id', NEW.booking_id, 'starts_at', NEW.starts_at), 'appointment.scheduled:' || NEW.id);

    IF NEW.helper_id IS NOT NULL THEN
      PERFORM emit_platform_event('helper.assigned', 'appointment', NEW.id, NEW.organization_id,
        jsonb_build_object('helper_id', NEW.helper_id), 'helper.assigned:' || NEW.id || ':' || NEW.helper_id);

    END IF;

    RETURN NULL;

  END IF;

  IF NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.ends_at IS DISTINCT FROM OLD.ends_at
     OR (NEW.status = 'cancelled' AND OLD.status IS DISTINCT FROM 'cancelled') THEN
    PERFORM emit_platform_event('appointment.changed', 'appointment', NEW.id, NEW.organization_id,
      jsonb_build_object('starts_at', NEW.starts_at, 'status', NEW.status),
      'appointment.changed:' || NEW.id || ':' || NEW.status || ':' || extract(epoch FROM NEW.starts_at)::bigint);

  END IF;

  IF NEW.helper_id IS NOT NULL AND NEW.helper_id IS DISTINCT FROM OLD.helper_id THEN
    PERFORM emit_platform_event('helper.assigned', 'appointment', NEW.id, NEW.organization_id,
      jsonb_build_object('helper_id', NEW.helper_id), 'helper.assigned:' || NEW.id || ':' || NEW.helper_id);

  END IF;

  IF NEW.status = 'done' AND OLD.status IS DISTINCT FROM 'done' THEN
    PERFORM emit_platform_event('visit.completed', 'appointment', NEW.id, NEW.organization_id,
      '{}'::jsonb, 'visit.completed:' || NEW.id);

  END IF;

  RETURN NULL;

END;

$$;

DROP TRIGGER IF EXISTS appointments_events ON appointments;

CREATE TRIGGER appointments_events AFTER INSERT OR UPDATE ON appointments
  FOR EACH ROW EXECUTE FUNCTION events_from_appointments();


CREATE OR REPLACE FUNCTION events_from_organizations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status = 'active' THEN
      PERFORM emit_platform_event('provider.approved', 'organization', NEW.id, NEW.id, '{}'::jsonb,
        'provider.approved:' || NEW.id || ':' || gen_random_uuid());

    ELSIF NEW.status = 'suspended' THEN
      PERFORM emit_platform_event('provider.suspended', 'organization', NEW.id, NEW.id, '{}'::jsonb,
        'provider.suspended:' || NEW.id || ':' || gen_random_uuid());

    END IF;

  END IF;

  RETURN NULL;

END;

$$;

DROP TRIGGER IF EXISTS organizations_events ON organizations;

CREATE TRIGGER organizations_events AFTER UPDATE OF status ON organizations
  FOR EACH ROW EXECUTE FUNCTION events_from_organizations();


REVOKE EXECUTE ON FUNCTION events_from_care_requests() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION events_from_offers() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION events_from_bookings() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION events_from_appointments() FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION events_from_organizations() FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION admin_list_platform_events(p_limit integer, p_type text)
RETURNS TABLE (id uuid, event_type text, version smallint, entity_type text, entity_id uuid,
  organization_id uuid, organization_name text, occurred_at timestamptz, data jsonb,
  delivery_status text, attempts integer, delivered_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT is_platform_admin() THEN RAISE EXCEPTION 'Not authorized';
 END IF;

  RETURN QUERY
  SELECT e.id, e.event_type, e.version, e.entity_type, e.entity_id, e.organization_id, o.name,
         e.occurred_at, e.data, e.delivery_status, e.attempts, e.delivered_at
  FROM platform_events e LEFT JOIN organizations o ON o.id = e.organization_id
  WHERE p_type IS NULL OR p_type = '' OR e.event_type = p_type
  ORDER BY e.occurred_at DESC
  LIMIT least(greatest(coalesce(p_limit, 100), 1), 500);

END;

$$;

REVOKE EXECUTE ON FUNCTION admin_list_platform_events(integer, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION admin_list_platform_events(integer, text) TO authenticated;


CREATE OR REPLACE FUNCTION integration_claim_events(p_limit integer)
RETURNS TABLE (id uuid, type text, version smallint, occurred_at timestamptz, entity_type text,
  entity_id uuid, organization_id uuid, data jsonb, attempt integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT e.id FROM platform_events e
    WHERE e.delivery_status <> 'delivered' AND e.attempts < 10
      AND (e.locked_until IS NULL OR e.locked_until < now())
    ORDER BY e.occurred_at
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE platform_events e SET attempts = e.attempts + 1, locked_until = now() + interval '5 minutes'
  FROM picked WHERE e.id = picked.id
  RETURNING e.id, e.event_type, e.version, e.occurred_at, e.entity_type, e.entity_id, e.organization_id, e.data, e.attempts;

END;

$$;


CREATE OR REPLACE FUNCTION integration_ack_events(p_ids uuid[], p_ok boolean, p_error text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v int;

BEGIN
  UPDATE platform_events SET
    delivery_status = CASE WHEN p_ok THEN 'delivered' ELSE 'failed' END,
    delivered_at = CASE WHEN p_ok THEN now() ELSE delivered_at END,
    last_error = CASE WHEN p_ok THEN NULL ELSE left(coalesce(p_error, ''), 500) END,
    locked_until = NULL
  WHERE id = ANY(coalesce(p_ids, '{}')) AND delivery_status <> 'delivered';

  GET DIAGNOSTICS v = ROW_COUNT;

  RETURN v;

END;

$$;

REVOKE EXECUTE ON FUNCTION integration_claim_events(integer) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION integration_ack_events(uuid[], boolean, text) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION integration_claim_events(integer) TO service_role;

GRANT EXECUTE ON FUNCTION integration_ack_events(uuid[], boolean, text) TO service_role;


-- ===== 20261121121849_senior_reminders_documents_foundation.sql =====
/*
# Senior accounts, reminders and documents foundation

1. Senior accounts
- `profiles.account_type` now also allows `senior` (constraint widened, no data changed).
- `handle_new_user` accepts `senior` at sign-up.
- New column `care_recipients.self_user_id` (uuid, unique, nullable): links a person to their own
  login. Not client-writable;
 set only by `senior_setup_self`.
- `senior_setup_self(...)`: creates (once) the senior's own person record with themselves as owner.
  Requests then use the existing `create_care_request` with source `senior_portal`.
- `senior_contacts()`: names and phone numbers of family members who were given access to the
  senior's own record (nothing else).

2. Reminders (`reminders`)
- id, recipient_id (optional related person), created_by (defaults to caller), assigned_to
  (responsible person), title, notes, due_at, recurrence (none|daily|weekly|monthly),
  status (active|completed|cancelled), completed_count, last_completed_at, timestamps.
- Read: creator, responsible person, or anyone with access to the related person.
- Write: only via `save_reminder` and `set_reminder_status` (server-validated).
  Completing a recurring reminder moves it to the next date. Recurrence requires flag `recurring_tasks`.
- `emit_due_reminders()` (cron every 10 minutes) produces `reminder.due` events (ids only).

3. Documents (`documents` + private storage bucket `documents`)
- id, recipient_id, uploaded_by, category (care_contract|invoice|insurance|medical|official|other),
  title, storage_path (unique, `<recipient_id>/<file>`), mime_type, size_bytes, retention_until, created_at.
- Read: anyone with access to the person;
 `medical` documents only for people with manage rights.
- Files: private bucket, 10 MB, PDF/JPEG/PNG only. Upload only into a folder of a person you manage.
  Downloading requires a visible document row. Files can only be removed after the row was deleted.
- `register_document(...)` validates the uploaded object (owner, folder, real size and type from storage).
- `delete_document(id)` blocks deletion while `retention_until` lies in the future.
- Produces `document.uploaded` events;
 both actions are audited.

4. Privacy
- `export_my_data` now includes reminders and document metadata.
- New retention categories: reminders (365 days after closing, auto-delete), platform_events
  (90 days after delivery, auto-delete), documents (informational, no auto-delete).

5. Security
- RLS enabled on all new tables;
 no direct client writes;
 RPCs are SECURITY DEFINER with fixed
  search_path;
 EXECUTE revoked from PUBLIC and anon.
*/

DO $$ BEGIN
  ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_account_type_check;

  ALTER TABLE profiles ADD CONSTRAINT profiles_account_type_check
    CHECK (account_type IN ('family','provider','helper','senior'));

END $$;


CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_type text := coalesce(NEW.raw_user_meta_data->>'account_type', 'family');

BEGIN
  IF v_type NOT IN ('family','provider','helper','senior') THEN v_type := 'family';
 END IF;

  INSERT INTO public.profiles (id, full_name, account_type)
  VALUES (NEW.id, left(coalesce(NEW.raw_user_meta_data->>'full_name', ''), 120), v_type)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;

END;

$$;


DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='care_recipients' AND column_name='self_user_id') THEN
    ALTER TABLE care_recipients ADD COLUMN self_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

  END IF;

END $$;


CREATE OR REPLACE FUNCTION senior_setup_self(p_full_name text, p_street text, p_postal_code text, p_city text, p_phone text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;

BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated';
 END IF;

  IF NOT EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND account_type = 'senior') THEN
    RAISE EXCEPTION 'Not authorized';

  END IF;

  SELECT id INTO v_id FROM care_recipients WHERE self_user_id = auth.uid();

  IF v_id IS NOT NULL THEN RETURN v_id;
 END IF;

  IF length(trim(coalesce(p_full_name, ''))) < 2 THEN RAISE EXCEPTION 'Invalid name';
 END IF;

  IF coalesce(p_postal_code, '') !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'Invalid postal code';
 END IF;

  IF length(trim(coalesce(p_city, ''))) < 2 THEN RAISE EXCEPTION 'Invalid city';
 END IF;

  INSERT INTO care_recipients (full_name, street, postal_code, city, phone, care_level, notes, created_by, self_user_id)
  VALUES (left(trim(p_full_name), 120), left(trim(coalesce(p_street, '')), 160), p_postal_code,
          left(trim(p_city), 80), left(trim(coalesce(p_phone, '')), 40), 'none', '', auth.uid(), auth.uid())
  RETURNING id INTO v_id;

  RETURN v_id;

END;

$$;

REVOKE EXECUTE ON FUNCTION senior_setup_self(text, text, text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION senior_setup_self(text, text, text, text, text) TO authenticated;


CREATE OR REPLACE FUNCTION senior_contacts()
RETURNS TABLE (full_name text, phone text, permission text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.full_name, p.phone, ra.permission
  FROM care_recipients cr
  JOIN recipient_access ra ON ra.recipient_id = cr.id
  JOIN profiles p ON p.id = ra.user_id
  WHERE cr.self_user_id = auth.uid() AND auth.uid() IS NOT NULL
  ORDER BY p.full_name;

$$;

REVOKE EXECUTE ON FUNCTION senior_contacts() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION senior_contacts() TO authenticated;


-- Reminders ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid REFERENCES care_recipients(id) ON DELETE CASCADE,
  created_by uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  due_at timestamptz NOT NULL,
  recurrence text NOT NULL DEFAULT 'none' CHECK (recurrence IN ('none','daily','weekly','monthly')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  completed_count integer NOT NULL DEFAULT 0,
  last_completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS reminders_recipient_idx ON reminders (recipient_id);

CREATE INDEX IF NOT EXISTS reminders_created_by_idx ON reminders (created_by);

CREATE INDEX IF NOT EXISTS reminders_assigned_idx ON reminders (assigned_to);

CREATE INDEX IF NOT EXISTS reminders_due_idx ON reminders (due_at) WHERE status = 'active';

ALTER TABLE reminders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON reminders FROM anon, authenticated;

GRANT SELECT ON reminders TO authenticated;


DROP POLICY IF EXISTS "Reminders visible to involved people" ON reminders;

CREATE POLICY "Reminders visible to involved people" ON reminders FOR SELECT TO authenticated
USING (created_by = auth.uid() OR assigned_to = auth.uid()
       OR (recipient_id IS NOT NULL AND can_access_recipient(recipient_id)));


DROP TRIGGER IF EXISTS reminders_touch ON reminders;

CREATE TRIGGER reminders_touch BEFORE UPDATE ON reminders FOR EACH ROW EXECUTE FUNCTION touch_updated_at();


CREATE OR REPLACE FUNCTION save_reminder(p_id uuid, p_recipient uuid, p_title text, p_notes text,
  p_due_at timestamptz, p_recurrence text, p_assigned_to uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
 r reminders%ROWTYPE;
 v_rec text := coalesce(p_recurrence, 'none');

BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated';
 END IF;

  IF length(trim(coalesce(p_title, ''))) = 0 THEN RAISE EXCEPTION 'Invalid title';
 END IF;

  IF p_due_at IS NULL OR p_due_at > now() + interval '2 years' THEN RAISE EXCEPTION 'Invalid date';
 END IF;

  IF v_rec NOT IN ('none','daily','weekly','monthly') THEN RAISE EXCEPTION 'Invalid recurrence';
 END IF;

  IF v_rec <> 'none' AND NOT feature_enabled('recurring_tasks') THEN RAISE EXCEPTION 'Feature disabled';
 END IF;

  IF p_recipient IS NOT NULL AND NOT can_manage_recipient(p_recipient) THEN RAISE EXCEPTION 'Not authorized';
 END IF;

  IF p_assigned_to IS NOT NULL AND p_assigned_to <> auth.uid() THEN
    IF p_recipient IS NULL OR NOT (
      EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND (created_by = p_assigned_to OR self_user_id = p_assigned_to))
      OR EXISTS (SELECT 1 FROM recipient_access WHERE recipient_id = p_recipient AND user_id = p_assigned_to)
    ) THEN RAISE EXCEPTION 'Invalid assignee';
 END IF;

  END IF;


  IF p_id IS NULL THEN
    IF p_due_at < now() - interval '1 day' THEN RAISE EXCEPTION 'Invalid date';
 END IF;

    IF (SELECT count(*) FROM reminders WHERE created_by = auth.uid() AND created_at > now() - interval '1 day') >= 100 THEN
      RAISE EXCEPTION 'Rate limit';

    END IF;

    INSERT INTO reminders (recipient_id, created_by, assigned_to, title, notes, due_at, recurrence)
    VALUES (p_recipient, auth.uid(), p_assigned_to, left(trim(p_title), 160), left(coalesce(p_notes, ''), 1000), p_due_at, v_rec)
    RETURNING id INTO v_id;

    RETURN v_id;

  END IF;


  SELECT * INTO r FROM reminders WHERE id = p_id FOR UPDATE;

  IF r.id IS NULL OR NOT (r.created_by = auth.uid() OR (r.recipient_id IS NOT NULL AND can_manage_recipient(r.recipient_id))) THEN
    RAISE EXCEPTION 'Not authorized';

  END IF;

  UPDATE reminders SET recipient_id = p_recipient, assigned_to = p_assigned_to, title = left(trim(p_title), 160),
    notes = left(coalesce(p_notes, ''), 1000), due_at = p_due_at, recurrence = v_rec
  WHERE id = p_id;

  RETURN p_id;

END;

$$;

REVOKE EXECUTE ON FUNCTION save_reminder(uuid, uuid, text, text, timestamptz, text, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION save_reminder(uuid, uuid, text, text, timestamptz, text, uuid) TO authenticated;


CREATE OR REPLACE FUNCTION set_reminder_status(p_id uuid, p_status text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r reminders%ROWTYPE;
 v_next timestamptz;
 v_step interval;

BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated';
 END IF;

  IF p_status NOT IN ('active','completed','cancelled') THEN RAISE EXCEPTION 'Invalid status';
 END IF;

  SELECT * INTO r FROM reminders WHERE id = p_id FOR UPDATE;

  IF r.id IS NULL OR NOT (r.created_by = auth.uid() OR r.assigned_to = auth.uid()
     OR (r.recipient_id IS NOT NULL AND can_manage_recipient(r.recipient_id))) THEN
    RAISE EXCEPTION 'Not authorized';

  END IF;

  IF p_status = 'active' THEN
    UPDATE reminders SET status = 'active' WHERE id = p_id;

    RETURN 'active';

  END IF;

  IF p_status = 'cancelled' THEN
    IF r.status <> 'active' THEN RAISE EXCEPTION 'Invalid status';
 END IF;

    UPDATE reminders SET status = 'cancelled' WHERE id = p_id;

    RETURN 'cancelled';

  END IF;

  IF r.status <> 'active' THEN RAISE EXCEPTION 'Invalid status';
 END IF;

  IF r.recurrence = 'none' THEN
    UPDATE reminders SET status = 'completed', completed_count = completed_count + 1, last_completed_at = now() WHERE id = p_id;

    RETURN 'completed';

  END IF;

  v_step := CASE r.recurrence WHEN 'daily' THEN interval '1 day' WHEN 'weekly' THEN interval '7 days' ELSE interval '1 month' END;

  v_next := r.due_at + v_step;

  WHILE v_next <= now() LOOP v_next := v_next + v_step;
 END LOOP;

  UPDATE reminders SET due_at = v_next, completed_count = completed_count + 1, last_completed_at = now() WHERE id = p_id;

  RETURN 'rescheduled';

END;

$$;

REVOKE EXECUTE ON FUNCTION set_reminder_status(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION set_reminder_status(uuid, text) TO authenticated;


CREATE OR REPLACE FUNCTION emit_due_reminders()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v int;

BEGIN
  INSERT INTO platform_events (event_type, entity_type, entity_id, data, dedupe_key)
  SELECT 'reminder.due', 'reminder', r.id, jsonb_build_object('due_at', r.due_at, 'recurrence', r.recurrence),
         'reminder.due:' || r.id || ':' || extract(epoch FROM r.due_at)::bigint
  FROM reminders r
  WHERE r.status = 'active' AND r.due_at <= now() AND r.due_at > now() - interval '1 day'
  ON CONFLICT (dedupe_key) DO NOTHING;

  GET DIAGNOSTICS v = ROW_COUNT;

  RETURN v;

END;

$$;

REVOKE EXECUTE ON FUNCTION emit_due_reminders() FROM PUBLIC, anon, authenticated;


DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'emit-due-reminders') THEN
    PERFORM cron.schedule('emit-due-reminders', '*/10 * * * *', 'SELECT public.emit_due_reminders()');

  END IF;

END $$;


-- Documents ------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES care_recipients(id) ON DELETE CASCADE,
  uploaded_by uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  category text NOT NULL DEFAULT 'other' CHECK (category IN ('care_contract','invoice','insurance','medical','official','other')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  size_bytes bigint NOT NULL,
  retention_until date,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS documents_recipient_idx ON documents (recipient_id);

ALTER TABLE documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON documents FROM anon, authenticated;

GRANT SELECT ON documents TO authenticated;


DROP POLICY IF EXISTS "Documents visible to people with access" ON documents;

CREATE POLICY "Documents visible to people with access" ON documents FOR SELECT TO authenticated
USING (CASE WHEN category = 'medical' THEN can_manage_recipient(recipient_id) ELSE can_access_recipient(recipient_id) END);


CREATE OR REPLACE FUNCTION can_manage_recipient_path(p_name text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_folder text := split_part(coalesce(p_name, ''), '/', 1);

BEGIN
  IF v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN false;
 END IF;

  RETURN can_manage_recipient(v_folder::uuid);

END;

$$;

REVOKE EXECUTE ON FUNCTION can_manage_recipient_path(text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION can_manage_recipient_path(text) TO authenticated;


INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('documents', 'documents', false, 10485760, ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf','image/jpeg','image/png'];


DROP POLICY IF EXISTS "documents_upload_managed_folder" ON storage.objects;

CREATE POLICY "documents_upload_managed_folder" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'documents' AND can_manage_recipient_path(name));


DROP POLICY IF EXISTS "documents_read_registered" ON storage.objects;

CREATE POLICY "documents_read_registered" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'documents' AND (
  EXISTS (SELECT 1 FROM public.documents d WHERE d.storage_path = storage.objects.name)
  OR (owner_id = auth.uid()::text AND can_manage_recipient_path(name))
));


DROP POLICY IF EXISTS "documents_remove_unregistered" ON storage.objects;

CREATE POLICY "documents_remove_unregistered" ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'documents' AND can_manage_recipient_path(name)
       AND NOT EXISTS (SELECT 1 FROM public.documents d WHERE d.storage_path = storage.objects.name));


CREATE OR REPLACE FUNCTION register_document(p_recipient uuid, p_path text, p_title text, p_category text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
 v_size bigint;
 v_mime text;

BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated';
 END IF;

  IF p_recipient IS NULL OR NOT can_manage_recipient(p_recipient) THEN RAISE EXCEPTION 'Not authorized';
 END IF;

  IF coalesce(p_path, '') NOT LIKE p_recipient::text || '/%' OR p_path LIKE '%..%' THEN RAISE EXCEPTION 'Invalid path';
 END IF;

  IF length(trim(coalesce(p_title, ''))) = 0 THEN RAISE EXCEPTION 'Invalid title';
 END IF;

  IF coalesce(p_category, '') NOT IN ('care_contract','invoice','insurance','medical','official','other') THEN
    RAISE EXCEPTION 'Invalid category';

  END IF;

  SELECT (o.metadata->>'size')::bigint, o.metadata->>'mimetype' INTO v_size, v_mime
  FROM storage.objects o
  WHERE o.bucket_id = 'documents' AND o.name = p_path AND o.owner_id = auth.uid()::text;

  IF v_mime IS NULL THEN RAISE EXCEPTION 'File not found';
 END IF;

  IF v_mime NOT IN ('application/pdf','image/jpeg','image/png') OR coalesce(v_size, 0) > 10485760 THEN
    RAISE EXCEPTION 'Invalid file';

  END IF;

  INSERT INTO documents (recipient_id, uploaded_by, category, title, storage_path, mime_type, size_bytes)
  VALUES (p_recipient, auth.uid(), p_category, left(trim(p_title), 160), p_path, v_mime, coalesce(v_size, 0))
  RETURNING id INTO v_id;

  PERFORM log_audit('document.uploaded', 'document', v_id, NULL, jsonb_build_object('category', p_category));

  PERFORM emit_platform_event('document.uploaded', 'document', v_id, NULL,
    jsonb_build_object('category', p_category, 'recipient_id', p_recipient), 'document.uploaded:' || v_id);

  RETURN v_id;

END;

$$;

REVOKE EXECUTE ON FUNCTION register_document(uuid, text, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION register_document(uuid, text, text, text) TO authenticated;


CREATE OR REPLACE FUNCTION delete_document(p_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d documents%ROWTYPE;

BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated';
 END IF;

  SELECT * INTO d FROM documents WHERE id = p_id FOR UPDATE;

  IF d.id IS NULL OR NOT can_manage_recipient(d.recipient_id) THEN RAISE EXCEPTION 'Not authorized';
 END IF;

  IF d.retention_until IS NOT NULL AND d.retention_until > current_date THEN RAISE EXCEPTION 'Retention active';
 END IF;

  DELETE FROM documents WHERE id = p_id;

  PERFORM log_audit('document.deleted', 'document', p_id, NULL, jsonb_build_object('category', d.category));

  RETURN d.storage_path;

END;

$$;

REVOKE EXECUTE ON FUNCTION delete_document(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION delete_document(uuid) TO authenticated;


-- Retention + export ----------------------------------------------------------
INSERT INTO retention_policies (data_category, retention_days, auto_delete, legal_basis, description) VALUES
  ('reminders', 365, true, 'Art. 5 Abs. 1 lit. e DSGVO (Speicherbegrenzung)', 'Erledigte oder abgesagte Erinnerungen werden nach Ablauf gelöscht.'),
  ('platform_events', 90, true, 'Art. 5 Abs. 1 lit. e DSGVO (Speicherbegrenzung)', 'Zugestellte technische Ereignisse werden nach Ablauf gelöscht.'),
  ('documents', 3650, false, 'Vor Produktivbetrieb rechtlich prüfen', 'Hochgeladene Dokumente. Keine automatische Löschung;
 Löschung durch berechtigte Personen.')
ON CONFLICT (data_category) DO NOTHING;


CREATE OR REPLACE FUNCTION public.apply_retention_policies()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_inv int := 0;
 v_req int := 0;
 v_log int := 0;
 v_rem int := 0;
 v_evt int := 0;

BEGIN
  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'recipient_invites') THEN
    DELETE FROM recipient_invites
    WHERE coalesce(used_at, expires_at) < now() - make_interval(days => retention_days_for('recipient_invites', 30));

    GET DIAGNOSTICS v_inv = ROW_COUNT;

  END IF;

  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'closed_care_requests') THEN
    DELETE FROM care_requests
    WHERE booking_id IS NULL AND matching_status IN ('cancelled','no_match')
      AND updated_at < now() - make_interval(days => retention_days_for('closed_care_requests', 365));

    GET DIAGNOSTICS v_req = ROW_COUNT;

  END IF;

  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'audit_logs') THEN
    DELETE FROM audit_logs WHERE created_at < now() - make_interval(days => retention_days_for('audit_logs', 1095));

    GET DIAGNOSTICS v_log = ROW_COUNT;

  END IF;

  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'reminders') THEN
    DELETE FROM reminders WHERE status IN ('completed','cancelled')
      AND updated_at < now() - make_interval(days => retention_days_for('reminders', 365));

    GET DIAGNOSTICS v_rem = ROW_COUNT;

  END IF;

  IF (SELECT auto_delete FROM retention_policies WHERE data_category = 'platform_events') THEN
    DELETE FROM platform_events WHERE delivery_status = 'delivered'
      AND delivered_at < now() - make_interval(days => retention_days_for('platform_events', 90));

    GET DIAGNOSTICS v_evt = ROW_COUNT;

  END IF;

  INSERT INTO audit_logs (actor_id, action, entity_type, details)
  VALUES (NULL, 'retention.applied', 'system', jsonb_build_object('invites', v_inv, 'care_requests', v_req,
    'audit_logs', v_log, 'reminders', v_rem, 'platform_events', v_evt));

  RETURN jsonb_build_object('invites', v_inv, 'care_requests', v_req, 'audit_logs', v_log, 'reminders', v_rem, 'platform_events', v_evt);

END;

$$;


CREATE OR REPLACE FUNCTION public.export_my_data()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid();
 v jsonb;

BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated';
 END IF;

  WITH recs AS (
    SELECT cr.* FROM care_recipients cr WHERE cr.created_by = v_uid
      OR EXISTS (SELECT 1 FROM recipient_access ra WHERE ra.recipient_id = cr.id AND ra.user_id = v_uid)
  ), bks AS (
    SELECT b.* FROM bookings b WHERE b.requested_by = v_uid OR b.recipient_id IN (SELECT id FROM recs)
  )
  SELECT jsonb_build_object(
    'exported_at', now(),
    'account', (SELECT jsonb_build_object('id', p.id, 'email', u.email, 'full_name', p.full_name, 'phone', p.phone,
        'account_type', p.account_type, 'created_at', p.created_at)
      FROM profiles p JOIN auth.users u ON u.id = p.id WHERE p.id = v_uid),
    'consents', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at) FROM consents c WHERE c.user_id = v_uid), '[]'),
    'organization_memberships', coalesce((SELECT jsonb_agg(jsonb_build_object('organization', o.name, 'role', m.role, 'since', m.created_at))
      FROM organization_members m JOIN organizations o ON o.id = m.organization_id WHERE m.user_id = v_uid), '[]'),
    'care_recipients', coalesce((SELECT jsonb_agg(to_jsonb(r)) FROM recs r), '[]'),
    'recipient_access', coalesce((SELECT jsonb_agg(jsonb_build_object('recipient_id', ra.recipient_id, 'permission', ra.permission, 'since', ra.created_at))
      FROM recipient_access ra WHERE ra.user_id = v_uid), '[]'),
    'care_requests', coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM care_requests q
      WHERE q.created_by = v_uid OR q.recipient_id IN (SELECT id FROM recs)), '[]'),
    'bookings', coalesce((SELECT jsonb_agg(to_jsonb(b)) FROM bks b), '[]'),
    'appointments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'booking_id', a.booking_id, 'starts_at', a.starts_at,
        'ends_at', a.ends_at, 'status', a.status)) FROM appointments a
      WHERE a.booking_id IN (SELECT id FROM bks) OR a.helper_id = v_uid), '[]'),
    'service_records', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'appointment_id', s.appointment_id, 'started_at', s.started_at,
        'ended_at', s.ended_at, 'tasks', s.tasks, 'notes', s.notes, 'status', s.status))
      FROM service_records s JOIN appointments a ON a.id = s.appointment_id
      WHERE s.helper_id = v_uid OR (s.status = 'released' AND a.booking_id IN (SELECT id FROM bks))), '[]'),
    'reminders', coalesce((SELECT jsonb_agg(to_jsonb(rm)) FROM reminders rm
      WHERE rm.created_by = v_uid OR rm.assigned_to = v_uid OR rm.recipient_id IN (SELECT id FROM recs)), '[]'),
    'documents', coalesce((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'recipient_id', d.recipient_id, 'title', d.title,
        'category', d.category, 'mime_type', d.mime_type, 'size_bytes', d.size_bytes, 'created_at', d.created_at))
      FROM documents d WHERE d.recipient_id IN (SELECT id FROM recs)), '[]'),
    'activity_log', coalesce((SELECT jsonb_agg(jsonb_build_object('at', l.created_at, 'action', l.action, 'entity', l.entity_type))
      FROM audit_logs l WHERE l.actor_id = v_uid), '[]')
  ) INTO v;

  PERFORM log_audit('privacy.data_exported', 'profile', v_uid, NULL, '{}'::jsonb);

  RETURN v;

END;

$$;


-- ===== 20261121215036_enforce_account_type_and_mfa_access.sql =====
/*
# Enforce account types and second-factor sign-in on the database

## Why
Each area of the app (family, senior, provider, helper, admin) was only protected by a frontend check
that the user was signed in. The database authorized by relationship (creator / invite / membership)
but never by account type, so e.g. a provider or senior account could open the family area and
create relatives, or a family account could join a helper team.

## Changes
1. New helper functions
   - `mfa_satisfied()`: true when the session has completed the second factor (aal2) OR the user
     has no verified authenticator.
   - `current_account_type()`: the caller's account type, or NULL when the second factor is still
     outstanding. All role checks build on it, so they fail closed during a half-finished sign-in.
   - `my_admin_status()`: tells the admin area whether the caller is a platform admin and whether
     the second factor is complete (needed to show "set up MFA first").
2. Modified functions
   - `can_access_recipient`, `can_manage_recipient`: additionally require a family or senior account.
   - `is_org_admin`: requires a provider account. `is_org_member`: provider or helper account.
   - `is_platform_admin`: now requires a completed second factor (aal2). Admin MFA is mandatory.
   - `create_organization`: provider accounts only. `join_organization`: helper accounts only.
   - `accept_recipient_invite`: family accounts only. `senior_setup_self`: uses the new helper.
3. Policies on `care_recipients`
   - INSERT now requires a family account; SELECT/DELETE use the account-type-aware helpers.
4. Restrictive "second factor required" policies (SELECT/INSERT/UPDATE/DELETE) on every public
   table and on storage objects for the `authenticated` role. Users who enrolled an authenticator
   cannot read or write anything until they complete the code step (blocks password-reset and
   half-completed sign-in sessions from bypassing MFA).

## Notes
1. Existing rows are untouched; no data is removed.
2. Account type is still not writable by users (column privileges unchanged).
3. Idempotent: functions use CREATE OR REPLACE, policies are dropped before being created.
*/

CREATE OR REPLACE FUNCTION public.mfa_satisfied()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
OR NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified');
$$;
REVOKE EXECUTE ON FUNCTION public.mfa_satisfied() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mfa_satisfied() TO authenticated;

CREATE OR REPLACE FUNCTION public.current_account_type()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT p.account_type FROM profiles p WHERE p.id = auth.uid() AND mfa_satisfied();
$$;
REVOKE EXECUTE ON FUNCTION public.current_account_type() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_account_type() TO authenticated;

CREATE OR REPLACE FUNCTION public.can_access_recipient(p_recipient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() IN ('family','senior'), false) AND (
EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND created_by = auth.uid())
OR EXISTS (SELECT 1 FROM recipient_access WHERE recipient_id = p_recipient AND user_id = auth.uid()));
$$;

CREATE OR REPLACE FUNCTION public.can_manage_recipient(p_recipient uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() IN ('family','senior'), false) AND (
EXISTS (SELECT 1 FROM care_recipients WHERE id = p_recipient AND created_by = auth.uid())
OR EXISTS (SELECT 1 FROM recipient_access WHERE recipient_id = p_recipient AND user_id = auth.uid() AND permission = 'manage'));
$$;

CREATE OR REPLACE FUNCTION public.is_org_admin(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() = 'provider', false) AND EXISTS (SELECT 1 FROM organization_members
WHERE organization_id = p_org AND user_id = auth.uid() AND role IN ('owner','staff'));
$$;

CREATE OR REPLACE FUNCTION public.is_org_member(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT coalesce(current_account_type() IN ('provider','helper'), false) AND EXISTS (SELECT 1 FROM organization_members
WHERE organization_id = p_org AND user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.is_platform_admin()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT auth.uid() IS NOT NULL
AND coalesce(auth.jwt()->>'aal', '') = 'aal2'
AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id = auth.uid());
$$;

CREATE OR REPLACE FUNCTION public.my_admin_status()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT jsonb_build_object(
'is_admin', auth.uid() IS NOT NULL AND EXISTS (SELECT 1 FROM platform_admins WHERE user_id = auth.uid()),
'mfa_ok', coalesce(auth.jwt()->>'aal', '') = 'aal2');
$$;
REVOKE EXECUTE ON FUNCTION public.my_admin_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_admin_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.create_organization(p_name text, p_description text, p_street text, p_postal_code text, p_city text, p_service_area text, p_phone text, p_email text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_uid uuid := auth.uid();
v_base text;
v_slug text;
v_id uuid;
BEGIN
IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'provider' THEN RAISE EXCEPTION 'Not authorized'; END IF;
IF EXISTS (SELECT 1 FROM organization_members WHERE user_id = v_uid AND role = 'owner') THEN
RAISE EXCEPTION 'Already owns an organization';
END IF;
IF p_name IS NULL OR char_length(trim(p_name)) < 2 OR char_length(p_name) > 120 THEN
RAISE EXCEPTION 'Invalid name';
END IF;
v_base := lower(trim(p_name));
v_base := replace(replace(replace(replace(v_base, 'ä', 'ae'), 'ö', 'oe'), 'ü', 'ue'), 'ß', 'ss');
v_base := trim(both '-' from regexp_replace(v_base, '[^a-z0-9]+', '-', 'g'));
IF v_base = '' THEN v_base := 'anbieter'; END IF;
v_slug := v_base;
WHILE EXISTS (SELECT 1 FROM organizations WHERE slug = v_slug) LOOP
v_slug := v_base || '-' || substr(md5(gen_random_uuid()::text), 1, 4);
END LOOP;
INSERT INTO organizations (name, slug, description, street, postal_code, city, service_area, phone, email, created_by)
VALUES (trim(p_name), v_slug, left(coalesce(p_description, ''), 2000), left(coalesce(p_street, ''), 200),
left(coalesce(p_postal_code, ''), 10), coalesce(nullif(trim(p_city), ''), 'Rheine'),
left(coalesce(p_service_area, ''), 300), left(coalesce(p_phone, ''), 40), left(coalesce(p_email, ''), 200), v_uid)
RETURNING id INTO v_id;
INSERT INTO organization_members (organization_id, user_id, role) VALUES (v_id, v_uid, 'owner');
RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.join_organization(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_org uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'helper' THEN RAISE EXCEPTION 'Not authorized'; END IF;
SELECT id INTO v_org FROM organizations
WHERE join_code = upper(trim(p_code)) AND status IN ('pending','active');
IF v_org IS NULL THEN RAISE EXCEPTION 'Invalid code'; END IF;
INSERT INTO organization_members (organization_id, user_id, role)
VALUES (v_org, auth.uid(), 'helper')
ON CONFLICT (organization_id, user_id) DO NOTHING;
RETURN v_org;
END;
$$;

CREATE OR REPLACE FUNCTION public.accept_recipient_invite(p_code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_recipient uuid;
v_permission text;
v_creator uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'family' THEN RAISE EXCEPTION 'Not authorized'; END IF;
UPDATE recipient_invites SET used_at = now(), used_by = auth.uid()
WHERE code = upper(trim(p_code)) AND used_at IS NULL AND expires_at > now() AND created_by <> auth.uid()
RETURNING recipient_id, permission, created_by INTO v_recipient, v_permission, v_creator;
IF v_recipient IS NULL THEN RAISE EXCEPTION 'Invite invalid'; END IF;
INSERT INTO recipient_access (recipient_id, user_id, permission, granted_by)
VALUES (v_recipient, auth.uid(), v_permission, v_creator)
ON CONFLICT (recipient_id, user_id) DO UPDATE SET permission = EXCLUDED.permission;
RETURN v_recipient;
END;
$$;

CREATE OR REPLACE FUNCTION public.senior_setup_self(p_full_name text, p_street text, p_postal_code text, p_city text, p_phone text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id uuid;
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(current_account_type(), '') <> 'senior' THEN RAISE EXCEPTION 'Not authorized'; END IF;
SELECT id INTO v_id FROM care_recipients WHERE self_user_id = auth.uid();
IF v_id IS NOT NULL THEN RETURN v_id; END IF;
IF length(trim(coalesce(p_full_name, ''))) < 2 THEN RAISE EXCEPTION 'Invalid name'; END IF;
IF coalesce(p_postal_code, '') !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'Invalid postal code'; END IF;
IF length(trim(coalesce(p_city, ''))) < 2 THEN RAISE EXCEPTION 'Invalid city'; END IF;
INSERT INTO care_recipients (full_name, street, postal_code, city, phone, care_level, notes, created_by, self_user_id)
VALUES (left(trim(p_full_name), 120), left(trim(coalesce(p_street, '')), 160), p_postal_code,
left(trim(p_city), 80), left(trim(coalesce(p_phone, '')), 40), 'none', '', auth.uid(), auth.uid())
RETURNING id INTO v_id;
RETURN v_id;
END;
$$;

DROP POLICY IF EXISTS "Users create own recipients" ON public.care_recipients;
CREATE POLICY "Users create own recipients" ON public.care_recipients FOR INSERT TO authenticated
WITH CHECK (created_by = auth.uid() AND (SELECT public.current_account_type()) = 'family');

DROP POLICY IF EXISTS "Family and booked providers read recipients" ON public.care_recipients;
CREATE POLICY "Family and booked providers read recipients" ON public.care_recipients FOR SELECT TO authenticated
USING (can_access_recipient(id) OR provider_has_recipient(id));

DROP POLICY IF EXISTS "Creators delete recipients" ON public.care_recipients;
CREATE POLICY "Creators delete recipients" ON public.care_recipients FOR DELETE TO authenticated
USING (created_by = auth.uid() AND (SELECT public.current_account_type()) IN ('family','senior'));

DO $$
DECLARE t record;
BEGIN
FOR t IN
  SELECT 'public' AS s, tablename AS n FROM pg_tables WHERE schemaname = 'public'
  UNION ALL SELECT 'storage', 'objects'
LOOP
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_select ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_select ON %I.%I AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.mfa_satisfied()))', t.s, t.n);
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_insert ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_insert ON %I.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.mfa_satisfied()))', t.s, t.n);
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_update ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_update ON %I.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING ((SELECT public.mfa_satisfied())) WITH CHECK ((SELECT public.mfa_satisfied()))', t.s, t.n);
  EXECUTE format('DROP POLICY IF EXISTS mfa_required_delete ON %I.%I', t.s, t.n);
  EXECUTE format('CREATE POLICY mfa_required_delete ON %I.%I AS RESTRICTIVE FOR DELETE TO authenticated USING ((SELECT public.mfa_satisfied()))', t.s, t.n);
END LOOP;
END $$;


-- ===== 20261121215140_mfa_recovery_codes_and_profile_photos.sql =====
/*
# MFA recovery codes and private profile photos

## What this adds
1. New table `mfa_recovery_codes`
   - `id` uuid, `user_id` (owner, deleted with the account), `code_hash` (bcrypt hash; plaintext is
     never stored), `used_at` (set once when a code is redeemed), `created_at`.
2. New table `mfa_recovery_attempts`
   - `id`, `user_id`, `success`, `created_at`. Used to rate-limit recovery attempts (5 failures per
     15 minutes per account).
3. New column `profiles.avatar_path` (text, nullable): storage path of the optional profile photo.
4. New private storage bucket `avatars` (2 MB, JPEG/PNG/WebP only).
5. Functions
   - `generate_mfa_recovery_codes()`: requires a completed second factor; replaces the caller's codes
     with 10 new single-use codes and returns them once.
   - `mfa_recovery_codes_remaining()`: number of unused codes for the caller.
   - `clear_mfa_recovery_codes()`: removes the caller's codes once no authenticator is active.
   - `consume_mfa_recovery_code(user, code)`: service role only (called by the recovery edge
     function after it validated the caller). Atomically marks one matching code as used.
   - `avatar_owner(path)`: extracts the owner id from an avatar path.
   - `set_my_avatar(path)`: sets or clears the caller's photo; only paths in the caller's own folder
     that actually exist are accepted. Returns the previous path so the app can delete it.

## Security
1. RLS enabled on both new tables with NO policies and no grants for anon/authenticated: they are
   reachable only through the functions above.
2. Storage: users may upload/delete only inside their own `avatars/<user id>/` folder; photos are
   readable only by people who may already see that profile. No update policy (files are replaced
   by uploading a new file).
3. All functions are SECURITY DEFINER with a fixed search_path; EXECUTE revoked from PUBLIC/anon.
*/

CREATE TABLE IF NOT EXISTS public.mfa_recovery_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_recovery_codes_user_idx ON public.mfa_recovery_codes (user_id);
ALTER TABLE public.mfa_recovery_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mfa_recovery_codes FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.mfa_recovery_attempts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  success boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mfa_recovery_attempts_user_idx ON public.mfa_recovery_attempts (user_id, created_at);
ALTER TABLE public.mfa_recovery_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mfa_recovery_attempts FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.generate_mfa_recovery_codes()
RETURNS text[] LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_uid uuid := auth.uid();
v_codes text[] := '{}';
v_raw text;
BEGIN
IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF coalesce(auth.jwt()->>'aal', '') <> 'aal2' THEN RAISE EXCEPTION 'Second factor required'; END IF;
IF NOT EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = v_uid AND status = 'verified') THEN
RAISE EXCEPTION 'No authenticator';
END IF;
DELETE FROM mfa_recovery_codes WHERE user_id = v_uid;
FOR i IN 1..10 LOOP
v_raw := upper(encode(extensions.gen_random_bytes(6), 'hex'));
INSERT INTO mfa_recovery_codes (user_id, code_hash)
VALUES (v_uid, extensions.crypt(v_raw, extensions.gen_salt('bf', 8)));
v_codes := v_codes || (substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4) || '-' || substr(v_raw, 9, 4));
END LOOP;
PERFORM log_audit('mfa_recovery_codes_generated', 'profile', v_uid, NULL, '{}'::jsonb);
RETURN v_codes;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.generate_mfa_recovery_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_mfa_recovery_codes() TO authenticated;

CREATE OR REPLACE FUNCTION public.mfa_recovery_codes_remaining()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
SELECT count(*)::int FROM mfa_recovery_codes WHERE user_id = auth.uid() AND used_at IS NULL;
$$;
REVOKE EXECUTE ON FUNCTION public.mfa_recovery_codes_remaining() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mfa_recovery_codes_remaining() TO authenticated;

CREATE OR REPLACE FUNCTION public.clear_mfa_recovery_codes()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF EXISTS (SELECT 1 FROM auth.mfa_factors WHERE user_id = auth.uid() AND status = 'verified') THEN
RAISE EXCEPTION 'Authenticator still active';
END IF;
DELETE FROM mfa_recovery_codes WHERE user_id = auth.uid();
END;
$$;
REVOKE EXECUTE ON FUNCTION public.clear_mfa_recovery_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.clear_mfa_recovery_codes() TO authenticated;

CREATE OR REPLACE FUNCTION public.consume_mfa_recovery_code(p_user uuid, p_code text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
v_norm text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
v_id uuid;
BEGIN
IF p_user IS NULL THEN RAISE EXCEPTION 'Invalid user'; END IF;
IF (SELECT count(*) FROM mfa_recovery_attempts
    WHERE user_id = p_user AND NOT success AND created_at > now() - interval '15 minutes') >= 5 THEN
RAISE EXCEPTION 'Too many attempts';
END IF;
IF length(v_norm) = 12 THEN
UPDATE mfa_recovery_codes SET used_at = now()
WHERE id = (SELECT c.id FROM mfa_recovery_codes c
            WHERE c.user_id = p_user AND c.used_at IS NULL AND c.code_hash = extensions.crypt(v_norm, c.code_hash)
            LIMIT 1)
AND used_at IS NULL
RETURNING id INTO v_id;
END IF;
INSERT INTO mfa_recovery_attempts (user_id, success) VALUES (p_user, v_id IS NOT NULL);
IF v_id IS NULL THEN RETURN false; END IF;
DELETE FROM mfa_recovery_codes WHERE user_id = p_user;
INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
VALUES (p_user, 'mfa_recovery_code_used', 'profile', p_user, jsonb_build_object('actor_ref', p_user));
RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.consume_mfa_recovery_code(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_mfa_recovery_code(uuid, text) TO service_role;

DO $$
BEGIN
IF NOT EXISTS (SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'avatar_path') THEN
ALTER TABLE public.profiles ADD COLUMN avatar_path text;
END IF;
END $$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', false, 2097152, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = 2097152,
allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

CREATE OR REPLACE FUNCTION public.avatar_owner(p_name text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE v_folder text := split_part(coalesce(p_name, ''), '/', 1);
BEGIN
IF v_folder !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
RETURN v_folder::uuid;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.avatar_owner(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.avatar_owner(text) TO authenticated;

DROP POLICY IF EXISTS avatars_upload_own_folder ON storage.objects;
CREATE POLICY avatars_upload_own_folder ON storage.objects FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'avatars'
  AND public.avatar_owner(name) = auth.uid()
  AND name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
);

DROP POLICY IF EXISTS avatars_read_visible_profiles ON storage.objects;
CREATE POLICY avatars_read_visible_profiles ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'avatars' AND public.can_view_profile(public.avatar_owner(name)));

DROP POLICY IF EXISTS avatars_delete_own ON storage.objects;
CREATE POLICY avatars_delete_own ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'avatars' AND public.avatar_owner(name) = auth.uid());

CREATE OR REPLACE FUNCTION public.set_my_avatar(p_path text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old text;
BEGIN
IF auth.uid() IS NULL OR NOT mfa_satisfied() THEN RAISE EXCEPTION 'Not authenticated'; END IF;
IF p_path IS NOT NULL THEN
IF public.avatar_owner(p_path) IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Invalid path'; END IF;
IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'avatars' AND name = p_path) THEN
RAISE EXCEPTION 'File missing';
END IF;
END IF;
SELECT avatar_path INTO v_old FROM profiles WHERE id = auth.uid();
UPDATE profiles SET avatar_path = p_path WHERE id = auth.uid();
RETURN v_old;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.set_my_avatar(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_my_avatar(text) TO authenticated;


-- ===== 20261121221810_fix_care_recipient_insert_returning.sql =====
/*
# Fix: families could not add a relative (regression from Stage 3)

## Problem
1. The read rule on `care_recipients` only called `can_access_recipient(id)`.
2. That helper looks the row up in `care_recipients` itself. During an INSERT that
   returns the new row, the helper's snapshot cannot see the row being inserted, so the
   read-back check failed and the whole insert was rejected with an RLS error.

## Change
1. The SELECT policy now also contains the creator check inline:
   `created_by = auth.uid()` AND the caller's account type is family or senior.
2. This is exactly the first branch of `can_access_recipient`, so nobody gains access
   they did not already have. The type check still blocks provider/helper accounts.

## Security
- RLS stays enabled; the RESTRICTIVE `mfa_required_*` policies are untouched.
- No grants changed.
*/

DROP POLICY IF EXISTS "Family and booked providers read recipients" ON public.care_recipients;
CREATE POLICY "Family and booked providers read recipients"
ON public.care_recipients FOR SELECT
TO authenticated
USING (
  (created_by = auth.uid() AND (SELECT public.current_account_type()) IN ('family', 'senior'))
  OR public.can_access_recipient(id)
  OR public.provider_has_recipient(id)
);


-- ===== 20261121222049_enforce_mfa_on_every_api_request.sql =====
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


-- ===== 20261121222315_require_mfa_in_export_and_delete_account.sql =====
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


-- ===== 20261121223036_restrict_organization_private_columns.sql =====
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


-- ===== 20261121225122_mfa_replay_and_bruteforce_protection.sql =====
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


-- ===== 20261121225425_mfa_replay_detection_by_session.sql =====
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


-- ===== 20261121225932_integration_request_replay_protection.sql =====
/*
# Replay protection and rate limiting for the automation interface (n8n)

## Background
The automation interface (`integration-events`) is prepared for n8n but stays
switched off. Before it can be used, every request must be signed, recent,
used only once, and limited in volume.

## New table
- `integration_request_log`
  - `signature` (text, primary key): signature of one accepted request; a
    second request with the same signature is a replay and is refused.
  - `seen_at` (timestamptz): when the request arrived.
  Contains no personal data. Rows older than one day are removed
  automatically (signed requests are only valid for 5 minutes anyway).

## New function
- `integration_register_request(p_signature text)` returns:
  - 'ok' – first use, recorded
  - 'replay' – this signed request was already used
  - 'rate_limited' – more than 60 requests in the last minute
  The check and the insert are a single atomic statement.

## Security
1. RLS enabled with NO policies: browsers (anon/authenticated) cannot access
   the table at all. Only the server-side function role (service_role) has
   grants.
2. The function is executable by service_role only.
*/

CREATE TABLE IF NOT EXISTS public.integration_request_log (
  signature text PRIMARY KEY,
  seen_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS integration_request_log_seen_at_idx ON public.integration_request_log (seen_at);

ALTER TABLE public.integration_request_log ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.integration_request_log FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.integration_request_log TO service_role;

CREATE OR REPLACE FUNCTION public.integration_register_request(p_signature text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_inserted int;
BEGIN
  IF p_signature IS NULL OR p_signature !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Invalid signature';
  END IF;

  DELETE FROM public.integration_request_log WHERE seen_at < now() - interval '1 day';

  IF (SELECT count(*) FROM public.integration_request_log WHERE seen_at > now() - interval '1 minute') >= 60 THEN
    RETURN 'rate_limited';
  END IF;

  INSERT INTO public.integration_request_log (signature) VALUES (p_signature)
  ON CONFLICT (signature) DO NOTHING;
  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  IF v_inserted = 0 THEN
    RETURN 'replay';
  END IF;
  RETURN 'ok';
END;
$$;

REVOKE EXECUTE ON FUNCTION public.integration_register_request(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.integration_register_request(text) TO service_role;


-- ===== 20261121231722_refuse_requests_from_ended_sessions.sql =====
/*
# Refuse requests from ended sign-in sessions

## Background
Testing showed that an access token (short-lived JWT, valid for up to one
hour) kept working for database AND file access after:
- logging out,
- "sign out all other devices",
- a password change followed by signing out other devices.
The sign-in service deletes the session when it is ended, but a JWT is
self-contained, so the database accepted it until it expired.

## Changes
1. New function `public.session_is_active()`:
   true only when the token's `session_id` still exists in `auth.sessions`
   and that session has not reached its `not_after` time limit.
2. `public.mfa_satisfied()` now first requires `session_is_active()`.
   `mfa_satisfied()` is already used by:
   - the restrictive `mfa_required_*` policies on every public table,
   - the restrictive policies on `storage.objects` (photos, documents),
   - the per-request gate `enforce_mfa_on_request` (covers every RPC),
   - `export_my_data` / `delete_my_account`.
   So an ended session now loses database, RPC and file access immediately.

## Security
1. Only additional refusals; no policy is loosened.
2. Function is SECURITY DEFINER with fixed search_path; EXECUTE revoked from
   PUBLIC and anon, granted to authenticated (policies run as that role).
3. Visitors without sign-in (anon) are unaffected; their access is governed
   by the existing public-read policies.
*/

CREATE OR REPLACE FUNCTION public.session_is_active()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sid uuid;
BEGIN
  BEGIN
    v_sid := nullif(auth.jwt()->>'session_id', '')::uuid;
  EXCEPTION WHEN others THEN
    RETURN false;
  END;
  IF v_sid IS NULL THEN RETURN false; END IF;
  RETURN EXISTS (
    SELECT 1 FROM auth.sessions s
    WHERE s.id = v_sid
      AND s.user_id = auth.uid()
      AND (s.not_after IS NULL OR s.not_after > now())
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.session_is_active() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.session_is_active() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.mfa_satisfied()
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.session_is_active() THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.mfa_factors f WHERE f.user_id = auth.uid() AND f.status = 'verified') THEN
    RETURN true;
  END IF;
  IF coalesce(auth.jwt()->>'aal', 'aal1') <> 'aal2' THEN
    RETURN false;
  END IF;
  RETURN public.mfa_session_block_reason() IS NULL;
END;
$$;


-- ===== 20261121232134_mfa_network_aware_progressive_lockout.sql =====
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


-- ===== 20261121232503_document_quarantine_and_content_verification.sql =====
/*
# Document quarantine, content verification and malware-scan preparation

## Background
Uploaded documents were trusted based on the browser-declared file type.
Now every new document starts in quarantine and only becomes downloadable
after a server-side check of the actual file content (file signature /
"magic bytes") and, when configured, a malware scan.

## Modified table `documents` (new columns, all with safe defaults)
- `status` (text, default 'quarantined'): 'quarantined' | 'available' | 'rejected'
- `content_verified_at` (timestamptz): when the content check passed
- `malware_scan_status` (text, default 'pending'):
  'pending' | 'clean' | 'infected' | 'failed' | 'not_configured'
- `malware_scanned_at` (timestamptz)
- `rejection_reason` (text): short machine code, e.g. 'signature_mismatch'

## Storage access (tightened, not loosened)
- Policy `documents_read_registered` on `storage.objects` is replaced:
  a document file can only be read (or a link created) when its document
  row is visible to the caller under the existing rules AND has status
  'available'. Quarantined, rejected and unregistered files can no longer be
  read by anyone through the API (previously the uploader could read their
  own unregistered upload).

## New function (server-only)
- `document_set_verification(p_id, p_status, p_reason, p_scan)`: called only
  by the server-side verification function (service_role); moves a
  quarantined document to 'available' or 'rejected' and writes an audit entry.

## New feature flag
- `malware_scan_required` (off): when switched on, documents stay in
  quarantine until an external malware scanner reports them clean.

## Security
1. Users cannot change the new columns (no client UPDATE grant on documents).
2. The new function is executable by service_role only.
3. Existing access rules (who may see which document) are unchanged.
*/

ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'quarantined';
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS content_verified_at timestamptz;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS malware_scan_status text NOT NULL DEFAULT 'pending';
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS malware_scanned_at timestamptz;
ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS rejection_reason text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_status_check') THEN
    ALTER TABLE public.documents ADD CONSTRAINT documents_status_check CHECK (status IN ('quarantined','available','rejected'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'documents_malware_scan_status_check') THEN
    ALTER TABLE public.documents ADD CONSTRAINT documents_malware_scan_status_check CHECK (malware_scan_status IN ('pending','clean','infected','failed','not_configured'));
  END IF;
END $$;

DROP POLICY IF EXISTS "documents_read_registered" ON storage.objects;
CREATE POLICY "documents_read_registered" ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'documents'
  AND EXISTS (
    SELECT 1 FROM public.documents d
    WHERE d.storage_path = objects.name AND d.status = 'available'
  )
);

CREATE OR REPLACE FUNCTION public.document_set_verification(p_id uuid, p_status text, p_reason text, p_scan text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  d documents%ROWTYPE;
BEGIN
  IF p_status NOT IN ('available','rejected','quarantined') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  IF p_scan NOT IN ('pending','clean','infected','failed','not_configured') THEN RAISE EXCEPTION 'Invalid scan status'; END IF;
  SELECT * INTO d FROM documents WHERE id = p_id FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF d.status <> 'quarantined' THEN RETURN d.status; END IF;
  UPDATE documents SET
    status = p_status,
    content_verified_at = CASE WHEN p_status = 'available' OR (p_status = 'quarantined' AND p_reason IS NULL) THEN now() ELSE content_verified_at END,
    malware_scan_status = p_scan,
    malware_scanned_at = CASE WHEN p_scan IN ('clean','infected') THEN now() ELSE malware_scanned_at END,
    rejection_reason = CASE WHEN p_status = 'rejected' THEN left(coalesce(p_reason, 'rejected'), 60) ELSE NULL END
  WHERE id = p_id;
  INSERT INTO audit_logs (actor_id, action, entity_type, entity_id, details)
  VALUES (d.uploaded_by, 'document.verification', 'document', p_id,
          jsonb_build_object('status', p_status, 'scan', p_scan, 'reason', p_reason));
  RETURN p_status;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.document_set_verification(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.document_set_verification(uuid, text, text, text) TO service_role;

INSERT INTO public.feature_flags (key, enabled, maturity, label, description)
VALUES ('malware_scan_required', false, 'beta', 'Virenprüfung erforderlich',
        'Dokumente bleiben in Quarantäne, bis ein externer Virenscanner sie als sauber meldet.')
ON CONFLICT (key) DO NOTHING;


-- ===== 20261121232705_document_quarantine_cleanup_access.sql =====
/*
# Keep cleanup of unregistered uploads working under quarantine

## Background
Deleting a file through the storage API also requires read permission on it.
The quarantine migration removed the uploader's read access to their own
unregistered uploads, which would break the cleanup the app performs when
saving a document fails or after a document entry is deleted.

## Changes
1. New helper `public.document_path_registered(p_name)` (SECURITY DEFINER):
   true when any document entry uses this file path, independent of who can
   see that entry.
2. `documents_read_registered` on `storage.objects` now allows:
   - files whose document entry is visible to the caller AND 'available', or
   - the uploader's own file in a folder they manage that has NO document
     entry (needed for cleanup).
   Quarantined and rejected files (which always have an entry) remain
   unreadable for everyone.

## Security
Stricter than before Stage 5: the earlier policy allowed reading any
registered file regardless of verification status. The helper only returns
a boolean; EXECUTE is revoked from PUBLIC and anon.
*/

CREATE OR REPLACE FUNCTION public.document_path_registered(p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.documents d WHERE d.storage_path = p_name);
$$;

REVOKE EXECUTE ON FUNCTION public.document_path_registered(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.document_path_registered(text) TO authenticated;

DROP POLICY IF EXISTS "documents_read_registered" ON storage.objects;
CREATE POLICY "documents_read_registered" ON storage.objects FOR SELECT
TO authenticated
USING (
  bucket_id = 'documents'
  AND (
    EXISTS (
      SELECT 1 FROM public.documents d
      WHERE d.storage_path = objects.name AND d.status = 'available'
    )
    OR (
      owner_id = (auth.uid())::text
      AND public.can_manage_recipient_path(name)
      AND NOT public.document_path_registered(name)
    )
  )
);


-- ===== 20261125150000_add_technical_support_category.sql =====
-- Add technical support as a new service category.
-- Existing categories remain unchanged.

INSERT INTO public.service_categories (
    slug,
    name,
    description,
    icon,
    sort_order
)
VALUES (
    'technische-unterstuetzung',
    'Technische Unterstützung',
    'Unterstützung bei technischen Aufgaben, Geräten, Einrichtung und kleineren technischen Problemen.',
    'wrench',
    7
)
ON CONFLICT (slug) DO NOTHING;


-- ===== 20261125160000_add_ai_request_approval.sql =====
-- Admin review and approval for AI-analyzed API/Voice care requests.
-- Existing request and matching functions remain unchanged.

CREATE OR REPLACE FUNCTION public.admin_get_ai_care_request(
    p_request uuid
)
RETURNS TABLE (
    id uuid,
    description text,
    requirements text[],
    ai_extraction jsonb,
    confirmation_status text,
    matching_status text,
    source text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        r.description,
        r.requirements,
        r.ai_extraction,
        r.confirmation_status,
        r.matching_status,
        r.source
    FROM care_requests r
    WHERE r.id = p_request
      AND r.source IN ('api', 'voice');
END;
$function$;


CREATE OR REPLACE FUNCTION public.admin_approve_ai_care_request(
    p_request uuid,
    p_category uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
    r care_requests%ROWTYPE;
    v_count integer;
BEGIN
    IF NOT is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF p_category IS NULL THEN
        RAISE EXCEPTION 'A service category is required';
    END IF;

    SELECT *
    INTO r
    FROM care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF r.id IS NULL THEN
        RAISE EXCEPTION 'Request not found';
    END IF;

    IF r.source NOT IN ('api', 'voice') THEN
        RAISE EXCEPTION 'Only API and Voice requests can be approved here';
    END IF;

    IF r.confirmation_status <> 'pending'
       OR r.matching_status <> 'unmatched'
       OR r.ai_extraction IS NULL THEN
        RAISE EXCEPTION 'Request is not eligible for AI approval';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM service_categories
        WHERE id = p_category
    ) THEN
        RAISE EXCEPTION 'Invalid service category';
    END IF;

    UPDATE care_requests
    SET
        category_id = p_category,
        confirmation_status = 'confirmed',
        confirmed_by = auth.uid(),
        confirmed_at = now()
    WHERE id = p_request;

    v_count := public.match_care_request(p_request);

    PERFORM log_audit(
        'care_request.ai_approved',
        'care_request',
        r.id,
        NULL,
        jsonb_build_object(
            'category_id', p_category,
            'source', r.source,
            'offers_created', v_count
        )
    );

    RETURN v_count;
END;
$function$;


REVOKE EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    TO authenticated, service_role;


REVOKE EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    TO authenticated, service_role;


-- ===== 20261125170000_add_ai_request_review_queue.sql =====
-- Dedicated queue for pending AI-analyzed API/Voice requests.
-- Existing admin request listing and matching functions remain unchanged.

CREATE OR REPLACE FUNCTION public.admin_list_ai_care_requests()
RETURNS TABLE (
    id uuid,
    created_at timestamptz,
    source text,
    postal_code text,
    city text,
    preferred_date date,
    summary text,
    suggested_category text,
    confidence numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        r.created_at,
        r.source,
        r.postal_code,
        r.city,
        r.preferred_date,
        COALESCE(r.ai_extraction ->> 'summary', ''),
        COALESCE(r.ai_extraction ->> 'suggested_category', ''),
        CASE
            WHEN COALESCE(r.ai_extraction ->> 'confidence', '')
                ~ '^[0-9]+([.][0-9]+)?$'
            THEN (r.ai_extraction ->> 'confidence')::numeric
            ELSE NULL
        END
    FROM public.care_requests r
    WHERE r.source IN ('api', 'voice')
      AND r.confirmation_status = 'pending'
      AND r.matching_status = 'unmatched'
      AND r.ai_extraction IS NOT NULL
    ORDER BY r.created_at DESC
    LIMIT 200;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    TO authenticated, service_role;


-- ===== 20261125180000_complete_ai_care_requests.sql =====
-- Complete AI-generated API/Voice requests before admin approval and matching.
-- Existing matching, provider offers and invitation functions remain unchanged.

ALTER TABLE public.care_requests
    ADD COLUMN IF NOT EXISTS requester_relationship text NOT NULL DEFAULT 'self'
        CHECK (requester_relationship IN ('self', 'someone_else')),
    ADD COLUMN IF NOT EXISTS requester_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS requester_phone text NOT NULL DEFAULT '';

-- Atomically create/update the recipient and save the completed request.
CREATE OR REPLACE FUNCTION public.admin_complete_ai_care_request(
    p_request uuid,
    p_relationship text,
    p_requester_name text,
    p_requester_phone text,
    p_recipient_name text,
    p_birth_year integer,
    p_street text,
    p_postal_code text,
    p_city text,
    p_recipient_phone text,
    p_care_level text,
    p_recipient_notes text,
    p_description text,
    p_preferred_date date,
    p_time_from time,
    p_time_to time,
    p_duration integer,
    p_frequency text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
    r public.care_requests%ROWTYPE;
    v_recipient uuid;
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    SELECT *
    INTO r
    FROM public.care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF r.id IS NULL
       OR r.source NOT IN ('api', 'voice')
       OR r.confirmation_status <> 'pending'
       OR r.matching_status <> 'unmatched'
       OR r.ai_extraction IS NULL THEN
        RAISE EXCEPTION 'Request is not available for completion';
    END IF;

    IF p_relationship IS NULL
       OR p_relationship NOT IN ('self', 'someone_else') THEN
        RAISE EXCEPTION 'Invalid requester relationship';
    END IF;

    IF nullif(trim(coalesce(p_requester_name, '')), '') IS NULL
       OR nullif(trim(coalesce(p_requester_phone, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Requester name and phone are required';
    END IF;

    IF nullif(trim(coalesce(p_recipient_name, '')), '') IS NULL
       OR nullif(trim(coalesce(p_street, '')), '') IS NULL
       OR nullif(trim(coalesce(p_postal_code, '')), '') IS NULL
       OR nullif(trim(coalesce(p_city, '')), '') IS NULL
       OR nullif(trim(coalesce(p_recipient_phone, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Recipient name, address and phone are required';
    END IF;

    IF p_birth_year IS NOT NULL AND p_birth_year NOT BETWEEN 1900 AND 2030 THEN
        RAISE EXCEPTION 'Invalid birth year';
    END IF;

    IF coalesce(p_care_level, 'none') NOT IN ('none', '1', '2', '3', '4', '5') THEN
        RAISE EXCEPTION 'Invalid care level';
    END IF;

    IF nullif(trim(coalesce(p_description, '')), '') IS NULL
       OR length(p_description) > 2000 THEN
        RAISE EXCEPTION 'A valid request description is required';
    END IF;

    IF p_preferred_date IS NULL
       OR p_preferred_date < current_date
       OR p_preferred_date > current_date + 365 THEN
        RAISE EXCEPTION 'Invalid preferred date';
    END IF;

    IF p_time_from IS NULL OR p_time_to IS NULL OR p_time_to <= p_time_from THEN
        RAISE EXCEPTION 'Invalid time range';
    END IF;

    IF p_duration IS NULL OR p_duration NOT BETWEEN 30 AND 600 THEN
        RAISE EXCEPTION 'Invalid duration';
    END IF;

    IF coalesce(p_frequency, 'once') NOT IN ('once', 'weekly', 'biweekly', 'monthly') THEN
        RAISE EXCEPTION 'Invalid frequency';
    END IF;

    IF r.recipient_id IS NULL THEN
        INSERT INTO public.care_recipients (
            full_name,
            birth_year,
            street,
            postal_code,
            city,
            phone,
            care_level,
            notes,
            created_by,
            self_user_id
        )
        VALUES (
            trim(p_recipient_name),
            p_birth_year,
            trim(p_street),
            trim(p_postal_code),
            trim(p_city),
            trim(p_recipient_phone),
            coalesce(p_care_level, 'none'),
            coalesce(p_recipient_notes, ''),
            NULL,
            NULL
        )
        RETURNING id INTO v_recipient;
    ELSE
        v_recipient := r.recipient_id;

        IF NOT EXISTS (
            SELECT 1
            FROM public.care_recipients
            WHERE id = v_recipient
              AND created_by IS NULL
              AND self_user_id IS NULL
        ) THEN
            RAISE EXCEPTION 'Linked recipient profile is protected';
        END IF;

        UPDATE public.care_recipients
        SET
            full_name = trim(p_recipient_name),
            birth_year = p_birth_year,
            street = trim(p_street),
            postal_code = trim(p_postal_code),
            city = trim(p_city),
            phone = trim(p_recipient_phone),
            care_level = coalesce(p_care_level, 'none'),
            notes = coalesce(p_recipient_notes, '')
        WHERE id = v_recipient;
    END IF;

    UPDATE public.care_requests
    SET
        recipient_id = v_recipient,
        requester_relationship = p_relationship,
        requester_name = trim(p_requester_name),
        requester_phone = trim(p_requester_phone),
        description = trim(p_description),
        postal_code = trim(p_postal_code),
        city = trim(p_city),
        preferred_date = p_preferred_date,
        time_from = p_time_from,
        time_to = p_time_to,
        duration_minutes = p_duration,
        frequency = coalesce(p_frequency, 'once')
    WHERE id = p_request;

    PERFORM public.log_audit(
        'care_request.ai_completed',
        'care_request',
        p_request,
        NULL,
        jsonb_build_object(
            'recipient_id', v_recipient,
            'source', r.source
        )
    );

    RETURN v_recipient;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_complete_ai_care_request(
    uuid, text, text, text, text, integer, text, text, text, text,
    text, text, text, date, time, time, integer, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_complete_ai_care_request(
    uuid, text, text, text, text, integer, text, text, text, text,
    text, text, text, date, time, time, integer, text
) TO authenticated, service_role;


-- Replace the detail RPC with an expanded result for the admin completion form.
DROP FUNCTION IF EXISTS public.admin_get_ai_care_request(uuid);

CREATE FUNCTION public.admin_get_ai_care_request(p_request uuid)
RETURNS TABLE (
    id uuid,
    description text,
    requirements text[],
    ai_extraction jsonb,
    confirmation_status text,
    matching_status text,
    source text,
    recipient_id uuid,
    requester_relationship text,
    requester_name text,
    requester_phone text,
    recipient_name text,
    birth_year integer,
    street text,
    recipient_postal_code text,
    recipient_city text,
    recipient_phone text,
    care_level text,
    recipient_notes text,
    preferred_date date,
    time_from time,
    time_to time,
    duration_minutes integer,
    frequency text,
    category_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        r.description,
        r.requirements,
        r.ai_extraction,
        r.confirmation_status,
        r.matching_status,
        r.source,
        r.recipient_id,
        r.requester_relationship,
        r.requester_name,
        r.requester_phone,
        cr.full_name,
        cr.birth_year,
        cr.street,
        cr.postal_code,
        cr.city,
        cr.phone,
        cr.care_level,
        cr.notes,
        r.preferred_date,
        r.time_from,
        r.time_to,
        r.duration_minutes,
        r.frequency,
        r.category_id
    FROM public.care_requests r
    LEFT JOIN public.care_recipients cr ON cr.id = r.recipient_id
    WHERE r.id = p_request
      AND r.source IN ('api', 'voice');
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    TO authenticated, service_role;


-- Approval is only possible after all recipient, contact and schedule data exist.
CREATE OR REPLACE FUNCTION public.admin_approve_ai_care_request(
    p_request uuid,
    p_category uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
    r public.care_requests%ROWTYPE;
    v_offers integer;
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF p_category IS NULL
       OR NOT EXISTS (
           SELECT 1
           FROM public.service_categories
           WHERE id = p_category
       ) THEN
        RAISE EXCEPTION 'Invalid category';
    END IF;

    SELECT *
    INTO r
    FROM public.care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF r.id IS NULL
       OR r.source NOT IN ('api', 'voice')
       OR r.confirmation_status <> 'pending'
       OR r.matching_status <> 'unmatched'
       OR r.ai_extraction IS NULL THEN
        RAISE EXCEPTION 'Request is not available for approval';
    END IF;

    IF r.recipient_id IS NULL
       OR nullif(trim(coalesce(r.requester_name, '')), '') IS NULL
       OR nullif(trim(coalesce(r.requester_phone, '')), '') IS NULL
       OR r.requester_relationship NOT IN ('self', 'someone_else')
       OR r.preferred_date IS NULL
       OR r.time_from IS NULL
       OR r.time_to IS NULL
       OR r.duration_minutes IS NULL
       OR r.frequency NOT IN ('once', 'weekly', 'biweekly', 'monthly')
       OR nullif(trim(coalesce(r.description, '')), '') IS NULL
       OR nullif(trim(coalesce(r.postal_code, '')), '') IS NULL
       OR nullif(trim(coalesce(r.city, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Request incomplete';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.care_recipients cr
        WHERE cr.id = r.recipient_id
          AND nullif(trim(coalesce(cr.full_name, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.street, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.postal_code, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.city, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.phone, '')), '') IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Recipient details incomplete';
    END IF;

    IF r.preferred_date < current_date
       OR r.time_to <= r.time_from
       OR r.duration_minutes NOT BETWEEN 30 AND 600 THEN
        RAISE EXCEPTION 'Invalid schedule';
    END IF;

    UPDATE public.care_requests
    SET
        category_id = p_category,
        confirmation_status = 'confirmed',
        confirmed_by = auth.uid(),
        confirmed_at = now()
    WHERE id = p_request;

    v_offers := public.match_care_request(p_request);

    PERFORM public.log_audit(
        'care_request.ai_approved',
        'care_request',
        p_request,
        NULL,
        jsonb_build_object(
            'category_id', p_category,
            'source', r.source,
            'offers_created', v_offers
        )
    );

    RETURN v_offers;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    TO authenticated, service_role;


-- ===== 20261125190000_guard_care_request_matching.sql =====
-- Central completeness guard for care-request matching and booking.
-- Optional recipient fields (birth_year, care_level, notes) remain optional.

CREATE OR REPLACE FUNCTION public.care_request_is_complete(p_request uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  r public.care_requests%ROWTYPE;
  c public.care_recipients%ROWTYPE;
BEGIN
  SELECT *
  INTO r
  FROM public.care_requests
  WHERE id = p_request;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF r.recipient_id IS NULL OR r.category_id IS NULL THEN
    RETURN false;
  END IF;

  SELECT *
  INTO c
  FROM public.care_recipients
  WHERE id = r.recipient_id;

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  IF r.preferred_date IS NULL
     OR r.preferred_date < current_date
     OR r.preferred_date > current_date + 365
     OR r.time_from IS NULL
     OR r.time_to IS NULL
     OR r.time_to <= r.time_from
     OR r.duration_minutes IS NULL
     OR r.duration_minutes NOT BETWEEN 30 AND 600
     OR r.frequency NOT IN ('once', 'weekly', 'biweekly', 'monthly') THEN
    RETURN false;
  END IF;

  IF lower(r.source) IN ('api', 'voice') THEN
    IF nullif(btrim(c.full_name), '') IS NULL
       OR nullif(btrim(c.street), '') IS NULL
       OR nullif(btrim(c.postal_code), '') IS NULL
       OR nullif(btrim(c.city), '') IS NULL
       OR nullif(btrim(c.phone), '') IS NULL
       OR nullif(btrim(r.description), '') IS NULL
       OR r.requester_relationship NOT IN ('self', 'someone_else')
       OR nullif(btrim(r.requester_name), '') IS NULL
       OR nullif(btrim(r.requester_phone), '') IS NULL THEN
      RETURN false;
    END IF;
  END IF;

  RETURN true;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.care_request_is_complete(uuid)
  FROM PUBLIC, anon, authenticated;

-- Prevent automatic matching of incomplete requests.
CREATE OR REPLACE FUNCTION public.match_care_request(p_request uuid)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  r public.care_requests%ROWTYPE;
  v_count int;
BEGIN
  SELECT *
  INTO r
  FROM public.care_requests
  WHERE id = p_request
  FOR UPDATE;

  IF r.id IS NULL
     OR r.confirmation_status <> 'confirmed'
     OR r.matching_status NOT IN ('unmatched', 'no_match')
     OR NOT public.care_request_is_complete(p_request) THEN
    RETURN 0;
  END IF;

  INSERT INTO public.care_request_offers (request_id, organization_id)
  SELECT r.id, o.id
  FROM public.organizations o
  JOIN public.provider_services ps
    ON ps.organization_id = o.id
   AND ps.category_id = r.category_id
   AND ps.active
  WHERE o.status = 'active'
    AND (
      (r.city <> '' AND (
        lower(o.city) = lower(r.city)
        OR o.service_area ILIKE '%' || r.city || '%'
      ))
      OR
      (r.postal_code <> '' AND (
        o.postal_code = r.postal_code
        OR o.service_area ILIKE '%' || r.postal_code || '%'
      ))
    )
  ORDER BY
    (r.postal_code <> '' AND o.postal_code = r.postal_code) DESC,
    ps.price_per_hour ASC,
    o.created_at
  LIMIT 5
  ON CONFLICT (request_id, organization_id) DO NOTHING;

  GET DIAGNOSTICS v_count = ROW_COUNT;

  UPDATE public.care_requests
  SET matching_status = CASE
    WHEN v_count > 0 THEN 'offered'
    ELSE 'no_match'
  END
  WHERE id = r.id;

  PERFORM public.log_audit(
    'care_request.matched',
    'care_request',
    r.id,
    NULL,
    jsonb_build_object('offers', v_count)
  );

  RETURN v_count;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.match_care_request(uuid)
  FROM PUBLIC, anon, authenticated;

-- Prevent admins from manually offering incomplete requests.
CREATE OR REPLACE FUNCTION public.admin_offer_care_request(
  p_request uuid,
  p_org uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  r care_requests%ROWTYPE;
BEGIN
  IF NOT is_platform_admin() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT *
  INTO r
  FROM care_requests
  WHERE id = p_request
  FOR UPDATE;

  IF r.id IS NULL
     OR r.confirmation_status <> 'confirmed'
     OR r.matching_status NOT IN ('unmatched', 'offered', 'no_match') THEN
    RAISE EXCEPTION 'Invalid transition';
  END IF;

  IF NOT public.care_request_is_complete(p_request) THEN
    RAISE EXCEPTION 'Care request incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM organizations o
    JOIN provider_services ps ON ps.organization_id = o.id
    WHERE o.id = p_org
      AND o.status = 'active'
      AND ps.category_id = r.category_id
      AND ps.active
  ) THEN
    RAISE EXCEPTION 'Provider does not offer this service';
  END IF;

  INSERT INTO care_request_offers (request_id, organization_id)
  VALUES (r.id, p_org)
  ON CONFLICT (request_id, organization_id)
  DO UPDATE SET
    status = 'offered',
    responded_at = NULL,
    responded_by = NULL,
    note = ''
  WHERE care_request_offers.status IN ('declined', 'withdrawn');

  UPDATE care_requests
  SET matching_status = 'offered'
  WHERE id = r.id;

  PERFORM log_audit(
    'care_request.offered_by_admin',
    'care_request',
    r.id,
    p_org,
    '{}'::jsonb
  );
END;
$function$;


-- Prevent providers from accepting incomplete requests.
-- Declining an offer remains possible.
CREATE OR REPLACE FUNCTION public.respond_to_care_request_offer(
  p_offer uuid,
  p_accept boolean,
  p_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_request uuid;
  o care_request_offers%ROWTYPE;
  r care_requests%ROWTYPE;
  v_booking uuid;
  v_note text := left(coalesce(p_note, ''), 1000);
BEGIN
  SELECT request_id
  INTO v_request
  FROM care_request_offers
  WHERE id = p_offer;

  IF v_request IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT *
  INTO r
  FROM care_requests
  WHERE id = v_request
  FOR UPDATE;

  PERFORM 1
  FROM care_request_offers
  WHERE request_id = v_request
  ORDER BY id
  FOR UPDATE;

  SELECT *
  INTO o
  FROM care_request_offers
  WHERE id = p_offer;

  IF o.id IS NULL OR NOT is_org_admin(o.organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF o.status <> 'offered' THEN
    RAISE EXCEPTION 'No longer available';
  END IF;

  IF NOT p_accept THEN
    UPDATE care_request_offers
    SET status = 'declined',
        note = v_note,
        responded_at = now(),
        responded_by = auth.uid()
    WHERE id = o.id;

    IF r.matching_status = 'offered'
       AND NOT EXISTS (
         SELECT 1
         FROM care_request_offers
         WHERE request_id = r.id
           AND status = 'offered'
       ) THEN
      UPDATE care_requests
      SET matching_status = 'no_match'
      WHERE id = r.id;
    END IF;

    PERFORM log_audit(
      'care_request.offer_declined',
      'care_request',
      r.id,
      o.organization_id,
      '{}'::jsonb
    );

    RETURN NULL;
  END IF;

  IF r.matching_status <> 'offered'
     OR r.booking_id IS NOT NULL
     OR r.confirmation_status <> 'confirmed' THEN
    RAISE EXCEPTION 'No longer available';
  END IF;

  IF NOT public.care_request_is_complete(r.id) THEN
    RAISE EXCEPTION 'Request incomplete';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM organizations
    WHERE id = o.organization_id
      AND status = 'active'
  ) THEN
    RAISE EXCEPTION 'Organization not verified';
  END IF;

  INSERT INTO bookings (
    recipient_id,
    organization_id,
    category_id,
    requested_by,
    frequency,
    preferred_date,
    time_from,
    time_to,
    duration_minutes,
    notes,
    status,
    provider_note
  )
  VALUES (
    r.recipient_id,
    o.organization_id,
    r.category_id,
    r.created_by,
    r.frequency,
    r.preferred_date,
    r.time_from,
    r.time_to,
    r.duration_minutes,
    r.description,
    'confirmed',
    v_note
  )
  RETURNING id INTO v_booking;

  PERFORM log_booking_event(v_booking, 'confirmed', v_note);

  UPDATE care_requests
  SET matching_status = 'accepted',
      organization_id = o.organization_id,
      booking_id = v_booking
  WHERE id = r.id;

  UPDATE care_request_offers
  SET status = 'accepted',
      note = v_note,
      responded_at = now(),
      responded_by = auth.uid()
  WHERE id = o.id;

  UPDATE care_request_offers
  SET status = 'withdrawn',
      responded_at = now()
  WHERE request_id = r.id
    AND id <> o.id
    AND status = 'offered';

  PERFORM log_audit(
    'care_request.accepted',
    'care_request',
    r.id,
    o.organization_id,
    jsonb_build_object('booking_id', v_booking)
  );

  RETURN v_booking;
END;
$function$;


-- ===== 20261126100000_expand_ai_request_review_queue.sql =====
-- Show every care request that has an AI analysis,
-- regardless of source, confirmation status or matching status.

DROP FUNCTION IF EXISTS public.admin_list_ai_care_requests();

CREATE FUNCTION public.admin_list_ai_care_requests()
RETURNS TABLE (
    id uuid,
    created_at timestamptz,
    source text,
    postal_code text,
    city text,
    preferred_date date,
    summary text,
    suggested_category text,
    confidence numeric,
    confirmation_status text,
    matching_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        r.created_at,
        r.source,
        r.postal_code,
        r.city,
        r.preferred_date,
        COALESCE(r.ai_extraction ->> 'summary', ''),
        COALESCE(r.ai_extraction ->> 'suggested_category', ''),
        CASE
            WHEN COALESCE(r.ai_extraction ->> 'confidence', '')
                ~ '^[0-9]+([.][0-9]+)?$'
            THEN (r.ai_extraction ->> 'confidence')::numeric
            ELSE NULL
        END,
        r.confirmation_status,
        r.matching_status
    FROM public.care_requests r
    WHERE r.ai_extraction IS NOT NULL
    ORDER BY r.created_at DESC
    LIMIT 200;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    TO authenticated, service_role;


-- Allow admins to inspect AI-analyzed requests from every source.
-- Completion and approval eligibility checks remain unchanged.

CREATE OR REPLACE FUNCTION public.admin_get_ai_care_request(p_request uuid)
RETURNS TABLE (
    id uuid,
    description text,
    requirements text[],
    ai_extraction jsonb,
    confirmation_status text,
    matching_status text,
    source text,
    recipient_id uuid,
    requester_relationship text,
    requester_name text,
    requester_phone text,
    recipient_name text,
    birth_year integer,
    street text,
    recipient_postal_code text,
    recipient_city text,
    recipient_phone text,
    care_level text,
    recipient_notes text,
    preferred_date date,
    time_from time,
    time_to time,
    duration_minutes integer,
    frequency text,
    category_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        r.description,
        r.requirements,
        r.ai_extraction,
        r.confirmation_status,
        r.matching_status,
        r.source,
        r.recipient_id,
        r.requester_relationship,
        r.requester_name,
        r.requester_phone,
        cr.full_name,
        cr.birth_year,
        cr.street,
        cr.postal_code,
        cr.city,
        cr.phone,
        cr.care_level,
        cr.notes,
        r.preferred_date,
        r.time_from,
        r.time_to,
        r.duration_minutes,
        r.frequency,
        r.category_id
    FROM public.care_requests r
    LEFT JOIN public.care_recipients cr ON cr.id = r.recipient_id
    WHERE r.id = p_request
      AND r.ai_extraction IS NOT NULL;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    TO authenticated, service_role;


-- ===== 20261128223000_integration_claim_event_by_id.sql =====
CREATE OR REPLACE FUNCTION public.integration_claim_event_by_id(p_event_id uuid)
RETURNS TABLE (
  id uuid,
  type text,
  version smallint,
  occurred_at timestamptz,
  entity_type text,
  entity_id uuid,
  organization_id uuid,
  data jsonb,
  attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.platform_events e
  SET
    attempts = e.attempts + 1,
    locked_until = now() + interval '5 minutes'
  WHERE e.id = p_event_id
    AND e.delivery_status <> 'delivered'
    AND e.attempts < 10
    AND (e.locked_until IS NULL OR e.locked_until < now())
  RETURNING
    e.id,
    e.event_type,
    e.version,
    e.occurred_at,
    e.entity_type,
    e.entity_id,
    e.organization_id,
    e.data,
    e.attempts;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.integration_claim_event_by_id(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.integration_claim_event_by_id(uuid)
TO service_role;


-- ===== 20261128230000_claim_only_request_created.sql =====
CREATE OR REPLACE FUNCTION public.integration_claim_events(p_limit integer)
RETURNS TABLE (
  id uuid,
  type text,
  version smallint,
  occurred_at timestamptz,
  entity_type text,
  entity_id uuid,
  organization_id uuid,
  data jsonb,
  attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT e.id
    FROM public.platform_events e
    WHERE e.event_type = 'request.created'
      AND e.delivery_status <> 'delivered'
      AND e.attempts < 10
      AND (e.locked_until IS NULL OR e.locked_until < now())
    ORDER BY e.occurred_at
    LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.platform_events e
  SET
    attempts = e.attempts + 1,
    locked_until = now() + interval '5 minutes'
  FROM picked
  WHERE e.id = picked.id
  RETURNING
    e.id,
    e.event_type,
    e.version,
    e.occurred_at,
    e.entity_type,
    e.entity_id,
    e.organization_id,
    e.data,
    e.attempts;
END;
$$;


-- ===== 20261128233000_claim_only_unanalyzed_requests.sql =====
CREATE OR REPLACE FUNCTION public.integration_claim_events(p_limit integer)
RETURNS TABLE (
    id uuid,
    type text,
    version smallint,
    occurred_at timestamptz,
    entity_type text,
    entity_id uuid,
    organization_id uuid,
    data jsonb,
    attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    WITH picked AS (
        SELECT e.id
        FROM public.platform_events e
        JOIN public.care_requests r
            ON r.id = e.entity_id
        WHERE e.event_type = 'request.created'
          AND r.ai_extraction IS NULL
          AND e.delivery_status <> 'delivered'
          AND e.attempts < 10
          AND (e.locked_until IS NULL OR e.locked_until < now())
        ORDER BY e.occurred_at
        LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
        FOR UPDATE OF e SKIP LOCKED
    )
    UPDATE public.platform_events e
    SET
        attempts = e.attempts + 1,
        locked_until = now() + interval '5 minutes'
    FROM picked
    WHERE e.id = picked.id
    RETURNING
        e.id,
        e.event_type,
        e.version,
        e.occurred_at,
        e.entity_type,
        e.entity_id,
        e.organization_id,
        e.data,
        e.attempts;
END;
$$;


-- ===== 20261129140000_retry_unanalyzed_request_events.sql =====
CREATE OR REPLACE FUNCTION public.integration_claim_events(p_limit integer)
RETURNS TABLE (
    id uuid,
    type text,
    version smallint,
    occurred_at timestamptz,
    entity_type text,
    entity_id uuid,
    organization_id uuid,
    data jsonb,
    attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    WITH picked AS (
        SELECT e.id
        FROM public.platform_events e
        JOIN public.care_requests r ON r.id = e.entity_id
        WHERE e.event_type = 'request.created'
          AND r.ai_extraction IS NULL
          AND e.attempts < 10
          AND (e.locked_until IS NULL OR e.locked_until < now())
        ORDER BY e.occurred_at
        LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
        FOR UPDATE OF e SKIP LOCKED
    )
    UPDATE public.platform_events e
    SET
        attempts = e.attempts + 1,
        locked_until = now() + interval '5 minutes'
    FROM picked
    WHERE e.id = picked.id
    RETURNING
        e.id,
        e.event_type,
        e.version,
        e.occurred_at,
        e.entity_type,
        e.entity_id,
        e.organization_id,
        e.data,
        e.attempts;
END;
$$;


CREATE OR REPLACE FUNCTION public.integration_claim_event_by_id(p_event_id uuid)
RETURNS TABLE (
    id uuid,
    type text,
    version smallint,
    occurred_at timestamptz,
    entity_type text,
    entity_id uuid,
    organization_id uuid,
    data jsonb,
    attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    UPDATE public.platform_events e
    SET
        attempts = e.attempts + 1,
        locked_until = now() + interval '5 minutes'
    FROM public.care_requests r
    WHERE e.id = p_event_id
      AND r.id = e.entity_id
      AND e.event_type = 'request.created'
      AND r.ai_extraction IS NULL
      AND e.attempts < 10
      AND (e.locked_until IS NULL OR e.locked_until < now())
    RETURNING
        e.id,
        e.event_type,
        e.version,
        e.occurred_at,
        e.entity_type,
        e.entity_id,
        e.organization_id,
        e.data,
        e.attempts;
END;
$$;


CREATE OR REPLACE FUNCTION public.integration_ack_events(
    p_ids uuid[],
    p_ok boolean,
    p_error text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v integer;
    v_missing uuid[];
BEGIN
    IF p_ok THEN
        SELECT array_agg(e.id)
        INTO v_missing
        FROM public.platform_events e
        LEFT JOIN public.care_requests r ON r.id = e.entity_id
        WHERE e.id = ANY(coalesce(p_ids, '{}'::uuid[]))
          AND e.event_type = 'request.created'
          AND (r.id IS NULL OR r.ai_extraction IS NULL);

        IF coalesce(array_length(v_missing, 1), 0) > 0 THEN
            RAISE EXCEPTION
                'AI_ANALYSIS_NOT_SAVED: request.created event cannot be acknowledged successfully'
                USING ERRCODE = 'P0001',
                      DETAIL = array_to_string(v_missing, ',');
        END IF;
    END IF;

    UPDATE public.platform_events e
    SET
        delivery_status = CASE WHEN p_ok THEN 'delivered' ELSE 'failed' END,
        delivered_at = CASE WHEN p_ok THEN now() ELSE e.delivered_at END,
        last_error = CASE WHEN p_ok THEN NULL ELSE left(coalesce(p_error, ''), 500) END,
        locked_until = NULL
    WHERE e.id = ANY(coalesce(p_ids, '{}'::uuid[]))
      AND (
          e.delivery_status <> 'delivered'
          OR (p_ok AND e.event_type = 'request.created')
      );

    GET DIAGNOSTICS v = ROW_COUNT;
    RETURN v;
END;
$$;


-- ===== 20261130200000_privacy_safe_notifications.sql =====
/*
# Privacy-safe operational notifications

In-app notifications are private to one account. Email is opt-in, only sent to a
confirmed account email, and disabled until the official sender is configured.
Notification text and email links are generated from fixed templates; event
payloads contain identifiers and dates, never names, addresses, health details,
or free-form notes.
*/

ALTER TABLE public.platform_events
  DROP CONSTRAINT IF EXISTS platform_events_event_type_check;
ALTER TABLE public.platform_events
  ADD CONSTRAINT platform_events_event_type_check CHECK (event_type IN (
    'request.created','request.withdrawn','request.offered','request.accepted','request.declined','request.expired',
    'booking.created','appointment.scheduled','appointment.changed','helper.assigned','visit.started','visit.completed',
    'document.uploaded','reminder.due','provider.approved','provider.suspended',
    'helper.substitution_requested','service_record.missing','qualification.expiring'
  ));

ALTER TABLE public.consents DROP CONSTRAINT IF EXISTS consents_consent_type_check;
ALTER TABLE public.consents ADD CONSTRAINT consents_consent_type_check
  CHECK (consent_type IN (
    'terms','privacy_policy','health_data','ai_processing','voice_recording',
    'proactive_contact','marketing','operational_notifications'
  ));

CREATE TABLE IF NOT EXISTS public.notification_channel_configuration (
  channel text PRIMARY KEY CHECK (channel IN ('email','whatsapp_business','telegram')),
  active boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_channel_configuration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_channel_configuration FROM anon, authenticated;
GRANT SELECT ON public.notification_channel_configuration TO authenticated;
GRANT ALL ON public.notification_channel_configuration TO service_role;
DROP POLICY IF EXISTS "Signed-in users can view channel availability" ON public.notification_channel_configuration;
CREATE POLICY "Signed-in users can view channel availability"
  ON public.notification_channel_configuration FOR SELECT TO authenticated USING (true);

INSERT INTO public.notification_channel_configuration(channel, active)
VALUES ('email', false), ('whatsapp_business', false), ('telegram', false)
ON CONFLICT (channel) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  in_app_enabled boolean NOT NULL DEFAULT true,
  email_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_preferences FROM anon, authenticated;
GRANT SELECT ON public.notification_preferences TO authenticated;
GRANT ALL ON public.notification_preferences TO service_role;
DROP POLICY IF EXISTS "Users read their notification preferences" ON public.notification_preferences;
CREATE POLICY "Users read their notification preferences"
  ON public.notification_preferences FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.provider_notification_rules (
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('appointments','reminders','helper_requests','service_records','qualifications')),
  in_app_enabled boolean NOT NULL DEFAULT true,
  email_enabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organization_id, category)
);
ALTER TABLE public.provider_notification_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.provider_notification_rules FROM anon, authenticated;
GRANT SELECT ON public.provider_notification_rules TO authenticated;
GRANT ALL ON public.provider_notification_rules TO service_role;
DROP POLICY IF EXISTS "Provider admins read their notification rules" ON public.provider_notification_rules;
CREATE POLICY "Provider admins read their notification rules"
  ON public.provider_notification_rules FOR SELECT TO authenticated
  USING (public.is_org_admin(organization_id));

CREATE TABLE IF NOT EXISTS public.helper_qualifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  helper_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  qualification_name text NOT NULL CHECK (char_length(qualification_name) BETWEEN 1 AND 120),
  expires_on date NOT NULL,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS helper_qualifications_expiry_idx
  ON public.helper_qualifications(expires_on, organization_id);
CREATE INDEX IF NOT EXISTS helper_qualifications_helper_idx
  ON public.helper_qualifications(helper_id, organization_id);
ALTER TABLE public.helper_qualifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.helper_qualifications FROM anon, authenticated;
GRANT SELECT ON public.helper_qualifications TO authenticated;
GRANT ALL ON public.helper_qualifications TO service_role;
DROP POLICY IF EXISTS "Provider admins and current helpers read qualifications" ON public.helper_qualifications;
CREATE POLICY "Provider admins and current helpers read qualifications"
  ON public.helper_qualifications FOR SELECT TO authenticated
  USING (
    public.is_org_admin(organization_id)
    OR (helper_id = auth.uid() AND public.is_org_member(organization_id))
  );

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.platform_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  category text NOT NULL CHECK (category IN ('appointments','reminders','helper_requests','service_records','qualifications')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 300),
  secure_path text NOT NULL CHECK (secure_path ~ '^/(app|helper|provider|senior)/[a-zA-Z0-9/_-]*$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (event_id, user_id)
);
CREATE INDEX IF NOT EXISTS notifications_user_created_idx
  ON public.notifications(user_id, created_at DESC);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notifications FROM anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT ALL ON public.notifications TO service_role;
DROP POLICY IF EXISTS "Users read their own notifications" ON public.notifications;
CREATE POLICY "Users read their own notifications"
  ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE TABLE IF NOT EXISTS public.notification_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  notification_id uuid NOT NULL REFERENCES public.notifications(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('in_app','email')),
  status text NOT NULL CHECK (status IN ('pending','sending','delivered','failed','disabled','not_configured')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 8),
  retryable boolean NOT NULL DEFAULT false,
  next_attempt_at timestamptz,
  lease_until timestamptz,
  error_code text CHECK (error_code IS NULL OR error_code IN (
    'provider_unavailable','recipient_unavailable','bad_destination','rate_limited','provider_rejected'
  )),
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, channel)
);
CREATE INDEX IF NOT EXISTS notification_deliveries_pending_idx
  ON public.notification_deliveries(channel, status, next_attempt_at, updated_at);
CREATE INDEX IF NOT EXISTS notification_deliveries_user_idx
  ON public.notification_deliveries(user_id, channel, created_at DESC);
ALTER TABLE public.notification_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_deliveries FROM anon, authenticated;
GRANT SELECT ON public.notification_deliveries TO authenticated;
GRANT ALL ON public.notification_deliveries TO service_role;
DROP POLICY IF EXISTS "Users read their own notification delivery status" ON public.notification_deliveries;
CREATE POLICY "Users read their own notification delivery status"
  ON public.notification_deliveries FOR SELECT TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.notification_role_path(p_role text, p_category text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_role = 'family' AND p_category = 'reminders' THEN '/app/reminders'
    WHEN p_role = 'family' THEN '/app/appointments'
    WHEN p_role = 'senior' AND p_category = 'reminders' THEN '/senior/erinnerungen'
    WHEN p_role = 'senior' THEN '/senior/termine'
    WHEN p_role = 'helper' AND p_category = 'qualifications' THEN '/helper/settings'
    WHEN p_role = 'helper' AND p_category IN ('appointments','service_records') THEN '/helper/assignments'
    WHEN p_role = 'provider' AND p_category = 'qualifications' THEN '/provider/settings'
    WHEN p_role = 'provider' AND p_category = 'service_records' THEN '/provider/documentation'
    WHEN p_role = 'provider' AND p_category IN ('appointments','helper_requests') THEN '/provider/calendar'
    WHEN p_role = 'helper' THEN '/helper/notifications'
    WHEN p_role = 'provider' THEN '/provider/notifications'
    ELSE NULL
  END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_role_path(text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notification_create_for_user(
  p_event_id uuid,
  p_user_id uuid,
  p_organization_id uuid,
  p_category text,
  p_title text,
  p_body text,
  p_secure_path text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role text;
  v_pref public.notification_preferences%ROWTYPE;
  v_rule public.provider_notification_rules%ROWTYPE;
  v_in_app boolean;
  v_email_requested boolean;
  v_email_active boolean;
  v_notification_id uuid;
BEGIN
  SELECT account_type INTO v_role FROM public.profiles WHERE id = p_user_id;
  IF v_role IS NULL OR p_event_id IS NULL OR p_category NOT IN
    ('appointments','reminders','helper_requests','service_records','qualifications') THEN
    RETURN;
  END IF;

  IF NOT (
    (v_role = 'family' AND p_secure_path LIKE '/app/%')
    OR (v_role = 'senior' AND p_secure_path LIKE '/senior/%')
    OR (v_role = 'helper' AND p_secure_path LIKE '/helper/%')
    OR (v_role = 'provider' AND p_secure_path LIKE '/provider/%')
  ) THEN
    RETURN;
  END IF;
  IF v_role = 'provider' AND (
    p_organization_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.organization_members
      WHERE organization_id = p_organization_id AND user_id = p_user_id AND role IN ('owner','staff')
    )
  ) THEN
    RETURN;
  END IF;
  IF v_role = 'helper' AND p_organization_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_organization_id AND user_id = p_user_id AND role = 'helper'
  ) THEN
    RETURN;
  END IF;

  SELECT * INTO v_pref FROM public.notification_preferences WHERE user_id = p_user_id;
  v_in_app := coalesce(v_pref.in_app_enabled, true);
  v_email_requested := coalesce(v_pref.email_enabled, false);

  IF v_role = 'provider' THEN
    SELECT * INTO v_rule FROM public.provider_notification_rules
    WHERE organization_id = p_organization_id AND category = p_category;
    v_in_app := v_in_app AND coalesce(v_rule.in_app_enabled, true);
    v_email_requested := v_email_requested AND coalesce(v_rule.email_enabled, false);
  END IF;
  IF NOT v_in_app AND NOT v_email_requested THEN
    RETURN;
  END IF;

  SELECT coalesce(bool_or(active), false) INTO v_email_active
  FROM public.notification_channel_configuration WHERE channel = 'email';

  INSERT INTO public.notifications(event_id, user_id, category, title, body, secure_path)
  VALUES (p_event_id, p_user_id, p_category, p_title, p_body, p_secure_path)
  ON CONFLICT (event_id, user_id) DO NOTHING
  RETURNING id INTO v_notification_id;
  IF v_notification_id IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.notification_deliveries(notification_id, user_id, channel, status, delivered_at)
  VALUES (
    v_notification_id, p_user_id, 'in_app',
    CASE WHEN v_in_app THEN 'delivered' ELSE 'disabled' END,
    CASE WHEN v_in_app THEN now() ELSE NULL END
  );
  IF v_email_requested THEN
    INSERT INTO public.notification_deliveries(notification_id, user_id, channel, status, next_attempt_at)
    VALUES (
      v_notification_id, p_user_id, 'email',
      CASE WHEN v_email_active THEN 'pending' ELSE 'not_configured' END,
      CASE WHEN v_email_active THEN now() ELSE NULL END
    );
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_create_for_user(uuid, uuid, uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notifications_from_platform_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_category text;
  v_title text;
  v_body text;
  v_provider_path text := '/provider/notifications';
  v_helper_path text := '/helper/notifications';
  v_family_path text := '/app/notifications';
  v_senior_path text := '/senior/notifications';
  v_target record;
  v_helper uuid;
  v_booking uuid;
  v_recipient uuid;
BEGIN
  CASE NEW.event_type
    WHEN 'appointment.scheduled' THEN
      v_category := 'appointments';
      v_title := 'Ein Termin wurde geplant';
      v_body := 'Ein neuer Termin ist in Ihrem geschützten Bereich verfügbar.';
    WHEN 'appointment.changed' THEN
      v_category := 'appointments';
      IF NEW.data->>'status' = 'cancelled' THEN
        v_title := 'Ein Termin wurde abgesagt';
        v_body := 'Ein Termin wurde abgesagt. Öffnen Sie Ihren geschützten Bereich für Details.';
      ELSE
        v_title := 'Ein Termin wurde geändert';
        v_body := 'Zeit oder Status eines Termins wurde aktualisiert.';
      END IF;
    WHEN 'helper.assigned' THEN
      v_category := 'appointments';
      v_title := 'Eine Hilfe wurde zugeteilt';
      v_body := 'Ein Teammitglied wurde einem Termin zugeteilt.';
    WHEN 'reminder.due' THEN
      v_category := 'reminders';
      v_title := 'Eine Erinnerung ist fällig';
      v_body := 'Eine Erinnerung ist fällig. Öffnen Sie den geschützten Bereich für Details.';
    WHEN 'helper.substitution_requested' THEN
      v_category := 'helper_requests';
      v_title := 'Eine Vertretung wurde angefragt';
      v_body := 'Ein Teammitglied bittet um Vertretung für einen bevorstehenden Einsatz.';
    WHEN 'service_record.missing' THEN
      v_category := 'service_records';
      v_title := 'Ein Leistungsnachweis fehlt';
      v_body := 'Für einen abgeschlossenen Einsatz liegt noch kein Leistungsnachweis vor.';
    WHEN 'qualification.expiring' THEN
      v_category := 'qualifications';
      v_title := 'Ein Ablaufdatum steht bevor';
      v_body := 'Im internen Register läuft eine eingetragene Qualifikation bald ab.';
    ELSE
      RETURN NEW;
  END CASE;

  IF NEW.event_type IN ('appointment.scheduled','appointment.changed','helper.assigned') THEN
    SELECT a.booking_id INTO v_booking FROM public.appointments a WHERE a.id = NEW.entity_id;
    IF v_booking IS NOT NULL THEN
      FOR v_target IN
        SELECT DISTINCT p.id AS user_id, p.account_type
        FROM (
          SELECT b.requested_by AS user_id
          FROM public.bookings b WHERE b.id = v_booking
          UNION
          SELECT cr.created_by
          FROM public.bookings b JOIN public.care_recipients cr ON cr.id = b.recipient_id
          WHERE b.id = v_booking
          UNION
          SELECT ra.user_id
          FROM public.bookings b JOIN public.recipient_access ra ON ra.recipient_id = b.recipient_id
          WHERE b.id = v_booking
        ) recipients
        JOIN public.profiles p ON p.id = recipients.user_id
        WHERE p.account_type IN ('family','senior')
      LOOP
        PERFORM public.notification_create_for_user(
          NEW.id, v_target.user_id, NULL, v_category, v_title, v_body,
          public.notification_role_path(v_target.account_type, v_category)
        );
      END LOOP;
    END IF;

    IF NEW.organization_id IS NOT NULL THEN
      FOR v_target IN
        SELECT m.user_id
        FROM public.organization_members m
        JOIN public.profiles p ON p.id = m.user_id AND p.account_type = 'provider'
        WHERE m.organization_id = NEW.organization_id AND m.role IN ('owner','staff')
      LOOP
        PERFORM public.notification_create_for_user(
          NEW.id, v_target.user_id, NEW.organization_id, v_category, v_title, v_body, v_provider_path
        );
      END LOOP;
    END IF;

    IF NEW.event_type = 'helper.assigned' THEN
      v_helper := nullif(NEW.data->>'helper_id','')::uuid;
      IF v_helper IS NOT NULL THEN
        PERFORM public.notification_create_for_user(
          NEW.id, v_helper, NEW.organization_id, v_category, v_title, v_body, v_helper_path
        );
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.event_type = 'reminder.due' THEN
    SELECT r.recipient_id INTO v_recipient FROM public.reminders r WHERE r.id = NEW.entity_id;
    FOR v_target IN
      SELECT p.id AS user_id, p.account_type
      FROM (
        SELECT r.created_by AS user_id FROM public.reminders r WHERE r.id = NEW.entity_id
        UNION
        SELECT r.assigned_to FROM public.reminders r WHERE r.id = NEW.entity_id
        UNION
        SELECT cr.created_by FROM public.care_recipients cr WHERE cr.id = v_recipient
        UNION
        SELECT cr.self_user_id FROM public.care_recipients cr WHERE cr.id = v_recipient
        UNION
        SELECT ra.user_id FROM public.recipient_access ra WHERE ra.recipient_id = v_recipient
      ) recipients
      JOIN public.profiles p ON p.id = recipients.user_id
    LOOP
      PERFORM public.notification_create_for_user(
        NEW.id, v_target.user_id, NULL, v_category, v_title, v_body,
        public.notification_role_path(v_target.account_type, v_category)
      );
    END LOOP;
    RETURN NEW;
  END IF;

  IF NEW.event_type = 'helper.substitution_requested' THEN
    v_helper := nullif(NEW.data->>'helper_id','')::uuid;
    IF v_helper IS NOT NULL THEN
      PERFORM public.notification_create_for_user(
        NEW.id, v_helper, NEW.organization_id, v_category,
        'Ihre Vertretungsbitte wurde weitergegeben',
        'Ihr Team wurde über Ihre Bitte um Vertretung informiert.', v_helper_path
      );
    END IF;
  ELSIF NEW.event_type = 'service_record.missing' THEN
    SELECT a.helper_id INTO v_helper FROM public.appointments a WHERE a.id = NEW.entity_id;
    IF v_helper IS NOT NULL THEN
      PERFORM public.notification_create_for_user(
        NEW.id, v_helper, NEW.organization_id, v_category, v_title, v_body, v_helper_path
      );
    END IF;
  ELSIF NEW.event_type = 'qualification.expiring' THEN
    v_helper := nullif(NEW.data->>'helper_id','')::uuid;
    IF v_helper IS NOT NULL THEN
      PERFORM public.notification_create_for_user(
        NEW.id, v_helper, NEW.organization_id, v_category, v_title, v_body, '/helper/settings'
      );
    END IF;
  END IF;

  IF NEW.organization_id IS NOT NULL THEN
    FOR v_target IN
      SELECT m.user_id
      FROM public.organization_members m
      JOIN public.profiles p ON p.id = m.user_id AND p.account_type = 'provider'
      WHERE m.organization_id = NEW.organization_id AND m.role IN ('owner','staff')
    LOOP
      PERFORM public.notification_create_for_user(
        NEW.id, v_target.user_id, NEW.organization_id, v_category, v_title, v_body,
        CASE WHEN v_category = 'qualifications' THEN '/provider/settings'
             WHEN v_category = 'service_records' THEN '/provider/documentation'
             ELSE v_provider_path END
      );
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notifications_from_platform_event() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS platform_events_notify_users ON public.platform_events;
CREATE TRIGGER platform_events_notify_users
  AFTER INSERT ON public.platform_events
  FOR EACH ROW EXECUTE FUNCTION public.notifications_from_platform_event();

CREATE OR REPLACE FUNCTION public.request_helper_substitution(p_appointment uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_organization uuid;
  v_starts_at timestamptz;
  v_event_id uuid;
BEGIN
  IF public.current_account_type() IS DISTINCT FROM 'helper' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT organization_id, starts_at INTO v_organization, v_starts_at
  FROM public.appointments
  WHERE id = p_appointment AND helper_id = auth.uid() AND status = 'assigned'
  FOR UPDATE;
  IF v_organization IS NULL OR v_starts_at <= now() THEN
    RAISE EXCEPTION 'Appointment unavailable';
  END IF;

  INSERT INTO public.platform_events(event_type, entity_type, entity_id, organization_id, data, dedupe_key)
  VALUES (
    'helper.substitution_requested', 'appointment', p_appointment, v_organization,
    jsonb_build_object('helper_id', auth.uid()),
    'helper.substitution_requested:' || p_appointment || ':' || auth.uid() || ':' || current_date
  )
  ON CONFLICT (dedupe_key) DO NOTHING
  RETURNING id INTO v_event_id;

  RETURN v_event_id IS NOT NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.request_helper_substitution(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_helper_substitution(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_notification_preferences()
RETURNS TABLE(in_app_enabled boolean, email_enabled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT coalesce(p.in_app_enabled, true), coalesce(p.email_enabled, false)
  FROM (SELECT auth.uid() AS user_id) self
  LEFT JOIN public.notification_preferences p ON p.user_id = self.user_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_notification_preferences() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_notification_preferences() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_notification_channel_status()
RETURNS TABLE(channel text, active boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT c.channel, c.active
  FROM public.notification_channel_configuration c
  ORDER BY c.channel;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_notification_channel_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_notification_channel_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.save_my_notification_preferences(
  p_in_app_enabled boolean,
  p_email_enabled boolean
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old_email boolean;
  v_email boolean := coalesce(p_email_enabled, false);
  v_channel_active boolean;
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT email_enabled INTO v_old_email
  FROM public.notification_preferences WHERE user_id = auth.uid();
  v_old_email := coalesce(v_old_email, false);
  SELECT coalesce(bool_or(active), false) INTO v_channel_active
  FROM public.notification_channel_configuration WHERE channel = 'email';
  IF v_email AND NOT v_channel_active THEN
    RAISE EXCEPTION 'Email channel unavailable';
  END IF;

  INSERT INTO public.notification_preferences(user_id, in_app_enabled, email_enabled, updated_at)
  VALUES (auth.uid(), coalesce(p_in_app_enabled, true), v_email, now())
  ON CONFLICT (user_id) DO UPDATE SET
    in_app_enabled = excluded.in_app_enabled,
    email_enabled = excluded.email_enabled,
    updated_at = now();

  IF v_old_email IS DISTINCT FROM v_email THEN
    INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
    VALUES (auth.uid(), 'operational_notifications', v_email, '1.0', 'web', auth.uid());
  END IF;

  IF NOT v_email THEN
    UPDATE public.notification_deliveries
    SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL,
        error_code = NULL, updated_at = now()
    WHERE user_id = auth.uid() AND channel = 'email'
      AND status IN ('pending','failed','not_configured');
  END IF;
  IF coalesce(p_in_app_enabled, true) THEN
    UPDATE public.notification_deliveries
    SET status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
    WHERE user_id = auth.uid() AND channel = 'in_app' AND status = 'disabled';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_my_notification_preferences(boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_notification_preferences(boolean, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_provider_notification_rules(p_organization_id uuid)
RETURNS TABLE(category text, in_app_enabled boolean, email_enabled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT categories.category, coalesce(r.in_app_enabled, true), coalesce(r.email_enabled, false)
  FROM unnest(ARRAY['appointments','reminders','helper_requests','service_records','qualifications']::text[]) categories(category)
  LEFT JOIN public.provider_notification_rules r
    ON r.organization_id = p_organization_id AND r.category = categories.category
  ORDER BY categories.category;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_provider_notification_rules(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_provider_notification_rules(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_provider_notification_rules(p_organization_id uuid, p_rules jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rule jsonb;
  v_category text;
  v_email_active boolean;
BEGIN
  IF NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_rules IS NULL OR jsonb_typeof(p_rules) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid notification rules';
  END IF;
  IF jsonb_array_length(p_rules) > 5 THEN
    RAISE EXCEPTION 'Invalid notification rules';
  END IF;
  SELECT coalesce(bool_or(active), false) INTO v_email_active
  FROM public.notification_channel_configuration WHERE channel = 'email';

  FOR v_rule IN SELECT value FROM jsonb_array_elements(p_rules)
  LOOP
    v_category := v_rule->>'category';
    IF v_category NOT IN ('appointments','reminders','helper_requests','service_records','qualifications')
       OR jsonb_typeof(v_rule->'in_app_enabled') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(v_rule->'email_enabled') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Invalid notification rule';
    END IF;
    IF (v_rule->>'email_enabled')::boolean AND NOT v_email_active THEN
      RAISE EXCEPTION 'Email channel unavailable';
    END IF;
    INSERT INTO public.provider_notification_rules(
      organization_id, category, in_app_enabled, email_enabled, updated_at
    )
    VALUES (
      p_organization_id, v_category,
      (v_rule->>'in_app_enabled')::boolean,
      (v_rule->>'email_enabled')::boolean,
      now()
    )
    ON CONFLICT (organization_id, category) DO UPDATE SET
      in_app_enabled = excluded.in_app_enabled,
      email_enabled = excluded.email_enabled,
      updated_at = now();

    IF NOT (v_rule->>'email_enabled')::boolean THEN
      UPDATE public.notification_deliveries d
      SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL,
          error_code = NULL, updated_at = now()
      FROM public.notifications n
      JOIN public.platform_events e ON e.id = n.event_id
      WHERE d.notification_id = n.id AND d.channel = 'email'
        AND n.category = v_category AND e.organization_id = p_organization_id
        AND d.status IN ('pending','failed','not_configured');
    END IF;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_provider_notification_rules(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_provider_notification_rules(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_helper_qualifications(p_organization_id uuid)
RETURNS TABLE(
  id uuid, helper_id uuid, qualification_name text, expires_on date,
  created_at timestamptz, updated_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role text := public.current_account_type();
BEGIN
  IF v_role = 'provider' AND NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF v_role = 'helper' AND NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_organization_id AND user_id = auth.uid() AND role = 'helper'
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF auth.uid() IS NULL OR v_role IS NULL OR v_role NOT IN ('provider','helper') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT q.id, q.helper_id, q.qualification_name, q.expires_on, q.created_at, q.updated_at
  FROM public.helper_qualifications q
  WHERE q.organization_id = p_organization_id
    AND (v_role = 'provider' OR q.helper_id = auth.uid())
  ORDER BY q.expires_on, q.qualification_name;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_helper_qualifications(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_helper_qualifications(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_helper_qualification(
  p_id uuid,
  p_organization_id uuid,
  p_helper_id uuid,
  p_qualification_name text,
  p_expires_on date
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF length(trim(coalesce(p_qualification_name,''))) NOT BETWEEN 1 AND 120
     OR p_expires_on IS NULL OR p_expires_on < current_date - 365
     OR p_expires_on > current_date + 3650 THEN
    RAISE EXCEPTION 'Invalid qualification';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_organization_id AND user_id = p_helper_id AND role = 'helper'
  ) THEN
    RAISE EXCEPTION 'Invalid helper';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.helper_qualifications(
      organization_id, helper_id, qualification_name, expires_on, created_by
    )
    VALUES (
      p_organization_id, p_helper_id, trim(p_qualification_name), p_expires_on, auth.uid()
    )
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.helper_qualifications
    SET helper_id = p_helper_id, qualification_name = trim(p_qualification_name),
        expires_on = p_expires_on, updated_at = now()
    WHERE id = p_id AND organization_id = p_organization_id
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Qualification not found'; END IF;
  END IF;
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_helper_qualification(uuid, uuid, uuid, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_helper_qualification(uuid, uuid, uuid, text, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.delete_helper_qualification(p_id uuid, p_organization_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  DELETE FROM public.helper_qualifications
  WHERE id = p_id AND organization_id = p_organization_id;
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.delete_helper_qualification(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_helper_qualification(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_notifications()
RETURNS TABLE(
  id uuid, category text, title text, body text, secure_path text,
  created_at timestamptz, read_at timestamptz, email_delivery_id uuid,
  email_status text, email_error_code text, email_retryable boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT n.id, n.category, n.title, n.body, n.secure_path, n.created_at, n.read_at,
    em.id, em.status, em.error_code, coalesce(em.retryable, false)
  FROM public.notifications n
  JOIN public.notification_deliveries ia
    ON ia.notification_id = n.id AND ia.user_id = auth.uid()
    AND ia.channel = 'in_app' AND ia.status = 'delivered'
  LEFT JOIN public.notification_deliveries em
    ON em.notification_id = n.id AND em.user_id = auth.uid() AND em.channel = 'email'
  WHERE n.user_id = auth.uid()
  ORDER BY n.created_at DESC
  LIMIT 100;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_notifications() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_notifications() TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_my_notification_read(p_notification_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.notifications n
  SET read_at = coalesce(n.read_at, now())
  WHERE n.id = p_notification_id AND n.user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.notification_deliveries d
      WHERE d.notification_id = n.id AND d.user_id = auth.uid()
        AND d.channel = 'in_app' AND d.status = 'delivered'
    );
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.mark_my_notification_read(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_my_notification_read(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.retry_my_notification_email(p_delivery_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_role text := public.current_account_type();
BEGIN
  IF auth.uid() IS NULL OR v_role IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.notification_deliveries d
  SET status = 'pending', retryable = false, next_attempt_at = now(),
      lease_until = NULL, error_code = NULL, updated_at = now()
  FROM public.notifications n
  JOIN public.platform_events e ON e.id = n.event_id
  JOIN public.notification_preferences p ON p.user_id = n.user_id AND p.email_enabled
  JOIN public.notification_channel_configuration c ON c.channel = 'email' AND c.active
  WHERE d.id = p_delivery_id AND d.notification_id = n.id
    AND d.user_id = auth.uid() AND n.user_id = auth.uid()
    AND d.channel = 'email' AND d.status = 'failed' AND d.retryable
    AND d.updated_at > now() - interval '24 hours'
    AND n.created_at > now() - interval '7 days'
    AND (
      v_role <> 'provider'
      OR EXISTS (
        SELECT 1 FROM public.provider_notification_rules r
        WHERE r.organization_id = e.organization_id
          AND r.category = n.category AND r.email_enabled
      )
    );
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.retry_my_notification_email(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retry_my_notification_email(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.notification_email_delivery_authorized(
  p_delivery_id uuid,
  p_recipient_email text
)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RETURN false;
  END IF;
  SELECT p.account_type INTO v_role
  FROM public.notification_deliveries d
  JOIN public.notifications n ON n.id = d.notification_id
  JOIN public.profiles p ON p.id = d.user_id
  JOIN auth.users u ON u.id = d.user_id AND u.email_confirmed_at IS NOT NULL
  JOIN public.notification_preferences pref ON pref.user_id = d.user_id AND pref.email_enabled
  JOIN public.notification_channel_configuration c ON c.channel = 'email' AND c.active
  WHERE d.id = p_delivery_id AND d.channel = 'email' AND d.status = 'sending'
    AND lower(u.email) = lower(p_recipient_email)
    AND n.created_at > now() - interval '7 days'
    AND (
      p.account_type <> 'provider'
      OR EXISTS (
        SELECT 1 FROM public.provider_notification_rules r
        JOIN public.platform_events e ON e.id = n.event_id
        WHERE r.organization_id = e.organization_id
          AND r.category = n.category AND r.email_enabled
      )
    );
  RETURN v_role IS NOT NULL;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_email_delivery_authorized(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_email_delivery_authorized(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_set_email_channel_ready(p_ready boolean)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  INSERT INTO public.notification_channel_configuration(channel, active, updated_at)
  VALUES ('email', coalesce(p_ready, false), now())
  ON CONFLICT (channel) DO UPDATE SET active = excluded.active, updated_at = now();

  IF coalesce(p_ready, false) THEN
    UPDATE public.notification_deliveries
    SET status = 'pending', next_attempt_at = now(), error_code = NULL,
        retryable = false, updated_at = now()
    WHERE channel = 'email' AND status = 'not_configured'
      AND created_at > now() - interval '7 days';
  ELSE
    UPDATE public.notification_deliveries
    SET status = 'not_configured', next_attempt_at = NULL,
        retryable = false, lease_until = NULL, updated_at = now()
    WHERE channel = 'email' AND status = 'pending';
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_set_email_channel_ready(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_set_email_channel_ready(boolean) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_claim_email_deliveries(p_limit integer DEFAULT 25)
RETURNS TABLE(
  delivery_id uuid, recipient_email text, title text, body text,
  secure_path text, idempotency_key text, attempt_number integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.notification_deliveries
  SET status = 'failed', retryable = false, next_attempt_at = NULL,
      lease_until = NULL, error_code = 'provider_unavailable', updated_at = now()
  WHERE channel = 'email' AND status = 'sending'
    AND lease_until < now() AND updated_at <= now() - interval '24 hours';

  RETURN QUERY
  WITH candidates AS (
    SELECT d.id
    FROM public.notification_deliveries d
    WHERE d.channel = 'email' AND d.attempts < 8
      AND (
        (d.status = 'pending' AND coalesce(d.next_attempt_at, now()) <= now())
        OR (d.status = 'failed' AND d.retryable AND d.next_attempt_at <= now()
            AND d.updated_at > now() - interval '24 hours')
        OR (d.status = 'sending' AND d.lease_until < now()
            AND d.updated_at > now() - interval '24 hours')
      )
    ORDER BY d.created_at
    LIMIT greatest(1, least(coalesce(p_limit, 25), 100))
    FOR UPDATE OF d SKIP LOCKED
  ),
  claimed AS (
    UPDATE public.notification_deliveries d
    SET status = 'sending', attempts = d.attempts + 1,
        lease_until = now() + interval '5 minutes', updated_at = now()
    FROM candidates c
    WHERE d.id = c.id
    RETURNING d.*
  )
  SELECT c.id,
    CASE WHEN u.email_confirmed_at IS NOT NULL THEN u.email ELSE NULL END,
    n.title, n.body, n.secure_path, c.id::text, c.attempts
  FROM claimed c
  JOIN public.notifications n ON n.id = c.notification_id
  JOIN auth.users u ON u.id = c.user_id
  WHERE c.status = 'sending';
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_claim_email_deliveries(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_claim_email_deliveries(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_ack_email_delivery(
  p_delivery_id uuid,
  p_success boolean,
  p_retryable boolean,
  p_error_code text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_updated integer;
  v_code text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  v_code := CASE
    WHEN p_error_code IN ('provider_unavailable','recipient_unavailable','bad_destination','rate_limited','provider_rejected')
      THEN p_error_code
    ELSE NULL
  END;
  UPDATE public.notification_deliveries
  SET status = CASE WHEN coalesce(p_success,false) THEN 'delivered' ELSE 'failed' END,
      delivered_at = CASE WHEN coalesce(p_success,false) THEN now() ELSE delivered_at END,
      retryable = CASE WHEN coalesce(p_success,false) THEN false
                       ELSE coalesce(p_retryable,false) AND attempts < 8
                         AND v_code IN ('provider_unavailable','rate_limited') END,
      next_attempt_at = CASE
        WHEN NOT coalesce(p_success,false) AND coalesce(p_retryable,false) AND attempts < 8
          AND v_code IN ('provider_unavailable','rate_limited')
        THEN now() + make_interval(secs => least(3600, 60 * power(2, greatest(attempts - 1, 0)))::integer)
        ELSE NULL END,
      lease_until = NULL,
      error_code = CASE WHEN coalesce(p_success,false) THEN NULL ELSE coalesce(v_code,'provider_unavailable') END,
      updated_at = now()
  WHERE id = p_delivery_id AND channel = 'email' AND status = 'sending';
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated = 1;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_ack_email_delivery(uuid, boolean, boolean, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_ack_email_delivery(uuid, boolean, boolean, text) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_skip_email_delivery(p_delivery_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.notification_deliveries
  SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL,
      error_code = NULL, updated_at = now()
  WHERE id = p_delivery_id AND channel = 'email' AND status = 'sending';
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_skip_email_delivery(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_skip_email_delivery(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.generate_notification_source_events()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' AND current_user <> 'postgres' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  INSERT INTO public.platform_events(event_type, entity_type, entity_id, organization_id, data, dedupe_key)
  SELECT 'service_record.missing', 'appointment', a.id, a.organization_id,
         jsonb_build_object('appointment_id', a.id),
         'service_record.missing:' || a.id
  FROM public.appointments a
  WHERE a.status = 'done' AND a.ends_at < now() - interval '24 hours'
    AND NOT EXISTS (SELECT 1 FROM public.service_records sr WHERE sr.appointment_id = a.id)
  ON CONFLICT (dedupe_key) DO NOTHING;

  INSERT INTO public.platform_events(event_type, entity_type, entity_id, organization_id, data, dedupe_key)
  SELECT 'qualification.expiring', 'helper_qualification', q.id, q.organization_id,
         jsonb_build_object('helper_id', q.helper_id, 'expires_on', q.expires_on),
         'qualification.expiring:' || q.id || ':' || q.expires_on
  FROM public.helper_qualifications q
  WHERE q.expires_on BETWEEN current_date AND current_date + 30
  ON CONFLICT (dedupe_key) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.generate_notification_source_events() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_notification_source_events() TO service_role;

CREATE OR REPLACE FUNCTION public.apply_notification_retention()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer;
BEGIN
  DELETE FROM public.notifications
  WHERE created_at < now() - make_interval(days => public.retention_days_for('notifications', 90));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.apply_notification_retention() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.apply_notification_retention() TO service_role;

INSERT INTO public.retention_policies(data_category, retention_days, auto_delete, legal_basis, description)
VALUES (
  'notifications', 90, true, 'Art. 5 Abs. 1 lit. e DSGVO (Speicherbegrenzung)',
  'Benachrichtigungsinhalte und Zustellstatus werden nach 90 Tagen gelöscht.'
)
ON CONFLICT (data_category) DO NOTHING;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'generate-notification-source-events') THEN
      PERFORM cron.schedule(
        'generate-notification-source-events', '15 7 * * *',
        'SELECT public.generate_notification_source_events()'
      );
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'apply-notification-retention') THEN
      PERFORM cron.schedule(
        'apply-notification-retention', '30 3 * * *',
        'SELECT public.apply_notification_retention()'
      );
    END IF;
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.export_my_data()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT public.mfa_satisfied() THEN
    RAISE EXCEPTION 'MFA required' USING ERRCODE = '42501';
  END IF;
  WITH recs AS (
    SELECT cr.* FROM public.care_recipients cr
    WHERE cr.created_by = v_uid
      OR EXISTS (SELECT 1 FROM public.recipient_access ra WHERE ra.recipient_id = cr.id AND ra.user_id = v_uid)
  ), bks AS (
    SELECT b.* FROM public.bookings b
    WHERE b.requested_by = v_uid OR b.recipient_id IN (SELECT id FROM recs)
  )
  SELECT jsonb_build_object(
    'exported_at', now(),
    'account', (SELECT jsonb_build_object(
      'id', p.id, 'email', u.email, 'full_name', p.full_name, 'phone', p.phone,
      'account_type', p.account_type, 'created_at', p.created_at
    ) FROM public.profiles p JOIN auth.users u ON u.id = p.id WHERE p.id = v_uid),
    'consents', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.created_at)
      FROM public.consents c WHERE c.user_id = v_uid), '[]'::jsonb),
    'organization_memberships', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'organization', o.name, 'role', m.role, 'since', m.created_at
    )) FROM public.organization_members m JOIN public.organizations o ON o.id = m.organization_id
      WHERE m.user_id = v_uid), '[]'::jsonb),
    'care_recipients', coalesce((SELECT jsonb_agg(to_jsonb(r)) FROM recs r), '[]'::jsonb),
    'recipient_access', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'recipient_id', ra.recipient_id, 'permission', ra.permission, 'since', ra.created_at
    )) FROM public.recipient_access ra WHERE ra.user_id = v_uid), '[]'::jsonb),
    'care_requests', coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM public.care_requests q
      WHERE q.created_by = v_uid OR q.recipient_id IN (SELECT id FROM recs)), '[]'::jsonb),
    'bookings', coalesce((SELECT jsonb_agg(to_jsonb(b)) FROM bks b), '[]'::jsonb),
    'appointments', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', a.id, 'booking_id', a.booking_id, 'starts_at', a.starts_at,
      'ends_at', a.ends_at, 'status', a.status
    )) FROM public.appointments a
      WHERE a.booking_id IN (SELECT id FROM bks) OR a.helper_id = v_uid), '[]'::jsonb),
    'service_records', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', s.id, 'appointment_id', s.appointment_id, 'started_at', s.started_at,
      'ended_at', s.ended_at, 'tasks', s.tasks, 'notes', s.notes, 'status', s.status
    )) FROM public.service_records s JOIN public.appointments a ON a.id = s.appointment_id
      WHERE s.helper_id = v_uid OR (s.status = 'released' AND a.booking_id IN (SELECT id FROM bks))), '[]'::jsonb),
    'reminders', coalesce((SELECT jsonb_agg(to_jsonb(rm)) FROM public.reminders rm
      WHERE rm.created_by = v_uid OR rm.assigned_to = v_uid OR rm.recipient_id IN (SELECT id FROM recs)), '[]'::jsonb),
    'documents', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', d.id, 'recipient_id', d.recipient_id, 'title', d.title, 'category', d.category,
      'mime_type', d.mime_type, 'size_bytes', d.size_bytes, 'created_at', d.created_at
    )) FROM public.documents d WHERE d.recipient_id IN (SELECT id FROM recs)), '[]'::jsonb),
    'notification_preferences', coalesce((SELECT to_jsonb(p) FROM public.notification_preferences p WHERE p.user_id = v_uid), '{}'::jsonb),
    'notifications', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'category', n.category, 'title', n.title, 'body', n.body, 'created_at', n.created_at, 'read_at', n.read_at,
      'deliveries', (SELECT jsonb_agg(jsonb_build_object('channel', d.channel, 'status', d.status,
        'attempts', d.attempts, 'error_code', d.error_code, 'delivered_at', d.delivered_at))
        FROM public.notification_deliveries d WHERE d.notification_id = n.id AND d.user_id = v_uid)
    ) ORDER BY n.created_at) FROM public.notifications n WHERE n.user_id = v_uid), '[]'::jsonb),
    'helper_qualifications', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'qualification_name', q.qualification_name, 'expires_on', q.expires_on, 'organization_id', q.organization_id
    )) FROM public.helper_qualifications q WHERE q.helper_id = v_uid), '[]'::jsonb),
    'activity_log', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'at', l.created_at, 'action', l.action, 'entity', l.entity_type
    )) FROM public.audit_logs l WHERE l.actor_id = v_uid), '[]'::jsonb)
  ) INTO v;
  PERFORM public.log_audit('privacy.data_exported', 'profile', v_uid, NULL, '{}'::jsonb);
  RETURN v;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.export_my_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_my_data() TO authenticated;


-- ===== 20261130220000_future_care_interest.sql =====
-- Future-care interest intake. The form and database path remain disabled until
-- provider partnerships and a staffed operating process are in place.

INSERT INTO public.feature_flags (key, enabled, maturity, label, description)
VALUES (
  'future_care_interest',
  false,
  'planned',
  'Interesse an künftigen Pflegeleistungen',
  'Standardmäßig gesperrt. Erst nach bestätigten Partnerschaften, Datenschutzprüfung und einem dokumentierten Bearbeitungsprozess freigeben.'
)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.future_care_interest_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
  postal_code text NOT NULL CHECK (postal_code ~ '^[0-9]{5}$'),
  service_category text NOT NULL CHECK (
    service_category IN (
      'ambulante_pflege',
      'tagespflege',
      'kurzzeitpflege',
      'vollstationaere_pflege',
      'betreutes_wohnen'
    )
  ),
  desired_start_date date,
  contact_preference text NOT NULL CHECK (contact_preference IN ('email', 'phone')),
  contact_email text,
  contact_phone text,
  care_level smallint CHECK (care_level IS NULL OR care_level BETWEEN 1 AND 5),
  callback_requested boolean NOT NULL DEFAULT false,
  privacy_consent_at timestamptz NOT NULL,
  care_level_consent_at timestamptz,
  consent_version text NOT NULL DEFAULT 'future-care-interest-v1',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (contact_preference = 'email' AND contact_email IS NOT NULL AND contact_phone IS NULL)
    OR (contact_preference = 'phone' AND contact_phone IS NOT NULL AND contact_email IS NULL)
  ),
  CHECK (NOT callback_requested OR contact_preference = 'phone'),
  CHECK (care_level IS NULL OR care_level_consent_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS future_care_interest_created_idx
  ON public.future_care_interest_submissions (created_at DESC);

ALTER TABLE public.future_care_interest_submissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.future_care_interest_submissions FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.future_care_interest_submissions TO service_role;

CREATE OR REPLACE FUNCTION public.submit_future_care_interest(
  p_postal_code text,
  p_service_category text,
  p_desired_start_date date,
  p_contact_preference text,
  p_contact_email text,
  p_contact_phone text,
  p_care_level smallint,
  p_callback_requested boolean,
  p_privacy_consent boolean,
  p_care_level_consent boolean,
  p_honeypot text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text;
  v_phone text;
  v_phone_digits text;
  v_rate_key text;
  v_id uuid;
BEGIN
  IF NOT coalesce(public.feature_enabled('future_care_interest'), false) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'feature_disabled';
  END IF;

  IF nullif(trim(coalesce(p_honeypot, '')), '') IS NOT NULL THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'invalid_submission';
  END IF;

  IF p_postal_code IS NULL OR p_postal_code !~ '^[0-9]{5}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_postal_code';
  END IF;

  IF p_service_category IS NULL OR p_service_category NOT IN (
    'ambulante_pflege',
    'tagespflege',
    'kurzzeitpflege',
    'vollstationaere_pflege',
    'betreutes_wohnen'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_service_category';
  END IF;

  IF p_desired_start_date IS NOT NULL AND p_desired_start_date < current_date THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_start_date';
  END IF;

  IF p_privacy_consent IS DISTINCT FROM true THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'privacy_consent_required';
  END IF;

  IF p_care_level IS NOT NULL AND (
    p_care_level NOT BETWEEN 1 AND 5 OR p_care_level_consent IS DISTINCT FROM true
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'care_level_consent_required';
  END IF;

  IF p_contact_preference = 'email' THEN
    v_email := lower(trim(coalesce(p_contact_email, '')));
    IF length(v_email) > 254 OR v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'valid_email_required';
    END IF;
    v_phone := NULL;
  ELSIF p_contact_preference = 'phone' THEN
    v_phone := trim(coalesce(p_contact_phone, ''));
    IF length(v_phone) < 7 OR length(v_phone) > 30 OR v_phone !~ '^\+?[0-9][0-9 ()./-]{6,29}$' THEN
      RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'valid_phone_required';
    END IF;
    v_email := NULL;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'invalid_contact_preference';
  END IF;

  IF coalesce(p_callback_requested, false) AND p_contact_preference <> 'phone' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'callback_requires_phone';
  END IF;

  v_phone_digits := CASE WHEN v_phone IS NULL THEN NULL ELSE regexp_replace(v_phone, '[^0-9]', '', 'g') END;
  v_rate_key := coalesce(v_email, v_phone_digits);
  PERFORM pg_advisory_xact_lock(hashtext('future-care-interest:' || v_rate_key));

  IF EXISTS (
    SELECT 1
    FROM public.future_care_interest_submissions AS prior
    WHERE prior.created_at > now() - interval '24 hours'
      AND (
        (v_email IS NOT NULL AND prior.contact_email = v_email)
        OR (
          v_phone_digits IS NOT NULL
          AND regexp_replace(coalesce(prior.contact_phone, ''), '[^0-9]', '', 'g') = v_phone_digits
        )
      )
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'duplicate_submission';
  END IF;

  INSERT INTO public.future_care_interest_submissions (
    requester_id,
    postal_code,
    service_category,
    desired_start_date,
    contact_preference,
    contact_email,
    contact_phone,
    care_level,
    callback_requested,
    privacy_consent_at,
    care_level_consent_at,
    consent_version
  )
  VALUES (
    auth.uid(),
    p_postal_code,
    p_service_category,
    p_desired_start_date,
    p_contact_preference,
    v_email,
    v_phone,
    p_care_level,
    coalesce(p_callback_requested, false),
    now(),
    CASE WHEN p_care_level IS NOT NULL THEN now() ELSE NULL END,
    'future-care-interest-v1'
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_future_care_interest(
  text, text, date, text, text, text, smallint, boolean, boolean, boolean, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_future_care_interest(
  text, text, date, text, text, text, smallint, boolean, boolean, boolean, text
) TO anon, authenticated;


-- ===== 20261130230000_neighborhood_assistance.sql =====
/*
  Private volunteer neighborhood-assistance records, kept separate from
  commercial bookings, service records, and invoices.

  NRW rule notes are based on:
  - AnFöVO NRW § 11, current version valid from 2026-02-19:
    https://recht.nrw.de/lrgv/rechtsverordnung/19022026-anerkennungs-und-foerderungsverordnung-anfoevo
  - NRW MAGS Nachbarschaftshilfe guidance:
    https://www.mags.nrw/startseite/pflege-und-alter/alter-und-pflege/leben-mit-pflegebeduerftigkeit/unterstuetzung-fuer-0
  - NRW MAGS sample declaration:
    https://www.mags.nrw/system/files/media/document/file/mustererklarung-zur-nachbarschaftshilfe.pdf
  - TK guidance on insurer review and receipt fields:
    https://www.tk.de/techniker/pflegeversicherung/ueberblick-pflegeleistungen-pflegegrade/zu-hause-gepflegt/angebote-unterstuetzung-alltag-entlastung-pflege/nachbarschaftshilfe-uebersicht-bundeslaender-2157582

  The platform stores declarations and evidence, but does not certify eligibility
  or promise that any insurer will reimburse an expense. NRW rules are not used
  for other federal states.
*/

CREATE TABLE IF NOT EXISTS public.neighborhood_assistance_rules (
  state_code text PRIMARY KEY CHECK (state_code IN (
    'DE-BW','DE-BY','DE-BE','DE-BB','DE-HB','DE-HH','DE-HE','DE-MV',
    'DE-NI','DE-NW','DE-RP','DE-SL','DE-SN','DE-ST','DE-SH','DE-TH'
  )),
  state_name text NOT NULL,
  configuration_status text NOT NULL DEFAULT 'not_configured'
    CHECK (configuration_status IN ('configured','not_configured')),
  source_url text,
  effective_from date,
  source_checked_at date,
  rule_payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    configuration_status = 'not_configured'
    OR (source_url IS NOT NULL AND effective_from IS NOT NULL AND source_checked_at IS NOT NULL)
  )
);

INSERT INTO public.neighborhood_assistance_rules
  (state_code, state_name, configuration_status, source_url, effective_from, source_checked_at, rule_payload)
VALUES
  ('DE-BW','Baden-Württemberg','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-BY','Bayern','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-BE','Berlin','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-BB','Brandenburg','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-HB','Bremen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-HH','Hamburg','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-HE','Hessen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-MV','Mecklenburg-Vorpommern','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-NI','Niedersachsen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-NW','Nordrhein-Westfalen','configured',
    'https://www.mags.nrw/startseite/pflege-und-alter/alter-und-pflege/leben-mit-pflegebeduerftigkeit/unterstuetzung-fuer-0',
    '2024-01-01','2026-11-30',
    '{
      "volunteer_declaration_required": true,
      "exclude_relationship_within_second_degree": true,
      "exclude_shared_household": true,
      "exclude_registered_caregiver": true,
      "training_paths": ["course", "information_material_confirmation"],
      "insurer_data_match_consent_required": true,
      "supported_person_count_is_self_declared": true,
      "supported_person_count_limit": null,
      "monthly_entitlement_eur": 131,
      "legal_source": "https://recht.nrw.de/lrgv/rechtsverordnung/19022026-anerkennungs-und-foerderungsverordnung-anfoevo"
    }'::jsonb),
  ('DE-RP','Rheinland-Pfalz','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-SL','Saarland','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-SN','Sachsen','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-ST','Sachsen-Anhalt','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-SH','Schleswig-Holstein','not_configured',NULL,NULL,NULL,'{}'::jsonb),
  ('DE-TH','Thüringen','not_configured',NULL,NULL,NULL,'{}'::jsonb)
ON CONFLICT (state_code) DO NOTHING;

ALTER TABLE public.neighborhood_assistance_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.neighborhood_assistance_rules FROM anon, authenticated;
GRANT SELECT ON public.neighborhood_assistance_rules TO authenticated;
DROP POLICY IF EXISTS "Neighborhood assistance rules are readable" ON public.neighborhood_assistance_rules;
CREATE POLICY "Neighborhood assistance rules are readable"
  ON public.neighborhood_assistance_rules FOR SELECT TO authenticated
  USING (true);

CREATE TABLE IF NOT EXISTS public.neighborhood_volunteer_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  volunteer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.care_recipients(id) ON DELETE CASCADE,
  state_code text NOT NULL REFERENCES public.neighborhood_assistance_rules(state_code),
  volunteer_declared boolean NOT NULL,
  related_within_second_degree boolean NOT NULL,
  same_household boolean NOT NULL,
  is_registered_caregiver boolean NOT NULL,
  training_path text NOT NULL CHECK (training_path IN ('course','info')),
  training_confirmed boolean NOT NULL DEFAULT false,
  insurer_data_match_consent boolean NOT NULL DEFAULT false,
  supported_person_count smallint NOT NULL CHECK (supported_person_count BETWEEN 1 AND 99),
  review_status text NOT NULL DEFAULT 'pending'
    CHECK (review_status IN ('pending','reviewed','needs_changes')),
  review_note text,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (volunteer_id, recipient_id)
);
CREATE INDEX IF NOT EXISTS neighborhood_applications_recipient_idx
  ON public.neighborhood_volunteer_applications(recipient_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS neighborhood_applications_volunteer_idx
  ON public.neighborhood_volunteer_applications(volunteer_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.neighborhood_assistance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.neighborhood_volunteer_applications(id) ON DELETE CASCADE,
  activity_date date NOT NULL,
  activity_type text NOT NULL CHECK (activity_type IN ('companionship','shopping','walk','household','other')),
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 1440),
  expense_amount numeric(8,2) NOT NULL DEFAULT 0 CHECK (expense_amount BETWEEN 0 AND 1000),
  expense_note text CHECK (expense_note IS NULL OR char_length(expense_note) <= 300),
  insurer_confirmation_status text NOT NULL DEFAULT 'pending'
    CHECK (insurer_confirmation_status IN ('pending','confirmed','declined')),
  insurer_note text CHECK (insurer_note IS NULL OR char_length(insurer_note) <= 500),
  insurer_reported_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  insurer_reported_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS neighborhood_records_application_date_idx
  ON public.neighborhood_assistance_records(application_id, activity_date DESC);

CREATE TABLE IF NOT EXISTS public.neighborhood_assistance_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL REFERENCES public.neighborhood_volunteer_applications(id) ON DELETE CASCADE,
  record_id uuid REFERENCES public.neighborhood_assistance_records(id) ON DELETE CASCADE,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  document_type text NOT NULL CHECK (document_type IN ('training','expense','other')),
  storage_path text NOT NULL UNIQUE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  mime_type text NOT NULL CHECK (mime_type IN ('application/pdf','image/jpeg','image/png')),
  size_bytes bigint NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  status text NOT NULL DEFAULT 'quarantined'
    CHECK (status IN ('quarantined','available','rejected')),
  content_verified_at timestamptz,
  malware_scan_status text NOT NULL DEFAULT 'pending'
    CHECK (malware_scan_status IN ('pending','clean','infected','failed','not_configured')),
  malware_scanned_at timestamptz,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (document_type <> 'training' OR record_id IS NULL)
);
CREATE INDEX IF NOT EXISTS neighborhood_documents_application_idx
  ON public.neighborhood_assistance_documents(application_id, created_at DESC);
CREATE INDEX IF NOT EXISTS neighborhood_documents_record_idx
  ON public.neighborhood_assistance_documents(record_id, created_at DESC)
  WHERE record_id IS NOT NULL;

ALTER TABLE public.neighborhood_volunteer_applications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.neighborhood_assistance_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.neighborhood_assistance_documents ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.neighborhood_volunteer_applications FROM anon, authenticated;
REVOKE ALL ON public.neighborhood_assistance_records FROM anon, authenticated;
REVOKE ALL ON public.neighborhood_assistance_documents FROM anon, authenticated;
GRANT SELECT ON public.neighborhood_volunteer_applications TO authenticated;
GRANT SELECT ON public.neighborhood_assistance_records TO authenticated;
GRANT SELECT ON public.neighborhood_assistance_documents TO authenticated;

CREATE OR REPLACE FUNCTION public.is_neighborhood_application_party(p_application uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.neighborhood_volunteer_applications a
    WHERE a.id = p_application
      AND (
        a.volunteer_id = auth.uid()
        OR public.can_access_recipient(a.recipient_id)
        OR public.is_platform_admin()
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_neighborhood_application_party(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_neighborhood_application_party(uuid) TO authenticated;

DROP POLICY IF EXISTS "Volunteer and recipient parties read neighborhood applications" ON public.neighborhood_volunteer_applications;
CREATE POLICY "Volunteer and recipient parties read neighborhood applications"
  ON public.neighborhood_volunteer_applications FOR SELECT TO authenticated
  USING (volunteer_id = auth.uid() OR public.can_access_recipient(recipient_id) OR public.is_platform_admin());

DROP POLICY IF EXISTS "Parties read neighborhood assistance records" ON public.neighborhood_assistance_records;
CREATE POLICY "Parties read neighborhood assistance records"
  ON public.neighborhood_assistance_records FOR SELECT TO authenticated
  USING (public.is_neighborhood_application_party(application_id));

CREATE OR REPLACE FUNCTION public.is_neighborhood_document_party(p_document uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.neighborhood_assistance_documents d
    JOIN public.neighborhood_volunteer_applications a ON a.id = d.application_id
    WHERE d.id = p_document
      AND (
        d.uploaded_by = auth.uid()
        OR public.is_platform_admin()
        OR (d.record_id IS NOT NULL AND public.can_access_recipient(a.recipient_id))
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.is_neighborhood_document_party(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_neighborhood_document_party(uuid) TO authenticated;

DROP POLICY IF EXISTS "Parties read neighborhood assistance documents" ON public.neighborhood_assistance_documents;
CREATE POLICY "Parties read neighborhood assistance documents"
  ON public.neighborhood_assistance_documents FOR SELECT TO authenticated
  USING (public.is_neighborhood_document_party(id));

DROP TRIGGER IF EXISTS neighborhood_applications_touch ON public.neighborhood_volunteer_applications;
CREATE TRIGGER neighborhood_applications_touch
  BEFORE UPDATE ON public.neighborhood_volunteer_applications
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.save_neighborhood_volunteer_application(
  p_id uuid,
  p_recipient uuid,
  p_state_code text,
  p_volunteer_declared boolean,
  p_related_within_second_degree boolean,
  p_same_household boolean,
  p_is_registered_caregiver boolean,
  p_training_path text,
  p_training_confirmed boolean,
  p_insurer_data_match_consent boolean,
  p_supported_person_count integer
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_existing public.neighborhood_volunteer_applications%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_recipient IS NULL OR NOT public.can_manage_recipient(p_recipient) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.neighborhood_assistance_rules WHERE state_code = p_state_code) THEN
    RAISE EXCEPTION 'Invalid state';
  END IF;
  IF p_training_path NOT IN ('course','info') THEN RAISE EXCEPTION 'Invalid training path'; END IF;
  IF p_supported_person_count IS NULL OR p_supported_person_count NOT BETWEEN 1 AND 99 THEN
    RAISE EXCEPTION 'Invalid supported-person count';
  END IF;
  IF p_volunteer_declared IS NULL OR p_related_within_second_degree IS NULL OR p_same_household IS NULL
     OR p_is_registered_caregiver IS NULL OR p_training_confirmed IS NULL
     OR p_insurer_data_match_consent IS NULL THEN
    RAISE EXCEPTION 'All declaration fields are required';
  END IF;

  IF p_id IS NULL THEN
    INSERT INTO public.neighborhood_volunteer_applications (
      volunteer_id, recipient_id, state_code, volunteer_declared,
      related_within_second_degree, same_household, is_registered_caregiver,
      training_path, training_confirmed, insurer_data_match_consent, supported_person_count
    ) VALUES (
      auth.uid(), p_recipient, p_state_code, p_volunteer_declared,
      p_related_within_second_degree, p_same_household, p_is_registered_caregiver,
      p_training_path, p_training_confirmed, p_insurer_data_match_consent, p_supported_person_count
    )
    ON CONFLICT (volunteer_id, recipient_id) DO UPDATE SET
      state_code = EXCLUDED.state_code,
      volunteer_declared = EXCLUDED.volunteer_declared,
      related_within_second_degree = EXCLUDED.related_within_second_degree,
      same_household = EXCLUDED.same_household,
      is_registered_caregiver = EXCLUDED.is_registered_caregiver,
      training_path = EXCLUDED.training_path,
      training_confirmed = EXCLUDED.training_confirmed,
      insurer_data_match_consent = EXCLUDED.insurer_data_match_consent,
      supported_person_count = EXCLUDED.supported_person_count,
      review_status = 'pending',
      review_note = NULL,
      reviewed_by = NULL,
      reviewed_at = NULL
    WHERE NOT EXISTS (
      SELECT 1 FROM public.neighborhood_assistance_records r
      WHERE r.application_id = neighborhood_volunteer_applications.id
    )
    OR ROW(
      neighborhood_volunteer_applications.state_code,
      neighborhood_volunteer_applications.volunteer_declared,
      neighborhood_volunteer_applications.related_within_second_degree,
      neighborhood_volunteer_applications.same_household,
      neighborhood_volunteer_applications.is_registered_caregiver,
      neighborhood_volunteer_applications.training_path,
      neighborhood_volunteer_applications.training_confirmed,
      neighborhood_volunteer_applications.insurer_data_match_consent,
      neighborhood_volunteer_applications.supported_person_count
    ) IS NOT DISTINCT FROM ROW(
      EXCLUDED.state_code, EXCLUDED.volunteer_declared, EXCLUDED.related_within_second_degree,
      EXCLUDED.same_household, EXCLUDED.is_registered_caregiver, EXCLUDED.training_path,
      EXCLUDED.training_confirmed, EXCLUDED.insurer_data_match_consent, EXCLUDED.supported_person_count
    )
    RETURNING id INTO v_id;
    IF v_id IS NULL THEN RAISE EXCEPTION 'Declarations cannot change after help is recorded'; END IF;
  ELSE
    SELECT * INTO v_existing
      FROM public.neighborhood_volunteer_applications
      WHERE id = p_id AND volunteer_id = auth.uid()
      FOR UPDATE;
    IF v_existing.id IS NULL OR v_existing.recipient_id <> p_recipient THEN RAISE EXCEPTION 'Not authorized'; END IF;
    IF EXISTS (SELECT 1 FROM public.neighborhood_assistance_records r WHERE r.application_id = p_id)
       AND ROW(
         v_existing.state_code, v_existing.volunteer_declared, v_existing.related_within_second_degree,
         v_existing.same_household, v_existing.is_registered_caregiver, v_existing.training_path,
         v_existing.training_confirmed, v_existing.insurer_data_match_consent, v_existing.supported_person_count
       ) IS DISTINCT FROM ROW(
         p_state_code, p_volunteer_declared, p_related_within_second_degree, p_same_household,
         p_is_registered_caregiver, p_training_path, p_training_confirmed,
         p_insurer_data_match_consent, p_supported_person_count
       ) THEN
      RAISE EXCEPTION 'Declarations cannot change after help is recorded';
    END IF;
    UPDATE public.neighborhood_volunteer_applications SET
      state_code = p_state_code,
      volunteer_declared = p_volunteer_declared,
      related_within_second_degree = p_related_within_second_degree,
      same_household = p_same_household,
      is_registered_caregiver = p_is_registered_caregiver,
      training_path = p_training_path,
      training_confirmed = p_training_confirmed,
      insurer_data_match_consent = p_insurer_data_match_consent,
      supported_person_count = p_supported_person_count,
      review_status = 'pending',
      review_note = NULL,
      reviewed_by = NULL,
      reviewed_at = NULL
    WHERE id = p_id
    RETURNING id INTO v_id;
  END IF;

  PERFORM public.log_audit('neighborhood.application_saved', 'neighborhood_application', v_id, NULL,
    jsonb_build_object('state_code', p_state_code));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_neighborhood_volunteer_application(uuid,uuid,text,boolean,boolean,boolean,boolean,text,boolean,boolean,integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_neighborhood_volunteer_application(uuid,uuid,text,boolean,boolean,boolean,boolean,text,boolean,boolean,integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.record_neighborhood_assistance(
  p_application uuid,
  p_activity_date date,
  p_activity_type text,
  p_duration_minutes integer,
  p_expense_amount numeric,
  p_expense_note text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.neighborhood_volunteer_applications a
    WHERE a.id = p_application AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_activity_date IS NULL OR p_activity_date > current_date THEN RAISE EXCEPTION 'Invalid activity date'; END IF;
  IF p_activity_type NOT IN ('companionship','shopping','walk','household','other') THEN RAISE EXCEPTION 'Invalid activity type'; END IF;
  IF p_duration_minutes IS NULL OR p_duration_minutes NOT BETWEEN 1 AND 1440 THEN RAISE EXCEPTION 'Invalid duration'; END IF;
  IF p_expense_amount IS NULL OR p_expense_amount NOT BETWEEN 0 AND 1000 THEN RAISE EXCEPTION 'Invalid expense amount'; END IF;
  IF char_length(coalesce(p_expense_note, '')) > 300 THEN RAISE EXCEPTION 'Expense note too long'; END IF;

  INSERT INTO public.neighborhood_assistance_records
    (application_id, activity_date, activity_type, duration_minutes, expense_amount, expense_note)
  VALUES
    (p_application, p_activity_date, p_activity_type, p_duration_minutes,
     round(p_expense_amount, 2), nullif(trim(p_expense_note), ''))
  RETURNING id INTO v_id;

  PERFORM public.log_audit('neighborhood.assistance_recorded', 'neighborhood_assistance', v_id, NULL,
    jsonb_build_object('activity_date', p_activity_date, 'expense_amount', round(p_expense_amount, 2)));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.record_neighborhood_assistance(uuid,date,text,integer,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.record_neighborhood_assistance(uuid,date,text,integer,numeric,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_neighborhood_insurer_status(
  p_record uuid,
  p_status text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_volunteer uuid;
  v_recipient uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_status NOT IN ('pending','confirmed','declined') THEN RAISE EXCEPTION 'Invalid insurer status'; END IF;
  IF char_length(coalesce(p_note,'')) > 500 THEN RAISE EXCEPTION 'Insurer note too long'; END IF;
  SELECT a.volunteer_id, a.recipient_id INTO v_volunteer, v_recipient
  FROM public.neighborhood_assistance_records r
  JOIN public.neighborhood_volunteer_applications a ON a.id = r.application_id
  WHERE r.id = p_record;
  IF v_volunteer IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF auth.uid() <> v_volunteer AND NOT public.can_manage_recipient(v_recipient) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  UPDATE public.neighborhood_assistance_records SET
    insurer_confirmation_status = p_status,
    insurer_note = nullif(trim(p_note),''),
    insurer_reported_by = auth.uid(),
    insurer_reported_at = now()
  WHERE id = p_record;
  PERFORM public.log_audit('neighborhood.insurer_status_reported', 'neighborhood_assistance',
    p_record, NULL, jsonb_build_object('status',p_status));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.report_neighborhood_insurer_status(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.report_neighborhood_insurer_status(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.register_neighborhood_document(
  p_application uuid,
  p_record uuid,
  p_path text,
  p_title text,
  p_document_type text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_size bigint;
  v_mime text;
  v_parent uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.neighborhood_volunteer_applications a
    WHERE a.id = p_application AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  ) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_record IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.neighborhood_assistance_records r
    WHERE r.id = p_record AND r.application_id = p_application
  ) THEN RAISE EXCEPTION 'Invalid assistance record'; END IF;
  IF p_document_type NOT IN ('training','expense','other')
     OR (p_document_type = 'training' AND p_record IS NOT NULL)
     OR (p_document_type <> 'training' AND p_record IS NULL) THEN
    RAISE EXCEPTION 'Invalid document type';
  END IF;
  v_parent := coalesce(p_record, p_application);
  IF coalesce(p_path, '') NOT LIKE auth.uid()::text || '/' || v_parent::text || '/%'
     OR p_path LIKE '%..%' THEN RAISE EXCEPTION 'Invalid path'; END IF;
  IF length(trim(coalesce(p_title, ''))) = 0 THEN RAISE EXCEPTION 'Invalid title'; END IF;

  SELECT (o.metadata->>'size')::bigint, o.metadata->>'mimetype'
    INTO v_size, v_mime
  FROM storage.objects o
  WHERE o.bucket_id = 'neighborhood-assistance'
    AND o.name = p_path
    AND o.owner_id = auth.uid()::text;
  IF v_mime IS NULL THEN RAISE EXCEPTION 'File not found'; END IF;
  IF v_mime NOT IN ('application/pdf','image/jpeg','image/png')
     OR coalesce(v_size,0) < 1 OR v_size > 10485760 THEN
    RAISE EXCEPTION 'Invalid file';
  END IF;

  INSERT INTO public.neighborhood_assistance_documents
    (application_id, record_id, uploaded_by, document_type, storage_path, title, mime_type, size_bytes)
  VALUES
    (p_application, p_record, auth.uid(), p_document_type, p_path,
     left(trim(p_title),160), v_mime, v_size)
  RETURNING id INTO v_id;
  PERFORM public.log_audit('neighborhood.document_uploaded', 'neighborhood_document', v_id, NULL,
    jsonb_build_object('document_type', p_document_type, 'application_id', p_application));
  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.register_neighborhood_document(uuid,uuid,text,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.register_neighborhood_document(uuid,uuid,text,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.can_upload_neighborhood_assistance_path(p_name text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user text := split_part(coalesce(p_name,''), '/', 1);
  v_parent text := split_part(coalesce(p_name,''), '/', 2);
  v_parent_id uuid;
BEGIN
  IF auth.uid() IS NULL OR v_user <> auth.uid()::text OR v_parent = '' THEN RETURN false; END IF;
  BEGIN
    v_parent_id := v_parent::uuid;
  EXCEPTION WHEN invalid_text_representation THEN
    RETURN false;
  END;
  RETURN EXISTS (
    SELECT 1 FROM public.neighborhood_volunteer_applications a
    WHERE a.id = v_parent_id AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  ) OR EXISTS (
    SELECT 1 FROM public.neighborhood_assistance_records r
    JOIN public.neighborhood_volunteer_applications a ON a.id = r.application_id
    WHERE r.id = v_parent_id AND a.volunteer_id = auth.uid()
      AND public.can_manage_recipient(a.recipient_id)
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.can_upload_neighborhood_assistance_path(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_upload_neighborhood_assistance_path(text) TO authenticated;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('neighborhood-assistance','neighborhood-assistance',false,10485760,
        ARRAY['application/pdf','image/jpeg','image/png'])
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY['application/pdf','image/jpeg','image/png'];

DROP POLICY IF EXISTS "neighborhood_assistance_upload_own" ON storage.objects;
CREATE POLICY "neighborhood_assistance_upload_own"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'neighborhood-assistance'
    AND public.can_upload_neighborhood_assistance_path(name)
  );

DROP POLICY IF EXISTS "neighborhood_assistance_read_registered" ON storage.objects;
CREATE POLICY "neighborhood_assistance_read_registered"
  ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'neighborhood-assistance'
    AND EXISTS (
      SELECT 1 FROM public.neighborhood_assistance_documents d
      WHERE d.storage_path = storage.objects.name
        AND d.status = 'available'
        AND public.is_neighborhood_document_party(d.id)
    )
  );

DROP POLICY IF EXISTS "neighborhood_assistance_delete_unregistered" ON storage.objects;
CREATE POLICY "neighborhood_assistance_delete_unregistered"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'neighborhood-assistance'
    AND owner_id = auth.uid()::text
    AND public.can_upload_neighborhood_assistance_path(name)
    AND NOT EXISTS (
      SELECT 1 FROM public.neighborhood_assistance_documents d
      WHERE d.storage_path = storage.objects.name
    )
  );

CREATE OR REPLACE FUNCTION public.neighborhood_document_set_verification(
  p_id uuid,
  p_status text,
  p_reason text,
  p_scan text
)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  d public.neighborhood_assistance_documents%ROWTYPE;
BEGIN
  IF p_status NOT IN ('available','rejected','quarantined') THEN RAISE EXCEPTION 'Invalid status'; END IF;
  IF p_scan NOT IN ('pending','clean','infected','failed','not_configured') THEN RAISE EXCEPTION 'Invalid scan status'; END IF;
  SELECT * INTO d FROM public.neighborhood_assistance_documents WHERE id = p_id FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'Not found'; END IF;
  IF d.status <> 'quarantined' THEN RETURN d.status; END IF;

  UPDATE public.neighborhood_assistance_documents SET
    status = p_status,
    content_verified_at = CASE WHEN p_status = 'available' OR (p_status = 'quarantined' AND p_reason IS NULL) THEN now() ELSE content_verified_at END,
    malware_scan_status = p_scan,
    malware_scanned_at = CASE WHEN p_scan IN ('clean','infected') THEN now() ELSE malware_scanned_at END,
    rejection_reason = CASE WHEN p_status = 'rejected' THEN left(coalesce(p_reason,'rejected'),60) ELSE NULL END
  WHERE id = p_id;
  PERFORM public.log_audit('neighborhood.document_verification', 'neighborhood_document', p_id, NULL,
    jsonb_build_object('status',p_status,'scan',p_scan,'reason',p_reason));
  RETURN p_status;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.neighborhood_document_set_verification(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.neighborhood_document_set_verification(uuid,text,text,text) TO service_role;

CREATE OR REPLACE FUNCTION public.admin_review_neighborhood_application(
  p_application uuid,
  p_status text,
  p_note text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_old_status text;
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_status NOT IN ('reviewed','needs_changes') THEN RAISE EXCEPTION 'Invalid review status'; END IF;
  IF char_length(coalesce(p_note,'')) > 1000 THEN RAISE EXCEPTION 'Review note too long'; END IF;
  SELECT review_status INTO v_old_status
    FROM public.neighborhood_volunteer_applications
    WHERE id = p_application FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Not found'; END IF;

  UPDATE public.neighborhood_volunteer_applications SET
    review_status = p_status,
    review_note = nullif(trim(p_note),''),
    reviewed_by = auth.uid(),
    reviewed_at = now()
  WHERE id = p_application;
  PERFORM public.log_audit('neighborhood.application_reviewed', 'neighborhood_application',
    p_application, NULL, jsonb_build_object('from',v_old_status,'to',p_status));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_review_neighborhood_application(uuid,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_review_neighborhood_application(uuid,text,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_save_neighborhood_rule(
  p_state_code text,
  p_configuration_status text,
  p_source_url text,
  p_effective_from date,
  p_rule_payload jsonb
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_platform_admin() THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_configuration_status NOT IN ('configured','not_configured') THEN RAISE EXCEPTION 'Invalid configuration status'; END IF;
  IF p_configuration_status = 'configured' AND (
    coalesce(p_source_url,'') !~ '^https://'
    OR p_effective_from IS NULL
    OR p_rule_payload IS NULL
    OR jsonb_typeof(p_rule_payload) <> 'object'
  ) THEN RAISE EXCEPTION 'Configured rules require an HTTPS source, effective date, and object payload'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.neighborhood_assistance_rules WHERE state_code = p_state_code) THEN
    RAISE EXCEPTION 'Invalid state';
  END IF;

  UPDATE public.neighborhood_assistance_rules SET
    configuration_status = p_configuration_status,
    source_url = CASE WHEN p_configuration_status = 'configured' THEN p_source_url ELSE NULL END,
    effective_from = CASE WHEN p_configuration_status = 'configured' THEN p_effective_from ELSE NULL END,
    source_checked_at = current_date,
    rule_payload = CASE WHEN p_configuration_status = 'configured' THEN p_rule_payload ELSE '{}'::jsonb END,
    updated_at = now()
  WHERE state_code = p_state_code;
  PERFORM public.log_audit('neighborhood.rules_updated', 'neighborhood_assistance_rules', NULL,
    NULL, jsonb_build_object('state_code',p_state_code,'configuration_status',p_configuration_status));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.admin_save_neighborhood_rule(text,text,text,date,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_save_neighborhood_rule(text,text,text,date,jsonb) TO authenticated;


-- ===== 20261201100000_family_booking_change_requests.sql =====
/*
  Family-submitted requests to change an existing booking.

  Families can ask their provider to adjust an appointment, recurring help,
  or another booking detail. A request never changes a booking or appointment
  itself. Only organization admins can read requests as providers or add a
  provider response; family access follows the existing recipient permissions.
*/

CREATE TABLE IF NOT EXISTS public.booking_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.care_recipients(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  requested_by uuid DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE SET NULL,
  request_type text NOT NULL
    CHECK (request_type IN ('appointment','recurring','service','other')),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 2000),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','responded')),
  provider_response text NOT NULL DEFAULT '' CHECK (char_length(provider_response) <= 2000),
  responded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  responded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS booking_change_requests_booking_idx
  ON public.booking_change_requests(booking_id, created_at DESC);
CREATE INDEX IF NOT EXISTS booking_change_requests_org_idx
  ON public.booking_change_requests(organization_id, status, created_at DESC);

ALTER TABLE public.booking_change_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_change_requests FROM anon, authenticated;
GRANT SELECT ON public.booking_change_requests TO authenticated;

DROP POLICY IF EXISTS "Family and provider admins read booking change requests"
  ON public.booking_change_requests;
CREATE POLICY "Family and provider admins read booking change requests"
  ON public.booking_change_requests FOR SELECT TO authenticated
  USING (
    public.can_access_recipient(recipient_id)
    OR public.is_org_admin(organization_id)
  );

DROP TRIGGER IF EXISTS booking_change_requests_touch
  ON public.booking_change_requests;
CREATE TRIGGER booking_change_requests_touch
  BEFORE UPDATE ON public.booking_change_requests
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

CREATE OR REPLACE FUNCTION public.create_booking_change_request(
  p_booking uuid,
  p_request_type text,
  p_message text
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_booking public.bookings%ROWTYPE;
  v_id uuid;
  v_recent_count integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_request_type NOT IN ('appointment','recurring','service','other') THEN
    RAISE EXCEPTION 'Invalid request type';
  END IF;
  IF char_length(trim(coalesce(p_message, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Invalid message';
  END IF;

  SELECT * INTO v_booking
  FROM public.bookings
  WHERE id = p_booking
  FOR UPDATE;

  IF v_booking.id IS NULL OR NOT public.can_manage_recipient(v_booking.recipient_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF v_booking.status NOT IN ('requested','confirmed') THEN
    RAISE EXCEPTION 'Booking is not changeable';
  END IF;
  IF p_request_type = 'recurring' AND v_booking.frequency = 'once' THEN
    RAISE EXCEPTION 'Booking is not recurring';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.booking_change_requests r
    WHERE r.booking_id = p_booking
      AND r.request_type = p_request_type
      AND r.status = 'open'
  ) THEN
    RAISE EXCEPTION 'An open request of this type already exists';
  END IF;

  SELECT count(*) INTO v_recent_count
  FROM public.booking_change_requests
  WHERE requested_by = auth.uid()
    AND created_at > now() - interval '1 day';
  IF v_recent_count >= 20 THEN RAISE EXCEPTION 'Rate limit'; END IF;

  INSERT INTO public.booking_change_requests (
    booking_id, recipient_id, organization_id, requested_by, request_type, message
  )
  VALUES (
    v_booking.id, v_booking.recipient_id, v_booking.organization_id,
    auth.uid(), p_request_type, left(trim(p_message), 2000)
  )
  RETURNING id INTO v_id;

  PERFORM public.log_audit(
    'booking.change_requested',
    'booking_change_request',
    v_id,
    v_booking.organization_id,
    jsonb_build_object('request_type', p_request_type)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.respond_to_booking_change_request(
  p_request uuid,
  p_response text
)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_request public.booking_change_requests%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF char_length(trim(coalesce(p_response, ''))) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'Invalid response';
  END IF;

  SELECT * INTO v_request
  FROM public.booking_change_requests
  WHERE id = p_request
  FOR UPDATE;
  IF v_request.id IS NULL OR NOT public.is_org_admin(v_request.organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF v_request.status <> 'open' THEN RAISE EXCEPTION 'Request already answered'; END IF;

  UPDATE public.booking_change_requests
  SET status = 'responded',
      provider_response = left(trim(p_response), 2000),
      responded_by = auth.uid(),
      responded_at = now()
  WHERE id = p_request;

  PERFORM public.log_audit(
    'booking.change_request_responded',
    'booking_change_request',
    p_request,
    v_request.organization_id,
    '{}'::jsonb
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.create_booking_change_request(uuid, text, text)
  FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.respond_to_booking_change_request(uuid, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_booking_change_request(uuid, text, text)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_booking_change_request(uuid, text)
  TO authenticated;


-- ===== 20261201120000_role_specific_onboarding.sql =====
/*
  Secure role-specific onboarding drafts.

  Draft data is private to the authenticated account and limited to a
  role-specific field allowlist. Team codes and sensitive identity/tax data
  are never persisted. Finalization reuses existing account-type-checked
  RPCs; provider organizations retain their pending-by-default status.
*/

CREATE TABLE IF NOT EXISTS public.onboarding_drafts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  current_step smallint NOT NULL DEFAULT 0 CHECK (current_step BETWEEN 0 AND 3),
  draft_data jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(draft_data) = 'object'),
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CHECK (
    (status = 'in_progress' AND current_step BETWEEN 0 AND 2 AND completed_at IS NULL)
    OR (status = 'completed' AND current_step = 3 AND completed_at IS NOT NULL AND draft_data = '{}'::jsonb)
  )
);

ALTER TABLE public.onboarding_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.onboarding_drafts FROM PUBLIC, anon, authenticated;

DROP POLICY IF EXISTS "Users read only their onboarding draft" ON public.onboarding_drafts;
CREATE POLICY "Users read only their onboarding draft"
  ON public.onboarding_drafts FOR SELECT TO authenticated
  USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.onboarding_clean_data(p_data jsonb, p_role text)
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path = public
AS $$
DECLARE
  v_allowed text[];
  v_key text;
  v_value jsonb;
  v_text text;
  v_max integer;
  v_clean jsonb := '{}'::jsonb;
BEGIN
  IF jsonb_typeof(p_data) IS DISTINCT FROM 'object' OR octet_length(p_data::text) > 16000 THEN
    RAISE EXCEPTION 'Invalid onboarding data';
  END IF;

  v_allowed := CASE p_role
    WHEN 'senior' THEN ARRAY['fullName','phone','street','postalCode','city']
    WHEN 'family' THEN ARRAY['fullName','phone','recipientName','recipientCity']
    WHEN 'helper' THEN ARRAY['fullName','phone']
    WHEN 'provider' THEN ARRAY[
      'fullName','phone','providerName','providerPostalCode',
      'providerCity','providerServiceArea','providerPhone','providerEmail','providerDescription'
    ]
    ELSE NULL
  END;
  IF v_allowed IS NULL THEN RAISE EXCEPTION 'Invalid account type'; END IF;

  FOR v_key, v_value IN SELECT key, value FROM jsonb_each(p_data) LOOP
    IF NOT (v_key = ANY(v_allowed)) THEN RAISE EXCEPTION 'Field not allowed for this account type'; END IF;
    IF jsonb_typeof(v_value) IS DISTINCT FROM 'string' THEN RAISE EXCEPTION 'Invalid onboarding field'; END IF;
    v_text := btrim(v_value #>> '{}');
    v_max := CASE
      WHEN v_key IN ('fullName','recipientName','providerName') THEN 120
      WHEN v_key IN ('phone','providerPhone') THEN 40
      WHEN v_key = 'street' THEN 160
      WHEN v_key IN ('postalCode','providerPostalCode') THEN 10
      WHEN v_key IN ('city','recipientCity','providerCity') THEN 80
      WHEN v_key = 'providerServiceArea' THEN 300
      WHEN v_key = 'providerEmail' THEN 200
      WHEN v_key = 'providerDescription' THEN 1200
      ELSE 0
    END;
    IF char_length(v_text) > v_max THEN RAISE EXCEPTION 'Onboarding field is too long'; END IF;
    IF v_key IN ('postalCode','providerPostalCode') AND v_text <> '' AND v_text !~ '^[0-9]{5}$' THEN
      RAISE EXCEPTION 'Invalid postal code';
    END IF;
    v_clean := v_clean || jsonb_build_object(v_key, v_text);
  END LOOP;

  RETURN v_clean;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.onboarding_clean_data(jsonb, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.my_onboarding_draft()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_draft public.onboarding_drafts%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT * INTO v_draft
  FROM public.onboarding_drafts
  WHERE user_id = auth.uid();
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF coalesce((public.my_admin_status()->>'is_admin')::boolean, false) THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'status', v_draft.status,
    'current_step', v_draft.current_step,
    'data', v_draft.draft_data,
    'updated_at', v_draft.updated_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.my_onboarding_draft() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_onboarding_draft() TO authenticated;

CREATE OR REPLACE FUNCTION public.save_my_onboarding_draft(p_data jsonb, p_step integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.current_account_type();
  v_data jsonb;
  v_draft public.onboarding_drafts%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF coalesce((public.my_admin_status()->>'is_admin')::boolean, false) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF p_step IS NULL OR p_step NOT BETWEEN 0 AND 2 THEN RAISE EXCEPTION 'Invalid onboarding step'; END IF;
  v_data := public.onboarding_clean_data(p_data, v_role);

  INSERT INTO public.onboarding_drafts (user_id, current_step, draft_data, status, updated_at)
  VALUES (v_uid, p_step, v_data, 'in_progress', now())
  ON CONFLICT (user_id) DO UPDATE SET
    current_step = EXCLUDED.current_step,
    draft_data = EXCLUDED.draft_data,
    updated_at = now()
  WHERE onboarding_drafts.status = 'in_progress'
  RETURNING * INTO v_draft;

  IF NOT FOUND THEN RAISE EXCEPTION 'Onboarding is already completed'; END IF;
  RETURN jsonb_build_object(
    'status', v_draft.status,
    'current_step', v_draft.current_step,
    'data', v_draft.draft_data,
    'updated_at', v_draft.updated_at
  );
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_my_onboarding_draft(jsonb, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_onboarding_draft(jsonb, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.complete_my_onboarding(p_data jsonb, p_join_code text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := public.current_account_type();
  v_data jsonb;
  v_status text;
  v_org uuid;
  v_name text;
  v_phone text;
  v_postal_code text;
  v_city text;
  v_join_code text := upper(btrim(coalesce(p_join_code, '')));
BEGIN
  IF v_uid IS NULL OR v_role IS NULL THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF coalesce((public.my_admin_status()->>'is_admin')::boolean, false) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  SELECT status INTO v_status
  FROM public.onboarding_drafts
  WHERE user_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Onboarding draft not found'; END IF;
  IF v_status = 'completed' THEN
    RETURN jsonb_build_object('status', 'completed', 'role', v_role);
  END IF;

  v_data := public.onboarding_clean_data(p_data, v_role);
  v_name := btrim(coalesce(v_data->>'fullName', ''));
  v_phone := btrim(coalesce(v_data->>'phone', ''));
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN RAISE EXCEPTION 'Invalid name'; END IF;
  IF length(regexp_replace(v_phone, '[^0-9]', '', 'g')) < 6 OR char_length(v_phone) > 40 THEN RAISE EXCEPTION 'Invalid phone'; END IF;

  UPDATE public.profiles
  SET full_name = v_name, phone = v_phone
  WHERE id = v_uid;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile not found'; END IF;

  IF v_role = 'senior' THEN
    v_postal_code := btrim(coalesce(v_data->>'postalCode', ''));
    v_city := btrim(coalesce(v_data->>'city', ''));
    IF v_postal_code !~ '^[0-9]{5}$' OR char_length(v_city) < 2 THEN RAISE EXCEPTION 'Invalid service area'; END IF;
    PERFORM public.senior_setup_self(
      v_name,
      left(btrim(coalesce(v_data->>'street', '')), 160),
      v_postal_code,
      left(v_city, 80),
      v_phone
    );
  ELSIF v_role = 'family' THEN
    v_name := btrim(coalesce(v_data->>'recipientName', ''));
    v_city := btrim(coalesce(v_data->>'recipientCity', ''));
    IF (v_name = '') <> (v_city = '') THEN RAISE EXCEPTION 'Recipient name and city must be provided together'; END IF;
    IF v_name <> '' THEN
      IF char_length(v_name) < 2 OR char_length(v_city) < 2 THEN RAISE EXCEPTION 'Invalid recipient details'; END IF;
      INSERT INTO public.care_recipients (full_name, city, created_by)
      VALUES (left(v_name, 120), left(v_city, 80), v_uid);
    END IF;
  ELSIF v_role = 'helper' THEN
    IF v_join_code <> '' THEN
      IF char_length(v_join_code) > 20 OR v_join_code !~ '^[A-Z0-9-]{4,20}$' THEN RAISE EXCEPTION 'Invalid team code'; END IF;
      v_org := public.join_organization(v_join_code);
    END IF;
  ELSIF v_role = 'provider' THEN
    v_name := btrim(coalesce(v_data->>'providerName', ''));
    v_city := btrim(coalesce(v_data->>'providerCity', ''));
    v_postal_code := btrim(coalesce(v_data->>'providerPostalCode', ''));
    IF char_length(v_name) < 2 OR char_length(v_city) < 2 THEN RAISE EXCEPTION 'Invalid provider details'; END IF;
    IF v_postal_code <> '' AND v_postal_code !~ '^[0-9]{5}$' THEN RAISE EXCEPTION 'Invalid provider postal code'; END IF;
    IF coalesce(v_data->>'providerEmail', '') <> ''
       AND (v_data->>'providerEmail') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
      RAISE EXCEPTION 'Invalid provider email';
    END IF;
    v_org := public.create_organization(
      left(v_name, 120),
      left(btrim(coalesce(v_data->>'providerDescription', '')), 1200),
      '',
      v_postal_code,
      left(v_city, 80),
      left(btrim(coalesce(v_data->>'providerServiceArea', '')), 300),
      left(btrim(coalesce(v_data->>'providerPhone', '')), 40),
      left(btrim(coalesce(v_data->>'providerEmail', '')), 200)
    );
  ELSE
    RAISE EXCEPTION 'Invalid account type';
  END IF;

  UPDATE public.onboarding_drafts
  SET current_step = 3,
      draft_data = '{}'::jsonb,
      status = 'completed',
      updated_at = now(),
      completed_at = now()
  WHERE user_id = v_uid;

  PERFORM public.log_audit(
    'onboarding.completed',
    'onboarding',
    v_uid,
    v_org,
    jsonb_build_object('role', v_role)
  );

  RETURN jsonb_build_object('status', 'completed', 'role', v_role, 'organization_id', v_org);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.complete_my_onboarding(jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.complete_my_onboarding(jsonb, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.initialize_onboarding_draft()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.onboarding_drafts (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.initialize_onboarding_draft() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS on_auth_user_create_onboarding_draft ON auth.users;
CREATE TRIGGER on_auth_user_create_onboarding_draft
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.initialize_onboarding_draft();


-- ===== 20261201130000_provider_appointment_conflicts.sql =====
/*
  Prevent a provider from scheduling one team member into overlapping work.
  All authenticated appointment writes go through these SECURITY DEFINER
  functions, so a transaction-scoped advisory lock serializes the overlap
  check by helper across organizations as well as within one organization.
*/

CREATE OR REPLACE FUNCTION public.schedule_appointment(
  p_booking uuid,
  p_starts timestamptz,
  p_ends timestamptz,
  p_helper uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_status text;
  v_id uuid;
BEGIN
  SELECT organization_id, status
  INTO v_org, v_status
  FROM public.bookings
  WHERE id = p_booking
  FOR UPDATE;

  IF v_org IS NULL OR NOT public.is_org_admin(v_org) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF v_status <> 'confirmed' THEN RAISE EXCEPTION 'Booking not confirmed'; END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts OR p_ends - p_starts > interval '12 hours' THEN
    RAISE EXCEPTION 'Invalid time';
  END IF;

  IF p_helper IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.organization_members
      WHERE organization_id = v_org AND user_id = p_helper
    ) THEN
      RAISE EXCEPTION 'Helper not in organization';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_helper::text, 0));
    IF EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.helper_id = p_helper
        AND a.status IN ('scheduled', 'assigned')
        AND a.starts_at < p_ends
        AND a.ends_at > p_starts
    ) THEN
      RAISE EXCEPTION 'Helper already has an overlapping appointment' USING ERRCODE = '23P01';
    END IF;
  END IF;

  INSERT INTO public.appointments (booking_id, organization_id, helper_id, starts_at, ends_at, status)
  VALUES (
    p_booking,
    v_org,
    p_helper,
    p_starts,
    p_ends,
    CASE WHEN p_helper IS NULL THEN 'scheduled' ELSE 'assigned' END
  )
  RETURNING id INTO v_id;

  PERFORM public.log_booking_event(
    p_booking,
    'appointment_scheduled',
    to_char(p_starts AT TIME ZONE 'Europe/Berlin', 'DD.MM.YYYY HH24:MI')
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_helper(p_appointment uuid, p_helper uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_status text;
  v_booking uuid;
  v_current_helper uuid;
  v_starts timestamptz;
  v_ends timestamptz;
BEGIN
  SELECT organization_id, status, booking_id, helper_id, starts_at, ends_at
  INTO v_org, v_status, v_booking, v_current_helper, v_starts, v_ends
  FROM public.appointments
  WHERE id = p_appointment
  FOR UPDATE;

  IF v_org IS NULL OR NOT public.is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status NOT IN ('scheduled', 'assigned') THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  IF p_helper IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.organization_members
    WHERE organization_id = v_org AND user_id = p_helper
  ) THEN
    RAISE EXCEPTION 'Helper not in organization';
  END IF;

  IF v_current_helper IS DISTINCT FROM p_helper THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_helper::text, 0));
    IF EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id <> p_appointment
        AND a.helper_id = p_helper
        AND a.status IN ('scheduled', 'assigned')
        AND a.starts_at < v_ends
        AND a.ends_at > v_starts
    ) THEN
      RAISE EXCEPTION 'Helper already has an overlapping appointment' USING ERRCODE = '23P01';
    END IF;
  END IF;

  UPDATE public.appointments
  SET helper_id = p_helper, status = 'assigned'
  WHERE id = p_appointment;
  PERFORM public.log_booking_event(v_booking, 'helper_assigned', '');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.schedule_appointment(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_appointment(uuid, timestamptz, timestamptz, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.assign_helper(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_helper(uuid, uuid) TO authenticated;


-- ===== 20261201140000_backfill_pre_schema_auth_accounts.sql =====
/*
  Accounts can be created in Supabase Auth before the application schema is
  installed. The signup triggers below only run for future auth.users rows, so
  restore the profile and onboarding draft for those earlier accounts.
  Existing profiles and drafts are never overwritten.
*/

WITH inserted_profiles AS (
  INSERT INTO public.profiles (id, full_name, account_type)
  SELECT
    u.id,
    left(coalesce(u.raw_user_meta_data ->> 'full_name', ''), 120),
    CASE
      WHEN u.raw_user_meta_data ->> 'account_type' IN ('family', 'provider', 'helper', 'senior')
        THEN u.raw_user_meta_data ->> 'account_type'
      ELSE 'family'
    END
  FROM auth.users u
  WHERE NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = u.id
  )
  ON CONFLICT (id) DO NOTHING
  RETURNING id
)
INSERT INTO public.onboarding_drafts (user_id)
SELECT id
FROM inserted_profiles
ON CONFLICT (user_id) DO NOTHING;

