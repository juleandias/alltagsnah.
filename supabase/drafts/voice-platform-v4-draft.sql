-- ============================================================
-- ALLTAG SNAH: VOICE PLATFORM
-- VERSION 4 - LOKALER ARCHITEKTUR- UND SQL-ENTWURF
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


-- ============================================================
-- 17. VERSION 4 - ZUSAETZLICHE SICHERHEITSHÄRTUNG
-- ============================================================
--
-- Dieser Abschnitt dokumentiert verbindliche Korrekturen.
-- Die Punkte müssen vor einer produktiven Migration umgesetzt
-- und durch Datenbanktests nachgewiesen werden.
--
-- WICHTIG:
-- V4 ist weiterhin ein lokaler Entwurf.
-- Keine Migration ausführen, keine Tabellen verändern.
-- Bestehende Geschäftslogik und RLS nicht umgehen.


-- ------------------------------------------------------------
-- 17.1 IDENTITÄTEN UND SENIOREN MIT APP-KONTO
-- ------------------------------------------------------------
--
-- Ein Senior mit care_recipients.self_user_id darf keine
-- separate recipient-basierte Voice-Identität erhalten.
-- Seine Voice-Identität muss seiner Profil-/Benutzeridentität
-- zugeordnet werden.
--
-- Die bisherige CHECK-Regel "genau ein Subjekt" reicht nicht,
-- weil sie keine Werte aus care_recipients prüfen kann.
--
-- Vor Umsetzung:
-- - Transaktionale Prüfung bei Anlage und Änderung.
-- - Schutz auch bei nachträglicher Änderung von self_user_id.
-- - Eindeutigkeit unter parallelen Schreibzugriffen.
-- - Keine zweite Identität bei erneutem Verifikationsversuch.
--
-- Die Prüfung muss serverseitig erfolgen. Ein reiner Check im
-- Sprachmodell oder in der Edge Function genügt nicht.


-- ------------------------------------------------------------
-- 17.2 PIN-PRÜFUNG UND SPERRLOGIK
-- ------------------------------------------------------------
--
-- PIN-Verifikation muss vollständig serverseitig erfolgen.
--
-- Verbindliche Anforderungen:
-- - Argon2id oder nachweislich geeigneter Passwort-Hash.
-- - Pepper ausschließlich serverseitig, versioniert.
-- - Keine PIN im Klartext in DB, Logs, Prompts oder Transkripten.
-- - Fehlversuche atomar zählen.
-- - Sperrentscheidung atomar treffen.
-- - Parallele Versuche dürfen Limits nicht umgehen.
-- - Erfolgreiche Prüfung setzt Fehlversuche kontrolliert zurück.
-- - PIN-Recovery widerruft oder invalidiert alte PIN-Sitzungen.
-- - Rate Limits zusätzlich pro Telefonnummer, Identität,
--   Sitzung und IP-/Provider-Kontext.
--
-- Keine PIN-Prüfung durch direkte Tabellenabfrage aus n8n
-- oder durch das Sprachmodell.


-- ------------------------------------------------------------
-- 17.3 OTP-CHALLENGES
-- ------------------------------------------------------------
--
-- OTP-Codes sind Einmalnachweise und müssen atomar verbraucht
-- werden.
--
-- Verbindliche Anforderungen:
-- - Begrenzte Gültigkeitsdauer.
-- - Maximal fünf Fehlversuche je Challenge.
-- - Begrenzung neu erstellter Challenges pro Nummer und Zweck.
-- - Keine unbegrenzte Anzahl aktiver Challenges.
-- - OTP-Verbrauch mit UPDATE ... WHERE consumed_at IS NULL
--   und Prüfung der betroffenen Zeilenanzahl.
-- - Gleichzeitige Verifikation darf nur einmal erfolgreich sein.
-- - Abgelaufene, verbrauchte und gesperrte Challenges ablehnen.
-- - Recovery-Challenge an Identität und Telefonnummer binden.
-- - Verifikations-Challenge darf keine Identität allein aus
--   einer unbestätigten Telefonnummer ableiten.
--
-- Ein partieller Unique-Index kann aktive Challenges begrenzen,
-- muss aber zusammen mit einer atomaren Erstellungsfunktion und
-- einem Bereinigungs-/Ablaufkonzept entworfen werden.


-- ------------------------------------------------------------
-- 17.4 VOICE-SESSIONS UND EMPFÄNGERAUSWAHL
-- ------------------------------------------------------------
--
-- Eine Session ist nur gültig, wenn:
-- - Identität aktiv und authentifiziert ist.
-- - Telefonnummer und Zuordnung weiterhin aktiv sind.
-- - Telefonnummer verifiziert ist.
-- - Session nicht abgelaufen, widerrufen oder beendet ist.
-- - Provider-Webhook authentisch und gegen Replay geschützt ist.
--
-- selected_recipient_id ist keine Berechtigung.
-- Jede RPC-Funktion muss den ausgewählten Senior erneut prüfen.
--
-- Bei Angehörigen:
-- - Bei jedem neuen Anruf erneut nach dem Senior fragen,
--   wenn mehrere Senioren berechtigt sind.
-- - Keine Übernahme der Auswahl aus einem früheren Anruf.
-- - permission = 'manage' für Änderungen verlangen.
-- - Entzogene Berechtigungen sofort berücksichtigen.
--
-- Die Gültigkeit einer Session darf nicht allein durch einen
-- vorhandenen Fremdschlüssel angenommen werden.


-- ------------------------------------------------------------
-- 17.5 PENDING ACTIONS UND BESTÄTIGUNG
-- ------------------------------------------------------------
--
-- Aktionen müssen fest an folgende Werte gebunden sein:
-- - identity_id
-- - session_id
-- - recipient_id, falls relevant
-- - action_type
-- - target_type und target_id
-- - unveränderlicher Payload-Fingerprint
-- - Ablaufzeit und Bestätigungsstatus
--
-- Erforderliche Prüfungen:
-- - Session.identity_id muss Action.identity_id entsprechen.
-- - Empfänger muss zur aktuellen Session-Auswahl passen.
-- - Zielobjekt muss zum Action-Typ passen.
-- - Berechtigung und Zielstatus werden bei Ausführung erneut
--   geprüft, nicht nur bei Erstellung der Aktion.
-- - Ausführung nur nach gültiger, einmaliger Bestätigung.
-- - Bestätigung muss an Aktion, Sitzung und Payload gebunden sein.
-- - Abgelaufene oder bereits ausgeführte Aktionen ablehnen.
-- - Ausführung und Statuswechsel in einer Transaktion sperren.
-- - Parallele Bestätigungen dürfen nicht doppelt ausführen.
--
-- Die Datenbank muss verhindern, dass eine Aktion direkt von
-- pending auf executed gesetzt wird.
-- Statuswechsel ausschließlich über eng begrenzte RPC-Funktionen.


-- ------------------------------------------------------------
-- 17.6 IDEMPOTENZ
-- ------------------------------------------------------------
--
-- Ein global eindeutiger, vom Aufrufer frei gewählter Schlüssel
-- ist nicht ausreichend.
--
-- Der Server erzeugt bzw. validiert Idempotenzschlüssel aus
-- vertrauenswürdigen Kontextwerten, z. B.:
-- - Provider
-- - Provider-Anruf-ID
-- - Operation
-- - stabiler Aktionsbezeichner
--
-- Gleicher Schlüssel mit gleichem Payload:
-- - bereits gespeichertes Ergebnis zurückgeben.
--
-- Gleicher Schlüssel mit abweichendem Payload:
-- - Konflikt ablehnen und auditieren.
--
-- Schlüssel und Ergebnis müssen atomar mit der Geschäftsaktion
-- gespeichert werden.
-- Kein doppeltes Erstellen, Absagen oder Verschieben.


-- ------------------------------------------------------------
-- 17.7 TERMIN- UND BUCHUNGSAKTIONEN
-- ------------------------------------------------------------
--
-- Einzeltermin und Gesamtbuchung bleiben strikt getrennt.
--
-- Vor jeder Absage:
-- - KI fragt ausdrücklich nach Einzeltermin oder Gesamtbuchung.
-- - Auswirkungen werden konkret vorgelesen.
-- - Explizite Bestätigung wird eingeholt.
-- - Berechtigung und aktueller Status werden erneut geprüft.
--
-- Helfer:
-- - Nur tatsächlich eigene zugewiesene Termine.
-- - Bei Verschiebung Verfügbarkeit und Konflikte prüfen.
-- - Keine Änderung fremder Helfertermine.
--
-- Dienstleister:
-- - Nur eigene Organisation.
-- - Keine organisationsfremden Angebote oder Buchungen.
--
-- Verschiebung muss atomar und nach bestehenden
-- Geschäftsregeln umgesetzt werden.


-- ------------------------------------------------------------
-- 17.8 AUDIT UND DATENSCHUTZ
-- ------------------------------------------------------------
--
-- Audit-Metadaten nur über Positivliste zulässiger Felder.
-- Keine PINs, OTPs, Tokens, vollständigen Transkripte oder
-- unnötigen Gesundheits-/Pflegedetails speichern.
--
-- Vor Produktivbetrieb festlegen:
-- - Zweck und Rechtsgrundlage der Verarbeitung.
-- - Aufbewahrungs- und Löschfristen.
-- - Lösch-/Anonymisierungsprozess.
-- - Rollen- und Zugriffsschutz auf Auditdaten.
-- - Eigentümer der Audit-Tabelle ist kein App-Laufzeitkonto.
-- - App-Rollen dürfen Trigger nicht deaktivieren.
-- - Datenschutzinformation und Einwilligungsprozess für
--   eine eventuelle Gesprächsaufzeichnung.
--
-- UPDATE-/DELETE-/TRUNCATE-Trigger sind kein Schutz gegen
-- Tabellen-Owner oder Superuser. Eigentum und Rollen sind
-- deshalb Teil des Sicherheitskonzepts.


-- ------------------------------------------------------------
-- 17.9 RPC- UND EDGE-FUNCTION-SICHERHEIT
-- ------------------------------------------------------------
--
-- Jede neue SECURITY DEFINER-Funktion:
-- - festen search_path setzen.
-- - Eingaben strikt validieren.
-- - keine dynamischen RPC-/SQL-Namen aus KI-Ausgaben zulassen.
-- - Berechtigungen bei jeder Änderung neu prüfen.
-- - EXECUTE direkt nach CREATE FUNCTION von PUBLIC, anon,
--   authenticated und service_role widerrufen.
-- - Nur der tatsächlich benötigten Backend-Rolle EXECUTE geben.
-- - keine Service-Role-Schlüssel an n8n-Sprachmodell,
--   Telefonieanbieter oder Client weitergeben.
--
-- Default Privileges des Projekts sind weitreichend.
-- Globale Default Privileges nicht pauschal ändern, da dies
-- bestehende Funktionen und Tabellen beeinflussen kann.
--
-- Keine auth.uid()- oder AAL2-Identität für eine Telefon-Session
-- vortäuschen.


