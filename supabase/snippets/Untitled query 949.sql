docker exec -i supabase_db_project \
  psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres <<'SQL'

SELECT
    cr.id,
    cr.created_at,
    cr.source,
    cr.confirmation_status,
    cr.matching_status,
    cr.category_id,
    sc.name AS category_name,
    cr.preferred_date,
    cr.booking_id,
    public.care_request_is_complete(cr.id) AS request_complete,
    COUNT(cro.id) AS offer_count,
    COUNT(*) FILTER (WHERE cro.status = 'offered') AS open_offers,
    jsonb_agg(
        jsonb_build_object(
            'organization', o.name,
            'status', cro.status,
            'verified', o.verified_at IS NOT NULL,
            'organization_status', o.status
        )
    ) FILTER (WHERE cro.id IS NOT NULL) AS offers
FROM public.care_requests cr
LEFT JOIN public.service_categories sc
    ON sc.id = cr.category_id
LEFT JOIN public.care_request_offers cro
    ON cro.request_id = cr.id
LEFT JOIN public.organizations o
    ON o.id = cro.organization_id
WHERE cr.created_at >= now() - interval '10 days'
GROUP BY
    cr.id,
    cr.created_at,
    cr.source,
    cr.confirmation_status,
    cr.matching_status,
    cr.category_id,
    sc.name,
    cr.preferred_date,
    cr.booking_id
ORDER BY cr.created_at DESC;

SQL