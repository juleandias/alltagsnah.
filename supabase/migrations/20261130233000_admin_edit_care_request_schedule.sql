BEGIN;

CREATE OR REPLACE FUNCTION public.admin_update_care_request_schedule(
    p_request uuid,
    p_preferred_date date,
    p_time_from time,
    p_time_to time,
    p_duration_minutes integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_request public.care_requests%ROWTYPE;
    v_withdrawn_offer_ids uuid[] := ARRAY[]::uuid[];
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    SELECT *
    INTO v_request
    FROM public.care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Care request not found';
    END IF;

    IF v_request.confirmation_status <> 'confirmed'
       OR v_request.matching_status NOT IN ('unmatched', 'offered', 'no_match')
       OR v_request.booking_id IS NOT NULL THEN
        RAISE EXCEPTION 'Care request cannot be edited in its current state';
    END IF;

    IF p_preferred_date IS NULL
       OR p_preferred_date < CURRENT_DATE
       OR p_preferred_date > CURRENT_DATE + 365 THEN
        RAISE EXCEPTION 'Preferred date must be between today and 365 days ahead';
    END IF;

    IF p_time_from IS NULL
       OR p_time_to IS NULL
       OR p_time_to <= p_time_from THEN
        RAISE EXCEPTION 'Invalid time range';
    END IF;

    IF p_duration_minutes IS NULL
       OR p_duration_minutes NOT BETWEEN 30 AND 600 THEN
        RAISE EXCEPTION 'Duration must be between 30 and 600 minutes';
    END IF;

    IF v_request.preferred_date IS NOT DISTINCT FROM p_preferred_date
       AND v_request.time_from IS NOT DISTINCT FROM p_time_from
       AND v_request.time_to IS NOT DISTINCT FROM p_time_to
       AND v_request.duration_minutes IS NOT DISTINCT FROM p_duration_minutes THEN
        RAISE EXCEPTION 'No schedule changes supplied';
    END IF;

    WITH withdrawn AS (
        UPDATE public.care_request_offers
        SET status = 'withdrawn',
            responded_at = now(),
            responded_by = auth.uid()
        WHERE request_id = p_request
          AND status = 'offered'
        RETURNING id
    )
    SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
    INTO v_withdrawn_offer_ids
    FROM withdrawn;

    UPDATE public.care_requests
    SET preferred_date = p_preferred_date,
        time_from = p_time_from,
        time_to = p_time_to,
        duration_minutes = p_duration_minutes,
        matching_status = CASE
            WHEN matching_status = 'offered' THEN 'no_match'
            ELSE matching_status
        END
    WHERE id = p_request;

    IF NOT public.care_request_is_complete(p_request) THEN
        RAISE EXCEPTION 'Care request remains incomplete after schedule update';
    END IF;

    PERFORM public.log_audit(
        'care_request.admin_schedule_changed',
        'care_request',
        p_request,
        NULL,
        jsonb_build_object(
            'old_schedule', jsonb_build_object(
                'preferred_date', v_request.preferred_date,
                'time_from', v_request.time_from,
                'time_to', v_request.time_to,
                'duration_minutes', v_request.duration_minutes
            ),
            'new_schedule', jsonb_build_object(
                'preferred_date', p_preferred_date,
                'time_from', p_time_from,
                'time_to', p_time_to,
                'duration_minutes', p_duration_minutes
            ),
            'withdrawn_offer_ids', to_jsonb(v_withdrawn_offer_ids)
        )
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_care_request_schedule(
    uuid, date, time, time, integer
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_update_care_request_schedule(
    uuid, date, time, time, integer
) TO authenticated;

COMMENT ON FUNCTION public.admin_update_care_request_schedule(
    uuid, date, time, time, integer
) IS
'Platform-admin MFA protected schedule edit. Audits old/new values and withdraws all open offers atomically.';

COMMIT;