-- ------------------------------------------------------------
-- 17.10 PFLICHTTESTS VOR EINER MIGRATION
-- ------------------------------------------------------------
--
-- IDENTITÄTEN:
-- - Senior mit self_user_id und bestehender Voice-Identität.
-- - Parallele Anlage derselben Identität.
-- - Shared Phone mit zwei unterschiedlichen PIN-Identitäten.
--
-- PIN / OTP:
-- - parallele falsche PIN-Versuche.
-- - Sperrgrenze exakt erreicht.
-- - parallele OTP-Verifikation.
-- - OTP-Replay nach erfolgreichem Verbrauch.
-- - OTP-Neuanforderung und Rate Limit.
-- - Recovery für falsche Identität.
--
-- SESSION / BERECHTIGUNG:
-- - abgelaufene und widerrufene Session.
-- - Telefonnummer während Anruf deaktiviert.
-- - Berechtigung während Anruf entzogen.
-- - Angehöriger mit mehreren Senioren.
-- - Auswahl aus vorherigem Anruf wird nicht übernommen.
--
-- AKTIONEN:
-- - pending direkt auf executed.
-- - falsche identity_id zur Session.
-- - falscher recipient_id.
-- - falscher target_type für action_type.
-- - Bestätigung mit verändertem Payload.
-- - doppelte und parallele Bestätigung.
-- - gleiche Idempotenz-ID mit anderem Payload.
--
-- ROLLEN:
-- - Helfer greift auf Termin eines anderen Helfers zu.
-- - Anbieter greift auf fremde Organisation zu.
-- - Angehöriger mit view statt manage.
-- - Plattformadministration durch normale Rollen.
--
-- AUDIT:
-- - UPDATE, DELETE und TRUNCATE als App-Rolle.
-- - unzulässige Metadaten.
-- - Retention und Anonymisierung.
--
-- Erst nach erfolgreicher Prüfung darf aus dem Entwurf eine
-- echte, separat reviewte Migration entstehen.


-- ============================================================
-- ENDE VERSION 4
-- LOKALER ENTWURF - NICHT AUSFÜHREN
-- LOKALER ENTWURF - NICHT AUSFÜHREN
-- ============================================================

-- ============================================================
-- 18. PIN- UND OTP-SICHERHEIT
-- ============================================================
--
-- STATUS:
-- Fachliche und technische Anforderungen.
-- KEIN ausführbarer SQL-Code.
-- Vor Umsetzung separat prüfen und testen.
--
-- 18.1 PIN-HASHING UND SECRET-MANAGEMENT
--
-- - PIN niemals im Klartext speichern oder protokollieren.
-- - Argon2id als bevorzugtes Passwort-Hashverfahren verwenden.
-- - Argon2id ausschließlich serverseitig in einer geprüften
--   Implementierung ausführen.
-- - Deno-2.1.4-Kompatibilität, WASM-Unterstützung,
--   Bibliothekswartung und Sicherheitsnachweise vor Auswahl prüfen.
-- - Pepper getrennt vom Datenbankinhalt als Edge-Function-Secret
--   speichern.
-- - pepper_key_version zur kontrollierten Rotation verwenden.
-- - Keine PIN-Verifikation über einfache SHA-256- oder MD5-Hashes.
-- - Hashparameter so wählen, dass sie zur Laufzeitumgebung passen.
-- - Rehashing bei erfolgreicher Authentifizierung ermöglichen,
--   wenn sich die Argon2id-Parameter ändern.
--
-- 18.2 PARALLELE PIN-PRÜFUNGEN UND ATOMIC ATTEMPT HANDLING
--
-- Problem:
-- Mehrere gleichzeitige Anfragen dürfen die Fehlversuchsgrenze
-- oder eine bestehende Sperre nicht umgehen.
--
-- Anforderungen:
-- - PIN-Prüfung beginnt mit einer serverseitigen Reservierung.
-- - Reservierung wird in einer Transaktion unter Sperre der
--   zugehörigen voice_pin_credentials-Zeile angelegt.
-- - Pro Identität höchstens eine aktive PIN-Prüfung gleichzeitig.
-- - Reservierung erhält eine eindeutige attempt_id und eine
--   kurze Ablaufzeit.
-- - Argon2id-Prüfung erfolgt außerhalb einer lang laufenden
--   Datenbanktransaktion in der vertrauenswürdigen Edge Function.
-- - Ergebnis wird anschließend über eine atomare Funktion
--   mit attempt_id zurückgemeldet.
-- - Nur eine noch gültige, nicht abgeschlossene Reservierung
--   darf abgeschlossen werden.
-- - Fehlgeschlagene oder abgelaufene Reservierungen werden
--   als Fehlversuch behandelt.
-- - Ein Erfolg darf keine zwischenzeitlich entstandenen
--   Fehlversuche unbemerkt zurücksetzen.
-- - Lockout-Prüfung und Aktualisierung erfolgen transaktionssicher.
-- - Abgelaufene Reservierungen dürfen nicht dauerhaft blockieren.
-- - Jede Reservierung ist einmalig abschließbar.
--
-- Empfohlene zusätzliche Datenstruktur:
-- voice_pin_attempts
--   id
--   identity_id
--   attempt_token_hash oder gleichwertiger nicht geheimer Nachweis
--   status: reserved | succeeded | failed | expired
--   reserved_at
--   expires_at
--   finished_at
--
-- Die konkrete Tabellenstruktur und Aufbewahrungsdauer sind
-- vor Implementierung festzulegen.
--
-- Vorgesehene Funktionsgrenzen:
-- voice_pin_begin_attempt
--   - Identität und PIN-Sperrstatus prüfen.
--   - Rate-Limits prüfen.
--   - Eine einmalige Prüfreservierung erzeugen.
--   - Hashmaterial ausschließlich an die vertrauenswürdige
--     Edge Function zurückgeben.
--
-- voice_pin_finish_attempt
--   - Reservierung und Ablaufzeit prüfen.
--   - Ergebnis genau einmal verbuchen.
--   - Fehlversuche und Sperrstatus atomar aktualisieren.
--
-- 18.3 RATE-LIMITING UND SPERRLOGIK
--
-- - Limits mindestens nach Identität und Telefonnummer.
-- - Zusätzlich Begrenzung nach Gespräch/Sitzung und
--   geeigneten technischen Missbrauchssignalen.
-- - IP-Daten nur soweit erforderlich und datenschutzgerecht
--   verarbeiten.
-- - Sperrzeiten und Schwellenwerte zentral konfigurierbar machen.
-- - Keine unbegrenzten PIN- oder OTP-Versuche.
-- - Keine Möglichkeit, Sperren durch neue Anrufe, neue Sessions
--   oder wechselnde Telefonnummern zu umgehen.
-- - Keine dauerhafte Kontosperre allein durch fremde Anrufer:
--   Schutz gegen gezielte Denial-of-Service-Sperren vorsehen.
-- - Bei Sperre keine Informationen preisgeben, die eine
--   Identitäts- oder Telefonnummern-Enumeration ermöglichen.
--
-- 18.4 OTP-ERZEUGUNG UND SPEICHERUNG
--
-- - OTP ausschließlich mit kryptografisch sicherem Zufall erzeugen.
-- - OTP niemals im Klartext in der Datenbank speichern.
-- - OTP-MAC mit HMAC und serverseitigem Secret erzeugen.
-- - Secret nicht in SQL-Dateien, Quellcode oder Logs ablegen.
-- - mac_key_version für Secret-Rotation verwenden.
-- - MAC an Challenge-ID, Telefonnummer, Identität (falls bekannt)
--   und Verwendungszweck binden.
-- - OTP-Verwendungszwecke strikt trennen:
--   phone_verification und pin_recovery.
-- - OTP darf nicht für einen anderen Zweck wiederverwendet werden.
-- - OTP darf nicht an eine andere Identität oder Telefonnummer
--   übertragen werden.
-- - Ablaufzeit, maximale Fehlversuche und Challenge-Limits
--   serverseitig erzwingen.
-- - Alte oder ersetzte Challenges ausdrücklich ungültig machen.
--
-- 18.5 ATOMARER OTP-VERBRAUCH
--
-- Vorgesehener Ablauf:
-- 1. Edge Function erhält Challenge-ID und eingegebenen Code.
-- 2. Edge Function prüft den HMAC mit Web Crypto.
-- 3. Edge Function übermittelt das Ergebnis ausschließlich
--    über einen geschützten Backend-Aufruf.
-- 4. Datenbankfunktion sperrt die Challenge-Zeile.
-- 5. Status, Zweck, Identität, Telefonnummer, Ablaufzeit und
--    Fehlversuche werden erneut geprüft.
-- 6. Bei Erfolg wird consumed_at atomar gesetzt.
-- 7. Bei Fehler wird der Fehlversuch atomar gezählt.
-- 8. Eine bereits verbrauchte Challenge kann nie erneut
--    erfolgreich verwendet werden.
--
-- Vorgesehene Funktionsgrenzen:
-- voice_otp_create_challenge
-- voice_otp_consume_challenge
--
-- WICHTIG:
-- Die Datenbankfunktion muss parallele Verbrauchsversuche
-- serialisieren. Zwei gleichzeitige korrekte OTP-Anfragen
-- dürfen nicht beide erfolgreich sein.
--
-- Die übermittelte boolesche Verifikationsentscheidung darf
-- ausschließlich aus der vertrauenswürdigen Edge Function kommen.
-- Direkte Client-Aufrufe müssen ausgeschlossen sein.
--
-- 18.6 PIN-RECOVERY
--
-- - Recovery nur nach erfolgreicher OTP-Prüfung.
-- - OTP muss an dieselbe Identität und Telefonnummer gebunden sein.
-- - Eine bloße Kenntnis der Telefonnummer reicht nicht.
-- - Neue PIN serverseitig mit Argon2id hashen.
-- - PIN-Hash aktualisieren und Recovery-Challenge verbrauchen
--   in einer gemeinsamen atomaren Datenbankoperation.
-- - Alle bestehenden Telefon-Sitzungen der Identität widerrufen.
-- - Alte aktive PIN-Prüfreservierungen ungültig machen.
-- - Recovery-Vorgang auditieren, aber niemals PIN oder OTP speichern.
-- - Missbrauchsschutz und Rate-Limits auch für Recovery anwenden.
--
-- Vorgesehene Funktionsgrenze:
-- voice_complete_pin_recovery
--
-- 18.7 ERSTVERIFIZIERUNG EINER TELEFONNUMMER
--
-- - OTP bestätigt zunächst nur die Kontrolle über die Rufnummer.
-- - Rufnummernkontrolle ist kein Identitätsnachweis.
-- - Eine Telefonnummer darf mehreren Identitäten zugeordnet sein.
-- - Gemeinsame Haushalts- und Festnetznummern müssen unterstützt
--   werden, ohne Identitäten automatisch zusammenzuführen.
-- - Bei Erstverifizierung darf eine Challenge zunächst ohne
--   identity_id angelegt werden.
-- - Die spätere Zuordnung zu einer Identität muss separat
--   autorisiert und nachvollziehbar erfolgen.
-- - PIN-Recovery benötigt dagegen immer eine bereits eindeutig
--   gebundene Identität.
--
-- 18.8 AUDIT UND DATENSCHUTZ
--
-- Zu protokollierende Ereignisse:
-- - PIN-Prüfung begonnen
-- - PIN-Prüfung erfolgreich
-- - PIN-Prüfung fehlgeschlagen
-- - PIN-Sperre ausgelöst
-- - OTP-Challenge erstellt
-- - OTP fehlgeschlagen
-- - OTP erfolgreich verbraucht
-- - Telefonnummer verifiziert
-- - PIN-Recovery erfolgreich oder fehlgeschlagen
-- - Sitzungen widerrufen
--
-- Nicht protokollieren:
-- - PIN oder OTP im Klartext
-- - PIN-Hash oder Pepper
-- - OTP-MAC oder Session-Token
-- - vollständige Gesprächstranskripte
-- - unnötige Gesundheits- oder Pflegedetails
--
-- Audit-Metadaten strikt whitelisten.
-- Aufbewahrungs-, Lösch- und Anonymisierungsfristen festlegen.
-- Runtime-Rollen dürfen Audit-Einträge nicht verändern oder löschen.
--
-- 18.9 EDGE-FUNCTION- UND RPC-SICHERHEIT
--
-- - Telefon-Authentifizierung ausschließlich serverseitig.
-- - Telephony-Webhooks auf Signatur, Zeitstempel und Replay prüfen.
-- - Keine frei durch KI wählbaren RPC-Namen oder SQL-Befehle.
-- - Jede RPC-Funktion erhält einen festen search_path:
--   pg_catalog, public
-- - Nicht-Systemobjekte vollständig schemaqualifizieren.
-- - SECURITY DEFINER nur bei begründetem Bedarf.
-- - EXECUTE-Rechte unmittelbar nach Erstellung einschränken.
-- - PUBLIC, anon und authenticated erhalten keine Ausführungsrechte.
-- - service_role erhält nur gezielt notwendige Backend-Rechte.
-- - Direkter Tabellenzugriff auf PIN-, OTP- und Sitzungstabellen
--   bleibt auch für service_role gesperrt, soweit nicht zwingend
--   für einen gesonderten Betriebsweg erforderlich.
-- - Keine Verwendung von auth.uid() als Ersatz für die
--   authentifizierte Telefonidentität.
-- - Keine Erzeugung oder Vortäuschung von Supabase-AAL2.
--
-- 18.10 VERPFLICHTENDE TESTS VOR EINER MIGRATION
--
-- PIN:
-- - korrekte PIN
-- - falsche PIN
-- - parallele PIN-Prüfungen
-- - abgelaufene Reservierung
-- - Sperre und Ablauf einer Sperre
-- - erfolgreicher Login nach Fehlversuchen
-- - Recovery während bestehender Sitzungen
--
-- OTP:
-- - korrekter Code
-- - falscher Code
-- - abgelaufener Code
-- - bereits verbrauchter Code
-- - parallele Verbrauchsversuche
-- - falscher Verwendungszweck
-- - falsche Identität oder Telefonnummer
-- - Challenge-Limit und Rate-Limit
--
-- Identität und Telefon:
-- - gemeinsame Telefonnummer mehrerer Personen
-- - mehrere Telefonnummern einer Identität
-- - deaktivierte Telefonnummer
-- - Widerruf einer Telefonnummer während einer Sitzung
-- - Erstverifizierung ohne bestehende Identitätszuordnung
--
-- Sicherheit:
-- - keine Rechte für anon und authenticated
-- - keine direkten Tabellenzugriffe
-- - keine Secret- oder PIN-Daten in Logs
-- - Webhook-Replay wird abgewiesen
-- - abgelaufene und widerrufene Sitzungen werden abgewiesen
-- - Audit-Einträge bleiben unveränderlich
--
-- Erst nach bestandenen Tests dürfen konkrete Migrationen
-- und Edge Functions separat implementiert werden.
--
-- OFFENE ENTSCHEIDUNGEN VOR IMPLEMENTIERUNG:
-- - PIN-Länge und erlaubtes Format
-- - Fehlversuchsschwelle und Sperrdauer
-- - OTP-Länge und Gültigkeitsdauer
-- - Rate-Limits und Challenge-Limits
-- - Argon2id-Parameter und geprüfte Deno-Bibliothek
-- - Aufbewahrungs- und Löschfristen für Authentifizierungs-Audits
--
-- ============================================================
-- ENDE ABSCHNITT 18
-- ============================================================

