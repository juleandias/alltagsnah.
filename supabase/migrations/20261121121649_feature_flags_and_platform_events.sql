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
