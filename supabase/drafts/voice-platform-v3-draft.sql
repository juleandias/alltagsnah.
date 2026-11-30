-- ============================================================
-- ALLTAG SNAH: VOICE PLATFORM
-- VERSION 3 - LOKALER ARCHITEKTUR- UND SQL-ENTWURF
-- STATUS: NICHT AUSFÜHREN / KEINE MIGRATION
-- ============================================================
--
-- Diese Datei ist ein Entwurf. Sie wurde nicht auf einer
-- Datenbank ausgeführt und ist nicht produktionsreif.
--
-- ZIELE:
-- - Zentrale Telefon-KI für Senioren, Angehörige, Helfer,
--   Dienstleister und Plattformadministration.
-- - Telefonidentität ist strikt von Supabase auth.uid()
--   und Supabase AAL2/TOTP getrennt.
-- - Telefonnummer allein authentifiziert niemals eine Person.
-- - Gemeinsame Haushaltsnummern sind möglich.
-- - Jede Person kann mehrere Telefonnummern besitzen.
-- - Jede Person hat eigene PIN-Zugangsdaten.
-- - Jeder Anruf erhält eine neue, kurzlebige Sitzung.
-- - Seniorenauswahl gilt nur für den aktuellen Anruf.
-- - Jede Aktion prüft Identität und Berechtigung erneut.
-- - Änderungen benötigen eine ausdrückliche Bestätigung.
-- - Keine parallele Geschäftslogik zu bestehenden Funktionen.
--
-- BESTEHENDE TABELLEN / REGELN:
-- profiles, care_recipients, recipient_access,
-- care_requests, care_request_offers, bookings,
-- appointments, organizations, organization_members,
-- booking_events, platform_events.
--
-- Bestehende Funktionen werden nicht verändert.
-- Insbesondere werden auth.uid()-basierte Funktionen nicht
-- ungeprüft aus einer Telefon-Sitzung heraus aufgerufen.
--
-- ============================================================
-- 1. VOICE_IDENTITIES
-- ============================================================

CREATE TABLE public.voice_identities (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    profile_id uuid UNIQUE
        REFERENCES public.profiles(id) ON DELETE CASCADE,

    recipient_id uuid UNIQUE
        REFERENCES public.care_recipients(id) ON DELETE CASCADE,

    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_identity_exactly_one_subject
        CHECK (
            (profile_id IS NOT NULL AND recipient_id IS NULL)
            OR
            (profile_id IS NULL AND recipient_id IS NOT NULL)
        )
);

COMMENT ON TABLE public.voice_identities IS
'Telefonidentität einer Person: entweder App-Profil oder Senior ohne App-Konto.';

-- WICHTIG:
-- Bei care_recipients.self_user_id darf keine zweite
-- recipient_id-Identität für dieselbe Person entstehen.
-- Diese Zuordnung muss bei Registrierung serverseitig geprüft werden.


-- ============================================================
-- 2. VOICE_PHONE_NUMBERS
-- ============================================================

CREATE TABLE public.voice_phone_numbers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    phone_e164 text NOT NULL UNIQUE,

    -- Bestätigt nur Zugriff auf die Telefonnummer/Leitung.
    -- Keine automatische Identitätsbestätigung.
    verified_at timestamptz,

    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_phone_e164_format
        CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

COMMENT ON TABLE public.voice_phone_numbers IS
'Telefonnummern im E.164-Format. Nummernbesitz ist keine Personenidentität.';

-- Eine Nummer kann mehreren Personen zugeordnet sein.
-- Bei gemeinsam genutzten Festnetznummern authentifiziert
-- erst die persönliche PIN die jeweilige Person.


-- ============================================================
-- 3. VOICE_IDENTITY_PHONES
-- ============================================================

