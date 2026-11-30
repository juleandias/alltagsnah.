-- ============================================================
-- ALLTAG SNAH: TELEFON-AUTHENTIFIZIERUNG MVP
-- VERSION 2
-- STATUS: LOKALER ENTWURF – NICHT AUSFÜHREN
-- ============================================================
--
-- Keine Migration. Keine Datenbankänderung.
--
-- GRUNDSÄTZE:
-- - Telefonnummer allein authentifiziert niemals eine Person.
-- - Eine Telefonnummer kann mehreren Personen zugeordnet sein.
-- - Eine Person kann mehrere Telefonnummern besitzen.
-- - Jede Person hat eine eigene PIN.
-- - PIN und OTP werden niemals im Klartext gespeichert.
-- - Telefon-Sitzungen erzeugen keine Supabase-AAL2-Authentifizierung.
-- - Bestehende TOTP-MFA bleibt unverändert.
-- - Jede Sitzung gehört zu genau einem Telefonanruf.
-- - Eine Seniorenauswahl wird nie in einen neuen Anruf übernommen.
-- - Berechtigungen werden bei jeder Aktion erneut geprüft.
--
-- IDENTITÄTSMODELL:
-- 1. Personen mit App-Konto: profiles.id
-- 2. Senioren ohne App-Konto: care_recipients.id
--
-- WICHTIG:
-- Ein Senior mit App-Konto wird über sein Profil identifiziert.
-- care_recipients.self_user_id dient zur Zuordnung und Prüfung.
-- Eine doppelte Telefonidentität für dieselbe Person ist zu verhindern.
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
'Telefonidentitäten. Genau ein Profil oder ein Senior ohne App-Konto pro Identität.';

-- ============================================================
-- 2. VOICE_PHONE_NUMBERS
-- ============================================================

CREATE TABLE public.voice_phone_numbers (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    phone_e164 text NOT NULL UNIQUE,

    -- Bestätigt ausschließlich den Besitz/Zugriff auf die Nummer.
    -- Bestätigt NICHT automatisch die Identität einer Person.
    verified_at timestamptz,

    is_active boolean NOT NULL DEFAULT true,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_phone_e164_format
        CHECK (phone_e164 ~ '^\+[1-9][0-9]{7,14}$')
);

COMMENT ON TABLE public.voice_phone_numbers IS
'Telefonnummern im E.164-Format. verified_at bestätigt nur Nummernbesitz.';

-- ============================================================
-- 3. VOICE_IDENTITY_PHONES
-- ============================================================

CREATE TABLE public.voice_identity_phones (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    phone_number_id uuid NOT NULL
        REFERENCES public.voice_phone_numbers(id) ON DELETE CASCADE,

    is_primary boolean NOT NULL DEFAULT false,

    is_active boolean NOT NULL DEFAULT true,

    linked_at timestamptz NOT NULL DEFAULT now(),

    deactivated_at timestamptz,

    CONSTRAINT voice_identity_phone_unique
        UNIQUE (identity_id, phone_number_id),

    CONSTRAINT voice_identity_phone_deactivation_check
        CHECK (
            (is_active = true AND deactivated_at IS NULL)
            OR
            (is_active = false AND deactivated_at IS NOT NULL)
        )
);

CREATE INDEX voice_identity_phones_phone_idx
    ON public.voice_identity_phones(phone_number_id);

CREATE UNIQUE INDEX voice_identity_one_primary_phone_idx
    ON public.voice_identity_phones(identity_id)
    WHERE is_primary = true AND is_active = true;

CREATE INDEX voice_identity_phones_active_idx
    ON public.voice_identity_phones(identity_id, phone_number_id)
    WHERE is_active = true;

COMMENT ON TABLE public.voice_identity_phones IS
'Viele-zu-viele-Verknüpfung. Gemeinsame Haushaltsnummern sind ausdrücklich möglich.';

-- ============================================================
-- 4. VOICE_PIN_CREDENTIALS
-- ============================================================

