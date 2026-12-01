/*
  Prevent a provider from scheduling one team member into overlapping work.
  All authenticated appointment writes go through these SECURITY DEFINER
  functions, so a transaction-scoped advisory lock serializes the overlap
  check by helper across organizations as well as within one organization.
*/

CREATE OR REPLACE FUNCTION public.schedule_appointment(
  p_booking uuid,
  p_starts timestamptz,
  p_ends timestamptz,
  p_helper uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_status text;
  v_id uuid;
BEGIN
  SELECT organization_id, status
  INTO v_org, v_status
  FROM public.bookings
  WHERE id = p_booking
  FOR UPDATE;

  IF v_org IS NULL OR NOT public.is_org_admin(v_org) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF v_status <> 'confirmed' THEN RAISE EXCEPTION 'Booking not confirmed'; END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts OR p_ends - p_starts > interval '12 hours' THEN
    RAISE EXCEPTION 'Invalid time';
  END IF;

  IF p_helper IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.organization_members
      WHERE organization_id = v_org AND user_id = p_helper
    ) THEN
      RAISE EXCEPTION 'Helper not in organization';
    END IF;

    PERFORM pg_advisory_xact_lock(hashtextextended(p_helper::text, 0));
    IF EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.helper_id = p_helper
        AND a.status IN ('scheduled', 'assigned')
        AND a.starts_at < p_ends
        AND a.ends_at > p_starts
    ) THEN
      RAISE EXCEPTION 'Helper already has an overlapping appointment' USING ERRCODE = '23P01';
    END IF;
  END IF;

  INSERT INTO public.appointments (booking_id, organization_id, helper_id, starts_at, ends_at, status)
  VALUES (
    p_booking,
    v_org,
    p_helper,
    p_starts,
    p_ends,
    CASE WHEN p_helper IS NULL THEN 'scheduled' ELSE 'assigned' END
  )
  RETURNING id INTO v_id;

  PERFORM public.log_booking_event(
    p_booking,
    'appointment_scheduled',
    to_char(p_starts AT TIME ZONE 'Europe/Berlin', 'DD.MM.YYYY HH24:MI')
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_helper(p_appointment uuid, p_helper uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_status text;
  v_booking uuid;
  v_current_helper uuid;
  v_starts timestamptz;
  v_ends timestamptz;
BEGIN
  SELECT organization_id, status, booking_id, helper_id, starts_at, ends_at
  INTO v_org, v_status, v_booking, v_current_helper, v_starts, v_ends
  FROM public.appointments
  WHERE id = p_appointment
  FOR UPDATE;

  IF v_org IS NULL OR NOT public.is_org_admin(v_org) THEN RAISE EXCEPTION 'Not authorized'; END IF;
  IF v_status NOT IN ('scheduled', 'assigned') THEN RAISE EXCEPTION 'Invalid transition'; END IF;
  IF p_helper IS NULL OR NOT EXISTS (
    SELECT 1
    FROM public.organization_members
    WHERE organization_id = v_org AND user_id = p_helper
  ) THEN
    RAISE EXCEPTION 'Helper not in organization';
  END IF;

  IF v_current_helper IS DISTINCT FROM p_helper THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(p_helper::text, 0));
    IF EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id <> p_appointment
        AND a.helper_id = p_helper
        AND a.status IN ('scheduled', 'assigned')
        AND a.starts_at < v_ends
        AND a.ends_at > v_starts
    ) THEN
      RAISE EXCEPTION 'Helper already has an overlapping appointment' USING ERRCODE = '23P01';
    END IF;
  END IF;

  UPDATE public.appointments
  SET helper_id = p_helper, status = 'assigned'
  WHERE id = p_appointment;
  PERFORM public.log_booking_event(v_booking, 'helper_assigned', '');
END;
$$;

REVOKE EXECUTE ON FUNCTION public.schedule_appointment(uuid, timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schedule_appointment(uuid, timestamptz, timestamptz, uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.assign_helper(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.assign_helper(uuid, uuid) TO authenticated;