CREATE TABLE public.voice_identity_phones (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    phone_number_id uuid NOT NULL
        REFERENCES public.voice_phone_numbers(id) ON DELETE RESTRICT,

    is_primary boolean NOT NULL DEFAULT false,
    is_active boolean NOT NULL DEFAULT true,

    linked_at timestamptz NOT NULL DEFAULT now(),
    deactivated_at timestamptz,

    CONSTRAINT voice_identity_phone_deactivation_check
        CHECK (
            (is_active AND deactivated_at IS NULL)
            OR
            (NOT is_active AND deactivated_at IS NOT NULL)
        ),

    -- Wird für den zusammengesetzten Fremdschlüssel der Sitzung benötigt.
    CONSTRAINT voice_identity_phone_identity_unique
        UNIQUE (id, identity_id)
);

CREATE UNIQUE INDEX voice_identity_phone_active_unique
    ON public.voice_identity_phones(identity_id, phone_number_id)
    WHERE is_active = true;

CREATE UNIQUE INDEX voice_identity_one_primary_phone_idx
    ON public.voice_identity_phones(identity_id)
    WHERE is_primary = true AND is_active = true;

CREATE INDEX voice_identity_phones_phone_idx
    ON public.voice_identity_phones(phone_number_id)
    WHERE is_active = true;

COMMENT ON TABLE public.voice_identity_phones IS
'Historisierte Zuordnung von Personen zu Telefonnummern; gemeinsame Nummern sind erlaubt.';


-- ============================================================
-- 4. VOICE_PIN_CREDENTIALS
-- ============================================================

CREATE TABLE public.voice_pin_credentials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL UNIQUE
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    -- Argon2id-PHC-Hash; niemals Klartext oder einfacher SHA-Hash.
    pin_hash text NOT NULL,

    pepper_key_version text NOT NULL,

    failed_attempts integer NOT NULL DEFAULT 0,
    locked_until timestamptz,
    last_success_at timestamptz,

    changed_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_pin_failed_attempts_check
        CHECK (failed_attempts >= 0)
);

COMMENT ON TABLE public.voice_pin_credentials IS
'PIN-Zugangsdaten. Hashing, Pepper und Prüfung ausschließlich serverseitig.';

-- Sicherheitsvorgaben:
-- - Argon2id mit geeigneten Parametern.
-- - Pepper ausschließlich im Secret Manager / Serverumgebung.
-- - PIN niemals loggen oder an ein Sprachmodell übergeben.
-- - Rate-Limiting pro Identität, Nummer und Anruf.
-- - Sperrzeiten und Missbrauchserkennung.
-- - PIN-Recovery ausschließlich über abgesicherten OTP-Prozess.
-- - Deno-Runtime-Unterstützung für Argon2id vor Implementierung prüfen.


-- ============================================================
-- 5. VOICE_OTP_CHALLENGES
-- ============================================================

CREATE TABLE public.voice_otp_challenges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    phone_number_id uuid NOT NULL
        REFERENCES public.voice_phone_numbers(id) ON DELETE CASCADE,

    -- Bei erstmaliger Nummernverifikation darf die Identität
    -- noch unbekannt sein. PIN-Recovery benötigt eine Identität.
    identity_id uuid
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    purpose text NOT NULL,

    -- HMAC-SHA256 über Challenge-ID, Nummer, Zweck und OTP.
    -- Kein einfacher Hash eines sechsstelligen Codes.
    code_mac text NOT NULL,
    mac_key_version text NOT NULL,

    expires_at timestamptz NOT NULL,
    failed_attempts integer NOT NULL DEFAULT 0,
    consumed_at timestamptz,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_otp_purpose_check
        CHECK (purpose IN ('phone_verification', 'pin_recovery')),

    CONSTRAINT voice_otp_identity_purpose_check
        CHECK (purpose <> 'pin_recovery' OR identity_id IS NOT NULL),

    CONSTRAINT voice_otp_failed_attempts_check
        CHECK (failed_attempts BETWEEN 0 AND 5),

    CONSTRAINT voice_otp_expiry_check
        CHECK (expires_at > created_at)
);

CREATE INDEX voice_otp_phone_created_idx
    ON public.voice_otp_challenges(phone_number_id, created_at DESC);

CREATE INDEX voice_otp_identity_created_idx
    ON public.voice_otp_challenges(identity_id, created_at DESC)
    WHERE identity_id IS NOT NULL;

COMMENT ON TABLE public.voice_otp_challenges IS
'Kurzlebige Einmalcodes für Nummernverifikation und PIN-Wiederherstellung.';