CREATE TABLE public.voice_pin_credentials (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL UNIQUE
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    -- Argon2id-Hash im geeigneten PHC-Format.
    -- Kein Klartext und keine einfache SHA-256-Prüfung.
    pin_hash text NOT NULL,

    -- Version des serverseitigen Pepper-Schlüssels.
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
'PIN-Zugangsdaten. Argon2id und Pepper-Verarbeitung ausschließlich serverseitig.';

-- PIN-Sicherheitsvorgaben:
-- - Argon2id mit geeigneten Parametern.
-- - Pepper aus Secret Manager / Serverumgebung.
-- - Pepper niemals in SQL, Datenbank oder Logs hinterlegen.
-- - Hash inklusive Algorithmusparametern speichern.
-- - Versuche begrenzen und Sperrzeiten serverseitig durchsetzen.
-- - PIN-Änderung nur nach erneuter Authentifizierung.
-- - PIN-Wiederherstellung ausschließlich über abgesicherten OTP-Prozess.

-- ============================================================
-- 5. VOICE_OTP_CHALLENGES
-- ============================================================

CREATE TABLE public.voice_otp_challenges (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    phone_number_id uuid NOT NULL
        REFERENCES public.voice_phone_numbers(id) ON DELETE CASCADE,

    identity_id uuid NOT NULL
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    purpose text NOT NULL,

    -- HMAC-SHA256 über Challenge-ID, Identität, Nummer,
    -- Verwendungszweck und OTP mit geheimem Servers chlüssel.
    -- Kein einfacher Hash eines sechsstelligen Codes.
    code_mac text NOT NULL,

    mac_key_version text NOT NULL,

    expires_at timestamptz NOT NULL,

    failed_attempts integer NOT NULL DEFAULT 0,

    consumed_at timestamptz,

    created_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_otp_purpose_check
        CHECK (purpose IN ('phone_verification', 'pin_recovery')),

    CONSTRAINT voice_otp_failed_attempts_check
        CHECK (failed_attempts BETWEEN 0 AND 5),

    CONSTRAINT voice_otp_expiry_check
        CHECK (expires_at > created_at)
);

CREATE INDEX voice_otp_phone_created_idx
    ON public.voice_otp_challenges(phone_number_id, created_at DESC);

CREATE INDEX voice_otp_identity_created_idx
    ON public.voice_otp_challenges(identity_id, created_at DESC);

COMMENT ON TABLE public.voice_otp_challenges IS
'Einmalcodes für Nummernverifikation und PIN-Wiederherstellung.';

-- OTP-Sicherheitsvorgaben:
-- - Kryptografisch zufällig erzeugen.
-- - HMAC mit geheimem Servers chlüssel statt einfachem PIN/OTP-Hash.
-- - Challenge-ID und Verwendungszweck in MAC-Berechnung einbeziehen.
-- - Kurze Gültigkeit.
-- - Maximal fünf Fehlversuche.
-- - Einmalige Verwendung und atomarer Verbrauch.
-- - Versand- und Anforderungsrate begrenzen.
-- - Codes niemals protokollieren.
-- - Recovery nur für bereits zugeordnete Identitäten.
-- - Verifikation einer Nummer bestätigt nicht die Identität
--   weiterer Personen, die dieselbe Nummer verwenden.

-- ============================================================
-- 6. VOICE_SESSIONS
-- ============================================================

CREATE TABLE public.voice_sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid NOT NULL
        REFERENCES public.voice_identities(id) ON DELETE CASCADE,

    phone_number_id uuid NOT NULL
        REFERENCES public.voice_phone_numbers(id) ON DELETE RESTRICT,

    -- Telefonieanbieter und dessen eindeutige Anruf-ID.
    telephony_provider text NOT NULL,

    provider_call_id text NOT NULL,

    -- Hash eines kryptografisch zufälligen Sitzungstokens.
    session_token_hash text NOT NULL UNIQUE,

    -- Nur innerhalb dieses einzelnen Anrufs gültig.
    -- Muss bei jedem neuen Anruf erneut abgefragt werden.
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

    -- Die verwendete Telefonnummer muss dieser Identität
    -- tatsächlich zugeordnet sein.
    CONSTRAINT voice_session_identity_phone_fk
        FOREIGN KEY (identity_id, phone_number_id)
        REFERENCES public.voice_identity_phones(identity_id, phone_number_id)
        ON DELETE RESTRICT
);

CREATE INDEX voice_sessions_identity_idx
    ON public.voice_sessions(identity_id, expires_at);

CREATE INDEX voice_sessions_phone_idx
    ON public.voice_sessions(phone_number_id, created_at DESC);

CREATE INDEX voice_sessions_active_idx
    ON public.voice_sessions(expires_at)
    WHERE revoked_at IS NULL AND call_ended_at IS NULL;

