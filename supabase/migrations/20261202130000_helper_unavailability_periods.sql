-- Provider managers can record helper unavailability. Scheduling and
-- reassignment check the same organization-scoped periods under the helper lock.

CREATE TABLE IF NOT EXISTS public.helper_unavailability_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  helper_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at)
);

CREATE INDEX IF NOT EXISTS helper_unavailability_org_range_idx
  ON public.helper_unavailability_periods(organization_id, starts_at, ends_at);
CREATE INDEX IF NOT EXISTS helper_unavailability_helper_range_idx
  ON public.helper_unavailability_periods(helper_id, starts_at, ends_at);

ALTER TABLE public.helper_unavailability_periods ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.helper_unavailability_periods FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.helper_unavailability_periods TO authenticated;
GRANT ALL ON public.helper_unavailability_periods TO service_role;

DROP POLICY IF EXISTS "Provider admins read helper unavailability" ON public.helper_unavailability_periods;
CREATE POLICY "Provider admins read helper unavailability"
  ON public.helper_unavailability_periods FOR SELECT TO authenticated
  USING (public.is_org_admin(organization_id));

CREATE OR REPLACE FUNCTION public.create_helper_unavailability(
  p_organization uuid,
  p_helper uuid,
  p_starts timestamptz,
  p_ends timestamptz
)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_org_admin(p_organization) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  IF p_helper IS NULL OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'Invalid unavailability period';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.organization_members
    WHERE organization_id = p_organization AND user_id = p_helper
  ) THEN
    RAISE EXCEPTION 'Team member not in organization';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(p_helper::text, 0));

  IF EXISTS (
    SELECT 1 FROM public.appointments a
    WHERE a.organization_id = p_organization
      AND a.helper_id = p_helper
      AND a.status IN ('scheduled','assigned')
      AND a.starts_at < p_ends
      AND a.ends_at > p_starts
  ) THEN
    RAISE EXCEPTION 'Helper already has an overlapping appointment' USING ERRCODE = '23P01';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.helper_unavailability_periods u
    WHERE u.organization_id = p_organization
      AND u.helper_id = p_helper
      AND u.starts_at < p_ends
      AND u.ends_at > p_starts
  ) THEN
    RAISE EXCEPTION 'Helper already has an overlapping unavailability period' USING ERRCODE = '23P01';
  END IF;

  INSERT INTO public.helper_unavailability_periods (
    organization_id, helper_id, starts_at, ends_at, created_by
  )
  VALUES (p_organization, p_helper, p_starts, p_ends, auth.uid())
  RETURNING id INTO v_id;

  PERFORM public.log_audit(
    'helper.unavailability_created',
    'helper_unavailability_period',
    v_id,
    p_organization,
    jsonb_build_object('helper_id', p_helper, 'starts_at', p_starts, 'ends_at', p_ends)
  );
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_helper_unavailability(p_period uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_period public.helper_unavailability_periods%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

  SELECT * INTO v_period
  FROM public.helper_unavailability_periods
  WHERE id = p_period
  FOR UPDATE;

  IF v_period.id IS NULL OR NOT public.is_org_admin(v_period.organization_id) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_period.helper_id::text, 0));
  DELETE FROM public.helper_unavailability_periods WHERE id = p_period;
  PERFORM public.log_audit(
    'helper.unavailability_deleted',
    'helper_unavailability_period',
    p_period,
    v_period.organization_id,
    jsonb_build_object('helper_id', v_period.helper_id)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_helper_unavailability(uuid, uuid, timestamptz, timestamptz)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.delete_helper_unavailability(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_helper_unavailability(uuid, uuid, timestamptz, timestamptz)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_helper_unavailability(uuid)
  TO authenticated;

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
    IF EXISTS (
      SELECT 1
      FROM public.helper_unavailability_periods u
      WHERE u.organization_id = v_org
        AND u.helper_id = p_helper
        AND u.starts_at < p_ends
        AND u.ends_at > p_starts
    ) THEN
      RAISE EXCEPTION 'Helper is unavailable during this period' USING ERRCODE = '23P01';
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
    IF EXISTS (
      SELECT 1
      FROM public.helper_unavailability_periods u
      WHERE u.organization_id = v_org
        AND u.helper_id = p_helper
        AND u.starts_at < v_ends
        AND u.ends_at > v_starts
    ) THEN
      RAISE EXCEPTION 'Helper is unavailable during this period' USING ERRCODE = '23P01';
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
