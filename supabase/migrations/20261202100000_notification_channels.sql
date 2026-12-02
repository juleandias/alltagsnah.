/*
# Notification channels: topics, WhatsApp Business and Telegram

Extends the existing privacy-safe notification system (no second architecture):

1. Preferences
   - `notification_preferences` gains `whatsapp_enabled`, `telegram_enabled` and five topic
     switches (appointment reminders, new requests, document expiry, booking changes, billing).
   - A disabled topic suppresses the notification in every channel.
   - New notification category `requests` (new booking requests for provider teams).

2. Channel connections (server-only tables, read through masked RPCs)
   - `notification_channel_connections`: one row per user and external channel with a
     real status (pending, connected, disconnected, error). A destination (WhatsApp phone
     number or Telegram chat id) is never returned to the browser unmasked.
   - `notification_link_tokens`: short-lived (10 min), single-use, hashed Telegram link tokens.
   - `whatsapp_verifications`: phone verification. The 6-digit code is generated only when
     the dispatcher claims the send job, stored as a hash, valid 10 minutes, max 5 tries.

3. Delivery framework
   - `notification_deliveries.channel` now covers in_app, email, whatsapp_business, telegram.
   - Generic service-role functions (`notification_claim_deliveries`, `notification_ack_delivery`,
     `notification_skip_delivery`, `notification_delivery_authorized`, `notification_set_channel_ready`)
     replace the email-only versions. Shared behavior: leasing with SKIP LOCKED, bounded
     exponential retry, per-user hourly rate limit, consent + preference + topic re-check right
     before sending. For WhatsApp/Telegram an expired lease is failed instead of re-sent, so a
     message is sent at most once.
   - Channels stay inactive (`not_configured`) until the dispatcher confirms credentials; nothing
     is ever reported as delivered without a successful provider response.

4. Security
   - All new tables: RLS on, no grants to anon/authenticated. All functions SECURITY DEFINER with
     fixed search_path; service functions check `auth.role() = 'service_role'`.
   - Consent changes for WhatsApp/Telegram are recorded in `consents`.
*/

-- ---------------------------------------------------------------------------
-- Constraints
-- ---------------------------------------------------------------------------
ALTER TABLE public.consents DROP CONSTRAINT IF EXISTS consents_consent_type_check;
ALTER TABLE public.consents ADD CONSTRAINT consents_consent_type_check
  CHECK (consent_type IN (
    'terms','privacy_policy','health_data','ai_processing','voice_recording',
    'proactive_contact','marketing','operational_notifications',
    'whatsapp_notifications','telegram_notifications'
  ));

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_category_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_category_check
  CHECK (category IN ('appointments','reminders','helper_requests','service_records','qualifications','requests'));

ALTER TABLE public.provider_notification_rules DROP CONSTRAINT IF EXISTS provider_notification_rules_category_check;
ALTER TABLE public.provider_notification_rules ADD CONSTRAINT provider_notification_rules_category_check
  CHECK (category IN ('appointments','reminders','helper_requests','service_records','qualifications','requests'));

ALTER TABLE public.notification_deliveries DROP CONSTRAINT IF EXISTS notification_deliveries_channel_check;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_channel_check
  CHECK (channel IN ('in_app','email','whatsapp_business','telegram'));

ALTER TABLE public.notification_deliveries DROP CONSTRAINT IF EXISTS notification_deliveries_error_code_check;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_error_code_check
  CHECK (error_code IS NULL OR error_code IN (
    'provider_unavailable','recipient_unavailable','bad_destination','rate_limited','provider_rejected',
    'not_linked','consent_missing'
  ));

-- ---------------------------------------------------------------------------
-- Preferences and channel configuration
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS whatsapp_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS telegram_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS topic_appointment_reminders boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS topic_new_requests boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS topic_document_expiry boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS topic_booking_changes boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS topic_billing boolean NOT NULL DEFAULT true;

ALTER TABLE public.notification_channel_configuration
  ADD COLUMN IF NOT EXISTS public_handle text CHECK (public_handle IS NULL OR public_handle ~ '^[A-Za-z0-9_]{5,64}$'),
  ADD COLUMN IF NOT EXISTS last_error text CHECK (last_error IS NULL OR last_error IN ('provider_unavailable','provider_rejected','invalid_credentials')),
  ADD COLUMN IF NOT EXISTS checked_at timestamptz;