-- ============================================================
-- 19. OTP-CHALLENGE-STATUS UND LEBENSZYKLUS
-- ============================================================
--
-- ENTSCHEIDUNG: VARIANTE A
-- Alte Challenges bleiben zur Nachvollziehbarkeit erhalten.
-- Ersetzte Challenges erhalten den Status 'superseded'.
-- Keine physische Löschung bei einer normalen Neuanforderung.
--
-- 19.1 STATUSMODELL
--
-- Für die spätere Implementierung wird ein explizites Statusfeld
-- in voice_otp_challenges vorgesehen.
--
-- Zulässige Statuswerte:
-- - pending: Challenge ist noch verwendbar.
-- - consumed: Challenge wurde erfolgreich einmal verwendet.
-- - superseded: Durch eine neuere Challenge ersetzt.
-- - expired: Gültigkeitsdauer ist abgelaufen.
-- - locked: Maximale Anzahl Fehlversuche wurde erreicht.
--
-- Statusübergänge sind ausschließlich serverseitig erlaubt.
-- Terminale Status dürfen nicht wieder auf pending gesetzt werden.
--
-- 19.2 EINE AKTIVE CHALLENGE PRO ZUORDNUNG
--
-- Telefonnummernverifikation:
-- - Höchstens eine aktive Challenge je Telefonnummer und Zweck.
-- - Eine neue Challenge ersetzt die bisherige passende Challenge.
--
-- PIN-Recovery:
-- - Höchstens eine aktive Challenge je Identität, Telefonnummer
--   und Zweck.
-- - Eine neue Challenge für Identität A darf keine Challenge
--   für Identität B auf derselben Festnetznummer entwerten.
--
-- Gemeinsame Telefonnummern bleiben ausdrücklich erlaubt.
--
-- 19.3 ATOMARE NEUERSTELLUNG
--
-- Die Erzeugungsfunktion muss innerhalb einer Transaktion:
-- 1. Telefonnummer, Zweck und gegebenenfalls Identität prüfen.
-- 2. Rate-Limits und Challenge-Limits prüfen.
-- 3. Die passende bisherige pending-Challenge sperren.
-- 4. Diese Challenge auf superseded setzen.
-- 5. Abgelaufene passende Challenges auf expired setzen.
-- 6. Die neue Challenge mit Status pending anlegen.
-- 7. Die Transaktion vollständig bestätigen.
--
-- Parallele Anforderungen müssen serialisiert werden.
-- Es darf nicht möglich sein, zwei gleichzeitig gültige
-- Challenges für dieselbe fachliche Zuordnung zu erzeugen.
--
-- 19.4 DATENBANKKONSISTENZ
--
-- Für die spätere Migration prüfen und implementieren:
-- - Statusspalte mit NOT NULL und DEFAULT 'pending'.
-- - CHECK-Constraint für die erlaubten Statuswerte.
-- - Konsistente Zuordnung von consumed_at und Status consumed.
-- - Eindeutige Indizes für pending-Challenges:
--   a) Telefonnummer + Zweck bei phone_verification.
--   b) Identität + Telefonnummer + Zweck bei pin_recovery.
--
-- Ein Unique-Index auf status = 'pending' verhindert doppelte
-- pending-Datensätze. Er ersetzt nicht die Prüfung von expires_at.
--
-- PostgreSQL-Indexprädikate dürfen nicht von now() abhängen.
-- Abgelaufene Challenges müssen deshalb durch eine atomare
-- Funktion oder einen kontrollierten Bereinigungsprozess
-- auf expired gesetzt werden.
--
-- 19.5 ATOMARER VERBRAUCH
--
-- Die Verbrauchsfunktion muss:
-- - die Challenge-Zeile sperren,
-- - Status = pending verlangen,
-- - Ablaufzeit und Fehlversuche prüfen,
-- - Zweck, Telefonnummer und Identität abgleichen,
-- - Erfolg genau einmal als consumed festschreiben,
-- - Fehlversuche atomar erhöhen,
-- - bei Erreichen des Limits auf locked setzen.
--
-- superseded, expired, consumed und locked sind endgültig
-- nicht mehr verwendbar.
--
-- 19.6 VERSAND UND RENNEN ZWISCHEN ANFORDERUNGEN
--
-- - OTP-Versand erst nach erfolgreichem Commit anstoßen.
-- - Vor dem Versand prüfen, ob die Challenge noch pending ist.
-- - Ein verspäteter Versand einer superseded-Challenge darf
--   niemals eine gültige Anmeldung oder Recovery ermöglichen.
-- - Versandfehler müssen kontrolliert behandelt und auditiert
--   werden, ohne OTP oder Secret zu protokollieren.
--
-- 19.7 AUDIT UND DATENSCHUTZ
--
-- Audit-Ereignisse für:
-- - Challenge erstellt.
-- - Challenge ersetzt (superseded).
-- - Challenge abgelaufen.
-- - Challenge erfolgreich verbraucht.
-- - Challenge gesperrt.
-- - Versand fehlgeschlagen.
--
-- Keine OTP-Codes, MAC-Secrets oder vollständigen
-- Authentifizierungsdaten im Audit speichern.
--
-- 19.8 VERPFLICHTENDE TESTS
--
-- - Zwei parallele Anforderungen derselben Telefonnummer.
-- - Zwei parallele Recovery-Anforderungen derselben Identität.
-- - Zwei Identitäten auf derselben gemeinsamen Telefonnummer.
-- - Neue Challenge ersetzt ausschließlich die passende alte.
-- - Alte superseded-Challenge wird abgelehnt.
-- - Abgelaufene Challenge wird abgelehnt und auf expired gesetzt.
-- - Zwei parallele korrekte Verbrauchsversuche: nur einer erfolgreich.
-- - Fünf Fehlversuche führen zur Sperre.
-- - Versandverzögerung nach zwischenzeitlicher Ersetzung.
-- - Rate-Limits lassen sich nicht durch neue Sessions umgehen.
--
-- WICHTIG:
-- Dieser Abschnitt beschreibt verbindliche Anforderungen.
-- Die bestehende Tabelle und ihre Constraints werden hier
-- noch nicht verändert. Die konkrete SQL-Migration folgt
-- erst nach separater Prüfung und Freigabe.
--
-- ============================================================
-- ENDE ABSCHNITT 19
-- ============================================================