COMMENT ON TABLE public.voice_sessions IS
'Eine Sitzung pro Telefonanruf. Keine Wiederverwendung über mehrere Anrufe.';

-- Sitzungsregeln:
-- - Bei jedem neuen Anruf eine neue Sitzung erzeugen.
-- - provider_call_id muss vom Telefonieanbieter stammen.
-- - Identität und Telefonnummer serverseitig abgleichen.
-- - Nummernverknüpfung muss aktiv sein.
-- - Identität und Telefonnummer müssen aktiv/verifiziert sein.
-- - Sitzungstoken nur gehasht speichern.
-- - Kurze absolute und inaktive Laufzeit.
-- - Jede Aktion prüft Sitzung, Identität und Berechtigung erneut.
-- - selected_recipient_id zu Beginn immer NULL.
-- - Bei mehreren berechtigten Senioren immer nachfragen.
-- - Auswahl nur für den aktuellen Anruf speichern.
-- - Bei Gesprächsende Auswahl löschen, Sitzung widerrufen.
-- - Keine Sitzung als Supabase JWT oder AAL2 ausgeben.

-- ============================================================
-- 7. VOICE_AUDIT_EVENTS
-- ============================================================

CREATE TABLE public.voice_audit_events (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    identity_id uuid
        REFERENCES public.voice_identities(id) ON DELETE SET NULL,

    session_id uuid
        REFERENCES public.voice_sessions(id) ON DELETE SET NULL,

    recipient_id uuid
        REFERENCES public.care_recipients(id) ON DELETE SET NULL,

    care_request_id uuid
        REFERENCES public.care_requests(id) ON DELETE SET NULL,

    action text NOT NULL,

    outcome text NOT NULL,

    -- Nur nicht-sensitive Zusatzinformationen.
    -- Keine PINs, OTPs, Sitzungstoken oder vollständigen Gesprächsinhalte.
    metadata jsonb NOT NULL DEFAULT '{}'::jsonb,

    occurred_at timestamptz NOT NULL DEFAULT now(),

    CONSTRAINT voice_audit_action_check
        CHECK (length(trim(action)) > 0),

    CONSTRAINT voice_audit_outcome_check
        CHECK (outcome IN ('success', 'denied', 'failure', 'blocked'))
);

CREATE INDEX voice_audit_identity_time_idx
    ON public.voice_audit_events(identity_id, occurred_at DESC);

CREATE INDEX voice_audit_session_time_idx
    ON public.voice_audit_events(session_id, occurred_at DESC);

CREATE INDEX voice_audit_request_idx
    ON public.voice_audit_events(care_request_id)
    WHERE care_request_id IS NOT NULL;

COMMENT ON TABLE public.voice_audit_events IS
'Audit-Spur für Telefonaktionen. Keine gefälschte Supabase-Benutzeridentität.';

-- ============================================================
-- 8. ROW LEVEL SECURITY UND GRANTS
-- ============================================================

-- Alle Tabellen erhalten RLS.
-- Keine Policies für anon oder authenticated.
-- Der Zugriff erfolgt später ausschließlich über geprüfte
-- serverseitige Funktionen mit minimal erforderlichen Rechten.

ALTER TABLE public.voice_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_phone_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_identity_phones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_pin_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_otp_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voice_audit_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
    public.voice_identities,
    public.voice_phone_numbers,
    public.voice_identity_phones,
    public.voice_pin_credentials,
    public.voice_otp_challenges,
    public.voice_sessions,
    public.voice_audit_events
FROM PUBLIC, anon, authenticated;

-- Service Role ist für die spätere serverseitige Implementierung
-- vorgesehen. Auch hier müssen Funktionen und Anwendungscode
-- Identität, Berechtigung und Eingaben konsequent prüfen.
GRANT ALL ON TABLE
    public.voice_identities,
    public.voice_phone_numbers,
    public.voice_identity_phones,
    public.voice_pin_credentials,
    public.voice_otp_challenges,
    public.voice_sessions,
    public.voice_audit_events
TO service_role;

-- ============================================================
-- 9. ZWINGENDE SERVERSEITIGE REGELN
-- ============================================================

