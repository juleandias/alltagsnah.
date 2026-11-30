BEGIN;

-- =========================================================
-- 1. Angebotsversion ergänzen
-- =========================================================

ALTER TABLE public.care_request_offers
    ADD COLUMN IF NOT EXISTS offer_version integer NOT NULL DEFAULT 1;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'care_request_offers_offer_version_check'
          AND conrelid = 'public.care_request_offers'::regclass
    ) THEN
        ALTER TABLE public.care_request_offers
            ADD CONSTRAINT care_request_offers_offer_version_check
            CHECK (offer_version >= 1);
    END IF;
END;
$$;


-- =========================================================
-- 2. Admin-Angebot: Version bei Reaktivierung erhöhen
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_create_care_request_offer(
    p_request uuid,
    p_org uuid,
    p_category_exception boolean DEFAULT false,
    p_exception_reason text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_request public.care_requests%ROWTYPE;
    v_offer_id uuid;
    v_offer_version integer;
    v_category_matches boolean;
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    SELECT *
    INTO v_request
    FROM public.care_requests
    WHERE id = p_request
    FOR UPDATE;

    IF NOT FOUND
       OR v_request.confirmation_status <> 'confirmed'
       OR v_request.matching_status NOT IN ('unmatched', 'offered', 'no_match')
       OR v_request.booking_id IS NOT NULL THEN
        RAISE EXCEPTION 'Invalid care request state';
    END IF;

    IF NOT public.care_request_is_complete(p_request) THEN
        RAISE EXCEPTION 'Care request incomplete';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.organizations o
        WHERE o.id = p_org
          AND o.status = 'active'
          AND o.verified_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Provider is not active and verified';
    END IF;

    SELECT EXISTS (
        SELECT 1
        FROM public.provider_services ps
        WHERE ps.organization_id = p_org
          AND ps.category_id = v_request.category_id
          AND ps.active = true
    )
    INTO v_category_matches;

    IF NOT v_category_matches
       AND NOT coalesce(p_category_exception, false) THEN
        RAISE EXCEPTION 'Provider does not offer this category';
    END IF;

    IF v_category_matches
       AND coalesce(p_category_exception, false) THEN
        RAISE EXCEPTION 'Category exception is not necessary';
    END IF;

    IF NOT v_category_matches AND (
        p_exception_reason IS NULL
        OR char_length(btrim(p_exception_reason)) NOT BETWEEN 10 AND 2000
    ) THEN
        RAISE EXCEPTION 'A reason of 10 to 2000 characters is required';
    END IF;

    INSERT INTO public.care_request_offers AS existing_offer (
        request_id,
        organization_id,
        status,
        note
    )
    VALUES (
        p_request,
        p_org,
        'offered',
        ''
    )
    ON CONFLICT (request_id, organization_id)
    DO UPDATE SET
        status = 'offered',
        offer_version = existing_offer.offer_version + 1,
        responded_at = NULL,
        responded_by = NULL,
        note = ''
    WHERE existing_offer.status IN ('declined', 'withdrawn')
    RETURNING id, offer_version
    INTO v_offer_id, v_offer_version;

    IF v_offer_id IS NULL THEN
        RAISE EXCEPTION 'An offer for this provider already exists';
    END IF;

    IF NOT v_category_matches THEN
        INSERT INTO public.care_request_category_exceptions (
            offer_id,
            request_id,
            organization_id,
            reason,
            created_by
        )
        VALUES (
            v_offer_id,
            p_request,
            p_org,
            btrim(p_exception_reason),
            auth.uid()
        )
        ON CONFLICT (offer_id)
        DO UPDATE SET
            request_id = EXCLUDED.request_id,
            organization_id = EXCLUDED.organization_id,
            reason = EXCLUDED.reason,
            created_by = EXCLUDED.created_by,
            created_at = now();
    ELSE
        DELETE FROM public.care_request_category_exceptions
        WHERE offer_id = v_offer_id;
    END IF;

    UPDATE public.care_requests
    SET matching_status = 'offered'
    WHERE id = p_request;

    PERFORM public.log_audit(
        CASE
            WHEN NOT v_category_matches
                THEN 'care_request.admin_category_exception_offer'
            ELSE 'care_request.admin_manual_offer'
        END,
        'care_request',
        p_request,
        p_org,
        jsonb_build_object(
            'offer_id', v_offer_id,
            'offer_version', v_offer_version,
            'category_exception', NOT v_category_matches,
            'exception_reason',
                CASE
                    WHEN NOT v_category_matches
                        THEN btrim(p_exception_reason)
                    ELSE NULL
                END
        )
    );

    RETURN v_offer_id;
END;
$function$;


-- =========================================================
-- 3. Annahme/Ablehnung nur mit aktueller Angebotsversion
-- =========================================================

CREATE OR REPLACE FUNCTION public.respond_to_care_request_offer(
    p_offer uuid,
    p_accept boolean,
    p_note text,
    p_expected_version integer
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_request uuid;
    o public.care_request_offers%ROWTYPE;
    r public.care_requests%ROWTYPE;
    v_booking uuid;
    v_note text := left(coalesce(p_note, ''), 1000);
BEGIN
    IF p_expected_version IS NULL OR p_expected_version < 1 THEN
        RAISE EXCEPTION 'Invalid offer version';
    END IF;

    SELECT request_id
    INTO v_request
    FROM public.care_request_offers
    WHERE id = p_offer;

    IF v_request IS NULL THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    SELECT *
    INTO r
    FROM public.care_requests
    WHERE id = v_request
    FOR UPDATE;

    PERFORM 1
    FROM public.care_request_offers
    WHERE request_id = v_request
    ORDER BY id
    FOR UPDATE;

    SELECT *
    INTO o
    FROM public.care_request_offers
    WHERE id = p_offer;

    IF o.id IS NULL OR NOT public.is_org_admin(o.organization_id) THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;

    IF o.offer_version <> p_expected_version THEN
        RAISE EXCEPTION 'Offer version is stale';
    END IF;

    IF o.status <> 'offered' THEN
        RAISE EXCEPTION 'No longer available';
    END IF;

    IF NOT p_accept THEN
        UPDATE public.care_request_offers
        SET status = 'declined',
            note = v_note,
            responded_at = now(),
            responded_by = auth.uid()
        WHERE id = o.id;

        IF r.matching_status = 'offered'
           AND NOT EXISTS (
               SELECT 1
               FROM public.care_request_offers
               WHERE request_id = r.id
                 AND status = 'offered'
           ) THEN
            UPDATE public.care_requests
            SET matching_status = 'no_match'
            WHERE id = r.id;
        END IF;

        PERFORM public.log_audit(
            'care_request.offer_declined',
            'care_request',
            r.id,
            o.organization_id,
            jsonb_build_object('offer_version', o.offer_version)
        );

        RETURN NULL;
    END IF;

    IF r.matching_status <> 'offered'
       OR r.booking_id IS NOT NULL
       OR r.confirmation_status <> 'confirmed' THEN
        RAISE EXCEPTION 'No longer available';
    END IF;

    IF NOT public.care_request_is_complete(r.id) THEN
        RAISE EXCEPTION 'Request incomplete';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.organizations
        WHERE id = o.organization_id
          AND status = 'active'
          AND verified_at IS NOT NULL
    ) THEN
        RAISE EXCEPTION 'Organization not verified';
    END IF;

    INSERT INTO public.bookings (
        recipient_id,
        organization_id,
        category_id,
        requested_by,
        frequency,
        preferred_date,
        time_from,
        time_to,
        duration_minutes,
        notes,
        status,
        provider_note
    )
    VALUES (
        r.recipient_id,
        o.organization_id,
        r.category_id,
        r.created_by,
        r.frequency,
        r.preferred_date,
        r.time_from,
        r.time_to,
        r.duration_minutes,
        r.description,
        'confirmed',
        v_note
    )
    RETURNING id INTO v_booking;

    PERFORM public.log_booking_event(v_booking, 'confirmed', v_note);

    UPDATE public.care_requests
    SET matching_status = 'accepted',
        organization_id = o.organization_id,
        booking_id = v_booking
    WHERE id = r.id;

    UPDATE public.care_request_offers
    SET status = 'accepted',
        note = v_note,
        responded_at = now(),
        responded_by = auth.uid()
    WHERE id = o.id;

    UPDATE public.care_request_offers
    SET status = 'withdrawn',
        responded_at = now(),
        responded_by = auth.uid()
    WHERE request_id = r.id
      AND id <> o.id
      AND status = 'offered';

    PERFORM public.log_audit(
        'care_request.accepted',
        'care_request',
        r.id,
        o.organization_id,
        jsonb_build_object(
            'booking_id', v_booking,
            'offer_version', o.offer_version
        )
    );

    RETURN v_booking;
END;
$function$;


-- =========================================================
-- 4. Alte ungeschützte Funktionssignatur entfernen
-- =========================================================

DROP FUNCTION public.respond_to_care_request_offer(
    uuid, boolean, text
);

REVOKE ALL ON FUNCTION public.respond_to_care_request_offer(
    uuid, boolean, text, integer
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.respond_to_care_request_offer(
    uuid, boolean, text, integer
) TO authenticated;

COMMENT ON FUNCTION public.respond_to_care_request_offer(
    uuid, boolean, text, integer
) IS
'Provider response requires the current offer_version; stale browser views cannot accept or decline a reissued offer.';

NOTIFY pgrst, 'reload schema';

COMMIT;