-- ============================================================
-- 20. SCHUTZ VOR DOPPELTEN TELEFONIDENTITÄTEN
-- ============================================================
--
-- ZIEL:
-- Ein Senior darf unabhängig von parallelen Registrierungen
-- und späteren Kontoänderungen höchstens eine Voice-Identität
-- besitzen.
--
-- 20.1 VERBINDLICHE IDENTITÄTSREGEL
--
-- Senior mit App-Konto:
-- - care_recipients.self_user_id ist gesetzt.
-- - Voice-Identität wird ausschließlich über profile_id
--   abgebildet.
-- - Keine zusätzliche recipient_id-Voice-Identität.
--
-- Senior ohne App-Konto:
-- - care_recipients.self_user_id IS NULL.
-- - Voice-Identität darf über recipient_id abgebildet werden.
--
-- Angehörige und Helfer mit App-Konto erhalten ihre eigene
-- profile_id-Voice-Identität.
--
-- Die Telefonnummer ist kein Identitätsschlüssel.
-- Gemeinsame Telefonnummern bleiben zulässig.
--
-- 20.2 DATENBANKSEITIGE ABSICHERUNG
--
-- Die spätere Implementierung muss Trigger oder gleichwertige
-- Datenbankmechanismen auf beiden Tabellen vorsehen:
--
-- a) care_recipients:
--    INSERT und UPDATE von self_user_id prüfen.
--
-- b) voice_identities:
--    INSERT und UPDATE von recipient_id prüfen.
--
-- Beide Prüfpfade müssen dieselbe transaktionsweite Sperre
-- für die betroffene recipient_id verwenden.
--
-- Empfohlen:
-- - Transaktionsgebundene Advisory Locks mit stabiler,
--   eindeutig definierter Schlüsselbildung aus recipient_id.
-- - Gleicher Sperrschlüssel in beiden Prüfpfaden.
-- - Bei Änderungen alter und neuer Zuordnungen Sperren in
--   deterministischer Reihenfolge erwerben.
-- - Nach der Sperre den aktuellen Datenbankzustand erneut
--   lesen und prüfen.
--
-- Ein SELECT vor dem INSERT ohne gemeinsame Sperre genügt
-- ausdrücklich nicht.
--
-- 20.3 KONKRETE KONFLIKTPRÜFUNGEN
--
-- Beim Anlegen oder Ändern einer recipient_id-Identität:
-- - Zugehörigen care_recipients-Datensatz laden und sperren.
-- - Prüfen, ob self_user_id NULL ist.
-- - Wenn self_user_id gesetzt ist: Vorgang ablehnen.
--
-- Beim Setzen oder Ändern von self_user_id:
-- - Zugehörigen Senior-Datensatz sperren.
-- - Prüfen, ob bereits eine recipient_id-Voice-Identität
--   existiert.
-- - Bei bestehender Identität keine zweite Identität anlegen.
-- - Änderung ablehnen, bis eine kontrollierte Umstellung
--   durchgeführt wurde.
--
-- 20.4 KONTROLLIERTE UMSTELLUNG
--
-- Wenn ein bisheriger Senior ohne App-Konto später ein
-- App-Konto erhält:
--
-- - Umstellung ausschließlich über eine autorisierte,
--   transaktionale Backend-Funktion.
-- - Gemeinsame recipient_id-Sperre verwenden.
-- - Vorhandene profile_id-Identität prüfen.
-- - Falls keine kollidierende profile_id-Identität existiert,
--   bestehende Voice-Identität kontrolliert von recipient_id
--   auf profile_id umstellen.
-- - Bestehende abhängige Datensätze wie Telefonnummern,
--   PIN-Zugangsdaten und Audit-Zuordnungen erhalten.
-- - Erst danach self_user_id setzen.
-- - Bei einer bereits vorhandenen profile_id-Identität
--   abbrechen und eine explizite Konfliktbehandlung verlangen.
--
-- Keine automatische Zusammenführung zweier Identitäten
-- ohne Prüfung der abhängigen Daten und aktiven Sitzungen.
--
-- 20.5 WIEDERHOLUNGEN UND IDEMPOTENZ
--
-- - Wiederholte Registrierung desselben Seniors erzeugt
--   keine weitere Voice-Identität.
-- - Eine bereits vorhandene passende Identität wird
--   kontrolliert wiederverwendet.
-- - Widersprüchliche Zuordnungen führen zu einem Fehler
--   und nicht zu einer stillen Neuanlage.
-- - Eindeutige Constraints bleiben zusätzliche Schutzschicht.
--
-- 20.6 SICHERHEIT UND BERECHTIGUNGEN
--
-- - Keine direkte Schreibberechtigung für anon oder
--   authenticated auf voice_identities.
-- - Änderungen ausschließlich über eng begrenzte
--   serverseitige Funktionen.
-- - SECURITY DEFINER nur falls erforderlich, mit festem
--   search_path und schemaqualifizierten Objekten.
-- - EXECUTE-Rechte unmittelbar nach Erstellung entziehen
--   und nur gezielt vergeben.
-- - Keine Verwendung von auth.uid() als Ersatz für die
--   authentifizierte Telefonidentität.
-- - Jede Umstellung mit minimalen, nicht sensitiven
--   Audit-Daten protokollieren.
--
-- 20.7 VERPFLICHTENDE TESTS
--
-- - Senior mit self_user_id erhält keine recipient_id-
--   Voice-Identität.
-- - Senior ohne self_user_id kann eine recipient_id-
--   Voice-Identität erhalten.
-- - Zwei parallele Versuche zur Anlage derselben Identität:
--   höchstens eine Identität entsteht.
-- - Parallele Anlage und Änderung von self_user_id:
--   keine doppelte Identität entsteht.
-- - Wiederholte Registrierung bleibt idempotent.
-- - Nachträgliche Konto-Verknüpfung funktioniert nur über
--   die kontrollierte Umstellung.
-- - Bereits vorhandene profile_id-Identität verhindert
--   eine unkontrollierte Zusammenführung.
-- - Rollback bei Fehlern hinterlässt keine Teilumstellung.
-- - Gemeinsame Telefonnummern verschiedener Personen
--   bleiben weiterhin möglich.
--
-- WICHTIG:
-- Dieser Abschnitt beschreibt verbindliche Anforderungen.
-- Es werden hier keine Trigger, Funktionen, Constraints
-- oder Tabellen angelegt oder verändert.
-- Die konkrete SQL-Implementierung erfolgt erst nach
-- separater Prüfung und ausdrücklicher Freigabe.
--
-- ============================================================
-- ENDE ABSCHNITT 20
-- ============================================================


-- ------------------------------------------------------------
-- 20.8 ABHÄNGIGE DATENSÄTZE UND AKTIVE SITZUNGEN
--
-- Eine kontrollierte Umstellung von recipient_id auf
-- profile_id muss sämtliche abhängigen Datensätze berücksichtigen:
--
-- - voice_identity_phones
-- - voice_pin_credentials
-- - voice_otp_challenges
-- - voice_sessions
-- - voice_pending_actions
-- - voice_audit_events
--
-- Verbindliche Anforderungen:
--
-- - Abhängigkeiten vor der Umstellung vollständig erfassen.
-- - Telefonnummernzuordnungen und PIN-Zugangsdaten nur
--   erhalten, wenn sie nachweislich derselben Person gehören.
-- - OTP-Challenges während der Umstellung ungültig machen
--   oder kontrolliert auslaufen lassen.
-- - Bestehende Telefonsitzungen widerrufen.
-- - Offene und bestätigte, aber noch nicht ausgeführte
--   Aktionen abbrechen oder kontrolliert neu autorisieren.
-- - Keine Aktion darf nach der Umstellung allein aufgrund
--   einer alten Sitzung oder Bestätigung ausgeführt werden.
-- - Bereits ausgeführte Aktionen und Audit-Ereignisse
--   historisch unverändert erhalten.
--
-- Die Umstellung muss vollständig innerhalb einer
-- Transaktion erfolgen. Bei einem Fehler muss sie vollständig
-- zurückgerollt werden.
--
-- Audit-Ereignisse müssen die Umstellung nachvollziehbar
-- machen, ohne PINs, OTP-Codes, Tokens oder andere Geheimnisse
-- zu speichern.
--
-- ------------------------------------------------------------
-- 20.9 TRANSAKTIONALE SPERRSTRATEGIE
--
-- Alle Schreibpfade, die eine mögliche doppelte
-- Voice-Identität erzeugen oder verändern können, müssen
-- dieselbe Sperrstrategie verwenden.
--
-- Dazu gehören insbesondere:
-- - Anlage und Änderung von care_recipients.self_user_id.
-- - Anlage und Änderung von voice_identities.recipient_id.
-- - Kontrollierte Umstellung auf profile_id.
-- - Weitere Backend-Funktionen, die diese Zuordnungen ändern.
--
-- Anforderungen:
--
-- - Bevorzugt eine transaktionsgebundene Advisory-Sperre
--   anhand einer stabil und eindeutig definierten Ableitung
--   der recipient_id verwenden.
-- - Alternativ eine dedizierte Sperrtabelle mit eindeutigem
--   Schlüssel pro recipient_id einsetzen.
-- - Alle beteiligten Funktionen müssen dieselbe Methode
--   und dieselbe Schlüsselbildung verwenden.
-- - Bei mehreren Sperren müssen diese in deterministischer
--   Reihenfolge erworben werden.
-- - Nach Erwerb der Sperre den aktuellen Datenbankzustand
--   erneut lesen und validieren.
-- - Advisory-Lock-Hash-Kollisionen dürfen höchstens zu
--   zusätzlicher Serialisierung führen, niemals zu einer
--   Umgehung der Identitätsprüfung.
-- - Sperren müssen bis zum Transaktionsende gehalten werden.
--
-- Ein eindeutiger Constraint bleibt zusätzliche Absicherung.
-- Er ersetzt weder die Prüfung der fachlichen Zuordnung noch
-- die transaktionsweite Synchronisierung aller Schreibpfade.
--
-- VERPFLICHTENDE ZUSATZTESTS:
-- - Umstellung bei aktiver Telefonsitzung.
-- - Umstellung mit offenen und bestätigten Aktionen.
-- - Umstellung mit vorhandenen OTP-Challenges.
-- - Erhalt der PIN-Zugangsdaten bei bestätigter Identität.
-- - Historische Audit-Ereignisse bleiben erhalten.
-- - Fehler in einem Umstellungsschritt rollen alle Änderungen
--   vollständig zurück.
-- - Parallele Schreibpfade verwenden dieselbe Sperre.
-- - Sperren werden bei Transaktionsabbruch freigegeben.
--
-- WICHTIG:
-- Dieser Abschnitt ergänzt ausschließlich die Anforderungen.
-- Es werden keine Datenbankobjekte angelegt oder verändert.
--

