-- Admin review and approval for AI-analyzed API/Voice care requests.
-- Existing request and matching functions remain unchanged.

CREATE OR REPLACE FUNCTION public.admin_get_ai_care_request(
    p_request uuid
)
RETURNS TABLE (
    id uuid,
    description text,
    requirements text[],
    ai_extraction jsonb,
    confirmation_status text,
    matching_status text,
    source text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        r.description,
        r.requirements,
        r.ai_extraction,
        r.confirmation_status,
        r.matching_status,
        r.source
    FROM care_requests r
    WHERE r.id = p_request
      AND r.source IN ('api', 'voice');
END;
$function$;


CREATE OR REPLACE FUNCTION public.admin_approve_ai_care_request(
    p_request uuid,
    p_category uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
    r care_requests%ROWTYPE;
    v_count integer;
BEGIN
    IF NOT is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF p_category IS NULL THEN
        RAISE EXCEPTION 'A service category is required';
    END IF;

    SELECT *
    INTO r
    FROM care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF r.id IS NULL THEN
        RAISE EXCEPTION 'Request not found';
    END IF;

    IF r.source NOT IN ('api', 'voice') THEN
        RAISE EXCEPTION 'Only API and Voice requests can be approved here';
    END IF;

    IF r.confirmation_status <> 'pending'
       OR r.matching_status <> 'unmatched'
       OR r.ai_extraction IS NULL THEN
        RAISE EXCEPTION 'Request is not eligible for AI approval';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM service_categories
        WHERE id = p_category
    ) THEN
        RAISE EXCEPTION 'Invalid service category';
    END IF;

    UPDATE care_requests
    SET
        category_id = p_category,
        confirmation_status = 'confirmed',
        confirmed_by = auth.uid(),
        confirmed_at = now()
    WHERE id = p_request;

    v_count := public.match_care_request(p_request);

    PERFORM log_audit(
        'care_request.ai_approved',
        'care_request',
        r.id,
        NULL,
        jsonb_build_object(
            'category_id', p_category,
            'source', r.source,
            'offers_created', v_count
        )
    );

    RETURN v_count;
END;
$function$;


REVOKE EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    TO authenticated, service_role;


REVOKE EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    TO authenticated, service_role;
