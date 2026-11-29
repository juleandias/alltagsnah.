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
        JOIN public.care_requests r
            ON r.id = e.entity_id
        WHERE e.event_type = 'request.created'
          AND r.ai_extraction IS NULL
          AND e.delivery_status <> 'delivered'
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
