-- Show every care request that has an AI analysis,
-- regardless of source, confirmation status or matching status.

DROP FUNCTION IF EXISTS public.admin_list_ai_care_requests();

CREATE FUNCTION public.admin_list_ai_care_requests()
RETURNS TABLE (
    id uuid,
    created_at timestamptz,
    source text,
    postal_code text,
    city text,
    preferred_date date,
    summary text,
    suggested_category text,
    confidence numeric,
    confirmation_status text,
    matching_status text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    RETURN QUERY
    SELECT
        r.id,
        r.created_at,
        r.source,
        r.postal_code,
        r.city,
        r.preferred_date,
        COALESCE(r.ai_extraction ->> 'summary', ''),
        COALESCE(r.ai_extraction ->> 'suggested_category', ''),
        CASE
            WHEN COALESCE(r.ai_extraction ->> 'confidence', '')
                ~ '^[0-9]+([.][0-9]+)?$'
            THEN (r.ai_extraction ->> 'confidence')::numeric
            ELSE NULL
        END,
        r.confirmation_status,
        r.matching_status
    FROM public.care_requests r
    WHERE r.ai_extraction IS NOT NULL
    ORDER BY r.created_at DESC
    LIMIT 200;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    TO authenticated, service_role;


-- Allow admins to inspect AI-analyzed requests from every source.
-- Completion and approval eligibility checks remain unchanged.

CREATE OR REPLACE FUNCTION public.admin_get_ai_care_request(p_request uuid)
RETURNS TABLE (
    id uuid,
    description text,
    requirements text[],
    ai_extraction jsonb,
    confirmation_status text,
    matching_status text,
    source text,
    recipient_id uuid,
    requester_relationship text,
    requester_name text,
    requester_phone text,
    recipient_name text,
    birth_year integer,
    street text,
    recipient_postal_code text,
    recipient_city text,
    recipient_phone text,
    care_level text,
    recipient_notes text,
    preferred_date date,
    time_from time,
    time_to time,
    duration_minutes integer,
    frequency text,
    category_id uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO public
AS $function$
BEGIN
    IF NOT public.is_platform_admin() THEN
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
        r.source,
        r.recipient_id,
        r.requester_relationship,
        r.requester_name,
        r.requester_phone,
        cr.full_name,
        cr.birth_year,
        cr.street,
        cr.postal_code,
        cr.city,
        cr.phone,
        cr.care_level,
        cr.notes,
        r.preferred_date,
        r.time_from,
        r.time_to,
        r.duration_minutes,
        r.frequency,
        r.category_id
    FROM public.care_requests r
    LEFT JOIN public.care_recipients cr ON cr.id = r.recipient_id
    WHERE r.id = p_request
      AND r.ai_extraction IS NOT NULL;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    TO authenticated, service_role;
