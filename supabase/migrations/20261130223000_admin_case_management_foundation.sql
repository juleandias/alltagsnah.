BEGIN;

-- =========================================================
-- 1. Interne Admin-Notizen
-- =========================================================

CREATE TABLE public.care_request_admin_notes (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    request_id uuid NOT NULL
        REFERENCES public.care_requests(id) ON DELETE CASCADE,
    note text NOT NULL,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    archived_at timestamptz,
    CONSTRAINT care_request_admin_notes_note_length
        CHECK (char_length(btrim(note)) BETWEEN 1 AND 4000)
);

CREATE INDEX care_request_admin_notes_request_idx
    ON public.care_request_admin_notes(request_id, created_at DESC);

ALTER TABLE public.care_request_admin_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.care_request_admin_notes
    FROM PUBLIC, anon, authenticated;


-- =========================================================
-- 2. Kategorie-Ausnahmen separat und vertraulich speichern
-- =========================================================

CREATE TABLE public.care_request_category_exceptions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id uuid NOT NULL UNIQUE
        REFERENCES public.care_request_offers(id) ON DELETE CASCADE,
    request_id uuid NOT NULL
        REFERENCES public.care_requests(id) ON DELETE CASCADE,
    organization_id uuid NOT NULL
        REFERENCES public.organizations(id) ON DELETE CASCADE,
    reason text NOT NULL,
    created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT care_request_category_exceptions_reason_length
        CHECK (char_length(btrim(reason)) BETWEEN 10 AND 2000)
);

CREATE INDEX care_request_category_exceptions_request_idx
    ON public.care_request_category_exceptions(request_id, created_at DESC);

ALTER TABLE public.care_request_category_exceptions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.care_request_category_exceptions
    FROM PUBLIC, anon, authenticated;


-- =========================================================
-- 3. Gemeinsame Admin-Prüfung
-- =========================================================

CREATE OR REPLACE FUNCTION public.assert_platform_admin_mfa()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
    IF auth.uid() IS NULL
       OR NOT public.mfa_satisfied()
       OR NOT public.is_platform_admin() THEN
        RAISE EXCEPTION 'Not authorized';
    END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.assert_platform_admin_mfa()
    FROM PUBLIC, anon, authenticated;


-- =========================================================
-- 4. Admin-Notiz erstellen
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_add_care_request_note(
    p_request uuid,
    p_note text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_id uuid;
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    IF p_note IS NULL
       OR char_length(btrim(p_note)) NOT BETWEEN 1 AND 4000 THEN
        RAISE EXCEPTION 'Invalid note';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.care_requests WHERE id = p_request
    ) THEN
        RAISE EXCEPTION 'Care request not found';
    END IF;

    INSERT INTO public.care_request_admin_notes (
        request_id, note, created_by, updated_by
    )
    VALUES (
        p_request, btrim(p_note), auth.uid(), auth.uid()
    )
    RETURNING id INTO v_id;

    PERFORM public.log_audit(
        'care_request.admin_note_created',
        'care_request',
        p_request,
        NULL,
        jsonb_build_object(
            'note_id', v_id,
            'new_note', btrim(p_note)
        )
    );

    RETURN v_id;
END;
$function$;


