CREATE OR REPLACE FUNCTION public.reschedule_appointment(
  p_appointment uuid,
  p_starts timestamptz,
  p_ends timestamptz
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org uuid;
  v_status text;
  v_booking uuid;
  v_helper uuid;
  v_old_starts timestamptz;
  v_old_ends timestamptz;
BEGIN
  SELECT organization_id, status, booking_id, helper_id, starts_at, ends_at
  INTO v_org, v_status, v_booking, v_helper, v_old_starts, v_old_ends
  FROM public.appointments
  WHERE id = p_appointment
  FOR UPDATE;

  IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.is_org_admin(v_org) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.id = v_booking AND b.organization_id = v_org
  ) THEN
    RAISE EXCEPTION 'Appointment organization mismatch';
  END IF;
  IF v_status NOT IN ('scheduled', 'assigned') THEN
    RAISE EXCEPTION 'Appointment cannot be rescheduled';
  END IF;
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
     OR p_ends - p_starts > interval '12 hours' THEN
    RAISE EXCEPTION 'Invalid appointment time';
  END IF;

  IF v_helper IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_helper::text, 0));

    IF EXISTS (
      SELECT 1
      FROM public.appointments a
      WHERE a.id <> p_appointment
        AND a.helper_id = v_helper
        AND a.status IN ('scheduled', 'assigned')
        AND a.starts_at < p_ends
        AND a.ends_at > p_starts
    ) THEN
      RAISE EXCEPTION 'Helper already has an overlapping appointment' USING ERRCODE = '23P01';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM public.helper_unavailability_periods u
      WHERE u.organization_id = v_org
        AND u.helper_id = v_helper
        AND u.starts_at < p_ends
        AND u.ends_at > p_starts
    ) THEN
      RAISE EXCEPTION 'Helper is unavailable during this period' USING ERRCODE = '23P01';
    END IF;
  END IF;

  UPDATE public.appointments
  SET starts_at = p_starts, ends_at = p_ends
  WHERE id = p_appointment;

  PERFORM public.log_booking_event(
    v_booking,
    'appointment_rescheduled',
    'Verschoben von '
      || to_char(v_old_starts AT TIME ZONE 'Europe/Berlin', 'DD.MM.YYYY HH24:MI')
      || '–'
      || to_char(v_old_ends AT TIME ZONE 'Europe/Berlin', 'HH24:MI')
      || ' Uhr auf '
      || to_char(p_starts AT TIME ZONE 'Europe/Berlin', 'DD.MM.YYYY HH24:MI')
      || '–'
      || to_char(p_ends AT TIME ZONE 'Europe/Berlin', 'HH24:MI')
      || ' Uhr'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reschedule_appointment(uuid, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reschedule_appointment(uuid, timestamptz, timestamptz)
  TO authenticated;
