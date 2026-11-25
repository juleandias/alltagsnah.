-- Complete AI-generated API/Voice requests before admin approval and matching.
-- Existing matching, provider offers and invitation functions remain unchanged.

ALTER TABLE public.care_requests
    ADD COLUMN IF NOT EXISTS requester_relationship text NOT NULL DEFAULT 'self'
        CHECK (requester_relationship IN ('self', 'someone_else')),
    ADD COLUMN IF NOT EXISTS requester_name text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS requester_phone text NOT NULL DEFAULT '';

-- Atomically create/update the recipient and save the completed request.
CREATE OR REPLACE FUNCTION public.admin_complete_ai_care_request(
    p_request uuid,
    p_relationship text,
    p_requester_name text,
    p_requester_phone text,
    p_recipient_name text,
    p_birth_year integer,
    p_street text,
    p_postal_code text,
    p_city text,
    p_recipient_phone text,
    p_care_level text,
    p_recipient_notes text,
    p_description text,
    p_preferred_date date,
    p_time_from time,
    p_time_to time,
    p_duration integer,
    p_frequency text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO public
AS $function$
DECLARE
    r public.care_requests%ROWTYPE;
    v_recipient uuid;
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    SELECT *
    INTO r
    FROM public.care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF r.id IS NULL
       OR r.source NOT IN ('api', 'voice')
       OR r.confirmation_status <> 'pending'
       OR r.matching_status <> 'unmatched'
       OR r.ai_extraction IS NULL THEN
        RAISE EXCEPTION 'Request is not available for completion';
    END IF;

    IF p_relationship IS NULL
       OR p_relationship NOT IN ('self', 'someone_else') THEN
        RAISE EXCEPTION 'Invalid requester relationship';
    END IF;

    IF nullif(trim(coalesce(p_requester_name, '')), '') IS NULL
       OR nullif(trim(coalesce(p_requester_phone, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Requester name and phone are required';
    END IF;

    IF nullif(trim(coalesce(p_recipient_name, '')), '') IS NULL
       OR nullif(trim(coalesce(p_street, '')), '') IS NULL
       OR nullif(trim(coalesce(p_postal_code, '')), '') IS NULL
       OR nullif(trim(coalesce(p_city, '')), '') IS NULL
       OR nullif(trim(coalesce(p_recipient_phone, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Recipient name, address and phone are required';
    END IF;

    IF p_birth_year IS NOT NULL AND p_birth_year NOT BETWEEN 1900 AND 2030 THEN
        RAISE EXCEPTION 'Invalid birth year';
    END IF;

    IF coalesce(p_care_level, 'none') NOT IN ('none', '1', '2', '3', '4', '5') THEN
        RAISE EXCEPTION 'Invalid care level';
    END IF;

    IF nullif(trim(coalesce(p_description, '')), '') IS NULL
       OR length(p_description) > 2000 THEN
        RAISE EXCEPTION 'A valid request description is required';
    END IF;

    IF p_preferred_date IS NULL
       OR p_preferred_date < current_date
       OR p_preferred_date > current_date + 365 THEN
        RAISE EXCEPTION 'Invalid preferred date';
    END IF;

    IF p_time_from IS NULL OR p_time_to IS NULL OR p_time_to <= p_time_from THEN
        RAISE EXCEPTION 'Invalid time range';
    END IF;

    IF p_duration IS NULL OR p_duration NOT BETWEEN 30 AND 600 THEN
        RAISE EXCEPTION 'Invalid duration';
    END IF;

    IF coalesce(p_frequency, 'once') NOT IN ('once', 'weekly', 'biweekly', 'monthly') THEN
        RAISE EXCEPTION 'Invalid frequency';
    END IF;

    IF r.recipient_id IS NULL THEN
        INSERT INTO public.care_recipients (
            full_name,
            birth_year,
            street,
            postal_code,
            city,
            phone,
            care_level,
            notes,
            created_by,
            self_user_id
        )
        VALUES (
            trim(p_recipient_name),
            p_birth_year,
            trim(p_street),
            trim(p_postal_code),
            trim(p_city),
            trim(p_recipient_phone),
            coalesce(p_care_level, 'none'),
            coalesce(p_recipient_notes, ''),
            NULL,
            NULL
        )
        RETURNING id INTO v_recipient;
    ELSE
        v_recipient := r.recipient_id;

        IF NOT EXISTS (
            SELECT 1
            FROM public.care_recipients
            WHERE id = v_recipient
              AND created_by IS NULL
              AND self_user_id IS NULL
        ) THEN
            RAISE EXCEPTION 'Linked recipient profile is protected';
        END IF;

        UPDATE public.care_recipients
        SET
            full_name = trim(p_recipient_name),
            birth_year = p_birth_year,
            street = trim(p_street),
            postal_code = trim(p_postal_code),
            city = trim(p_city),
            phone = trim(p_recipient_phone),
            care_level = coalesce(p_care_level, 'none'),
            notes = coalesce(p_recipient_notes, '')
        WHERE id = v_recipient;
    END IF;

    UPDATE public.care_requests
    SET
        recipient_id = v_recipient,
        requester_relationship = p_relationship,
        requester_name = trim(p_requester_name),
        requester_phone = trim(p_requester_phone),
        description = trim(p_description),
        postal_code = trim(p_postal_code),
        city = trim(p_city),
        preferred_date = p_preferred_date,
        time_from = p_time_from,
        time_to = p_time_to,
        duration_minutes = p_duration,
        frequency = coalesce(p_frequency, 'once')
    WHERE id = p_request;

    PERFORM public.log_audit(
        'care_request.ai_completed',
        'care_request',
        p_request,
        NULL,
        jsonb_build_object(
            'recipient_id', v_recipient,
            'source', r.source
        )
    );

    RETURN v_recipient;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_complete_ai_care_request(
    uuid, text, text, text, text, integer, text, text, text, text,
    text, text, text, date, time, time, integer, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_complete_ai_care_request(
    uuid, text, text, text, text, integer, text, text, text, text,
    text, text, text, date, time, time, integer, text
) TO authenticated, service_role;


-- Replace the detail RPC with an expanded result for the admin completion form.
DROP FUNCTION IF EXISTS public.admin_get_ai_care_request(uuid);

CREATE FUNCTION public.admin_get_ai_care_request(p_request uuid)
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
      AND r.source IN ('api', 'voice');
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_get_ai_care_request(uuid)
    TO authenticated, service_role;


-- Approval is only possible after all recipient, contact and schedule data exist.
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
    r public.care_requests%ROWTYPE;
    v_offers integer;
BEGIN
    IF NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF p_category IS NULL
       OR NOT EXISTS (
           SELECT 1
           FROM public.service_categories
           WHERE id = p_category
       ) THEN
        RAISE EXCEPTION 'Invalid category';
    END IF;

    SELECT *
    INTO r
    FROM public.care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF r.id IS NULL
       OR r.source NOT IN ('api', 'voice')
       OR r.confirmation_status <> 'pending'
       OR r.matching_status <> 'unmatched'
       OR r.ai_extraction IS NULL THEN
        RAISE EXCEPTION 'Request is not available for approval';
    END IF;

    IF r.recipient_id IS NULL
       OR nullif(trim(coalesce(r.requester_name, '')), '') IS NULL
       OR nullif(trim(coalesce(r.requester_phone, '')), '') IS NULL
       OR r.requester_relationship NOT IN ('self', 'someone_else')
       OR r.preferred_date IS NULL
       OR r.time_from IS NULL
       OR r.time_to IS NULL
       OR r.duration_minutes IS NULL
       OR r.frequency NOT IN ('once', 'weekly', 'biweekly', 'monthly')
       OR nullif(trim(coalesce(r.description, '')), '') IS NULL
       OR nullif(trim(coalesce(r.postal_code, '')), '') IS NULL
       OR nullif(trim(coalesce(r.city, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Request incomplete';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.care_recipients cr
        WHERE cr.id = r.recipient_id
          AND nullif(trim(coalesce(cr.full_name, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.street, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.postal_code, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.city, '')), '') IS NOT NULL
          AND nullif(trim(coalesce(cr.phone, '')), '') IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Recipient details incomplete';
    END IF;

    IF r.preferred_date < current_date
       OR r.time_to <= r.time_from
       OR r.duration_minutes NOT BETWEEN 30 AND 600 THEN
        RAISE EXCEPTION 'Invalid schedule';
    END IF;

    UPDATE public.care_requests
    SET
        category_id = p_category,
        confirmation_status = 'confirmed',
        confirmed_by = auth.uid(),
        confirmed_at = now()
    WHERE id = p_request;

    v_offers := public.match_care_request(p_request);

    PERFORM public.log_audit(
        'care_request.ai_approved',
        'care_request',
        p_request,
        NULL,
        jsonb_build_object(
            'category_id', p_category,
            'source', r.source,
            'offers_created', v_offers
        )
    );

    RETURN v_offers;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_approve_ai_care_request(uuid, uuid)
    TO authenticated, service_role;