-- =========================================================
-- 5. Admin-Notiz bearbeiten
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_update_care_request_note(
    p_note_id uuid,
    p_note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_note public.care_request_admin_notes%ROWTYPE;
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    IF p_note IS NULL
       OR char_length(btrim(p_note)) NOT BETWEEN 1 AND 4000 THEN
        RAISE EXCEPTION 'Invalid note';
    END IF;

    SELECT * INTO v_note
    FROM public.care_request_admin_notes
    WHERE id = p_note_id
    FOR UPDATE;

    IF NOT FOUND OR v_note.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'Note not found or archived';
    END IF;

    UPDATE public.care_request_admin_notes
    SET note = btrim(p_note),
        updated_by = auth.uid(),
        updated_at = now()
    WHERE id = p_note_id;

    PERFORM public.log_audit(
        'care_request.admin_note_updated',
        'care_request',
        v_note.request_id,
        NULL,
        jsonb_build_object(
            'note_id', p_note_id,
            'old_note', v_note.note,
            'new_note', btrim(p_note)
        )
    );
END;
$function$;


-- =========================================================
-- 6. Admin-Notiz archivieren
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_archive_care_request_note(
    p_note_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
    v_note public.care_request_admin_notes%ROWTYPE;
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    SELECT * INTO v_note
    FROM public.care_request_admin_notes
    WHERE id = p_note_id
    FOR UPDATE;

    IF NOT FOUND OR v_note.archived_at IS NOT NULL THEN
        RAISE EXCEPTION 'Note not found or already archived';
    END IF;

    UPDATE public.care_request_admin_notes
    SET archived_at = now(),
        updated_by = auth.uid(),
        updated_at = now()
    WHERE id = p_note_id;

    PERFORM public.log_audit(
        'care_request.admin_note_archived',
        'care_request',
        v_note.request_id,
        NULL,
        jsonb_build_object(
            'note_id', p_note_id,
            'archived_note', v_note.note
        )
    );
END;
$function$;


-- =========================================================
-- 7. Admin-Notizen lesen
-- =========================================================

CREATE OR REPLACE FUNCTION public.admin_list_care_request_notes(
    p_request uuid
)
RETURNS TABLE (
    id uuid,
    request_id uuid,
    note text,
    created_by uuid,
    updated_by uuid,
    created_at timestamptz,
    updated_at timestamptz,
    archived_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    RETURN QUERY
    SELECT n.id, n.request_id, n.note, n.created_by,
           n.updated_by, n.created_at, n.updated_at, n.archived_at
    FROM public.care_request_admin_notes n
    WHERE n.request_id = p_request
    ORDER BY n.created_at DESC;
END;
$function$;


-- =========================================================
-- 8. Neue sichere manuelle Angebotsfunktion
--    Ersetzt die bisherige Funktion NICHT.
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
    v_category_matches boolean;
BEGIN
    PERFORM public.assert_platform_admin_mfa();

    SELECT * INTO v_request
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
    ) INTO v_category_matches;

    IF NOT v_category_matches AND NOT coalesce(p_category_exception, false) THEN
        RAISE EXCEPTION 'Provider does not offer this category';
    END IF;

    IF v_category_matches AND coalesce(p_category_exception, false) THEN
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
        responded_at = NULL,
        responded_by = NULL,
        note = ''
    WHERE existing_offer.status IN ('declined', 'withdrawn')
    RETURNING id INTO v_offer_id;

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
        CASE WHEN NOT v_category_matches
             THEN 'care_request.admin_category_exception_offer'
             ELSE 'care_request.admin_manual_offer'
        END,
        'care_request',
        p_request,
        p_org,
        jsonb_build_object(
            'offer_id', v_offer_id,
            'category_exception', NOT v_category_matches,
            'exception_reason',
                CASE WHEN NOT v_category_matches
                     THEN btrim(p_exception_reason)
                     ELSE NULL
                END
        )
    );

    RETURN v_offer_id;
END;
$function$;


-- =========================================================
-- 9. Funktionsrechte
-- =========================================================

REVOKE ALL ON FUNCTION public.admin_add_care_request_note(uuid, text)
    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_update_care_request_note(uuid, text)
    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_archive_care_request_note(uuid)
    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_list_care_request_notes(uuid)
    FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.admin_create_care_request_offer(uuid, uuid, boolean, text)
    FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_add_care_request_note(uuid, text)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_update_care_request_note(uuid, text)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_archive_care_request_note(uuid)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_care_request_notes(uuid)
    TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_create_care_request_offer(uuid, uuid, boolean, text)
    TO authenticated;

COMMIT;