-- ============================================================
-- 21. BINDUNG VON SITZUNGEN UND AKTIONEN
-- ============================================================
--
-- ZIEL:
-- Jede Telefonaktion muss eindeutig an die authentifizierte
-- Voice-Identität, die konkrete Telefonsitzung, den Empfänger
-- und das konkrete Zielobjekt gebunden sein.
--
-- 21.1 TECHNISCHE IDENTITÄTSBINDUNG
--
-- Die Datenbank muss erzwingen, dass:
--
-- - voice_pending_actions.session_id zu einer existierenden
--   voice_sessions.id gehört.
-- - voice_pending_actions.identity_id exakt der
--   identity_id dieser Sitzung entspricht.
--
-- Vorgesehene Absicherung:
-- - Eindeutige zusammengesetzte Referenz auf
--   voice_sessions(id, identity_id) ermöglichen.
-- - Zusammengesetzten Fremdschlüssel von
--   voice_pending_actions(session_id, identity_id)
--   auf voice_sessions(id, identity_id) vorsehen.
--
-- Eine bloße Prüfung in der Anwendung genügt nicht als
-- alleinige Absicherung gegen widersprüchliche Zuordnungen.
--
-- 21.2 EMPFÄNGERBINDUNG
--
-- Wenn eine Aktion einen Senior betrifft:
--
-- - recipient_id muss der für diesen Anruf ausdrücklich
--   ausgewählten Person entsprechen.
-- - Die Auswahl muss innerhalb derselben Session erfolgt sein.
-- - Die Auswahl darf nicht aus einer früheren Session stammen.
-- - Die aktuelle Berechtigung muss bei Erstellung und
--   Ausführung erneut geprüft werden.
-- - Bei Angehörigen für mehrere Senioren muss bei jedem
--   neuen Anruf erneut nach der betroffenen Person gefragt werden.
-- - Eine fehlende oder widersprüchliche Auswahl blockiert
--   die Aktion.
--
-- selected_recipient_id ist nur Gesprächskontext und ersetzt
-- niemals die eigentliche Berechtigungsprüfung.
--
-- 21.3 AKTIONSTYP UND ZIELTYP
--
-- Die Datenbank und die serverseitigen Funktionen müssen
-- erlaubte Kombinationen aus action_type und target_type
-- verbindlich prüfen.
--
-- Beispiele:
--
-- - create_request:
--   neues Anliegen; kein fremdes bestehendes Zielobjekt.
--
-- - cancel_request:
--   care_request.
--
-- - cancel_appointment:
--   appointment.
--
-- - cancel_booking:
--   booking.
--
-- - reschedule_appointment:
--   appointment.
--
-- - respond_to_offer:
--   care_request_offer.
--
-- - respond_to_booking:
--   booking.
--
-- Unbekannte oder nicht passende Kombinationen werden
-- abgelehnt. target_id darf nicht allein aufgrund eines
-- vom KI-Modell gelieferten Wertes als autorisiert gelten.
--
-- 21.4 UNVERÄNDERLICHE AKTIONSBINDUNG
--
-- Nach Erstellung einer Aktion müssen folgende Werte
-- unveränderlich an genau diese Aktion gebunden sein:
--
-- - identity_id
-- - session_id
-- - recipient_id, falls relevant
-- - action_type
-- - target_type und target_id
-- - kanonisch normalisierter action_payload
-- - Payload-Fingerprint
-- - Idempotenzschlüssel
-- - Ablaufzeitpunkt
--
-- Änderungen an diesen Werten erfordern eine neue Aktion
-- mit neuer Bestätigung.
--
-- Die Bestätigung darf nicht für eine andere Aktion,
-- einen anderen Empfänger oder einen veränderten Payload
-- wiederverwendet werden.
--
-- 21.5 BESTÄTIGUNG UND ZUSTANDSÜBERGÄNGE
--
-- Verbindlicher Ablauf:
--
-- pending -> confirmed -> executed
--
-- Alternative terminale Zustände:
-- cancelled, expired, failed.
--
-- Anforderungen:
--
-- - Nur pending darf bestätigt werden.
-- - Nur confirmed darf ausgeführt werden.
-- - Bestätigung muss kryptografisch sicher und einmalig sein.
-- - Bestätigung muss an Aktion, Session und Payload gebunden sein.
-- - Ablaufzeit und Session-Gültigkeit müssen bei Bestätigung
--   und Ausführung erneut geprüft werden.
-- - Terminale Zustände dürfen nicht wieder geöffnet werden.
-- - Direkte Statusänderungen durch Clients sind ausgeschlossen.
-- - Fehler und abgelehnte Aktionen werden nachvollziehbar
--   protokolliert.
--
-- 21.6 ATOMARE UND PARALLELSICHERE AUSFÜHRUNG
--
-- Die spätere Ausführungsfunktion muss:
--
-- - Aktion innerhalb einer Transaktion laden und sperren.
-- - Session und Identität erneut validieren.
-- - Identität auf aktiv prüfen.
-- - Session auf Ablauf, Widerruf und Gesprächsende prüfen.
-- - Telefonnummer und Identitätszuordnung auf aktiv und
--   verifiziert prüfen.
-- - Empfänger, Berechtigung und Zielstatus erneut prüfen.
-- - Gültige einmalige Bestätigung verlangen.
-- - Geschäftsaktion und Statuswechsel atomar ausführen.
-- - Parallele Ausführungsversuche derselben Aktion verhindern.
--
-- Zwei gleichzeitige Ausführungsversuche dürfen höchstens
-- eine Geschäftsänderung bewirken.
--
-- Bei einem Fehler darf keine teilweise ausgeführte Aktion
-- mit einem irreführenden Erfolgsstatus zurückbleiben.
--
-- 21.7 IDEMPOTENZ UND WIEDERHOLUNGEN
--
-- - Idempotenzschlüssel werden serverseitig erzeugt oder
--   anhand vertrauenswürdiger Provider- und Session-Daten
--   validiert.
-- - Derselbe Schlüssel mit identischem Payload liefert das
--   gespeicherte Ergebnis zurück.
-- - Derselbe Schlüssel mit abweichendem Payload führt zu
--   einem Konflikt.
-- - Schlüssel, Payload-Fingerprint und Geschäftsergebnis
--   müssen atomar zusammengeführt werden.
-- - Ein erneuter Provider-Webhook darf keine zweite Aktion
--   auslösen.
-- - Eine bereits ausgeführte Aktion darf nicht erneut
--   ausgeführt werden.
--
-- 21.8 SESSION-ENDE UND WIDERRUF
--
-- Bei Gesprächsende, Ablauf oder Widerruf:
--
-- - Session als beendet bzw. widerrufen markieren.
-- - Ausstehende Aktionen dieser Session abbrechen oder
--   als abgelaufen markieren.
-- - Bestätigungstokens dieser Aktionen ungültig machen.
-- - Keine spätere Ausführung über diese Session zulassen.
-- - Historische Audit-Ereignisse erhalten.
--
-- Ein neuer Anruf benötigt eine neue Session und eine
-- erneute Authentifizierung.
--
-- 21.9 VERPFLICHTENDE SICHERHEITSTESTS
--
-- - Aktion mit fremder identity_id zur Session wird abgelehnt.
-- - Aktion mit fremdem recipient_id wird abgelehnt.
-- - Entzogene Empfängerberechtigung blockiert die Ausführung.
-- - Widerrufene oder abgelaufene Session blockiert die Aktion.
-- - Beendeter Anruf blockiert spätere Bestätigung und Ausführung.
-- - Falsche action_type/target_type-Kombination wird abgelehnt.
-- - Veränderter Payload erfordert eine neue Bestätigung.
-- - Wiederverwendung eines Bestätigungstokens wird abgelehnt.
-- - Zwei parallele Ausführungen bewirken nur eine Änderung.
-- - Wiederholte Webhooks erzeugen keine doppelte Aktion.
-- - Fehler während der Ausführung hinterlassen keine
--   teilweise ausgeführte Geschäftsänderung.
--
-- WICHTIG:
-- Dieser Abschnitt beschreibt verbindliche Anforderungen.
-- Es werden keine Tabellen, Constraints, Trigger oder
-- Funktionen angelegt oder verändert.
-- Die konkrete SQL- und Backend-Implementierung erfolgt erst
-- nach separater Prüfung und ausdrücklicher Freigabe.
--
-- ============================================================
-- ENDE ABSCHNITT 21
-- ============================================================


