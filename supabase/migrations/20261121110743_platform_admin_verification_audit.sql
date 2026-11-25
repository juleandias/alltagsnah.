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