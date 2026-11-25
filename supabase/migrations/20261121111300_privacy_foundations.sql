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