-- ============================================================
-- 22. BESTÄTIGUNGSTOKEN UND AKTIONSFREIGABE
-- ============================================================
--
-- ZIEL:
-- Eine sensible Telefonaktion darf nur nach einer eindeutigen,
-- einmaligen und technisch überprüfbaren Bestätigung ausgeführt
-- werden.
--
-- 22.1 KRYPTOGRAFISCHE TOKEN-ERZEUGUNG
--
-- - Bestätigungstoken ausschließlich mit einem
--   kryptografisch sicheren Zufallszahlengenerator erzeugen.
-- - Mindestens 256 Bit Zufallsentropie verwenden.
-- - Token nur für eine konkrete pending_action erzeugen.
-- - Token niemals aus UUID, Zeitstempel, Telefonnummer,
--   Gesprächsinhalten oder anderen vorhersagbaren Werten ableiten.
-- - Token nicht in Logs, Audit-Metadaten oder KI-Prompts schreiben.
-- - Token nur innerhalb des geschützten Backend-Ablaufs verwenden.
--
-- 22.2 SPEICHERUNG UND HMAC
--
-- - Rohes Bestätigungstoken niemals in der Datenbank speichern.
-- - HMAC-SHA-256 mit einem serverseitigen Secret verwenden.
-- - HMAC-Secret ausschließlich als geschütztes
--   Edge-Function-Secret verwalten.
-- - Schlüsselversion zur kontrollierten Rotation speichern.
-- - Keine Secrets in SQL-Dateien, Quellcode oder Logs ablegen.
-- - Der gespeicherte Nachweis muss mindestens an folgende Werte
--   kryptografisch gebunden sein:
--   action_id, session_id, identity_id, Payload-Fingerprint,
--   Ablaufzeit und Verwendungszweck.
-- - Eindeutige, längencodierte oder anderweitig eindeutig
--   kanonisierte Eingabedaten für die HMAC-Berechnung verwenden.
-- - Mehrdeutige String-Verkettungen vermeiden.
-- - Schlüsselrotation muss laufende, noch gültige Aktionen
--   kontrolliert behandeln.
--
-- 22.3 PAYLOAD-FINGERPRINT
--
-- - Payload vor der Fingerprint-Bildung serverseitig validieren.
-- - Eine definierte kanonische Darstellung verwenden.
-- - JSON-Schlüsselreihenfolge, Datentypen, Nullwerte und
--   Zahlenformate eindeutig behandeln.
-- - Fingerprint serverseitig mit SHA-256 bilden.
-- - Fingerprint nach Erstellung der Aktion unveränderlich halten.
-- - Jede inhaltliche Änderung erfordert eine neue Aktion
--   und eine neue ausdrückliche Bestätigung.
-- - Der Fingerprint ersetzt weder Berechtigungsprüfung
--   noch erneute Prüfung des Zielobjekts.
--
-- 22.4 AUSDRÜCKLICHE MÜNDLICHE BESTÄTIGUNG
--
-- - KI muss die konkrete Aktion vorlesen.
-- - Betroffenen Senior, Zielobjekt und Auswirkungen nennen,
--   soweit für die Entscheidung erforderlich.
-- - Bei Terminabsagen weiterhin ausdrücklich zwischen
--   Einzeltermin und gesamter Buchung unterscheiden.
-- - Nur eine eindeutige Zustimmung im aktuellen Gesprächskontext
--   darf als Bestätigung gelten.
-- - Unklare, widersprüchliche oder unterbrochene Antworten
--   gelten nicht als Zustimmung.
-- - Eine Zustimmung zu einer Aktion darf keine andere Aktion
--   bestätigen.
-- - Die KI darf eine fehlende Zustimmung niemals selbst ergänzen.
-- - Bei Unsicherheit erneut nachfragen oder Aktion abbrechen.
--
-- 22.5 ATOMARER TOKEN-VERBRAUCH
--
-- Vorgesehener Ablauf:
--
-- 1. Geschützte Backend-Funktion erhält Aktions-ID und Token.
-- 2. Aktion und zugehörige Session innerhalb einer Transaktion
--    laden und gegen parallele Änderungen sperren.
-- 3. Status pending, Ablaufzeit und Session-Gültigkeit prüfen.
-- 4. Identität, Empfänger und Payload-Fingerprint erneut prüfen.
-- 5. HMAC-Nachweis mit der gültigen Schlüsselversion prüfen.
-- 6. Token genau einmal verbrauchen und Aktion auf confirmed
--    setzen.
-- 7. Bestätigung und Token-Verbrauch atomar speichern.
-- 8. Bei jedem weiteren Versuch die Wiederverwendung ablehnen.
--
-- Zwei parallele Bestätigungsversuche dürfen höchstens
-- einen erfolgreichen Verbrauch bewirken.
--
-- Die Bestätigung darf nicht allein aufgrund eines zuvor
-- erfolgreichen HMAC-Vergleichs außerhalb der Transaktion
-- als verbraucht gelten.
--
-- 22.6 TRENNUNG VON BESTÄTIGUNG UND AUSFÜHRUNG
--
-- - Eine bestätigte Aktion ist noch keine ausgeführte Aktion.
-- - Vor Ausführung Session, Identität, Berechtigung,
--   Empfänger, Zielstatus und Ablaufzeit erneut prüfen.
-- - Geschäftsaktion und Statuswechsel executed atomar ausführen.
-- - Bereits verbrauchte Bestätigung nicht erneut akzeptieren.
-- - Bei einem Fehler darf keine falsche Erfolgsmeldung entstehen.
-- - Ein erneuter Aufruf muss das gespeicherte Ergebnis liefern,
--   ohne die Geschäftsaktion erneut auszuführen.
--
-- 22.7 GESPRÄCHSABBRUCH UND FEHLENDE WEBHOOKS
--
-- - Reguläres Gesprächsende widerruft die Session.
-- - Offene Aktionen dieser Session werden ungültig.
-- - Bestätigte, aber noch nicht ausgeführte Aktionen werden
--   ebenfalls abgebrochen, sofern sie nicht ausdrücklich
--   über einen gesonderten sicheren Prozess neu autorisiert werden.
-- - Ein fehlender Gesprächsende-Webhook darf die Session
--   nicht unbegrenzt aktiv lassen.
-- - Session-Ablauf und Inaktivitätsgrenzen serverseitig erzwingen.
-- - Ein serverseitiger Bereinigungsprozess muss abgelaufene
--   Sessions und Aktionen zuverlässig erkennen.
-- - Ein später eintreffender oder wiederholter Webhook darf
--   widerrufene Aktionen nicht reaktivieren.
-- - Ein neuer Anruf benötigt eine neue Session und eine
--   neue Bestätigung für eine neue Aktion.
--
-- 22.8 FEHLER, WIEDERHOLUNGEN UND AUDIT
--
-- - Falsche, abgelaufene und wiederverwendete Tokens ablehnen.
-- - Schlüsselversion und Prüfstatus kontrolliert behandeln.
-- - Keine Tokenwerte oder HMAC-Secrets protokollieren.
-- - Bestätigung, Ablehnung, Ablauf, Widerruf und Ausführung
--   mit minimalen, nicht sensitiven Audit-Daten erfassen.
-- - Audit-Ereignisse dürfen keine vollständigen Transkripte
--   oder unnötigen Pflegeinformationen enthalten.
-- - Wiederholte Provider-Webhooks idempotent behandeln.
--
-- 22.9 VERPFLICHTENDE SICHERHEITSTESTS
--
-- - Token mit korrektem Kontext.
-- - Token mit falscher action_id.
-- - Token mit falscher session_id oder identity_id.
-- - Token mit verändertem Payload-Fingerprint.
-- - Token mit abgelaufener Gültigkeit.
-- - Token mit widerrufener oder beendeter Session.
-- - Falsche Schlüsselversion.
-- - Wiederverwendung eines bereits verbrauchten Tokens.
-- - Zwei parallele Bestätigungsversuche.
-- - Zwei parallele Ausführungsversuche.
-- - Gesprächsabbruch vor der Bestätigung.
-- - Gesprächsabbruch nach Bestätigung, aber vor Ausführung.
-- - Fehlender Gesprächsende-Webhook.
-- - Wiederholter oder verspäteter Provider-Webhook.
-- - Schlüsselrotation bei noch offenen Aktionen.
-- - Fehler während Bestätigung oder Ausführung mit Rollback.
--
-- WICHTIG:
-- Dieser Abschnitt beschreibt verbindliche Anforderungen.
-- Es werden keine Tabellen, Constraints, Trigger oder
-- Funktionen angelegt oder verändert.
-- Konkrete Tokenfelder, Schlüsselverwaltung, RPCs und
-- Edge Functions benötigen eine separate technische Prüfung
-- und ausdrückliche Freigabe.
--
-- ============================================================
-- ENDE ABSCHNITT 22
-- ============================================================


