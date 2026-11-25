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