-- Ablauf:
-- 1. Telefonnummer erfassen und OTP-Challenge erzeugen.
-- 2. OTP über SMS oder automatisierten Sprachanruf versenden.
-- 3. Code serverseitig mit HMAC prüfen.
-- 4. Challenge atomar verbrauchen.
-- 5. Erst danach Identitätszuordnung freigeben.
-- 6. PIN-Recovery nur für bereits zugeordnete Identitäten.
-- 7. OTP niemals protokollieren oder an das Sprachmodell geben.


-- ============================================================
-- 6. VOICE_SESSIONS
-- ============================================================

CREATE TABLE public.voice_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    identity_phone_id uuid NOT NULL,

    telephony_provider text NOT NULL,
    provider_call_id text NOT NULL,

    -- Nur Hash eines kryptografisch zufälligen Sitzungstokens.
    session_token_hash text NOT NULL UNIQUE,

    -- Auswahl gilt ausschließlich für diesen Anruf.
    selected_recipient_id uuid
        REFERENCES public.care_recipients(id) ON DELETE SET NULL,

    selected_at timestamptz,

    expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    call_ended_at timestamptz,

    last_activity_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_session_call_unique
        UNIQUE (telephony_provider, provider_call_id),

    CONSTRAINT voice_session_provider_check
        CHECK (length(trim(telephony_provider)) > 0),

    CONSTRAINT voice_session_call_id_check
        CHECK (length(trim(provider_call_id)) > 0),

    CONSTRAINT voice_session_selection_check
        CHECK (
            (selected_recipient_id IS NULL AND selected_at IS NULL)
            OR
            (selected_recipient_id IS NOT NULL AND selected_at IS NOT NULL)
        ),

    CONSTRAINT voice_session_expiry_check
        CHECK (expires_at > created_at),

    -- Verhindert, dass eine Sitzung eine fremde Telefonnummernzuordnung nutzt.
    CONSTRAINT voice_session_identity_phone_fk
        FOREIGN KEY (identity_phone_id, identity_id)
        REFERENCES public.voice_identity_phones(id, identity_id)
        ON DELETE RESTRICT
);

CREATE INDEX voice_sessions_identity_idx
    ON public.voice_sessions(identity_id, expires_at);

CREATE INDEX voice_sessions_active_idx
    ON public.voice_sessions(expires_at)
    WHERE revoked_at IS NULL AND call_ended_at IS NULL;

COMMENT ON TABLE public.voice_sessions IS
'Eine kurzlebige Sitzung pro Telefonanruf. Keine Wiederverwendung über Anrufe hinweg.';

-- Bei jeder Sitzung serverseitig prüfen:
-- - Identität aktiv.
-- - Telefonnummer aktiv und verifiziert.
-- - Identität-Telefon-Zuordnung aktiv.
-- - Identität stimmt mit der Zuordnung überein.
-- - Provider-Webhook-Signatur gültig.
-- - Provider-Anruf-ID noch nicht verwendet.
-- - Sitzung nicht abgelaufen oder widerrufen.
-- - Bei Gesprächsende Auswahl löschen und Sitzung widerrufen.
-- - Keine Supabase-JWT- oder AAL2-Authentifizierung erzeugen.


-- ============================================================
-- 7. VOICE_PENDING_ACTIONS
-- ============================================================

