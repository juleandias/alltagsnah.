CREATE OR REPLACE FUNCTION public.integration_claim_events(p_limit integer)
RETURNS TABLE (
    id uuid,
    type text,
    version smallint,
    occurred_at timestamptz,
    entity_type text,
    entity_id uuid,
    organization_id uuid,
    data jsonb,
    attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    WITH picked AS (
        SELECT e.id
        FROM public.platform_events e
        JOIN public.care_requests r ON r.id = e.entity_id
        WHERE e.event_type = 'request.created'
          AND r.ai_extraction IS NULL
          AND e.attempts < 10
          AND (e.locked_until IS NULL OR e.locked_until < now())
        ORDER BY e.occurred_at
        LIMIT least(greatest(coalesce(p_limit, 50), 1), 200)
        FOR UPDATE OF e SKIP LOCKED
    )
    UPDATE public.platform_events e
    SET
        attempts = e.attempts + 1,
        locked_until = now() + interval '5 minutes'
    FROM picked
    WHERE e.id = picked.id
    RETURNING
        e.id,
        e.event_type,
        e.version,
        e.occurred_at,
        e.entity_type,
        e.entity_id,
        e.organization_id,
        e.data,
        e.attempts;
END;
$$;


CREATE OR REPLACE FUNCTION public.integration_claim_event_by_id(p_event_id uuid)
RETURNS TABLE (
    id uuid,
    type text,
    version smallint,
    occurred_at timestamptz,
    entity_type text,
    entity_id uuid,
    organization_id uuid,
    data jsonb,
    attempt integer
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN QUERY
    UPDATE public.platform_events e
    SET
        attempts = e.attempts + 1,
        locked_until = now() + interval '5 minutes'
    FROM public.care_requests r
    WHERE e.id = p_event_id
      AND r.id = e.entity_id
      AND e.event_type = 'request.created'
      AND r.ai_extraction IS NULL
      AND e.attempts < 10
      AND (e.locked_until IS NULL OR e.locked_until < now())
    RETURNING
        e.id,
        e.event_type,
        e.version,
        e.occurred_at,
        e.entity_type,
        e.entity_id,
        e.organization_id,
        e.data,
        e.attempts;
END;
$$;


CREATE OR REPLACE FUNCTION public.integration_ack_events(
    p_ids uuid[],
    p_ok boolean,
    p_error text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v integer;
    v_missing uuid[];
BEGIN
    IF p_ok THEN
        SELECT array_agg(e.id)
        INTO v_missing
        FROM public.platform_events e
        LEFT JOIN public.care_requests r ON r.id = e.entity_id
        WHERE e.id = ANY(coalesce(p_ids, '{}'::uuid[]))
          AND e.event_type = 'request.created'
          AND (r.id IS NULL OR r.ai_extraction IS NULL);

        IF coalesce(array_length(v_missing, 1), 0) > 0 THEN
            RAISE EXCEPTION
                'AI_ANALYSIS_NOT_SAVED: request.created event cannot be acknowledged successfully'
                USING ERRCODE = 'P0001',
                      DETAIL = array_to_string(v_missing, ',');
        END IF;
    END IF;

    UPDATE public.platform_events e
    SET
        delivery_status = CASE WHEN p_ok THEN 'delivered' ELSE 'failed' END,
        delivered_at = CASE WHEN p_ok THEN now() ELSE e.delivered_at END,
        last_error = CASE WHEN p_ok THEN NULL ELSE left(coalesce(p_error, ''), 500) END,
        locked_until = NULL
    WHERE e.id = ANY(coalesce(p_ids, '{}'::uuid[]))
      AND (
          e.delivery_status <> 'delivered'
          OR (p_ok AND e.event_type = 'request.created')
      );

    GET DIAGNOSTICS v = ROW_COUNT;
    RETURN v;
END;
$$;
