BEGIN;

CREATE OR REPLACE FUNCTION public.admin_list_manual_offer_providers(
    p_request uuid
)
RETURNS TABLE (
    organization_id uuid,
    organization_name text,
    city text,
    postal_code text,
    service_area text,
    active_categories text[],
    active_service_count bigint,
    matches_category boolean,
    price_per_hour numeric,
    existing_offer_id uuid,
    existing_offer_status text,
    can_offer boolean
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_category_id uuid;
    v_booking_id uuid;
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    SELECT cr.category_id, cr.booking_id
    INTO v_category_id, v_booking_id
    FROM public.care_requests cr
    WHERE cr.id = p_request;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Care request not found';
    END IF;

    IF v_category_id IS NULL THEN
        RAISE EXCEPTION 'Care request has no category';
    END IF;

    RETURN QUERY
    SELECT
        o.id,
        o.name,
        o.city,
        o.postal_code,
        o.service_area,
        COALESCE(s.active_categories, ARRAY[]::text[]),
        s.active_service_count,
        s.matches_category,
        s.price_per_hour,
        cro.id,
        cro.status,
        (
            v_booking_id IS NULL
            AND (
                cro.id IS NULL
                OR cro.status IN ('declined', 'withdrawn')
            )
        )
    FROM public.organizations o

    CROSS JOIN LATERAL (
        SELECT
            COALESCE(
                array_agg(DISTINCT sc.name ORDER BY sc.name),
                ARRAY[]::text[]
            ) AS active_categories,
            count(ps.id)::bigint AS active_service_count,
            COALESCE(
                bool_or(ps.category_id = v_category_id),
                false
            ) AS matches_category,
            min(ps.price_per_hour)
                FILTER (WHERE ps.category_id = v_category_id)
                AS price_per_hour
        FROM public.provider_services ps
        LEFT JOIN public.service_categories sc
          ON sc.id = ps.category_id
        WHERE ps.organization_id = o.id
          AND ps.active = true
    ) s

    LEFT JOIN public.care_request_offers cro
      ON cro.request_id = p_request
     AND cro.organization_id = o.id

    WHERE o.status = 'active'
      AND o.verified_at IS NOT NULL

    ORDER BY
        s.matches_category DESC,
        o.name ASC;
END;
$function$;

COMMENT ON FUNCTION public.admin_list_manual_offer_providers(uuid)
IS 'Lists active, verified providers for platform-admin manual care-request assignment. Includes category matches, active service counts and existing offer status. Prevents new offers when a booking already exists. Requires platform-admin MFA.';

REVOKE ALL ON FUNCTION public.admin_list_manual_offer_providers(uuid)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.admin_list_manual_offer_providers(uuid)
TO authenticated;

COMMIT;