CREATE TABLE public.voice_pending_actions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    session_id uuid NOT NULL
        REFERENCES public.voice_sessions(id) ON DELETE CASCADE,

    identity_id uuid NOT NULL
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    recipient_id uuid
        REFERENCES public.care_recipients(id) ON DELETE SET NULL,

    action_type text NOT NULL,

    target_type text NOT NULL,
    target_id uuid,

    -- Nur strukturierte, für die Ausführung notwendige Daten.
    -- Keine vollständigen Gesprächstranskripte oder Zugangsdaten.
    action_payload jsonb NOT NULL DEFAULT '{}'::jsonb,

    -- Hash eines zufälligen Bestätigungstokens, falls verwendet.
    confirmation_token_hash text,

    idempotency_key text NOT NULL UNIQUE,

    status text NOT NULL DEFAULT 'pending',

    expires_at timestamptz NOT NULL,
    confirmed_at timestamptz,
    executed_at timestamptz,
    cancelled_at timestamptz,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_pending_action_type_check
        CHECK (action_type IN (
            'create_request',
            'cancel_request',
            'cancel_appointment',
            'cancel_booking',
            'reschedule_appointment',
            'respond_to_offer',
            'respond_to_booking'
        )),

    CONSTRAINT voice_pending_target_type_check
        CHECK (target_type IN (
            'care_request',
            'booking',
            'appointment',
            'care_request_offer'
        )),

    CONSTRAINT voice_pending_status_check
        CHECK (status IN (
            'pending',
            'confirmed',
            'executed',
            'cancelled',
            'expired',
            'failed'
        )),

    CONSTRAINT voice_pending_expiry_check
        CHECK (expires_at > created_at)
);

CREATE INDEX voice_pending_session_idx
    ON public.voice_pending_actions(session_id, created_at DESC);

CREATE INDEX voice_pending_target_idx
    ON public.voice_pending_actions(target_type, target_id);

COMMENT ON TABLE public.voice_pending_actions IS
'Kurzlebige, bestätigungspflichtige Voice-Aktionen mit Idempotenzschutz.';

-- VERBINDLICHER BESTÄTIGUNGSABLAUF:
-- 1. Zielobjekt und Berechtigung ermitteln.
-- 2. Konkrete geplante Änderung zusammenfassen.
-- 3. Bei Terminabsage ausdrücklich fragen:
--    nur diesen Termin oder gesamte Buchung einschließlich
--    aller zugehörigen aktiven Termine?
-- 4. Auswirkungen der Auswahl vorlesen.
-- 5. Ausdrückliche Bestätigung abwarten.
-- 6. Sitzung, Zielobjekt, Status und Berechtigung erneut prüfen.
-- 7. Aktion atomar ausführen.
-- 8. Idempotency-Key gegen doppelte Ausführung prüfen.
-- 9. Ergebnis protokollieren.
--
-- Ein KI-generiertes "Ja" ohne eindeutigen Gesprächskontext
-- darf nicht als Bestätigung einer anderen Aktion gelten.


-- ============================================================
-- 8. VOICE_AUDIT_EVENTS
-- ============================================================

CREATE TABLE public.voice_audit_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    -- Bewusst keine Foreign Keys:
    -- Audit-Historie soll bei Löschung eines Kontos oder Objekts
    -- nicht durch FK-Kaskaden verändert werden.
    identity_id uuid,
    session_id uuid,
    recipient_id uuid,
    care_request_id uuid,
    booking_id uuid,
    appointment_id uuid,
    organization_id uuid,

    action text NOT NULL,
    outcome text NOT NULL,

    -- Nur minimierte, nicht geheime Metadaten.
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,

    occurred_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_audit_action_check
        CHECK (length(trim(action)) > 0),

    CONSTRAINT voice_audit_outcome_check
        CHECK (outcome IN (
            'success',
            'denied',
            'failure',
            'blocked'
        ))
);

CREATE INDEX voice_audit_identity_time_idx
    ON public.voice_audit_events(identity_id, occurred_at DESC);

CREATE INDEX voice_audit_session_time_idx
    ON public.voice_audit_events(session_id, occurred_at DESC);

CREATE INDEX voice_audit_request_idx
    ON public.voice_audit_events(care_request_id)
    WHERE care_request_id IS NOT NULL;

CREATE INDEX voice_audit_booking_idx
    ON public.voice_audit_events(booking_id)
    WHERE booking_id IS NOT NULL;

COMMENT ON TABLE public.voice_audit_events IS
'Telefon-Audit. Keine erfundene auth.uid()-Identität und keine Zugangsdaten.';

-- Audit-Inhalte dürfen keine PINs, OTPs, Token, vollständigen
-- Gesprächstranskripte oder unnötigen Gesundheitsinformationen enthalten.
-- Aufbewahrungs- und Löschkonzept muss vor Produktivbetrieb festgelegt werden.


-- ============================================================
-- 9. AUDIT-SCHUTZ
-- ============================================================

