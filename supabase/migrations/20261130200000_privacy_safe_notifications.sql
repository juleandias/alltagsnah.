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