-- ---------------------------------------------------------------------------
-- Connections, link tokens, verifications
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notification_channel_connections (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('whatsapp_business','telegram')),
  status text NOT NULL CHECK (status IN ('pending','connected','disconnected','error')),
  destination text CHECK (destination IS NULL OR (
    (channel = 'whatsapp_business' AND destination ~ '^\+[1-9][0-9]{7,14}$')
    OR (channel = 'telegram' AND destination ~ '^[0-9]{1,20}$')
  )),
  verified_at timestamptz,
  consented_at timestamptz,
  error_code text CHECK (error_code IS NULL OR error_code IN ('provider_rejected','recipient_unavailable','blocked_by_user')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, channel),
  CHECK (status <> 'connected' OR (destination IS NOT NULL AND verified_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS notification_channel_connections_destination_uidx
  ON public.notification_channel_connections(channel, destination) WHERE status = 'connected';
ALTER TABLE public.notification_channel_connections ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_channel_connections FROM anon, authenticated;
GRANT ALL ON public.notification_channel_connections TO service_role;

CREATE TABLE IF NOT EXISTS public.notification_link_tokens (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel text NOT NULL DEFAULT 'telegram' CHECK (channel = 'telegram'),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notification_link_tokens_user_idx ON public.notification_link_tokens(user_id, created_at DESC);
ALTER TABLE public.notification_link_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_link_tokens FROM anon, authenticated;
GRANT ALL ON public.notification_link_tokens TO service_role;

CREATE TABLE IF NOT EXISTS public.whatsapp_verifications (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  phone text NOT NULL CHECK (phone ~ '^\+[1-9][0-9]{7,14}$'),
  code_hash text,
  expires_at timestamptz,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  send_status text NOT NULL DEFAULT 'pending' CHECK (send_status IN ('pending','sending','sent','failed')),
  requests_in_window integer NOT NULL DEFAULT 1,
  window_started_at timestamptz NOT NULL DEFAULT now(),
  lease_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.whatsapp_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.whatsapp_verifications FROM anon, authenticated;
GRANT ALL ON public.whatsapp_verifications TO service_role;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.notification_topic(p_category text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE p_category
    WHEN 'appointments' THEN 'booking_changes'
    WHEN 'reminders' THEN 'appointment_reminders'
    WHEN 'helper_requests' THEN 'new_requests'
    WHEN 'requests' THEN 'new_requests'
    WHEN 'service_records' THEN 'document_expiry'
    WHEN 'qualifications' THEN 'document_expiry'
    ELSE NULL
  END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_topic(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notification_topic_enabled(p_user_id uuid, p_category text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((
    SELECT CASE public.notification_topic(p_category)
      WHEN 'booking_changes' THEN p.topic_booking_changes
      WHEN 'appointment_reminders' THEN p.topic_appointment_reminders
      WHEN 'new_requests' THEN p.topic_new_requests
      WHEN 'document_expiry' THEN p.topic_document_expiry
      ELSE false
    END
    FROM public.notification_preferences p WHERE p.user_id = p_user_id
  ), public.notification_topic(p_category) IS NOT NULL);
$$;
REVOKE EXECUTE ON FUNCTION public.notification_topic_enabled(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notification_channel_active(p_channel text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT active FROM public.notification_channel_configuration WHERE channel = p_channel), false);
$$;
REVOKE EXECUTE ON FUNCTION public.notification_channel_active(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notification_mask_destination(p_channel text, p_destination text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_destination IS NULL THEN NULL
    WHEN p_channel = 'whatsapp_business' THEN left(p_destination, 3) || ' ••• ' || right(p_destination, 2)
    WHEN p_channel = 'telegram' THEN 'Telegram-Chat verbunden'
    ELSE NULL
  END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_mask_destination(text, text) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Creating notifications: topics + external channels
-- ---------------------------------------------------------------------------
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
  v_notification_id uuid;
  v_channel text;
  v_active boolean;
BEGIN
  SELECT account_type INTO v_role FROM public.profiles WHERE id = p_user_id;
  IF v_role IS NULL OR p_event_id IS NULL OR public.notification_topic(p_category) IS NULL THEN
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

  -- Topic switched off by the user: no notification in any channel.
  IF NOT public.notification_topic_enabled(p_user_id, p_category) THEN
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
    v_active := public.notification_channel_active('email');
    INSERT INTO public.notification_deliveries(notification_id, user_id, channel, status, next_attempt_at)
    VALUES (
      v_notification_id, p_user_id, 'email',
      CASE WHEN v_active THEN 'pending' ELSE 'not_configured' END,
      CASE WHEN v_active THEN now() ELSE NULL END
    );
  END IF;

  -- External messenger channels: only with explicit opt-in AND a verified connection.
  FOREACH v_channel IN ARRAY ARRAY['whatsapp_business','telegram'] LOOP
    IF (v_channel = 'whatsapp_business' AND coalesce(v_pref.whatsapp_enabled, false))
       OR (v_channel = 'telegram' AND coalesce(v_pref.telegram_enabled, false)) THEN
      IF EXISTS (
        SELECT 1 FROM public.notification_channel_connections c
        WHERE c.user_id = p_user_id AND c.channel = v_channel AND c.status = 'connected'
      ) THEN
        v_active := public.notification_channel_active(v_channel);
        INSERT INTO public.notification_deliveries(notification_id, user_id, channel, status, next_attempt_at)
        VALUES (
          v_notification_id, p_user_id, v_channel,
          CASE WHEN v_active THEN 'pending' ELSE 'not_configured' END,
          CASE WHEN v_active THEN now() ELSE NULL END
        );
      END IF;
    END IF;
  END LOOP;

  -- No channel at all would show it: keep the record out of the inbox.
  IF NOT v_in_app AND NOT EXISTS (
    SELECT 1 FROM public.notification_deliveries WHERE notification_id = v_notification_id AND channel <> 'in_app'
  ) THEN
    DELETE FROM public.notifications WHERE id = v_notification_id;
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_create_for_user(uuid, uuid, uuid, text, text, text, text)
  FROM PUBLIC, anon, authenticated;

-- New booking requests reach the provider team ("Neue Anfragen").
CREATE OR REPLACE FUNCTION public.notifications_from_booking_created()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_target record;
BEGIN
  IF NEW.event_type <> 'booking.created' OR NEW.organization_id IS NULL THEN
    RETURN NEW;
  END IF;
  FOR v_target IN
    SELECT m.user_id
    FROM public.organization_members m
    JOIN public.profiles p ON p.id = m.user_id AND p.account_type = 'provider'
    WHERE m.organization_id = NEW.organization_id AND m.role IN ('owner','staff')
  LOOP
    PERFORM public.notification_create_for_user(
      NEW.id, v_target.user_id, NEW.organization_id, 'requests',
      'Eine neue Anfrage ist eingegangen',
      'Eine Familie hat eine Anfrage gesendet. Öffnen Sie Ihren geschützten Bereich, um sie zu prüfen.',
      '/provider/orders'
    );
  END LOOP;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notifications_from_booking_created() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS platform_events_notify_booking_created ON public.platform_events;
CREATE TRIGGER platform_events_notify_booking_created
  AFTER INSERT ON public.platform_events
  FOR EACH ROW WHEN (NEW.event_type = 'booking.created')
  EXECUTE FUNCTION public.notifications_from_booking_created();

-- ---------------------------------------------------------------------------
-- User RPCs: preferences, channels, inbox
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_my_notification_preferences();
CREATE FUNCTION public.get_my_notification_preferences()
RETURNS TABLE(
  in_app_enabled boolean, email_enabled boolean, whatsapp_enabled boolean, telegram_enabled boolean,
  topic_appointment_reminders boolean, topic_new_requests boolean, topic_document_expiry boolean,
  topic_booking_changes boolean, topic_billing boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT coalesce(p.in_app_enabled, true), coalesce(p.email_enabled, false),
    coalesce(p.whatsapp_enabled, false), coalesce(p.telegram_enabled, false),
    coalesce(p.topic_appointment_reminders, true), coalesce(p.topic_new_requests, true),
    coalesce(p.topic_document_expiry, true), coalesce(p.topic_booking_changes, true),
    coalesce(p.topic_billing, true)
  FROM (SELECT auth.uid() AS user_id) self
  LEFT JOIN public.notification_preferences p ON p.user_id = self.user_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_notification_preferences() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_notification_preferences() TO authenticated;

DROP FUNCTION IF EXISTS public.save_my_notification_preferences(boolean, boolean);
CREATE OR REPLACE FUNCTION public.save_my_notification_preferences(p_settings jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_old public.notification_preferences%ROWTYPE;
  v_key text;
  v_new jsonb;
  v_topic text;
  v_keys text[] := ARRAY[
    'in_app_enabled','email_enabled','whatsapp_enabled','telegram_enabled',
    'topic_appointment_reminders','topic_new_requests','topic_document_expiry',
    'topic_booking_changes','topic_billing'
  ];
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_settings IS NULL OR jsonb_typeof(p_settings) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Invalid notification preferences';
  END IF;
  FOR v_key IN SELECT jsonb_object_keys(p_settings) LOOP
    IF NOT v_key = ANY(v_keys) OR jsonb_typeof(p_settings->v_key) IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Invalid notification preferences';
    END IF;
  END LOOP;

  SELECT * INTO v_old FROM public.notification_preferences WHERE user_id = v_uid;
  -- Unspecified keys keep their current (or default) value.
  v_new := jsonb_build_object(
    'in_app_enabled', coalesce(v_old.in_app_enabled, true),
    'email_enabled', coalesce(v_old.email_enabled, false),
    'whatsapp_enabled', coalesce(v_old.whatsapp_enabled, false),
    'telegram_enabled', coalesce(v_old.telegram_enabled, false),
    'topic_appointment_reminders', coalesce(v_old.topic_appointment_reminders, true),
    'topic_new_requests', coalesce(v_old.topic_new_requests, true),
    'topic_document_expiry', coalesce(v_old.topic_document_expiry, true),
    'topic_booking_changes', coalesce(v_old.topic_booking_changes, true),
    'topic_billing', coalesce(v_old.topic_billing, true)
  ) || p_settings;

  IF (v_new->>'email_enabled')::boolean AND NOT coalesce(v_old.email_enabled, false)
     AND NOT public.notification_channel_active('email') THEN
    RAISE EXCEPTION 'Email channel unavailable';
  END IF;
  IF (v_new->>'whatsapp_enabled')::boolean AND NOT EXISTS (
    SELECT 1 FROM public.notification_channel_connections
    WHERE user_id = v_uid AND channel = 'whatsapp_business' AND status = 'connected'
  ) THEN
    RAISE EXCEPTION 'WhatsApp not connected';
  END IF;
  IF (v_new->>'telegram_enabled')::boolean AND NOT EXISTS (
    SELECT 1 FROM public.notification_channel_connections
    WHERE user_id = v_uid AND channel = 'telegram' AND status = 'connected'
  ) THEN
    RAISE EXCEPTION 'Telegram not connected';
  END IF;

  INSERT INTO public.notification_preferences(
    user_id, in_app_enabled, email_enabled, whatsapp_enabled, telegram_enabled,
    topic_appointment_reminders, topic_new_requests, topic_document_expiry,
    topic_booking_changes, topic_billing, updated_at
  )
  VALUES (
    v_uid, (v_new->>'in_app_enabled')::boolean, (v_new->>'email_enabled')::boolean,
    (v_new->>'whatsapp_enabled')::boolean, (v_new->>'telegram_enabled')::boolean,
    (v_new->>'topic_appointment_reminders')::boolean, (v_new->>'topic_new_requests')::boolean,
    (v_new->>'topic_document_expiry')::boolean, (v_new->>'topic_booking_changes')::boolean,
    (v_new->>'topic_billing')::boolean, now()
  )
  ON CONFLICT (user_id) DO UPDATE SET
    in_app_enabled = excluded.in_app_enabled,
    email_enabled = excluded.email_enabled,
    whatsapp_enabled = excluded.whatsapp_enabled,
    telegram_enabled = excluded.telegram_enabled,
    topic_appointment_reminders = excluded.topic_appointment_reminders,
    topic_new_requests = excluded.topic_new_requests,
    topic_document_expiry = excluded.topic_document_expiry,
    topic_booking_changes = excluded.topic_booking_changes,
    topic_billing = excluded.topic_billing,
    updated_at = now();

  -- Consent trail for every external channel change.
  IF coalesce(v_old.email_enabled, false) IS DISTINCT FROM (v_new->>'email_enabled')::boolean THEN
    INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
    VALUES (v_uid, 'operational_notifications', (v_new->>'email_enabled')::boolean, '1.0', 'web', v_uid);
  END IF;
  IF coalesce(v_old.whatsapp_enabled, false) IS DISTINCT FROM (v_new->>'whatsapp_enabled')::boolean THEN
    INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
    VALUES (v_uid, 'whatsapp_notifications', (v_new->>'whatsapp_enabled')::boolean, '1.0', 'web', v_uid);
  END IF;
  IF coalesce(v_old.telegram_enabled, false) IS DISTINCT FROM (v_new->>'telegram_enabled')::boolean THEN
    INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
    VALUES (v_uid, 'telegram_notifications', (v_new->>'telegram_enabled')::boolean, '1.0', 'web', v_uid);
  END IF;

  -- Withdrawn channels: nothing queued may still go out.
  UPDATE public.notification_deliveries
  SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL,
      error_code = NULL, updated_at = now()
  WHERE user_id = v_uid AND status IN ('pending','failed','not_configured')
    AND (
      (channel = 'email' AND NOT (v_new->>'email_enabled')::boolean)
      OR (channel = 'whatsapp_business' AND NOT (v_new->>'whatsapp_enabled')::boolean)
      OR (channel = 'telegram' AND NOT (v_new->>'telegram_enabled')::boolean)
    );
  -- Withdrawn topics: cancel queued external messages of that topic.
  FOREACH v_topic IN ARRAY ARRAY['appointment_reminders','new_requests','document_expiry','booking_changes'] LOOP
    IF NOT (v_new->>('topic_' || v_topic))::boolean THEN
      UPDATE public.notification_deliveries d
      SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL,
          error_code = NULL, updated_at = now()
      FROM public.notifications n
      WHERE d.notification_id = n.id AND d.user_id = v_uid AND d.channel <> 'in_app'
        AND d.status IN ('pending','failed','not_configured')
        AND public.notification_topic(n.category) = v_topic;
    END IF;
  END LOOP;

  IF (v_new->>'in_app_enabled')::boolean THEN
    UPDATE public.notification_deliveries
    SET status = 'delivered', delivered_at = coalesce(delivered_at, now()), updated_at = now()
    WHERE user_id = v_uid AND channel = 'in_app' AND status = 'disabled';
  END IF;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.save_my_notification_preferences(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_my_notification_preferences(jsonb) TO authenticated;

DROP FUNCTION IF EXISTS public.get_notification_channel_status();
CREATE FUNCTION public.get_notification_channel_status()
RETURNS TABLE(channel text, active boolean, has_error boolean, public_handle text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT c.channel, c.active, c.last_error IN ('provider_unavailable','provider_rejected'),
    CASE WHEN c.channel = 'telegram' AND c.active THEN c.public_handle ELSE NULL END
  FROM public.notification_channel_configuration c
  ORDER BY c.channel;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_notification_channel_status() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_notification_channel_status() TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_channel_connections()
RETURNS TABLE(channel text, status text, destination_hint text, verified_at timestamptz, error_code text, verification_pending boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT ch.channel,
    coalesce(c.status, 'not_connected'),
    public.notification_mask_destination(ch.channel, c.destination),
    c.verified_at, c.error_code,
    (ch.channel = 'whatsapp_business' AND EXISTS (
      SELECT 1 FROM public.whatsapp_verifications v
      WHERE v.user_id = v_uid AND (v.send_status IN ('pending','sending') OR (v.send_status = 'sent' AND v.expires_at > now()))
    ))
  FROM unnest(ARRAY['whatsapp_business','telegram']) ch(channel)
  LEFT JOIN public.notification_channel_connections c ON c.user_id = v_uid AND c.channel = ch.channel
  ORDER BY ch.channel;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_channel_connections() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_channel_connections() TO authenticated;

-- Telegram: start linking. Returns a one-time token for t.me/<bot>?start=<token>.
CREATE OR REPLACE FUNCTION public.create_telegram_link_token()
RETURNS TABLE(token text, expires_at timestamptz, bot_username text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_token text;
  v_expires timestamptz := now() + interval '10 minutes';
  v_handle text;
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT c.public_handle INTO v_handle FROM public.notification_channel_configuration c
  WHERE c.channel = 'telegram' AND c.active;
  IF v_handle IS NULL THEN
    RAISE EXCEPTION 'Telegram channel unavailable';
  END IF;
  IF (SELECT count(*) FROM public.notification_link_tokens t
      WHERE t.user_id = v_uid AND t.created_at > now() - interval '1 hour') >= 5 THEN
    RAISE EXCEPTION 'Too many link attempts' USING ERRCODE = 'P0429';
  END IF;

  DELETE FROM public.notification_link_tokens t
  WHERE (t.user_id = v_uid AND t.used_at IS NULL) OR t.expires_at < now() - interval '1 day';
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO public.notification_link_tokens(token_hash, user_id, expires_at)
  VALUES (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_uid, v_expires);
  -- Keep a used row for the hourly limit: unused rows were deleted above, so count only
  -- tokens created in the last hour regardless of state (replaced ones are re-inserted).
  INSERT INTO public.notification_channel_connections(user_id, channel, status, updated_at)
  VALUES (v_uid, 'telegram', 'pending', now())
  ON CONFLICT (user_id, channel) DO UPDATE SET
    status = CASE WHEN notification_channel_connections.status = 'connected' THEN 'connected' ELSE 'pending' END,
    updated_at = now();

  RETURN QUERY SELECT v_token, v_expires, v_handle;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_telegram_link_token() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_telegram_link_token() TO authenticated;

-- WhatsApp: opt-in with consent and phone number; the code is sent by the dispatcher.
CREATE OR REPLACE FUNCTION public.request_whatsapp_verification(p_phone text, p_consent boolean)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s()/-]', '', 'g');
  v_existing public.whatsapp_verifications%ROWTYPE;
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF NOT coalesce(p_consent, false) THEN
    RAISE EXCEPTION 'Consent required';
  END IF;
  IF NOT public.notification_channel_active('whatsapp_business') THEN
    RAISE EXCEPTION 'WhatsApp channel unavailable';
  END IF;
  IF v_phone LIKE '00%' THEN v_phone := '+' || substr(v_phone, 3); END IF;
  IF v_phone ~ '^0[1-9]' THEN v_phone := '+49' || substr(v_phone, 2); END IF;
  IF v_phone !~ '^\+[1-9][0-9]{7,14}$' THEN
    RAISE EXCEPTION 'Invalid phone number';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.notification_channel_connections
    WHERE channel = 'whatsapp_business' AND destination = v_phone AND status = 'connected' AND user_id <> v_uid
  ) THEN
    RAISE EXCEPTION 'Phone number unavailable';
  END IF;

  SELECT * INTO v_existing FROM public.whatsapp_verifications WHERE user_id = v_uid FOR UPDATE;
  IF FOUND AND v_existing.window_started_at > now() - interval '1 hour' AND v_existing.requests_in_window >= 3 THEN
    RAISE EXCEPTION 'Too many verification attempts' USING ERRCODE = 'P0429';
  END IF;

  INSERT INTO public.whatsapp_verifications(user_id, phone, send_status, requests_in_window, window_started_at)
  VALUES (v_uid, v_phone, 'pending', 1, now())
  ON CONFLICT (user_id) DO UPDATE SET
    phone = excluded.phone, code_hash = NULL, expires_at = NULL, attempts = 0,
    send_status = 'pending', lease_until = NULL, updated_at = now(),
    requests_in_window = CASE WHEN whatsapp_verifications.window_started_at > now() - interval '1 hour'
      THEN whatsapp_verifications.requests_in_window + 1 ELSE 1 END,
    window_started_at = CASE WHEN whatsapp_verifications.window_started_at > now() - interval '1 hour'
      THEN whatsapp_verifications.window_started_at ELSE now() END;

  INSERT INTO public.notification_channel_connections(user_id, channel, status, destination, consented_at, updated_at)
  VALUES (v_uid, 'whatsapp_business', 'pending', NULL, now(), now())
  ON CONFLICT (user_id, channel) DO UPDATE SET
    status = 'pending', destination = NULL, verified_at = NULL, consented_at = now(),
    error_code = NULL, updated_at = now();
  INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
  VALUES (v_uid, 'whatsapp_notifications', true, '1.0', 'web', v_uid);
  UPDATE public.notification_preferences SET whatsapp_enabled = false, updated_at = now()
  WHERE user_id = v_uid AND whatsapp_enabled;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.request_whatsapp_verification(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_whatsapp_verification(text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.confirm_whatsapp_verification(p_code text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.whatsapp_verifications%ROWTYPE;
  v_old_user uuid;
  v_old_enabled boolean;
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT * INTO v_row FROM public.whatsapp_verifications WHERE user_id = v_uid FOR UPDATE;
  IF NOT FOUND OR v_row.send_status <> 'sent' OR v_row.code_hash IS NULL
     OR v_row.expires_at < now() OR v_row.attempts >= 5 THEN
    RETURN false;
  END IF;
  IF coalesce(p_code, '') !~ '^[0-9]{6}$'
     OR encode(extensions.digest(v_uid::text || ':' || p_code, 'sha256'), 'hex') <> v_row.code_hash THEN
    UPDATE public.whatsapp_verifications SET attempts = attempts + 1, updated_at = now() WHERE user_id = v_uid;
    RETURN false;
  END IF;

  -- One phone number belongs to one account.
  SELECT c.user_id INTO v_old_user
  FROM public.notification_channel_connections c
  WHERE c.channel = 'whatsapp_business' AND c.destination = v_row.phone
    AND c.status = 'connected' AND c.user_id <> v_uid;
  IF v_old_user IS NOT NULL THEN
    SELECT p.whatsapp_enabled INTO v_old_enabled
    FROM public.notification_preferences p WHERE p.user_id = v_old_user;
    UPDATE public.notification_channel_connections
    SET status = 'disconnected', destination = NULL, verified_at = NULL, updated_at = now()
    WHERE channel = 'whatsapp_business' AND destination = v_row.phone AND user_id = v_old_user;
    UPDATE public.notification_preferences
    SET whatsapp_enabled = false, updated_at = now()
    WHERE user_id = v_old_user;
    IF coalesce(v_old_enabled, false) THEN
      INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
      VALUES (v_old_user, 'whatsapp_notifications', false, '1.0', 'web', v_old_user);
    END IF;
  END IF;

  INSERT INTO public.notification_channel_connections(user_id, channel, status, destination, verified_at, consented_at, updated_at)
  VALUES (v_uid, 'whatsapp_business', 'connected', v_row.phone, now(), now(), now())
  ON CONFLICT (user_id, channel) DO UPDATE SET
    status = 'connected', destination = excluded.destination, verified_at = now(),
    consented_at = coalesce(notification_channel_connections.consented_at, now()),
    error_code = NULL, updated_at = now();
  DELETE FROM public.whatsapp_verifications WHERE user_id = v_uid;

  INSERT INTO public.notification_preferences(user_id, whatsapp_enabled, updated_at)
  VALUES (v_uid, true, now())
  ON CONFLICT (user_id) DO UPDATE SET whatsapp_enabled = true, updated_at = now();
  INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
  VALUES (v_uid, 'whatsapp_notifications', true, '1.0', 'web', v_uid);
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.confirm_whatsapp_verification(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.confirm_whatsapp_verification(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.disconnect_my_channel(p_channel text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_channel NOT IN ('whatsapp_business','telegram') THEN
    RAISE EXCEPTION 'Invalid channel';
  END IF;

  UPDATE public.notification_channel_connections
  SET status = 'disconnected', destination = NULL, verified_at = NULL, error_code = NULL, updated_at = now()
  WHERE user_id = v_uid AND channel = p_channel;
  IF p_channel = 'whatsapp_business' THEN
    DELETE FROM public.whatsapp_verifications WHERE user_id = v_uid;
  ELSE
    DELETE FROM public.notification_link_tokens WHERE user_id = v_uid AND used_at IS NULL;
  END IF;

  UPDATE public.notification_preferences
  SET whatsapp_enabled = CASE WHEN p_channel = 'whatsapp_business' THEN false ELSE whatsapp_enabled END,
      telegram_enabled = CASE WHEN p_channel = 'telegram' THEN false ELSE telegram_enabled END,
      updated_at = now()
  WHERE user_id = v_uid;
  INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
  VALUES (v_uid, CASE WHEN p_channel = 'whatsapp_business' THEN 'whatsapp_notifications' ELSE 'telegram_notifications' END,
          false, '1.0', 'web', v_uid);

  UPDATE public.notification_deliveries
  SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL, updated_at = now()
  WHERE user_id = v_uid AND channel = p_channel AND status IN ('pending','failed','not_configured');
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.disconnect_my_channel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.disconnect_my_channel(text) TO authenticated;

DROP FUNCTION IF EXISTS public.get_my_notifications();
DROP FUNCTION IF EXISTS public.get_my_notifications(integer, boolean);
CREATE FUNCTION public.get_my_notifications(
  p_limit integer DEFAULT 100,
  p_unread_only boolean DEFAULT false,
  p_offset integer DEFAULT 0
)
RETURNS TABLE(
  id uuid, category text, title text, body text, secure_path text,
  created_at timestamptz, read_at timestamptz, deliveries jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT n.id, n.category, n.title, n.body, n.secure_path, n.created_at, n.read_at,
    coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', d.id, 'channel', d.channel, 'status', d.status,
        'error_code', d.error_code, 'retryable', d.retryable
      ) ORDER BY d.channel)
      FROM public.notification_deliveries d
      WHERE d.notification_id = n.id AND d.user_id = auth.uid() AND d.channel <> 'in_app'
    ), '[]'::jsonb)
  FROM public.notifications n
  JOIN public.notification_deliveries ia
    ON ia.notification_id = n.id AND ia.user_id = auth.uid()
    AND ia.channel = 'in_app' AND ia.status = 'delivered'
  WHERE n.user_id = auth.uid()
    AND (NOT coalesce(p_unread_only, false) OR n.read_at IS NULL)
  ORDER BY n.created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 100), 200))
  OFFSET greatest(0, least(coalesce(p_offset, 0), 10000));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_notifications(integer, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_notifications(integer, boolean, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.get_my_unread_notification_count()
RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer;
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT count(*) INTO v_count
  FROM public.notifications n
  JOIN public.notification_deliveries ia
    ON ia.notification_id = n.id AND ia.user_id = auth.uid()
    AND ia.channel = 'in_app' AND ia.status = 'delivered'
  WHERE n.user_id = auth.uid() AND n.read_at IS NULL;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.get_my_unread_notification_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_unread_notification_count() TO authenticated;

CREATE OR REPLACE FUNCTION public.mark_all_my_notifications_read()
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer;
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.notifications n
  SET read_at = now()
  WHERE n.user_id = auth.uid() AND n.read_at IS NULL;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.mark_all_my_notifications_read() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_all_my_notifications_read() TO authenticated;

DROP FUNCTION IF EXISTS public.retry_my_notification_email(uuid);
CREATE OR REPLACE FUNCTION public.retry_my_notification_delivery(p_delivery_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  -- Telegram/WhatsApp have no provider idempotency key: a retry is only offered when the
  -- provider definitely did not accept the message (retryable error codes).
  UPDATE public.notification_deliveries d
  SET status = 'pending', retryable = false, next_attempt_at = now(),
      lease_until = NULL, error_code = NULL, updated_at = now()
  FROM public.notifications n
  WHERE d.id = p_delivery_id AND d.notification_id = n.id
    AND d.user_id = auth.uid() AND n.user_id = auth.uid()
    AND d.channel IN ('email','whatsapp_business','telegram')
    AND d.status = 'failed' AND d.retryable AND d.attempts < 8
    AND d.updated_at > now() - interval '24 hours'
    AND n.created_at > now() - interval '7 days'
    AND public.notification_channel_active(d.channel)
    AND public.notification_delivery_allowed(d.id);
  RETURN FOUND;
END;
$$;

-- Defined before use above at call time (plpgsql resolves lazily).
CREATE OR REPLACE FUNCTION public.notification_delivery_allowed(p_delivery_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.notification_deliveries d
    JOIN public.notifications n ON n.id = d.notification_id AND n.user_id = d.user_id
    JOIN public.profiles p ON p.id = d.user_id
    JOIN public.notification_preferences pref ON pref.user_id = d.user_id
    LEFT JOIN public.platform_events e ON e.id = n.event_id
    WHERE d.id = p_delivery_id
      AND public.notification_topic_enabled(d.user_id, n.category)
      AND (
        (d.channel = 'email' AND pref.email_enabled)
        OR (d.channel = 'whatsapp_business' AND pref.whatsapp_enabled)
        OR (d.channel = 'telegram' AND pref.telegram_enabled)
      )
      AND (
        d.channel = 'email'
        OR EXISTS (
          SELECT 1 FROM public.notification_channel_connections c
          WHERE c.user_id = d.user_id AND c.channel = d.channel AND c.status = 'connected'
        )
      )
      AND (
        p.account_type <> 'provider'
        OR (
          EXISTS (
            SELECT 1 FROM public.organization_members m
            WHERE m.organization_id = e.organization_id AND m.user_id = d.user_id AND m.role IN ('owner','staff')
          )
          AND (d.channel <> 'email' OR EXISTS (
            SELECT 1 FROM public.provider_notification_rules r
            WHERE r.organization_id = e.organization_id AND r.category = n.category AND r.email_enabled
          ))
        )
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.notification_delivery_allowed(uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.retry_my_notification_delivery(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.retry_my_notification_delivery(uuid) TO authenticated;

-- Provider team rules now include "requests".
CREATE OR REPLACE FUNCTION public.get_provider_notification_rules(p_organization_id uuid)
RETURNS TABLE(category text, in_app_enabled boolean, email_enabled boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  RETURN QUERY
  SELECT categories.category, coalesce(r.in_app_enabled, true), coalesce(r.email_enabled, false)
  FROM unnest(ARRAY['appointments','reminders','helper_requests','service_records','qualifications','requests']::text[]) categories(category)
  LEFT JOIN public.provider_notification_rules r
    ON r.organization_id = p_organization_id AND r.category = categories.category
  ORDER BY categories.category;
END;
$$;

CREATE OR REPLACE FUNCTION public.save_provider_notification_rules(p_organization_id uuid, p_rules jsonb)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_rule jsonb;
  v_category text;
  v_email_active boolean := public.notification_channel_active('email');
BEGIN
  IF NOT public.is_org_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_rules IS NULL OR jsonb_typeof(p_rules) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rules) > 6 THEN
    RAISE EXCEPTION 'Invalid notification rules';
  END IF;

  FOR v_rule IN SELECT value FROM jsonb_array_elements(p_rules)
  LOOP
    v_category := v_rule->>'category';
    IF v_category IS NULL
       OR v_category NOT IN ('appointments','reminders','helper_requests','service_records','qualifications','requests')
       OR jsonb_typeof(v_rule->'in_app_enabled') IS DISTINCT FROM 'boolean'
       OR jsonb_typeof(v_rule->'email_enabled') IS DISTINCT FROM 'boolean' THEN
      RAISE EXCEPTION 'Invalid notification rule';
    END IF;
    IF (v_rule->>'email_enabled')::boolean AND NOT v_email_active THEN
      RAISE EXCEPTION 'Email channel unavailable';
    END IF;
    INSERT INTO public.provider_notification_rules(organization_id, category, in_app_enabled, email_enabled, updated_at)
    VALUES (p_organization_id, v_category, (v_rule->>'in_app_enabled')::boolean, (v_rule->>'email_enabled')::boolean, now())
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

-- ---------------------------------------------------------------------------
-- Service-role dispatcher API (generic for all external channels)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.notification_claim_email_deliveries(integer);
DROP FUNCTION IF EXISTS public.notification_ack_email_delivery(uuid, boolean, boolean, text);
DROP FUNCTION IF EXISTS public.notification_skip_email_delivery(uuid);
DROP FUNCTION IF EXISTS public.notification_email_delivery_authorized(uuid, text);
DROP FUNCTION IF EXISTS public.notification_set_email_channel_ready(boolean);

CREATE OR REPLACE FUNCTION public.notification_set_channel_ready(
  p_channel text,
  p_ready boolean,
  p_public_handle text DEFAULT NULL,
  p_error text DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_count integer := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_channel NOT IN ('email','whatsapp_business','telegram') THEN
    RAISE EXCEPTION 'Invalid channel';
  END IF;
  INSERT INTO public.notification_channel_configuration(channel, active, public_handle, last_error, checked_at, updated_at)
  VALUES (p_channel, coalesce(p_ready, false), p_public_handle,
          CASE WHEN p_error IN ('provider_unavailable','provider_rejected','invalid_credentials') THEN p_error END,
          now(), now())
  ON CONFLICT (channel) DO UPDATE SET
    active = excluded.active,
    public_handle = coalesce(excluded.public_handle, CASE WHEN excluded.active THEN notification_channel_configuration.public_handle END),
    last_error = excluded.last_error,
    checked_at = now(),
    updated_at = CASE WHEN notification_channel_configuration.active IS DISTINCT FROM excluded.active
                      THEN now() ELSE notification_channel_configuration.updated_at END;

  IF coalesce(p_ready, false) THEN
    UPDATE public.notification_deliveries
    SET status = 'pending', next_attempt_at = now(), error_code = NULL, retryable = false, updated_at = now()
    WHERE channel = p_channel AND status = 'not_configured' AND created_at > now() - interval '7 days';
  ELSE
    UPDATE public.notification_deliveries
    SET status = 'not_configured', next_attempt_at = NULL, retryable = false, lease_until = NULL, updated_at = now()
    WHERE channel = p_channel AND status = 'pending';
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_set_channel_ready(text, boolean, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_set_channel_ready(text, boolean, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_claim_deliveries(
  p_channel text,
  p_limit integer DEFAULT 25,
  p_hourly_limit integer DEFAULT 20
)
RETURNS TABLE(
  delivery_id uuid, destination text, category text, title text, body text,
  secure_path text, idempotency_key text, attempt_number integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_candidate record;
  v_delivery public.notification_deliveries%ROWTYPE;
  v_notification public.notifications%ROWTYPE;
  v_limit integer := greatest(1, least(coalesce(p_hourly_limit, 20), 100));
  v_batch_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
  v_claimed integer := 0;
  v_window_count integer;
  v_destination text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_channel NOT IN ('email','whatsapp_business','telegram') THEN
    RAISE EXCEPTION 'Invalid channel';
  END IF;
  IF NOT public.notification_channel_active(p_channel) THEN
    RETURN;
  END IF;

  -- Expired leases: email can be re-sent safely (provider idempotency key); messengers cannot.
  UPDATE public.notification_deliveries
  SET status = 'failed', retryable = false, next_attempt_at = NULL,
      lease_until = NULL, error_code = 'provider_unavailable', updated_at = now()
  WHERE channel = p_channel AND status = 'sending' AND lease_until < now()
    AND (p_channel <> 'email' OR updated_at <= now() - interval '24 hours');

  RETURN QUERY
  WITH recent AS (
    SELECT d.user_id, count(*) AS sent
    FROM public.notification_deliveries d
    WHERE d.channel = p_channel AND d.status IN ('delivered','sending')
      AND coalesce(d.delivered_at, d.updated_at) > now() - interval '1 hour'
    GROUP BY d.user_id
  ),
  candidates AS (
    SELECT d.id
    FROM public.notification_deliveries d
    LEFT JOIN recent r ON r.user_id = d.user_id
    WHERE d.channel = p_channel AND d.attempts < 8
      AND coalesce(r.sent, 0) < greatest(1, least(coalesce(p_hourly_limit, 20), 100))
      AND (
        (d.status = 'pending' AND coalesce(d.next_attempt_at, now()) <= now())
        OR (d.status = 'failed' AND d.retryable AND d.next_attempt_at <= now()
            AND d.updated_at > now() - interval '24 hours')
        OR (p_channel = 'email' AND d.status = 'sending' AND d.lease_until < now()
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
    CASE
      WHEN p_channel = 'email' THEN (SELECT u.email FROM auth.users u WHERE u.id = c.user_id AND u.email_confirmed_at IS NOT NULL)
      ELSE (SELECT cc.destination FROM public.notification_channel_connections cc
            WHERE cc.user_id = c.user_id AND cc.channel = p_channel AND cc.status = 'connected')
    END,
    n.category, n.title, n.body, n.secure_path, c.id::text, c.attempts
  FROM claimed c
  JOIN public.notifications n ON n.id = c.notification_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_claim_deliveries(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_claim_deliveries(text, integer, integer) TO service_role;

-- Re-checked immediately before each send: consent, preference, topic, connection, tenant.
CREATE OR REPLACE FUNCTION public.notification_delivery_authorized(p_delivery_id uuid, p_destination text)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ok boolean;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RETURN false;
  END IF;
  SELECT
    d.status = 'sending'
    AND n.created_at > now() - interval '7 days'
    AND public.notification_channel_active(d.channel)
    AND public.notification_delivery_allowed(d.id)
    AND CASE
      WHEN d.channel = 'email' THEN EXISTS (
        SELECT 1 FROM auth.users u
        WHERE u.id = d.user_id AND u.email_confirmed_at IS NOT NULL AND lower(u.email) = lower(p_destination))
      ELSE EXISTS (
        SELECT 1 FROM public.notification_channel_connections c
        WHERE c.user_id = d.user_id AND c.channel = d.channel AND c.status = 'connected' AND c.destination = p_destination)
    END
  INTO v_ok
  FROM public.notification_deliveries d
  JOIN public.notifications n ON n.id = d.notification_id
  WHERE d.id = p_delivery_id;
  RETURN coalesce(v_ok, false);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_delivery_authorized(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_delivery_authorized(uuid, text) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_ack_delivery(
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
  v_ok boolean := coalesce(p_success, false);
  v_retry boolean;
  v_row public.notification_deliveries%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  v_code := CASE
    WHEN p_error_code IN ('provider_unavailable','recipient_unavailable','bad_destination','rate_limited',
                          'provider_rejected','not_linked','consent_missing') THEN p_error_code
    ELSE NULL END;
  v_retry := NOT v_ok AND coalesce(p_retryable, false) AND v_code IN ('provider_unavailable','rate_limited');

  UPDATE public.notification_deliveries
  SET status = CASE WHEN v_ok THEN 'delivered' ELSE 'failed' END,
      delivered_at = CASE WHEN v_ok THEN now() ELSE delivered_at END,
      retryable = v_retry AND attempts < 8,
      next_attempt_at = CASE WHEN v_retry AND attempts < 8
        THEN now() + make_interval(secs => least(3600, 60 * power(2, greatest(attempts - 1, 0)))::integer)
        ELSE NULL END,
      lease_until = NULL,
      error_code = CASE WHEN v_ok THEN NULL ELSE coalesce(v_code, 'provider_unavailable') END,
      updated_at = now()
  WHERE id = p_delivery_id AND status = 'sending'
  RETURNING * INTO v_row;
  GET DIAGNOSTICS v_updated = ROW_COUNT;

  -- The user blocked the bot / number is no longer reachable: stop sending to it.
  IF v_updated = 1 AND NOT v_ok AND v_code = 'recipient_unavailable' AND v_row.channel IN ('whatsapp_business','telegram') THEN
    UPDATE public.notification_channel_connections
    SET status = 'error', error_code = 'recipient_unavailable', updated_at = now()
    WHERE user_id = v_row.user_id AND channel = v_row.channel AND status = 'connected';
  END IF;
  RETURN v_updated = 1;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_ack_delivery(uuid, boolean, boolean, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_ack_delivery(uuid, boolean, boolean, text) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_skip_delivery(p_delivery_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.notification_deliveries
  SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL,
      error_code = NULL, updated_at = now()
  WHERE id = p_delivery_id AND status = 'sending';
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_skip_delivery(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_skip_delivery(uuid) TO service_role;

-- WhatsApp verification sends: the code is created here, returned once, stored only as hash.
CREATE OR REPLACE FUNCTION public.whatsapp_claim_verifications(p_limit integer DEFAULT 10)
RETURNS TABLE(user_id uuid, phone text, code text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_row record;
  v_code text;
  v_random bytea;
  v_random_number bigint;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF NOT public.notification_channel_active('whatsapp_business') THEN
    RETURN;
  END IF;
  UPDATE public.whatsapp_verifications v
  SET send_status = 'failed', lease_until = NULL, updated_at = now()
  WHERE v.send_status = 'sending' AND v.lease_until < now();

  FOR v_row IN
    SELECT v.user_id, v.phone FROM public.whatsapp_verifications v
    WHERE v.send_status = 'pending'
    ORDER BY v.updated_at
    LIMIT greatest(1, least(coalesce(p_limit, 10), 50))
    FOR UPDATE SKIP LOCKED
  LOOP
    v_random := extensions.gen_random_bytes(4);
    v_random_number := get_byte(v_random, 0)::bigint * 16777216
      + get_byte(v_random, 1)::bigint * 65536
      + get_byte(v_random, 2)::bigint * 256
      + get_byte(v_random, 3)::bigint;
    v_code := lpad((v_random_number % 1000000)::text, 6, '0');
    UPDATE public.whatsapp_verifications v
    SET code_hash = encode(extensions.digest(v_row.user_id::text || ':' || v_code, 'sha256'), 'hex'),
        expires_at = now() + interval '10 minutes', attempts = 0,
        send_status = 'sending', lease_until = now() + interval '2 minutes', updated_at = now()
    WHERE v.user_id = v_row.user_id;
    user_id := v_row.user_id;
    phone := v_row.phone;
    code := v_code;
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.whatsapp_claim_verifications(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_claim_verifications(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_ack_verification(p_user_id uuid, p_success boolean)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.whatsapp_verifications
  SET send_status = CASE WHEN coalesce(p_success, false) THEN 'sent' ELSE 'failed' END,
      code_hash = CASE WHEN coalesce(p_success, false) THEN code_hash ELSE NULL END,
      lease_until = NULL, updated_at = now()
  WHERE user_id = p_user_id AND send_status = 'sending';
  IF NOT coalesce(p_success, false) THEN
    UPDATE public.notification_channel_connections
    SET status = 'error', error_code = 'provider_rejected', updated_at = now()
    WHERE user_id = p_user_id AND channel = 'whatsapp_business' AND status = 'pending';
  END IF;
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.whatsapp_ack_verification(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_ack_verification(uuid, boolean) TO service_role;

-- Telegram webhook: link (token from /start), unlink (/stop), and linked-check.
CREATE OR REPLACE FUNCTION public.telegram_consume_link_token(p_token text, p_chat_id text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF coalesce(p_token, '') !~ '^[0-9a-f]{48}$' OR coalesce(p_chat_id, '') !~ '^[0-9]{1,20}$'
     OR NOT public.notification_channel_active('telegram') THEN
    RETURN false;
  END IF;

  UPDATE public.notification_link_tokens t
  SET used_at = now()
  WHERE t.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    AND t.used_at IS NULL AND t.expires_at > now()
  RETURNING t.user_id INTO v_user;
  IF v_user IS NULL THEN
    RETURN false;
  END IF;

  -- A chat belongs to exactly one account: a previous link to another account ends.
  UPDATE public.notification_channel_connections
  SET status = 'disconnected', destination = NULL, verified_at = NULL, updated_at = now()
  WHERE channel = 'telegram' AND destination = p_chat_id AND user_id <> v_user;
  WITH disabled AS (
    UPDATE public.notification_preferences p
    SET telegram_enabled = false, updated_at = now()
    WHERE p.telegram_enabled AND NOT EXISTS (
      SELECT 1 FROM public.notification_channel_connections c
      WHERE c.user_id = p.user_id AND c.channel = 'telegram' AND c.status = 'connected'
    ) AND p.user_id <> v_user
    RETURNING p.user_id
  )
  INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
  SELECT d.user_id, 'telegram_notifications', false, '1.0', 'web', d.user_id FROM disabled d;

  INSERT INTO public.notification_channel_connections(user_id, channel, status, destination, verified_at, consented_at, updated_at)
  VALUES (v_user, 'telegram', 'connected', p_chat_id, now(), now(), now())
  ON CONFLICT (user_id, channel) DO UPDATE SET
    status = 'connected', destination = excluded.destination, verified_at = now(),
    consented_at = now(), error_code = NULL, updated_at = now();

  INSERT INTO public.notification_preferences(user_id, telegram_enabled, updated_at)
  VALUES (v_user, true, now())
  ON CONFLICT (user_id) DO UPDATE SET telegram_enabled = true, updated_at = now();
  INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
  VALUES (v_user, 'telegram_notifications', true, '1.0', 'web', v_user);
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.telegram_consume_link_token(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telegram_consume_link_token(text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.telegram_disconnect_chat(p_chat_id text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  UPDATE public.notification_channel_connections
  SET status = 'disconnected', destination = NULL, verified_at = NULL, updated_at = now()
  WHERE channel = 'telegram' AND destination = p_chat_id AND status IN ('connected','error')
  RETURNING user_id INTO v_user;
  IF v_user IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.notification_preferences SET telegram_enabled = false, updated_at = now() WHERE user_id = v_user;
  INSERT INTO public.consents(user_id, consent_type, granted, policy_version, source, recorded_by)
  VALUES (v_user, 'telegram_notifications', false, '1.0', 'web', v_user);
  UPDATE public.notification_deliveries
  SET status = 'disabled', retryable = false, next_attempt_at = NULL, lease_until = NULL, updated_at = now()
  WHERE user_id = v_user AND channel = 'telegram' AND status IN ('pending','failed','not_configured');
  RETURN true;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.telegram_disconnect_chat(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telegram_disconnect_chat(text) TO service_role;

CREATE OR REPLACE FUNCTION public.telegram_chat_linked(p_chat_id text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT auth.role() = 'service_role' AND EXISTS (
    SELECT 1 FROM public.notification_channel_connections
    WHERE channel = 'telegram' AND destination = p_chat_id AND status = 'connected'
  );
$$;
REVOKE EXECUTE ON FUNCTION public.telegram_chat_linked(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telegram_chat_linked(text) TO service_role;

-- Preserve prior link attempts so the per-hour limit cannot be bypassed by replacing
-- an unused token. Only invalidate the token; do not remove its audit row.
CREATE OR REPLACE FUNCTION public.create_telegram_link_token()
RETURNS TABLE(token text, expires_at timestamptz, bot_username text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_token text;
  v_expires timestamptz := now() + interval '10 minutes';
  v_handle text;
BEGIN
  IF v_uid IS NULL OR public.current_account_type() IS NULL THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  SELECT c.public_handle INTO v_handle FROM public.notification_channel_configuration c
  WHERE c.channel = 'telegram' AND c.active;
  IF v_handle IS NULL THEN
    RAISE EXCEPTION 'Telegram channel unavailable';
  END IF;
  IF (SELECT count(*) FROM public.notification_link_tokens t
      WHERE t.user_id = v_uid AND t.created_at > now() - interval '1 hour') >= 5 THEN
    RAISE EXCEPTION 'Too many link attempts' USING ERRCODE = 'P0429';
  END IF;

  UPDATE public.notification_link_tokens t
  SET used_at = now()
  WHERE t.user_id = v_uid AND t.used_at IS NULL;
  DELETE FROM public.notification_link_tokens t WHERE t.expires_at < now() - interval '1 day';
  v_token := encode(extensions.gen_random_bytes(24), 'hex');
  INSERT INTO public.notification_link_tokens(token_hash, user_id, expires_at)
  VALUES (encode(extensions.digest(v_token, 'sha256'), 'hex'), v_uid, v_expires);
  INSERT INTO public.notification_channel_connections(user_id, channel, status, updated_at)
  VALUES (v_uid, 'telegram', 'pending', now())
  ON CONFLICT (user_id, channel) DO UPDATE SET
    status = CASE WHEN notification_channel_connections.status = 'connected' THEN 'connected' ELSE 'pending' END,
    updated_at = now();

  RETURN QUERY SELECT v_token, v_expires, v_handle;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_telegram_link_token() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_telegram_link_token() TO authenticated;

-- Cloud API accepts WhatsApp submissions asynchronously. Keep accepted messages in
-- "sent" until the signed Meta status webhook confirms delivered/failed.
ALTER TABLE public.notification_deliveries DROP CONSTRAINT IF EXISTS notification_deliveries_status_check;
ALTER TABLE public.notification_deliveries ADD CONSTRAINT notification_deliveries_status_check
  CHECK (status IN ('pending','sending','sent','delivered','failed','disabled','not_configured'));
ALTER TABLE public.notification_deliveries
  ADD COLUMN IF NOT EXISTS provider_message_id text;
CREATE UNIQUE INDEX IF NOT EXISTS notification_deliveries_provider_message_uidx
  ON public.notification_deliveries(provider_message_id) WHERE provider_message_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.notification_ack_external_delivery(
  p_delivery_id uuid,
  p_accepted boolean,
  p_retryable boolean,
  p_error_code text DEFAULT NULL,
  p_provider_message_id text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_code text;
  v_updated integer;
  v_delivery public.notification_deliveries%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  v_code := CASE
    WHEN p_error_code IN ('provider_unavailable','recipient_unavailable','bad_destination','rate_limited','provider_rejected')
      THEN p_error_code
    ELSE NULL END;

  UPDATE public.notification_deliveries d
  SET status = CASE WHEN coalesce(p_accepted, false) AND d.channel = 'whatsapp_business' THEN 'sent'
                    WHEN coalesce(p_accepted, false) THEN 'delivered'
                    ELSE 'failed' END,
      provider_message_id = CASE WHEN coalesce(p_accepted, false) THEN left(p_provider_message_id, 200) ELSE NULL END,
      delivered_at = CASE WHEN coalesce(p_accepted, false) AND d.channel <> 'whatsapp_business' THEN now() ELSE d.delivered_at END,
      retryable = NOT coalesce(p_accepted, false) AND coalesce(p_retryable, false) AND v_code = 'rate_limited' AND d.attempts < 8,
      next_attempt_at = CASE WHEN NOT coalesce(p_accepted, false) AND coalesce(p_retryable, false)
                                  AND v_code = 'rate_limited' AND d.attempts < 8
        THEN now() + make_interval(secs => least(3600, 60 * power(2, greatest(d.attempts - 1, 0)))::integer)
        ELSE NULL END,
      lease_until = NULL,
      error_code = CASE WHEN coalesce(p_accepted, false) THEN NULL ELSE coalesce(v_code, 'provider_unavailable') END,
      updated_at = now()
  WHERE d.id = p_delivery_id AND d.channel IN ('whatsapp_business','telegram') AND d.status = 'sending'
  RETURNING d.* INTO v_delivery;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 1 AND NOT coalesce(p_accepted, false)
     AND v_code = 'recipient_unavailable' AND v_delivery.channel IN ('whatsapp_business','telegram') THEN
    UPDATE public.notification_channel_connections
    SET status = 'error', error_code = 'recipient_unavailable', updated_at = now()
    WHERE user_id = v_delivery.user_id AND channel = v_delivery.channel AND status = 'connected';
  END IF;
  RETURN v_updated = 1;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_ack_external_delivery(uuid, boolean, boolean, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_ack_external_delivery(uuid, boolean, boolean, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.whatsapp_update_delivery_status(
  p_provider_message_id text,
  p_provider_status text,
  p_error_code text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_updated integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_provider_status = 'delivered' THEN
    UPDATE public.notification_deliveries
    SET status = 'delivered', delivered_at = now(), retryable = false, next_attempt_at = NULL,
        error_code = NULL, updated_at = now()
    WHERE provider_message_id = p_provider_message_id AND channel = 'whatsapp_business' AND status = 'sent';
  ELSIF p_provider_status IN ('failed','undelivered') THEN
    UPDATE public.notification_deliveries
    SET status = 'failed', retryable = false, next_attempt_at = NULL,
        error_code = CASE WHEN p_error_code = 'recipient_unavailable' THEN 'recipient_unavailable' ELSE 'provider_rejected' END,
        updated_at = now()
    WHERE provider_message_id = p_provider_message_id AND channel = 'whatsapp_business' AND status IN ('sent','delivered');
    UPDATE public.notification_channel_connections c
    SET status = 'error', error_code = 'recipient_unavailable', updated_at = now()
    FROM public.notification_deliveries d
    WHERE d.provider_message_id = p_provider_message_id AND d.channel = 'whatsapp_business'
      AND d.user_id = c.user_id AND c.channel = 'whatsapp_business'
      AND p_error_code = 'recipient_unavailable';
  ELSE
    RETURN false;
  END IF;
  GET DIAGNOSTICS v_updated = ROW_COUNT;
  RETURN v_updated > 0;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.whatsapp_update_delivery_status(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.whatsapp_update_delivery_status(text, text, text) TO service_role;

-- Confirm current consent at dispatch time, not just when the user first linked.
CREATE OR REPLACE FUNCTION public.notification_delivery_allowed(p_delivery_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.notification_deliveries d
    JOIN public.notifications n ON n.id = d.notification_id AND n.user_id = d.user_id
    JOIN public.profiles p ON p.id = d.user_id
    JOIN public.notification_preferences pref ON pref.user_id = d.user_id
    LEFT JOIN public.platform_events e ON e.id = n.event_id
    WHERE d.id = p_delivery_id
      AND public.notification_topic_enabled(d.user_id, n.category)
      AND (
        (d.channel = 'email' AND pref.email_enabled)
        OR (d.channel = 'whatsapp_business' AND pref.whatsapp_enabled
          AND (SELECT c.granted FROM public.consents c WHERE c.user_id = d.user_id
            AND c.consent_type = 'whatsapp_notifications' ORDER BY c.created_at DESC, c.id DESC LIMIT 1) IS TRUE)
        OR (d.channel = 'telegram' AND pref.telegram_enabled
          AND (SELECT c.granted FROM public.consents c WHERE c.user_id = d.user_id
            AND c.consent_type = 'telegram_notifications' ORDER BY c.created_at DESC, c.id DESC LIMIT 1) IS TRUE)
      )
      AND (
        d.channel = 'email'
        OR EXISTS (
          SELECT 1 FROM public.notification_channel_connections c
          WHERE c.user_id = d.user_id AND c.channel = d.channel
            AND c.status = 'connected' AND c.consented_at IS NOT NULL
        )
      )
      AND (
        p.account_type <> 'provider'
        OR (
          EXISTS (
            SELECT 1 FROM public.organization_members m
            WHERE m.organization_id = e.organization_id AND m.user_id = d.user_id AND m.role IN ('owner','staff')
          )
          AND (d.channel <> 'email' OR EXISTS (
            SELECT 1 FROM public.provider_notification_rules r
            WHERE r.organization_id = e.organization_id AND r.category = n.category AND r.email_enabled
          ))
        )
      )
  );
$$;
REVOKE EXECUTE ON FUNCTION public.notification_delivery_allowed(uuid) FROM PUBLIC, anon, authenticated;

-- Provider sends use deterministic templates, never data from the event payload.
CREATE TABLE IF NOT EXISTS public.notification_channel_rate_limits (
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email','whatsapp_business','telegram')),
  window_started_at timestamptz NOT NULL DEFAULT now(),
  sent_count integer NOT NULL DEFAULT 0 CHECK (sent_count >= 0),
  PRIMARY KEY (user_id, channel)
);
ALTER TABLE public.notification_channel_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notification_channel_rate_limits FROM anon, authenticated;
GRANT ALL ON public.notification_channel_rate_limits TO service_role;

CREATE TABLE IF NOT EXISTS public.telegram_webhook_updates (
  update_id bigint PRIMARY KEY,
  received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS telegram_webhook_updates_received_idx ON public.telegram_webhook_updates(received_at);
ALTER TABLE public.telegram_webhook_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.telegram_webhook_updates FROM anon, authenticated;
GRANT ALL ON public.telegram_webhook_updates TO service_role;

CREATE OR REPLACE FUNCTION public.telegram_claim_webhook_update(p_update_id bigint)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  DELETE FROM public.telegram_webhook_updates WHERE received_at < now() - interval '7 days';
  INSERT INTO public.telegram_webhook_updates(update_id) VALUES (p_update_id)
  ON CONFLICT (update_id) DO NOTHING;
  RETURN FOUND;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.telegram_claim_webhook_update(bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.telegram_claim_webhook_update(bigint) TO service_role;

CREATE OR REPLACE FUNCTION public.notification_claim_deliveries(
  p_channel text,
  p_limit integer DEFAULT 25,
  p_hourly_limit integer DEFAULT 20
)
RETURNS TABLE(
  delivery_id uuid, destination text, category text, title text, body text,
  secure_path text, idempotency_key text, attempt_number integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_candidate record;
  v_delivery public.notification_deliveries%ROWTYPE;
  v_notification public.notifications%ROWTYPE;
  v_limit integer := greatest(1, least(coalesce(p_hourly_limit, 20), 100));
  v_batch_limit integer := greatest(1, least(coalesce(p_limit, 25), 100));
  v_claimed integer := 0;
  v_window_count integer;
  v_destination text;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_channel NOT IN ('email','whatsapp_business','telegram') THEN
    RAISE EXCEPTION 'Invalid channel';
  END IF;
  IF NOT public.notification_channel_active(p_channel) THEN
    RETURN;
  END IF;

  UPDATE public.notification_deliveries
  SET status = 'failed', retryable = false, next_attempt_at = NULL,
      lease_until = NULL, error_code = 'provider_unavailable', updated_at = now()
  WHERE channel = p_channel AND status = 'sending' AND lease_until < now()
    AND (p_channel <> 'email' OR updated_at <= now() - interval '24 hours');

  FOR v_candidate IN
    SELECT d.id, d.user_id
    FROM public.notification_deliveries d
    WHERE d.channel = p_channel AND d.attempts < 8
      AND (
        (d.status = 'pending' AND coalesce(d.next_attempt_at, now()) <= now())
        OR (d.status = 'failed' AND d.retryable AND d.next_attempt_at <= now()
            AND d.updated_at > now() - interval '24 hours')
        OR (p_channel = 'email' AND d.status = 'sending' AND d.lease_until < now()
            AND d.updated_at > now() - interval '24 hours')
      )
    ORDER BY d.created_at
    LIMIT least(v_batch_limit * 10, 500)
    FOR UPDATE OF d SKIP LOCKED
  LOOP
    EXIT WHEN v_claimed >= v_batch_limit;
    INSERT INTO public.notification_channel_rate_limits(user_id, channel, window_started_at, sent_count)
    VALUES (v_candidate.user_id, p_channel, now(), 0)
    ON CONFLICT (user_id, channel) DO NOTHING;

    -- This row update is atomic across dispatcher invocations. A user cannot exceed
    -- the configured per-hour send limit through concurrent workers.
    UPDATE public.notification_channel_rate_limits l
    SET window_started_at = CASE WHEN l.window_started_at <= now() - interval '1 hour' THEN now() ELSE l.window_started_at END,
        sent_count = CASE WHEN l.window_started_at <= now() - interval '1 hour' THEN 1 ELSE l.sent_count + 1 END
    WHERE l.user_id = v_candidate.user_id AND l.channel = p_channel
      AND (l.window_started_at <= now() - interval '1 hour' OR l.sent_count < v_limit)
    RETURNING l.sent_count INTO v_window_count;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    UPDATE public.notification_deliveries d
    SET status = 'sending', attempts = d.attempts + 1,
        lease_until = now() + interval '5 minutes', updated_at = now()
    WHERE d.id = v_candidate.id AND d.channel = p_channel
    RETURNING d.* INTO v_delivery;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;
    SELECT n.* INTO v_notification FROM public.notifications n WHERE n.id = v_delivery.notification_id;
    IF NOT FOUND THEN
      CONTINUE;
    END IF;

    IF p_channel = 'email' THEN
      SELECT CASE WHEN u.email_confirmed_at IS NOT NULL THEN u.email ELSE NULL END
      INTO v_destination FROM auth.users u WHERE u.id = v_delivery.user_id;
    ELSE
      SELECT c.destination INTO v_destination
      FROM public.notification_channel_connections c
      WHERE c.user_id = v_delivery.user_id AND c.channel = p_channel AND c.status = 'connected';
    END IF;

    delivery_id := v_delivery.id;
    destination := v_destination;
    category := v_notification.category;
    title := v_notification.title;
    body := v_notification.body;
    secure_path := v_notification.secure_path;
    idempotency_key := v_delivery.id::text;
    attempt_number := v_delivery.attempts;
    v_claimed := v_claimed + 1;
    RETURN NEXT;
  END LOOP;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.notification_claim_deliveries(text, integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notification_claim_deliveries(text, integer, integer) TO service_role;