CREATE OR REPLACE FUNCTION public.voice_prevent_audit_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
    RAISE EXCEPTION 'Voice audit events are immutable';
END;
$function$;

CREATE TRIGGER voice_audit_no_update
    BEFORE UPDATE OR DELETE ON public.voice_audit_events
    FOR EACH ROW
    EXECUTE FUNCTION public.voice_prevent_audit_mutation();

-- TRUNCATE wird ebenfalls blockiert.
CREATE TRIGGER voice_audit_no_truncate
    BEFORE TRUNCATE ON public.voice_audit_events
    FOR EACH STATEMENT
    EXECUTE FUNCTION public.voice_prevent_audit_mutation();

-- Auch die Triggerfunktion erhält keine direkten Ausführungsrechte
-- für anon, authenticated oder service_role. Sie wird durch den Trigger ausgeführt.


-- ============================================================
-- 10. ROW LEVEL SECURITY UND DIREKTRECHTE
-- ============================================================

ALTER TABLE public.voice_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_phone_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_identity_phones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_pin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_pending_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_audit_events ENABLE ROW LEVEL SECURITY;

-- Kein direkter Tabellenzugriff für App-Clients.
REVOKE ALL ON TABLE
    public.voice_identities,
    public.voice_phone_numbers,
    public.voice_identity_phones,
    public.voice_pin_credentials,
    public.voice_otp_challenges,
    public.voice_sessions,
    public.voice_pending_actions,
    public.voice_audit_events
FROM PUBLIC, anon, authenticated;

-- Auch service_role erhält hier bewusst keine pauschalen
-- Tabellenrechte. Spätere SECURITY DEFINER-RPCs sollen als
-- eng begrenzte Schnittstelle dienen.
REVOKE ALL ON TABLE
    public.voice_identities,
    public.voice_phone_numbers,
    public.voice_identity_phones,
    public.voice_pin_credentials,
    public.voice_otp_challenges,
    public.voice_sessions,
    public.voice_pending_actions,
    public.voice_audit_events
FROM service_role;

REVOKE ALL ON FUNCTION public.voice_prevent_audit_mutation()
FROM PUBLIC, anon, authenticated, service_role;

-- HINWEIS:
-- Die späteren RPC-Funktionen müssen:
-- - SECURITY DEFINER mit festem search_path verwenden.
-- - ausschließlich notwendige Parameter akzeptieren.
-- - Sitzungstoken serverseitig prüfen.
-- - Berechtigungen bei jeder Aktion erneut prüfen.
-- - nur EXECUTE für die erforderliche Backend-Rolle erhalten.
-- - niemals beliebige Tabellenoperationen entgegennehmen.
--
-- WICHTIG: Neue Funktionen erhalten laut den geprüften Default Privileges
-- standardmäßig EXECUTE für anon, authenticated und service_role.
-- Deshalb unmittelbar nach jeder Funktionsdefinition:
-- REVOKE ALL ON FUNCTION public.<funktionsname>(<argumenttypen>)
-- FROM PUBLIC, anon, authenticated, service_role;
-- Erst danach gezielt EXECUTE an die tatsächlich benötigte Backend-Rolle
-- vergeben. Diese Rechteprüfung gehört in jede spätere RPC-Migration.
--
-- Vor Übernahme müssen vorhandene Default Privileges,
-- Tabellen-Owner und Rollenmitgliedschaften geprüft werden.
-- REVOKE ersetzt keine Sicherheitsprüfung im Backend.


-- ============================================================
-- 11. VERBINDLICHE ROLLEN- UND BERECHTIGUNGSREGELN
-- ============================================================

