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
