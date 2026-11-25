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