-- SENIOREN:
-- - Eigene Anliegen und eigene Termine.
-- - Keine fremden Senioren oder Angehörigenkonten.
--
-- ANGEHÖRIGE:
-- - Nur Senioren mit gültigem recipient_access.
-- - Für Änderungen permission = 'manage' erforderlich.
-- - Bei mehreren berechtigten Senioren bei JEDEM Anruf fragen.
-- - Nie automatisch den zuletzt verwendeten Senior auswählen.
-- - Ausgewählten Senior bei jeder Aktion erneut autorisieren.
--
-- HELFER:
-- - Eigene zugewiesene Termine und Einsätze.
-- - Eigene zugewiesene Termine absagen.
-- - Eigene zugewiesene Termine verschieben.
-- - Keine Termine anderer Helfer bearbeiten.
-- - Keine Buchungen oder Vermittlungsangebote der Organisation
--   allein aufgrund der Helferrolle verwalten.
--
-- DIENSTLEISTER:
-- - Nur Daten der eigenen Organisation.
-- - Bestehende Organisationsrollen sind aktuell owner/staff.
-- - is_org_admin() behandelt owner und staff derzeit gleich.
-- - Diese Gleichbehandlung darf nicht stillschweigend erweitert werden.
-- - Plattformadministrationsfunktionen bleiben Plattformadministratoren
--   vorbehalten.
--
-- PLATTFORMADMINISTRATION:
-- - Eigene, explizite Plattformberechtigung.
-- - Nicht aus einer normalen Anbieter- oder Helferrolle ableiten.


-- ============================================================
-- 12. GEPLANTE VOICE-AKTIONEN
-- ============================================================

-- IDENTITÄT / SITZUNG:
-- voice_start_call
-- voice_verify_phone_otp
-- voice_authenticate_pin
-- voice_recover_pin
-- voice_end_call
-- voice_select_recipient
--
-- ANFRAGEN:
-- voice_get_requests
-- voice_create_request
-- voice_cancel_request
-- voice_get_matching_status
--
-- BUCHUNGEN:
-- voice_get_bookings
-- voice_cancel_booking
--
-- TERMINE:
-- voice_get_appointments
-- voice_cancel_appointment
-- voice_reschedule_appointment
--
-- VERMITTLUNG / DIENSTLEISTER:
-- voice_get_offers
-- voice_get_offer_status
-- voice_respond_to_offer
--
-- HELFER:
-- voice_get_my_assignments
-- voice_cancel_own_appointment
-- voice_reschedule_own_appointment
--
-- Diese Namen sind Schnittstellenvorschläge, keine bereits
-- implementierten oder freigegebenen Datenbankfunktionen.


-- ============================================================
-- 13. GESCHÄFTSREGELN FÜR STORNIERUNG UND VERSCHIEBUNG
-- ============================================================

-- TERMINABSAGE:
-- - KI muss unterscheiden zwischen Einzeltermin und Buchung.
-- - Immer ausdrücklich nachfragen, welche Variante gewünscht ist.
-- - Einzeltermin: nur diesen Termin stornieren.
-- - Gesamtbuchung: Buchung und zugehörige aktive Termine stornieren.
-- - Abgeschlossene oder bereits stornierte Termine nicht erneut ändern.
-- - Vor Ausführung konkrete Auswirkungen vorlesen und bestätigen lassen.
--
-- BUCHUNGSABSAGE:
-- - Angehörige/Senioren: manage-Berechtigung prüfen.
-- - Dienstleister: Organisationsberechtigung prüfen.
-- - Helfer: keine Buchungsabsage allein aufgrund der Helferrolle.
--
-- TERMINVERSCHIEBUNG:
-- - Berechtigung für genau diesen Termin prüfen.
-- - Zielzeit, Dauer und Zeitzone eindeutig bestimmen.
-- - Verfügbarkeit und Konflikte prüfen.
-- - Zugewiesenen Helfer und Organisationszugehörigkeit prüfen.
-- - Alte und neue Zeit vorlesen und bestätigen lassen.
-- - Änderung atomar speichern und auditieren.
-- - Keine Terminverschiebung durch blindes UPDATE aus dem KI-Agenten.
--
-- WICHTIG:
-- Die bestehende Datenbank hat derzeit keine geprüfte
-- reschedule_appointment()-Funktion. Diese muss separat entworfen
-- und mit den bestehenden Geschäftsregeln abgestimmt werden.


-- ============================================================
-- 14. REQUEST-ERSTELLUNG UND VERMITTLUNG
-- ============================================================

