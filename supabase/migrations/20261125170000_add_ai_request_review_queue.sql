-- Dedicated queue for pending AI-analyzed API/Voice requests.
-- Existing admin request listing and matching functions remain unchanged.

CREATE OR REPLACE FUNCTION public.admin_list_ai_care_requests()
RETURNS TABLE (
    id uuid,
    created_at timestamptz,
    source text,
    postal_code text,
    city text,
    preferred_date date,
    summary text,
    suggested_category text,
    confidence numeric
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
        END
    FROM public.care_requests r
    WHERE r.source IN ('api', 'voice')
      AND r.confirmation_status = 'pending'
      AND r.matching_status = 'unmatched'
      AND r.ai_extraction IS NOT NULL
    ORDER BY r.created_at DESC
    LIMIT 200;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_list_ai_care_requests()
    TO authenticated, service_role;