-- ============================================================
-- 23. TECHNISCHE GESAMTARCHITEKTUR DER TELEFON-KI
-- ============================================================
--
-- ZIEL:
-- Eine zentrale Telefon-KI fuer Senioren, Angehoerige,
-- Helfer und Dienstleister. Die Architektur muss sicher,
-- nachvollziehbar, erweiterbar und eng mit der bestehenden
-- Alltagsnah-Plattform verbunden sein.
--
-- 23.1 ARCHITEKTURGRUNDSATZ
--
-- - Das KI-Modell ist Dialog- und Sprachschnittstelle,
--   aber keine Vertrauens- oder Berechtigungsinstanz.
-- - KI-Ausgaben gelten grundsaetzlich als nicht vertrauenswuerdig.
-- - Keine direkten Datenbankzugriffe durch das KI-Modell.
-- - Keine direkten SQL-Abfragen oder frei formulierbaren RPC-Namen
--   aus KI-Ausgaben uebernehmen.
-- - Alle Aktionen laufen ueber eine kontrollierte Backend-Schicht.
-- - Bestehende Alltagsnah-Geschaeftsregeln und Berechtigungen
--   wiederverwenden, keine parallele Geschaeftslogik aufbauen.
-- - Bei Unsicherheit, technischen Fehlern oder fehlender
--   Berechtigung gilt: keine Aktion ausfuehren.
--
-- 23.2 LOGISCHE KOMPONENTEN
--
-- A. TELEFONIEANBIETER
-- - Nimmt Anrufe entgegen und stellt die Verbindung her.
-- - Liefert verifizierbare Call- und Webhook-Metadaten.
-- - Uebermittelt Audio beziehungsweise Sprachdaten.
-- - Meldet Gespraechsende, Abbruch und Verbindungsfehler.
-- - Anbieter bleibt austauschbar; keine Anbieterbindung
--   in der Geschaeftslogik.
--
-- B. VOICE-INGRESS / EDGE FUNCTION
-- - Einziger kontrollierter Einstiegspunkt fuer Telefonie-Events.
-- - Webhook-Signatur und Zeitfenster pruefen.
-- - Replay-Schutz und Idempotenz sicherstellen.
-- - Call-ID, Provider und Ereignisstatus validieren.
-- - Session erstellen, laden, beenden oder widerrufen.
-- - Keine unvalidierten Provider-Daten an interne Funktionen geben.
--
-- C. SPRACH- UND DIALOGSCHICHT
-- - Spracheingabe in Text umwandeln (STT).
-- - Dialogkontext und erkannte Absicht verwalten.
-- - KI-Modell fuer Verstehen, Rueckfragen und Formulierungen nutzen.
-- - Antworten ueber Text-to-Speech (TTS) ausgeben.
-- - Modell und Sprachdienste austauschbar halten.
-- - Keine PINs, OTPs, Secrets oder vollstaendigen
--   Authentifizierungsnachweise an das KI-Modell uebergeben.
--
-- D. TOOL-GATEWAY / AKTIONSORCHESTRIERUNG
-- - Ausschliesslich fest definierte und typisierte Aktionen zulassen.
-- - Eingaben serverseitig validieren und normalisieren.
-- - Identitaet, Session und ausgewaehlten Empfaenger zuordnen.
-- - Berechtigungen vor jeder Aktion erneut pruefen.
-- - Pending Actions und Bestaetigungen verwalten.
-- - Idempotenz und sichere Wiederholungen sicherstellen.
-- - Keine beliebigen URLs, SQL-Befehle oder Funktionsnamen
--   aus Modellantworten ausfuehren.
--
-- E. ALLTAGNAH-BACKEND
-- - Bestehende Geschaeftsregeln fuer Anfragen, Vermittlung,
--   Buchungen und Termine verwenden.
-- - Berechtigungen und Zielobjekte serverseitig pruefen.
-- - Geschaeftsaenderungen atomar und nachvollziehbar ausfuehren.
-- - Ergebnisse strukturiert an die Dialogschicht zurueckgeben.
--
-- 23.3 VERBINDLICHER ABLAUF EINES ANRUFS
--
-- 1. Telefonieanbieter meldet eingehenden Anruf.
-- 2. Ingress prueft Signatur, Replay-Schutz und Provider-Daten.
-- 3. Neue Voice-Session wird angelegt.
-- 4. Anrufer wird ueber Telefonnummer nur vorlaeufig zugeordnet.
-- 5. Telefonnummer wird verifiziert und PIN beziehungsweise
--    definierter OTP-Fallback wird geprueft.
-- 6. Backend bestimmt Identitaet und Rolle.
-- 7. Berechtigte Empfaenger werden ermittelt.
-- 8. Bei mehreren erreichbaren Senioren fragt die KI fuer
--    jeden neuen Anruf ausdruecklich nach dem gewuenschten Senior.
-- 9. Anliegen wird verstanden und bei Bedarf vervollstaendigt.
-- 10. Backend prueft Aktion, Berechtigung und Zielobjekt.
-- 11. KI liest die konkrete geplante Aenderung vor.
-- 12. Ausdrueckliche Zustimmung wird an genau diese Aktion gebunden.
-- 13. Backend prueft Session und Berechtigung erneut.
-- 14. Bestehende Geschaeftsfunktion fuehrt die Aktion aus.
-- 15. Ergebnis wird verifiziert und dem Anrufer mitgeteilt.
-- 16. Session wird beendet oder bei Abbruch sicher widerrufen.
--
-- 23.4 ROLLEN UND BERECHTIGUNGEN
--
-- - Senioren: eigene Anliegen und eigene Termine.
-- - Angehoerige: nur ausdruecklich freigegebene Senioren
--   und die dafuer erlaubten Aktionen.
-- - Helfer: nur eigene Zuweisungen und eigene Termine.
-- - Dienstleister: nur Daten und Aktionen der eigenen Organisation
--   gemaess bestehender Organisationsberechtigung.
-- - Plattformadministration bleibt von der Telefonidentitaet
--   und normalen Rollen getrennt.
-- - Rollenbezeichnung allein ist keine Berechtigung.
-- - Jede Aktion benoetigt eine konkrete serverseitige
--   Berechtigungspruefung auf das jeweilige Zielobjekt.
--
-- 23.5 SCHNITTSTELLEN UND DATENVERTRAEGE
--
-- - Zwischen Komponenten nur definierte JSON-Datenvertraege.
-- - Pflichtfelder, Datentypen, Laengen und erlaubte Werte validieren.
-- - Unbekannte Felder und Aktionen ablehnen.
-- - Interne IDs nicht allein aufgrund einer KI-Ausgabe akzeptieren.
-- - Keine implizite Berechtigung durch einen gueltigen Session-Token.
-- - Versionierung der Schnittstellen und kontrollierte Migration.
-- - Fehlercodes muessen fuer KI und Backend eindeutig unterscheidbar
--   sein, ohne interne Sicherheitsdetails preiszugeben.
--
-- 23.6 SICHERHEIT UND SECRET-MANAGEMENT
--
-- - Provider-Secrets, HMAC-Schluessel und KI-API-Schluessel
--   ausschliesslich serverseitig verwalten.
-- - Keine Secrets im Browser, Client, Prompt oder Git-Repository.
-- - Getrennte Schluessel und Berechtigungen nach Verwendungszweck.
-- - Least Privilege fuer Edge Functions und Backend-Dienste.
-- - SECURITY DEFINER nur nach begruendeter Pruefung,
--   mit festem search_path und minimalen EXECUTE-Rechten.
-- - Keine Umgehung von RLS oder MFA durch die Telefon-KI.
-- - Telefon-Authentifizierung erzeugt keine Supabase-AAL2-Stufe.
-- - Sicherheitsrelevante Fehler muessen fail-closed behandelt werden.
--
-- 23.7 DATENSCHUTZ UND SPRACHDATEN
--
-- - Nur Daten an Sprach- und KI-Dienste uebermitteln,
--   die fuer den konkreten Dialog erforderlich sind.
-- - Keine vollstaendigen Pflegeakten oder unnoetigen
--   personenbezogenen Daten in Prompts laden.
-- - Audioaufzeichnung und Transkriptspeicherung nur nach
--   gesonderter Datenschutz- und Rechtspruefung.
-- - Aufbewahrungsfristen und Loeschprozesse definieren.
-- - Logs und Metriken duerfen keine PINs, OTPs, Secrets,
--   vollstaendigen Transkripte oder unnoetigen Gesundheitsdaten
--   enthalten.
-- - Auftragsverarbeitung, Speicherorte, Drittlandtransfers
--   und Anbieterbedingungen vor Produktivbetrieb pruefen.
--
-- 23.8 FEHLERBEHANDLUNG UND VERFUEGBARKEIT
--
-- - Timeout und begrenzte Wiederholungen fuer externe Dienste.
-- - Keine unkontrollierten parallelen Aktionsausfuehrungen.
-- - Bei Ausfall von KI, Telefonie oder Backend keine
--   unbestaetigten Aktionen ausfuehren.
-- - Bei unklarem Ausfuehrungsergebnis zuerst den gespeicherten
--   Aktionsstatus pruefen, nicht blind erneut ausfuehren.
-- - Gespraech bei sicherheitsrelevanten Fehlern abbrechen
--   oder an einen definierten menschlichen Kontakt verweisen.
-- - Session-Ablauf unabhaengig von Provider-Webhooks erzwingen.
--
-- 23.9 MONITORING UND AUDIT
--
-- - Technische Ereignisse mit Korrelations-ID erfassen.
-- - Provider-Call-ID, Session-ID und Action-ID nachvollziehbar
--   miteinander verknuepfen.
-- - Fehlerquoten, Antwortzeiten und Abbruchraten messen.
-- - Sicherheitsereignisse und Berechtigungsablehnungen erfassen.
-- - Keine vertraulichen Gespraechsinhalte als Standardmetrik.
-- - Audit-Daten gegen nachtraegliche Manipulation schuetzen.
--
-- 23.10 TESTS UND EINFUEHRUNGSREIHENFOLGE
--
-- PHASE 1:
-- - Senioren-Anruf entgegennehmen.
-- - Telefonidentitaet verifizieren.
-- - Anliegen aufnehmen und Rueckfragen stellen.
-- - Eine vollstaendige care_request fuer den richtigen
--   bestehenden care_recipient anlegen.
-- - Ergebnis in der Alltagsnah-Plattform sichtbar machen.
--
-- PHASE 2:
-- - Angehoerige mit mehreren Senioren.
-- - Explizite Empfaengerauswahl pro Anruf.
-- - Statusabfragen und Berechtigungspruefungen.
--
-- PHASE 3:
-- - Termin- und Buchungsverwaltung.
-- - Absagen und Verschieben mit Aktionsbestaetigung.
-- - Helfer- und Dienstleisterfunktionen.
--
-- Vor jeder Phase: Rechte-, Sicherheits-, Parallelitaets-,
-- Datenschutz- und Fehlerfalltests.
--
-- 23.11 OFFENE TECHNISCHE ENTSCHEIDUNGEN
--
-- - Telefonieanbieter und Webhook-Verfahren.
-- - STT-, TTS- und KI-Modellanbieter.
-- - Echtzeit-Sprachverarbeitung versus getrennte STT/LLM/TTS.
-- - Konkrete Edge-Function-Aufteilung.
-- - Tool-Gateway-Vertraege und RPC-Schnittstellen.
-- - Timeout-, Session- und Aufbewahrungswerte.
-- - Datenschutzrechtliche Freigabe und Anbieterpruefung.
--
-- WICHTIG:
-- Dieser Abschnitt ist eine Architekturvorgabe und kein
-- Implementierungsauftrag.
-- Es werden keine Tabellen, Funktionen, Trigger, Policies,
-- Edge Functions, n8n-Workflows oder Provider-Verbindungen
-- angelegt oder veraendert.
-- Anbieterwahl und konkrete Implementierung erfolgen erst
-- nach gesonderter technischer Pruefung und Freigabe.
--
-- ============================================================
-- ENDE ABSCHNITT 23
-- ============================================================