-- - source = 'voice' verwenden.
-- - Idempotenz pro Provider-Anruf und Operation.
-- - Bestehende care_request_is_complete()-Prüfung erhalten.
-- - Bestehende Matching-Guards erhalten.
-- - Keine direkte Änderung von matching_status durch das Sprachmodell.
-- - Keine automatische Angebotsannahme ohne ausdrückliche Berechtigung.
-- - Keine Wiederverwendung auth.uid()-abhängiger Funktionen,
--   ohne eine dafür vorgesehene und geprüfte Voice-Schnittstelle.
-- - Plattformadministrationsfunktionen nicht für normale
--   Dienstleister oder Helfer freigeben.


-- ============================================================
-- 15. EDGE FUNCTION / TELEFONIE - NOCH NICHT IMPLEMENTIERT
-- ============================================================

-- Geplante separate Edge Function, z. B. voice-gateway:
--
-- - verify_jwt = false nur mit zwingender Provider-Signaturprüfung.
-- - Webhook-Signatur und Zeitfenster prüfen.
-- - Replay-Schutz und Provider-Event-Idempotenz.
-- - Keine ungeschützten Endpunkte für PIN- oder OTP-Prüfung.
-- - Service-Role-Key ausschließlich serverseitig.
-- - Service Role nicht an Sprachmodell oder Client geben.
-- - Nur eng begrenzte RPC-Funktionen aufrufen.
-- - Eingaben validieren und Ausgaben minimieren.
-- - PIN und OTP aus Prompts, Logs und Transkripten fernhalten.
-- - Keine ungeprüften SQL- oder RPC-Namen aus KI-Ausgaben zulassen.
--
-- Telefonieanbieter ist noch nicht entschieden.


-- ============================================================
-- 16. TESTS VOR EINER ECHTEN MIGRATION
-- ============================================================

-- Identität:
-- - Telefonnummer allein reicht nicht.
-- - Gemeinsame Telefonnummer mit zwei PIN-Identitäten.
-- - Mehrere Nummern für dieselbe Person.
-- - Deaktivierte Nummer und deaktivierte Zuordnung.
-- - Senior mit self_user_id ohne doppelte Identität.
--
-- Sitzungen:
-- - Neue Sitzung pro Anruf.
-- - Abgelaufene / widerrufene Sitzung.
-- - Doppelte Provider-Anruf-ID.
-- - Replay eines Webhooks.
-- - Seniorenauswahl wird nie in nächsten Anruf übernommen.
--
-- Angehörige:
-- - Ein Senior mit manage-Recht.
-- - Mehrere Senioren mit manage-Recht.
-- - Nur view-Recht darf keine Änderung ausführen.
-- - Berechtigung wird während eines Anrufs entzogen.
--
-- Helfer:
-- - Eigener zugewiesener Termin.
-- - Termin eines anderen Helfers.
-- - Nicht mehr zugewiesener Termin.
-- - Abgeschlossener oder stornierter Termin.
-- - Verschiebung mit Zeitkonflikt.
--
-- Dienstleister:
-- - owner/staff innerhalb eigener Organisation.
-- - Mitglied einer anderen Organisation.
-- - Helfer darf keine Organisationsadministration ausführen.
-- - Keine Annahme fremder Angebote.
--
-- Aktionen:
-- - Einzelterminabsage.
-- - Gesamtbuchungsabsage.
-- - Fehlende Bestätigung.
-- - Doppelte Bestätigung / Wiederholung.
-- - Parallel ausgeführte Aktionen.
-- - Abgelaufene Bestätigungsaktion.
--
-- Audit:
-- - Erfolg, Ablehnung, Fehler und Sperre.
-- - Keine PINs, OTPs oder Tokens in Metadaten.
-- - UPDATE und DELETE auf Audit-Einträge blockiert.
--
-- Datenschutz:
-- - Aufbewahrungs- und Löschfristen.
-- - Datenschutzrechtliche Prüfung der Telefonaufzeichnung.
-- - Informations- und Einwilligungsprozess.
-- - Datenminimierung bei Transkripten und KI-Anbietern.


-- ============================================================
-- ENDE VERSION 3
-- LOKALER ENTWURF - NICHT AUSFÜHREN
-- ============================================================
