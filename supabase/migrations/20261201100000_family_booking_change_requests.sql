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
