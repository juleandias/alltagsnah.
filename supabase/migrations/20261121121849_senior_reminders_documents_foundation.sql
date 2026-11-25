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