-- ============================================================
-- 24. VERBINDLICHER TOOL-KATALOG UND SCHNITTSTELLENVERTRAEGE
-- ============================================================
--
-- ZIEL:
-- Die Telefon-KI darf ausschliesslich fest definierte,
-- serverseitig registrierte Aktionen verwenden.
-- Dieser Katalog beschreibt die erlaubten fachlichen Aktionen.
-- Er ist keine Freigabe zur direkten Implementierung.
--
-- 24.1 ALLGEMEINE REGELN FUER ALLE TOOLS
--
-- - Jedes Tool besitzt einen festen Namen und ein festes Schema.
-- - Unbekannte Tool-Namen werden abgelehnt.
-- - Keine dynamischen SQL-Befehle oder RPC-Namen aus KI-Ausgaben.
-- - Keine frei waehlbaren Tabellen, Spalten oder Datenbankpfade.
-- - Eingaben serverseitig auf Typ, Format, Laenge und Wertebereich
--   pruefen.
-- - Identitaet und Session ausschliesslich aus dem
--   authentifizierten Backend-Kontext beziehen.
-- - identity_id, session_id und Berechtigungen nicht aus
--   untrusted KI-Parametern uebernehmen.
-- - Empfaenger und Zielobjekte serverseitig aufloesen.
-- - IDs aus KI-Ausgaben sind lediglich Suchhinweise und
--   niemals ein Berechtigungsnachweis.
-- - Vor jeder schreibenden Aktion Berechtigung und Zielstatus
--   erneut pruefen.
-- - Jede schreibende Aktion benoetigt eine pending_action
--   und die Bestaetigungsregeln aus Abschnitt 22.
-- - Jeder Aufruf muss eine Korrelations-ID erhalten.
-- - Wiederholungen muessen idempotent behandelt werden.
-- - Fehler duerfen keine internen Secrets oder vertraulichen
--   Daten offenlegen.
--
-- 24.2 EINHEITLICHER AUFRUFVERTRAG
--
-- Jedes Tool erhaelt einen serverseitig erzeugten Kontext:
--
-- - voice_session_id
-- - authenticated_identity_id
-- - authenticated_role
-- - selected_recipient_id, sofern erforderlich
-- - provider_call_id
-- - correlation_id
-- - request_timestamp
--
-- Diese Kontextwerte werden nicht vom Sprachmodell festgelegt.
--
-- Tool-Eingaben enthalten nur die fachlich notwendigen Parameter.
-- Tool-Ausgaben enthalten:
--
-- - success: bool
-- - result_code: definierter maschinenlesbarer Status
-- - user_message: fuer die Dialogschicht geeignete Antwort
-- - data: minimales, rollenbezogenes Ergebnis
-- - action_id: nur bei einer angelegten schreibenden Aktion
-- - requires_confirmation: bool
--
-- Keine Ausgabe darf mehr Daten enthalten als fuer den
-- konkreten Dialog und die Berechtigung erforderlich sind.
--
-- 24.3 LESENDE TOOLS
--
-- A. voice_get_requests
--
-- Zweck:
-- Eigene oder ausdruecklich freigegebene Anliegen abfragen.
--
-- Parameter:
-- - recipient_id optional, falls die Rolle dies erlaubt
-- - status_filter optional, nur definierte Statuswerte
-- - limit mit serverseitiger Obergrenze
--
-- Rechte:
-- - Senior: eigene Anliegen.
-- - Angehoerige: Anliegen eines ausgewaehlten Seniors
--   mit gueltiger Leseberechtigung.
-- - Helfer: nur ausdruecklich freigegebene, fuer den Einsatz
--   erforderliche Informationen.
-- - Dienstleister: nur eigene zulaessige Vermittlungsdaten.
--
-- Keine unbeschraenkte Abfrage fremder Anliegen.
--
-- B. voice_get_bookings
--
-- Zweck:
-- Buchungen und deren Status abfragen.
--
-- Parameter:
-- - recipient_id optional
-- - booking_id optional
-- - status_filter optional
--
-- Rechte:
-- Nur eigene oder ausdruecklich verwaltbare Buchungen.
-- Helfer erhalten keine allgemeine Einsicht in private
-- Buchungsdaten ausserhalb ihrer Zuweisung.
--
-- C. voice_get_appointments
--
-- Zweck:
-- Termine und Terminstatus abfragen.
--
-- Parameter:
-- - recipient_id optional
-- - date_from optional
-- - date_to optional
-- - appointment_id optional
--
-- Rechte:
-- - Senior: eigene Termine.
-- - Angehoerige: Termine des ausgewaehlten berechtigten Seniors.
-- - Helfer: nur eigene zugewiesene Termine.
-- - Dienstleister: nur Termine im eigenen Organisationsbereich,
--   soweit bestehende Organisationsrechte dies erlauben.
--
-- D. voice_get_matching_status
--
-- Zweck:
-- Vermittlungsstatus eines Anliegens erklaeren.
--
-- Parameter:
-- - care_request_id
--
-- Rechte:
-- Nur bei bestehender Berechtigung fuer das konkrete Anliegen.
-- Keine Offenlegung fremder Helfer- oder Organisationsdaten.
--
-- Ausgabe:
-- Nur fachlich erforderlicher Status, zum Beispiel
-- unmatched, offered, accepted, no_match oder cancelled,
-- sowie eine datensparsame Erklaerung.
--
-- 24.4 SCHREIBENDE TOOLS FUER ANLIEGEN
--
-- A. voice_create_request
--
-- Zweck:
-- Ein neues Alltagsnah-Anliegen anlegen.
--
-- Parameter:
-- - recipient_id
-- - description
-- - category_id, sofern sicher bestimmbar
-- - preferred_date
-- - time_from und time_to, sofern bekannt
-- - duration_minutes, sofern bekannt
-- - frequency, sofern bekannt
-- - requirements
--
-- Regeln:
-- - Pflichtangaben und Vollstaendigkeit serverseitig pruefen.
-- - Fehlende Angaben durch Rueckfragen ergaenzen.
-- - Antragsteller und Beziehung zum Senior korrekt zuordnen.
-- - Keine automatische Auswahl eines Seniors bei Mehrdeutigkeit.
-- - Quelle eindeutig als voice kennzeichnen.
-- - Keine automatische Vermittlung vor den bestehenden
--   Vollstaendigkeits- und Bestaetigungsregeln.
-- - Vor dem Anlegen die zusammengefassten Angaben vorlesen
--   und ausdruecklich bestaetigen lassen.
-- - Idempotenz gegen doppelte Anrufe und Webhook-Wiederholungen.
--
-- B. voice_cancel_request
--
-- Zweck:
-- Ein bestehendes Anliegen stornieren.
--
-- Parameter:
-- - care_request_id
-- - cancellation_reason optional
--
-- Regeln:
-- - Berechtigung und aktuellen Status pruefen.
-- - Bereits abgeschlossene oder nicht stornierbare Vorgänge
--   gemaess bestehenden Geschaeftsregeln ablehnen.
-- - Auswirkungen auf Angebote und Vermittlung beruecksichtigen.
-- - Konkrete Stornierung vorlesen und bestaetigen lassen.
-- - Keine automatische Stornierung verwandter Buchungen
--   oder Termine ohne gesonderte fachliche Regel und Zustimmung.
--
-- 24.5 SCHREIBENDE TOOLS FUER BUCHUNGEN UND TERMINE
--
-- A. voice_cancel_booking
--
-- Zweck:
-- Eine gesamte Buchung einschliesslich zugehoeriger Termine
-- stornieren, sofern die bestehenden Geschaeftsregeln dies erlauben.
--
-- Parameter:
-- - booking_id
-- - cancellation_reason optional
--
-- Regeln:
-- - Alle betroffenen Termine und Auswirkungen ermitteln.
-- - Anzahl und Zeitraum der betroffenen Termine nennen.
-- - Gesamte Buchung eindeutig von Einzeltermin unterscheiden.
-- - Ausdrueckliche Bestaetigung fuer die gesamte Buchung verlangen.
-- - Keine Teilstornierung als Gesamtstornierung interpretieren.
--
-- B. voice_cancel_appointment
--
-- Zweck:
-- Einen einzelnen Termin stornieren.
--
-- Parameter:
-- - appointment_id
-- - cancellation_reason optional
--
-- Regeln:
-- - Einzeltermin und zugehoerige Buchung eindeutig identifizieren.
-- - Bei Unklarheit fragen, ob nur der Einzeltermin oder
--   die gesamte Buchung storniert werden soll.
-- - Bei Wahl der Gesamtbuchung den gesonderten Ablauf
--   voice_cancel_booking verwenden.
-- - Keine stillschweigende Ausweitung des Stornierungsumfangs.
--
-- C. voice_reschedule_appointment
--
-- Zweck:
-- Einen einzelnen Termin verschieben.
--
-- Parameter:
-- - appointment_id
-- - new_date
-- - new_time_from
-- - new_time_to
-- - reason optional
--
-- Regeln:
-- - Berechtigung und aktuelle Zuweisung erneut pruefen.
-- - Verfuegbarkeit und Konflikte serverseitig pruefen.
-- - Bei Helfern ausschliesslich eigene zugewiesene Termine.
-- - Bei Dienstleistern nur innerhalb der eigenen Organisation
--   und der bestehenden Organisationsberechtigung.
-- - Alten und neuen Termin vorlesen.
-- - Ausdrueckliche Bestaetigung verlangen.
-- - Terminverschiebung atomar ausfuehren.
--
-- 24.6 ANGEBOTS- UND BUCHUNGSENTSCHEIDUNGEN
--
-- A. voice_respond_to_offer
--
-- Zweck:
-- Auf ein konkretes Vermittlungsangebot reagieren.
--
-- Parameter:
-- - offer_id
-- - response: accept oder decline
--
-- Rechte:
-- Nur die fuer dieses Angebot berechtigte Person beziehungsweise
-- Organisation gemaess bestehendem Vermittlungsmodell.
--
-- Regeln:
-- - Angebot und aktuellen Status erneut pruefen.
-- - Keine Annahme oder Ablehnung allein durch KI-Interpretation.
-- - Entscheidung vorlesen und ausdruecklich bestaetigen lassen.
-- - Abgelaufene oder bereits beantwortete Angebote ablehnen.
-- - Bestehende Matching- und Transaktionslogik verwenden.
--
-- B. voice_respond_to_booking
--
-- Zweck:
-- Auf eine konkrete Buchungsentscheidung reagieren,
-- sofern das bestehende Buchungsmodell dies vorsieht.
--
-- Parameter:
-- - booking_id
-- - response aus einer fest definierten Werteliste
--
-- Regeln:
-- - Erlaubte Antworten und Rollenrechte muessen vor
--   Implementierung anhand des bestehenden Buchungsmodells
--   verbindlich festgelegt werden.
-- - Keine erfundenen Statusuebergaenge.
-- - Keine automatische Annahme oder Ablehnung.
-- - Vor Ausfuehrung ausdrueckliche Bestaetigung verlangen.
--
-- 24.7 ROLLEN- UND AKTIONSGRENZEN
--
-- Senior:
-- - Eigene Anliegen lesen und anlegen.
-- - Eigene Anliegen nach geltenden Regeln stornieren.
-- - Eigene Buchungen und Termine abfragen.
-- - Eigene Termine nach geltenden Regeln absagen oder verschieben.
--
-- Angehoerige:
-- - Nur explizit freigegebene Senioren verwalten.
-- - Bei mehreren berechtigten Senioren in jedem neuen Anruf
--   den gewuenschten Senior ausdruecklich erfragen.
-- - Keine automatische Uebernahme des zuletzt ausgewaehlten Seniors.
-- - Aktionen nur entsprechend der konkreten recipient_access-
--   Berechtigung ausfuehren.
--
-- Helfer:
-- - Eigene zugewiesene Termine und Einsaetze abfragen.
-- - Eigene zugewiesene Termine nach geltenden Regeln absagen
--   oder verschieben.
-- - Keine Termine anderer Helfer veraendern.
-- - Keine fremden Buchungen oder Vermittlungsentscheidungen
--   verwalten.
--
-- Dienstleister:
-- - Nur Angebote, Buchungen und Termine der eigenen Organisation.
-- - Organisationsmitgliedschaft und konkrete Organisationsrechte
--   bei jeder Aktion pruefen.
-- - Keine organisationsuebergreifenden Datenzugriffe.
--
-- Plattformadministration:
-- - Nicht automatisch aus einer Telefonidentitaet ableiten.
-- - Separate Authentifizierung und gesonderte Freigabe erforderlich.
--
-- 24.8 EINHEITLICHE FEHLER- UND STATUSCODES
--
-- Mindestens folgende Result-Codes vorsehen:
--
-- - success
-- - invalid_input
-- - unauthenticated
-- - session_expired
-- - session_revoked
-- - recipient_required
-- - recipient_not_authorized
-- - action_not_authorized
-- - target_not_found
-- - target_not_accessible
-- - invalid_status
-- - confirmation_required
-- - confirmation_invalid
-- - action_expired
-- - conflict
-- - already_processed
-- - temporarily_unavailable
-- - internal_error
--
-- Fehlertexte fuer Anrufer duerfen keine internen
-- Berechtigungsdetails, IDs oder Sicherheitsmechanismen offenlegen.
--
-- 24.9 TECHNISCHE DURCHSETZUNG
--
-- - Tool-Registry serverseitig als Allowlist definieren.
-- - JSON-Schemas versionieren und streng validieren.
-- - Tool-Aufrufe niemals direkt aus dem Modell an Datenbank-
--   oder Provider-Schnittstellen durchreichen.
-- - Lesende und schreibende Tools technisch getrennt behandeln.
-- - Schreibende Tools erzeugen zuerst eine pending_action.
-- - Bestaetigung und Ausfuehrung ueber die geschuetzten
--   Backend-Funktionen aus Abschnitt 22.
-- - Geschaeftsaktionen muessen die bestehenden Alltagsnah-
--   Berechtigungs- und Statusregeln wiederverwenden.
-- - Kein direkter Zugriff auf Tabellen durch die KI.
-- - Keine Umgehung von RLS, MFA oder Organisationsgrenzen.
-- - Service-Rollen nur in eng begrenzten serverseitigen
--   Funktionen und niemals im Sprachmodell verwenden.
--
-- 24.10 VERPFLICHTENDE TESTS
--
-- - Jede Aktion mit jeder Rolle positiv und negativ testen.
-- - Fremde recipient_id und fremde Zielobjekte testen.
-- - Mehrere Senioren bei einem Angehoerigen testen.
-- - Helferzugriff auf Termine anderer Helfer verhindern.
-- - Organisationsgrenzen fuer Dienstleister pruefen.
-- - Abgelaufene und bereits beantwortete Angebote pruefen.
-- - Einzeltermin- und Gesamtbuchungsstornierung unterscheiden.
-- - Verschiebung bei Verfuegbarkeitskonflikten verhindern.
-- - Doppelte Tool-Aufrufe und parallele Requests testen.
-- - KI-Manipulation durch ungueltige Tool-Parameter testen.
-- - Unbekannte Tool-Namen und zusaetzliche Parameter ablehnen.
-- - Backend-Ausfall und unklare Ausfuehrungsergebnisse testen.
--
-- WICHTIG:
-- Die Tool-Namen sind ein fachlicher Entwurf und noch keine
-- vorhandenen RPCs oder Edge-Function-Endpunkte.
-- Vor Implementierung muss jedes Tool gegen das tatsaechlich
-- vorhandene Schema und die vorhandenen Geschaeftsfunktionen
-- abgeglichen werden.
-- Insbesondere voice_respond_to_booking darf erst umgesetzt
-- werden, wenn die erlaubten Statusuebergaenge im bestehenden
-- Buchungsmodell eindeutig belegt sind.
--
-- Dieser Abschnitt legt keine Tabellen, Funktionen, Trigger,
-- Policies, Edge Functions oder n8n-Workflows an.
--
-- ============================================================
-- ENDE ABSCHNITT 24
-- ============================================================