-- IDENTITÄT:
--
-- A) Profilidentität:
--    voice_identities.profile_id = profiles.id
--
-- B) Senior ohne App-Konto:
--    voice_identities.recipient_id = care_recipients.id
--
-- C) Wenn care_recipients.self_user_id gesetzt ist:
--    keine zusätzliche recipient_id-Telefonidentität anlegen.
--    Stattdessen das zugehörige Profil verwenden.
--
-- D) Profilkonto und Seniorenzuordnung müssen bei Registrierung
--    in einer serverseitigen Transaktion geprüft werden.
--
-- TELEFONNUMMER:
--
-- A) Besitz einer Nummer per OTP bestätigen.
-- B) Identität separat authentifizieren.
-- C) Erst danach die Zuordnung identity_id <-> phone_number_id
--    freigeben.
-- D) Eine gemeinsam genutzte Nummer darf mehreren Identitäten
--    zugeordnet werden.
-- E) Die Zuordnung einer weiteren Person erfordert deren eigene
--    Authentifizierung und darf nicht aus Nummernbesitz folgen.
--
-- FAMILIENZUGRIFF:
--
-- A) Anrufer zuerst als Person authentifizieren.
-- B) Berechtigte Senioren über recipient_access ermitteln.
-- C) permission = 'manage' für anforderungsrelevante Aktionen prüfen.
-- D) Bei mehreren Senioren immer aktiv nachfragen.
-- E) Auch bei bereits bekannter Auswahl im aktuellen Anruf
--    die Berechtigung bei jeder Aktion erneut prüfen.
--
-- SENIORENZUGRIFF:
--
-- A) self_user_id und Profilzuordnung prüfen.
-- B) Bei Senioren ohne App-Konto die explizite Identitätszuordnung
--    prüfen.
-- C) Keine Berechtigung allein aus Telefonnummer oder Anrufer-ID
--    ableiten.
--
-- REQUEST-ERSTELLUNG:
--
-- A) Eigene serverseitige Voice-Request-Funktion entwickeln.
-- B) Bestehende create_care_request()-Funktion nicht ungeprüft
--    für Telefonidentitäten wiederverwenden.
-- C) Idempotency-Key aus Telefonanbieter, Anruf-ID und
--    Request-Operation bilden.
-- D) source = 'voice' verwenden.
-- E) Bestehende care_request_is_complete()- und Matching-Guards
--    erhalten.
-- F) Unvollständige Anfragen dürfen gespeichert, aber nicht
--    ungeprüft vermittelt werden.
-- G) Keine auth.uid()-Identität vortäuschen.
--
-- AUDIT:
--
-- A) Telefonaktionen mit eigener voice_identity protokollieren.
-- B) Bestehende log_audit()-Funktion nicht mit einer erfundenen
--    auth.uid()-Identität aufrufen.
-- C) Keine Zugangsdaten oder Gesprächsgeheimnisse protokollieren.
--
-- ============================================================
-- 10. NOCH NICHT IMPLEMENTIERT
-- ============================================================

-- Vor einer echten Migration und Produktivnutzung zwingend:
--
-- 1. Serverfunktionen für Registrierung und Identitätszuordnung.
-- 2. PIN-Erzeugung, Argon2id, Pepper und Prüfung.
-- 3. Lockout, Rate-Limiting und Missbrauchserkennung.
-- 4. OTP-Erzeugung, HMAC, Versand und atomaren Verbrauch.
-- 5. Nummernverifikation und sichere Wiederherstellung.
-- 6. Telefonieanbieter-Webhook-Signaturprüfung.
-- 7. Schutz vor Replay und doppelten Telefonanbieter-Events.
-- 8. Sitzungsbeginn, Verlängerung und Widerruf.
-- 9. Berechtigungsprüfung für jeden Senior und jede Aktion.
-- 10. Sichere Voice-Request-Erstellung mit Idempotenz.
-- 11. Lösch-, Sperr- und Wiederherstellungsprozesse.
-- 12. Tests für gemeinsam genutzte Telefonnummern.
-- 13. Tests für mehrere Senioren pro Familienmitglied.
-- 14. Tests für parallele Anrufe und wiederholte Webhooks.
-- 15. Datenschutz, Aufbewahrung und Löschfristen prüfen.
-- 16. Sicherheitsreview der SECURITY DEFINER-Funktionen.
--
-- WICHTIG:
-- Dieser Entwurf ist keine produktionsreife Migration.
-- Es fehlen bewusst die ausführbaren Authentifizierungs-
-- und Geschäftslogikfunktionen.
--
-- ============================================================
-- ENDE VERSION 2
-- ============================================================
