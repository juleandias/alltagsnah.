# Alltagsnah – Voice-Plattform V5
## Fachliches und technisches Gesamtkonzept

**Status:** Konzeptentwurf – nicht produktiv, nicht migriert  
**Version:** 5.0  
**Stand:** 30.11.2026  
**Ausgangsbasis:** Voice-Plattform V4 sowie read-only geprüfte lokale Supabase-Struktur, Constraints, RLS-Policies und Funktionsrechte.

> **Wichtiger Hinweis:** Diese Datei ist ausschließlich ein Konzept. Sie enthält keine ausführbare Datenbankmigration. Tabellen, Funktionen, Trigger, Policies, Edge Functions, n8n-Workflows oder Provider-Konfigurationen werden hierdurch nicht angelegt oder verändert.

---

## 1. Ziel und Leitprinzipien

Alltagsnah erhält eine zentrale, KI-gestützte Telefonnummer, über die Senioren, Angehörige, Helfer und Dienstleister natürlichsprachlich mit der Plattform interagieren können.

Die Telefon-KI ist eine Dialog- und Erfassungsschnittstelle. Sie ist **weder Identitätsinstanz noch Berechtigungsinstanz und darf keine Geschäftsregeln selbst festlegen**. Authentifizierung, Datenzugriff, Berechtigungsprüfung, Statusübergänge und Aktionen werden ausschließlich durch kontrollierte Backend-Komponenten entschieden.

Verbindliche Leitprinzipien:

1. Identität, Authentifizierung und Berechtigung sind getrennte Konzepte.
2. Eine Telefonnummer oder Caller-ID ist allein kein Identitätsnachweis.
3. Jede Aktion wird serverseitig autorisiert und bei Änderungen erneut geprüft.
4. Schreibende Aktionen benötigen eine konkrete, verständliche und ausdrückliche Bestätigung.
5. Die KI erhält nur die Daten, die sie für das aktuelle Anliegen benötigt.
6. Bestehende Alltagsnah-Geschäftsregeln werden nicht umgangen.
7. Fehler, Unsicherheit oder Ausfall führen zu einem sicheren Abbruch statt zu einer unbestätigten Aktion.
8. Jede relevante Aktion wird nachvollziehbar und datensparsam protokolliert.
9. Das Telefonverfahren verleiht keine Supabase-AAL2-/TOTP-MFA-Berechtigung.
10. Die Plattform bleibt ein Softwareanbieter und übernimmt nicht selbst die Alltagsbetreuung.

## 2. Umfang und Einführungsphasen

### Phase 1 – MVP: Senior stellt eine Anfrage

Der erste produktive Funktionsumfang ist bewusst klein:

- Ein Senior ruft die zentrale Alltagsnah-Nummer an.
- Telefonnummer wird zunächst nur als Zuordnungshinweis behandelt.
- Der Anrufer verifiziert den Besitz der Telefonnummer per SMS oder automatisiertem Sprachanruf.
- Anschließend authentifiziert er sich mit persönlicher Telefon-PIN.
- Die KI erfragt und vervollständigt das Anliegen.
- Das Backend ordnet die Anfrage dem richtigen bestehenden Senior-Datensatz zu.
- Die KI liest die erfassten Angaben vor und fragt ausdrücklich nach Bestätigung.
- Erst nach Bestätigung legt das Backend die Anfrage mit `source = voice` an.
- Die Anfrage erscheint anschließend regulär in Alltagsnah.
- Bestehende Vollständigkeits- und Vermittlungsregeln bleiben maßgeblich.

### Phase 2 – Angehörige und mehrere Senioren

- Authentifizierter Angehöriger kann berechtigte Senioren auswählen.
- Hat der Angehörige Zugriff auf mehrere Senioren, muss bei **jedem neuen Anruf** ausdrücklich gefragt werden, für welchen Senior das Anliegen gilt.
- Es gibt keine automatische Auswahl des zuletzt verwendeten Seniors.
- Nur `manage`-Berechtigungen erlauben Änderungen; `view` erlaubt ausschließlich ausdrücklich freigegebene Lesevorgänge.
- Vermittlungs- und Anfragestatus können abgefragt werden, soweit die vorhandenen Berechtigungen dies zulassen.

### Phase 3 – Termine, Buchungen und Helfer

- Eigene Termine abfragen.
- Einzelnen Termin absagen.
- Gesamte Buchung einschließlich zugehöriger Termine absagen.
- Termine verschieben, sofern Geschäftsregeln und Verfügbarkeit dies zulassen.
- Helfer können ausschließlich ihre eigenen tatsächlich zugewiesenen Termine bearbeiten.
- Ein Helfer darf keine Termine anderer Helfer oder fremde Buchungen verändern.

### Phase 4 – Dienstleister und erweiterte Funktionen

- Dienstleister können ausschließlich Daten ihrer eigenen Organisation abrufen.
- Angebots- und Buchungsentscheidungen werden nur nach Abgleich der tatsächlichen Statusübergänge implementiert.
- Plattformadministration über Telefon bleibt zunächst ausgeschlossen und benötigt später ein separates Sicherheitskonzept.

## 3. Identitätsmodell

### 3.1 Personenidentität

Eine Voice-Identität repräsentiert genau eine Person und ist entweder:

- mit einem bestehenden App-Profil (`profiles.id`) verbunden oder
- mit einem bestehenden Senior-Datensatz (`care_recipients.id`), wenn der Senior kein App-Konto besitzt.

Eine Voice-Identität darf nicht gleichzeitig Profil und Senior-Datensatz repräsentieren.

### 3.2 Senior mit App-Konto

Wenn `care_recipients.self_user_id` gesetzt ist, wird für den Senior ausschließlich die Profilidentität verwendet. Eine zusätzliche separate Voice-Identität auf Basis derselben Senior-Zeile ist unzulässig.

### 3.3 Senior ohne App-Konto

Wenn kein `self_user_id` besteht, kann der vorhandene Senior-Datensatz die Voice-Identität repräsentieren. Es wird für den MVP kein neuer Senior-Datensatz allein durch einen Telefonanruf registriert.

### 3.4 Mehrere Telefonnummern und geteilte Anschlüsse

- Eine Person kann mehrere Telefonnummern besitzen.
- Eine Telefonnummer kann mehreren Personen zugeordnet sein, beispielsweise bei einem gemeinsamen Haushaltstelefon.
- Telefonnummern werden normalisiert im E.164-Format gespeichert.
- Die Telefonnummer ist kein Primärschlüssel einer Person.
- Bei mehrdeutiger Zuordnung muss die KI eine sichere Klärung verlangen; sie darf keine Person stillschweigend auswählen.
- Eine neue Telefonnummer darf nur über einen autorisierten Verknüpfungsprozess hinzugefügt werden.

### 3.5 Identitätskonvertierung

Wenn ein Senior später ein App-Konto erhält, muss die Zuordnung kontrolliert und transaktional umgestellt werden. Vorhandene Identitäts-ID und abhängige Daten dürfen nicht unbedacht gelöscht und neu angelegt werden.

Vor der Umstellung sind mindestens zu prüfen:

- Telefonnummernzuordnungen
- PIN-Zugangsdaten
- offene OTP-Challenges
- aktive Sessions
- offene und bestätigte, aber noch nicht ausgeführte Aktionen
- Audit-Einträge

Bei der Konvertierung werden Sessions widerrufen und offene Aktionen aufgehoben oder ausdrücklich neu autorisiert. OTP-Challenges werden ungültig. Ein automatisches Zusammenführen zweier bereits existierender Identitäten ist nicht erlaubt.

Alle Schreibpfade müssen dieselbe transaktionale Sperrstrategie verwenden. Eine einfache Prüfung per `SELECT` vor dem `INSERT` reicht wegen möglicher paralleler Zugriffe nicht aus.

## 4. Telefonnummer, PIN und OTP

### 4.1 Erstverifikation

Bei der erstmaligen Verknüpfung wird der Besitz einer Telefonnummer durch einen Einmalcode per SMS oder automatisiertem Sprachanruf nachgewiesen. Die erfolgreiche Verifikation allein beweist noch nicht, welche Person anruft.

### 4.2 Reguläre Authentifizierung

Für reguläre Anrufe gilt die vereinbarte Kombination:

1. Telefonnummer als Zuordnungshinweis.
2. Verifikation des Telefonnummernbesitzes, sofern erforderlich.
3. Persönliche Telefon-PIN zur Authentifizierung der Person.

Die bestehende TOTP-MFA der Web-App bleibt getrennt und unverändert.

### 4.3 PIN-Speicherung und Prüfung

- PIN niemals im Klartext speichern oder protokollieren.
- Bevorzugt Argon2id mit geprüfter, gepflegter und Deno-kompatibler Implementierung.
- Pepper getrennt von der Datenbank als Secret verwalten.
- Schlüsselversionierung und kontrollierte Rotation vorsehen.
- Argon2-Parameter anhand realer Laufzeit- und Sicherheitsmessungen festlegen.
- Kurze PINs besitzen geringe Entropie. Hashing allein genügt nicht; Rate-Limits, Versuchszähler, Sperren und Missbrauchsschutz sind zwingend.
- PIN-Versuche müssen parallelitätssicher und atomar gezählt werden.
- Ein erfolgreicher Versuch darf nicht versehentlich zeitgleich eingegangene Fehlversuche löschen.

### 4.4 PIN-Recovery

Bei vergessener PIN wird nicht einfach die PIN-Prüfung übersprungen. Stattdessen erfolgt ein gesicherter Recovery-Prozess:

- OTP an eine bereits autorisierte und verifizierte Telefonnummer.
- Challenge ist an Identität, Telefonnummer und Zweck gebunden.
- Nach erfolgreicher Recovery wird eine neue PIN gesetzt.
- Bestehende Sessions werden widerrufen.
- Offene Aktionen und PIN-Prüfversuche werden ungültig gemacht.
- Die Änderung wird ohne Geheimnisse protokolliert.

### 4.5 OTP-Lebenszyklus

Vorgesehenes Statusmodell:

- `pending`
- `consumed`
- `superseded`
- `expired`
- `locked`

Terminale Zustände dürfen nicht wieder auf `pending` gesetzt werden.

Bei Neuerstellung einer Challenge wird die bisher passende offene Challenge atomar auf `superseded` gesetzt und erst danach die neue Challenge angelegt. Pro passender Kombination darf höchstens eine aktive Challenge bestehen.

OTP-Codes werden mit kryptografisch sicherem Zufall erzeugt. In der Datenbank wird kein Klartextcode gespeichert, sondern ein serverseitig geschützter MAC-Nachweis mit Schlüsselversion.

Der Verbrauch muss atomar und einmalig erfolgen. Fehlversuche werden begrenzt; nach Erreichen des Grenzwerts wird die Challenge gesperrt.

**Versand-Rennen:** Eine einfache Prüfung, ob eine Challenge vor dem Versand noch `pending` ist, verhindert nicht, dass sie unmittelbar danach superseded wird. Der Versand benötigt deshalb einen kontrollierten Reservierungs-/Statusmechanismus. Selbst wenn ein alter Code verspätet zugestellt wird, muss er serverseitig ungültig bleiben.

Die konkreten Werte für PIN-Länge, Fehlversuche, Sperrdauer, OTP-Länge, Gültigkeit und Rate-Limits sind vor Implementierung festzulegen und zu testen.

## 5. Telefon-Sessions

Jeder Anruf erhält eine eigene kurzlebige Session.

Eine Session enthält serverseitig mindestens:

- Voice-Identität
- verifizierte Identitäts-Telefonzuordnung
- Telefonieanbieter und eindeutige Provider-Call-ID
- gehashten Session-Token
- Ablaufzeit
- Widerrufs- und Gesprächsende-Zeitpunkt
- zuletzt erfolgte Aktivität
- optional ausgewählten Senior und Auswahlzeitpunkt

Regeln:

- Provider-Call-ID ist gegen Wiederverwendung abzusichern.
- Session-Token wird nur gehasht gespeichert.
- Session-Erstellung prüft aktive und verifizierte Telefonnummernzuordnung.
- Die Gültigkeit der Telefonnummernzuordnung wird bei jeder Aktion erneut geprüft.
- Jede neue Verbindung erfordert eine neue Session und Authentifizierung.
- Bei Gesprächsende, Ablauf, Widerruf oder verdächtigem Verhalten wird die Session beendet.
- Offene Aktionen werden dabei ungültig oder abgebrochen.
- Eine ausgewählte Senior-ID ist keine Berechtigung. Sie ist nur Kontext und muss bei jedem Zugriff erneut autorisiert werden.

## 6. Rollen und Berechtigungen

### 6.1 Senior

Ein Senior darf eigene Anfragen und – soweit fachlich vorgesehen – eigene Termine einsehen und verwalten. Die Berechtigung muss zur konkreten Identität und zum konkreten Datensatz passen.

### 6.2 Angehörige

Angehörige dürfen nur Senioren verwalten, für die eine gültige `recipient_access`-Berechtigung besteht.

- `view`: nur freigegebene Lesezugriffe.
- `manage`: zusätzlich erlaubte Änderungen.
- Mehrere Senioren: Auswahl bei jedem neuen Anruf ausdrücklich abfragen.
- Berechtigung vor Erstellung, Bestätigung und Ausführung einer Aktion prüfen.

### 6.3 Helfer

Helfer dürfen nur eigene zugewiesene Termine und Einsätze lesen. Änderungen sind nur für Termine erlaubt, bei denen der authentifizierte Helfer tatsächlich als `appointments.helper_id` zugewiesen ist.

Ein Helfer darf nicht:

- Termine anderer Helfer verändern
- fremde Buchungen stornieren
- Vermittlungsentscheidungen für Dienstleister treffen
- Organisationsadministration ausführen

Die aktuelle Funktion `cancel_appointment()` verlangt Organisationsadministration. Sie ist deshalb für die gewünschte Helfer-Stornierung nicht unverändert geeignet. Dafür ist eine eigene, eng begrenzte Backend-Regel erforderlich.

### 6.4 Dienstleister

Dienstleisterzugriffe sind auf die eigene Organisation beschränkt.

Im vorhandenen Schema existieren die Organisationsrollen `owner`, `staff` und `helper`. `is_org_admin()` behandelt `owner` und `staff` als Organisationsadministration; `helper` ist kein Organisationsadmin. Eine zusätzliche Aktiv-Spalte für Mitgliedschaften wurde in der geprüften Tabelle nicht gefunden und darf nicht vorausgesetzt werden.

Jede Aktion prüft Organisationszugehörigkeit, konkrete Rolle, Zielobjekt und dessen Organisation erneut.

### 6.5 Plattformadministration

Plattformadministration wird nicht aus einer Telefonidentität oder einer normalen Organisationsrolle abgeleitet. Sie bleibt im MVP über die Telefon-KI ausgeschlossen.

## 7. Abgleich mit der bestehenden Supabase-Datenbank

Die lokale Datenbank wurde read-only in den folgenden Bereichen geprüft:

- Tabellen und Spalten
- Constraints und Fremdschlüssel
- RLS-Policies
- ausgewählte Funktionssignaturen, Eigentümer, SECURITY-DEFINER-Eigenschaft, `search_path` und Ausführungsrechte

### 7.1 Vorhandene relevante Tabellen

Unter anderem vorhanden:

- `profiles`
- `care_recipients`
- `recipient_access`
- `care_requests`
- `care_request_offers`
- `bookings`
- `appointments`
- `booking_events`
- `organization_members`

Die acht in V4 vorgesehenen Voice-Tabellen wurden bei der Abfrage nicht gefunden.

### 7.2 Bestehende Datenmodellregeln

- `care_requests.source` unterstützt bereits `voice`.
- `create_care_request()` erlaubt derzeit jedoch nur `web`, `family_portal` und `senior_portal`; die Funktion kann für Voice nicht unverändert verwendet werden.
- `care_request_is_complete()` verlangt bei `api`/`voice` zusätzliche Empfänger- und Anfragedaten.
- `appointments.starts_at` und `ends_at` sind `timestamptz`.
- `appointments.helper_id` ist nullable.
- `appointments` werden bei Löschung einer Buchung kaskadierend gelöscht.
- `booking_events` werden bei Löschung einer Buchung ebenfalls kaskadierend gelöscht.
- `bookings.recipient_id` verwendet `ON DELETE RESTRICT`.
- `care_requests.recipient_id` verwendet `ON DELETE CASCADE`.
- `care_request_offers` hängen per Cascade an Anfrage und Organisation.
- Buchungsstatus sind derzeit `requested`, `confirmed`, `rejected`, `completed`, `cancelled`.
- Terminstatus sind derzeit `scheduled`, `assigned`, `done`, `cancelled`.
- Angebotsstatus sind derzeit `offered`, `accepted`, `declined`, `withdrawn`.

Diese Statuswerte sind die geprüfte Grundlage. Weitere Status oder Übergänge dürfen nicht erfunden werden.

### 7.3 Bestehende Funktionen – Wiederverwendung nur nach Prüfung

Geprüfte Funktionen umfassen unter anderem:

- `create_care_request`
- `cancel_care_request`
- `confirm_care_request`
- `match_care_request`
- `cancel_booking`
- `cancel_appointment`
- `assign_helper`
- `schedule_appointment`
- `respond_to_booking`
- `respond_to_care_request_offer`
- `get_my_assignments`
- `can_access_recipient`
- `can_manage_recipient`
- `is_org_admin`
- `is_org_member`
- `is_platform_admin`
- `care_request_is_complete`
- `mfa_satisfied`
- `current_account_type`

Die geprüften Funktionen sind `SECURITY DEFINER`, gehören `postgres` und verwenden `search_path=public`. Die meisten relevanten Funktionen sind für `authenticated` und `service_role` ausführbar; interne Funktionen wie `match_care_request` sind für normale Benutzer gesperrt.

**Wichtige Konsequenz:** Ein `service_role`-Aufruf macht eine `auth.uid()`-basierte Funktion nicht zu einer Voice-Funktion. Die bestehenden Funktionen dürfen nicht durch einen Service-Role-Aufruf als beliebige Telefonperson ausgeführt werden. Es darf keine Identität durch Vortäuschen von `auth.uid()` oder AAL2 erzeugt werden.

### 7.4 RLS und MFA

Die vorhandenen RLS-Policies sind für `authenticated` definiert und enthalten restriktive MFA-Prüfungen. Neue Voice-Tabellen müssen separat und ausdrücklich abgesichert werden; bestehende RLS- und MFA-Regeln dürfen nicht aufgeweicht werden.

Die Datenbank besitzt breite Default-Privileges für neue Tabellen und Funktionen. Deshalb müssen künftige Voice-Objekte unmittelbar nach ihrer Erstellung explizit abgesichert werden. Die konkrete Rechtevergabe ist Bestandteil des späteren SQL-Reviews.

## 8. Backend-Architektur

Vorgesehene logische Komponenten:

1. **Telefonieanbieter:** nimmt Anrufe entgegen und liefert Webhooks.
2. **Voice Ingress:** prüft Provider-Signatur, Zeitstempel, Replay-Schutz und Provider-Call-ID.
3. **Authentifizierungsdienst:** verwaltet Telefonnummernverifikation, PIN, OTP und Session.
4. **Dialog-KI:** Sprache-zu-Text, Dialogführung, Sprachsynthese und strukturierte Erfassung.
5. **Tool Gateway:** feste Allowlist und JSON-Schemas; prüft Kontext und Berechtigungen.
6. **Alltagsnah-Geschäftsbackend:** führt die bestehenden bzw. später ausdrücklich freigegebenen Geschäftsaktionen aus.
7. **Audit und Monitoring:** protokolliert sicherheitsrelevante Vorgänge ohne PIN, OTP, Tokens oder unnötige Gesprächsinhalte.

Die KI darf keine beliebigen SQL-Abfragen, RPC-Namen, Tabellen oder Provider-Endpunkte aufrufen. Sie darf nur fest definierte Tools mit validierten Eingaben verwenden.

Der Backend-Kontext – Identität, Rolle, Session und ausgewählter Senior – wird aus vertrauenswürdigen serverseitigen Daten geladen und niemals aus Modellparametern übernommen.

## 9. Geplante Tool-Schnittstellen

Die folgenden Namen sind fachliche Vorschläge und noch keine vorhandenen RPCs oder Endpunkte.

### 9.1 Lesende Tools

- `voice_get_requests`
- `voice_get_bookings`
- `voice_get_appointments`
- `voice_get_matching_status`
- später ggf. `voice_get_helper_assignments`
- später ggf. `voice_get_provider_offers`

Lesezugriffe geben nur die minimal notwendigen Felder zurück. Backend-Ergebnisse werden vor Übergabe an die KI gegen ein festes Schema validiert.

### 9.2 Schreibende Tools für Anfragen

- `voice_create_request`
- `voice_cancel_request`

Die Anfrageerstellung übernimmt nur nach ausdrücklicher Bestätigung die serverseitige Anlage. Die bestehende Vollständigkeitsprüfung und die bestehenden Vermittlungsregeln bleiben maßgeblich.

Die Stornierung einer Anfrage storniert nicht automatisch eine Buchung oder Termine. Auswirkungen auf Angebote und Vermittlungsstatus müssen vor Ausführung konkret ermittelt werden.

### 9.3 Buchungen und Termine

- `voice_cancel_booking`
- `voice_cancel_appointment`
- `voice_reschedule_appointment`

Einzeltermin und Gesamtbuchung sind strikt getrennt:

- Bei unklarer Absicht muss die KI nachfragen.
- Bei einer Einzelterminabsage wird nur dieser Termin geändert.
- Bei einer Buchungsabsage werden die betroffenen Termine und Auswirkungen vorgelesen.
- Eine Gesamtbuchung darf niemals aus einer unklaren Formulierung heraus storniert werden.
- Verschiebung prüft Zeitzone, Verfügbarkeit, Konflikte, Zuordnung und aktuelle Berechtigung.
- Die Geschäftsänderung muss atomar erfolgen oder einen eindeutig wiederherstellbaren Zustand hinterlassen.

### 9.4 Angebote und Buchungsentscheidungen

- `voice_respond_to_offer`
- `voice_respond_to_booking`

Diese Tools werden erst umgesetzt, wenn die vorhandenen Statusübergänge und Zuständigkeiten vollständig belegt sind. Insbesondere darf keine nicht nachgewiesene Buchungsentscheidung eingeführt werden.

## 10. Bestätigungspflichtige Aktionen

Jede schreibende Aktion wird zunächst als ausstehende Aktion vorbereitet.

Die Aktion ist unveränderlich an folgende Informationen gebunden:

- Identität
- Session
- ausgewählten Senior, sofern relevant
- Aktionstyp
- Zieltyp und Ziel-ID
- kanonisierten Payload und Payload-Fingerprint
- Ablaufzeit
- Idempotenzschlüssel

Ändert sich eine dieser Informationen, muss eine neue Aktion mit neuer Bestätigung erzeugt werden.

### 10.1 Mündliche Bestätigung

Die KI liest vor:

- für wen die Aktion gilt
- was genau geändert wird
- welches konkrete Zielobjekt betroffen ist
- welche Auswirkungen die Aktion hat

Nur eine eindeutige, ausdrückliche Zustimmung im aktuellen Gespräch gilt als Bestätigung. Mehrdeutige, widersprüchliche, unterbrochene oder aus einem früheren Gespräch stammende Aussagen sind keine Zustimmung.

### 10.2 Bestätigungstoken

- kryptografisch sicherer Zufall mit mindestens 256 Bit Entropie
- serverseitig an Aktion, Session, Identität, Payload-Fingerprint und Ablaufzeit gebunden
- nur als geschützter HMAC-Nachweis gespeichert
- Schlüsselversionierung
- Token niemals an das Sprachmodell oder normale Gesprächslogs übergeben
- atomarer einmaliger Verbrauch

### 10.3 Atomare Ausführung

Vor Ausführung werden Session, Identität, Telefonnummernzuordnung, Senior-Berechtigung, Zielstatus, Payload-Fingerprint und Bestätigung erneut geprüft.

Parallele oder wiederholte Requests dürfen eine Geschäftsaktion höchstens einmal ausführen. Geschäftsänderung, Aktionsstatus und Idempotenz-Ergebnis sollen in derselben Datenbanktransaktion gespeichert werden.

Wenn die Verbindung nach einer erfolgreichen Änderung abbricht, muss ein Retry das gespeicherte Ergebnis zurückgeben und darf die Aktion nicht erneut ausführen.

## 11. Idempotenz und Parallelität

- Idempotenzschlüssel werden serverseitig erzeugt oder streng validiert.
- Gleicher Schlüssel mit gleichem Payload liefert das gespeicherte Ergebnis.
- Gleicher Schlüssel mit abweichendem Payload führt zu `conflict`.
- Parallele Bestätigung und Ausführung werden durch Zeilensperren und atomare Statusübergänge abgesichert.
- Terminale Aktionszustände können nicht wieder geöffnet werden.
- Bei unklarem Ausführungsergebnis wird zuerst der persistierte Status gelesen, bevor ein weiterer Schreibversuch erfolgt.

## 12. Audit, Datenschutz und Datenminimierung

Das Voice-Audit muss auch dann nachvollziehbar bleiben, wenn eine Person, Session oder ein Geschäftsdatensatz später gelöscht oder geändert wird. Audit-Verknüpfungen dürfen deshalb nicht unbedacht über kaskadierende Fremdschlüssel verloren gehen.

Zu protokollieren sind insbesondere:

- Authentifizierungserfolg und -fehler
- PIN-Sperren und Recovery
- Telefonnummernverknüpfung und -entfernung
- Session-Erstellung, Ablauf und Widerruf
- Empfängerauswahl
- Berechtigungsverweigerungen
- Erstellung und Bestätigung von Aktionen
- erfolgreiche, fehlgeschlagene oder blockierte Geschäftsaktionen

Nicht protokollieren:

- PIN oder OTP im Klartext
- Session- oder Bestätigungstoken
- HMAC-/Pepper-Secrets
- unnötige vollständige Gesprächstranskripte
- nicht benötigte Gesundheits- oder persönliche Angaben

Audit-Metadaten müssen einer festen Allowlist folgen. Aufbewahrungsfristen, Lösch- und Anonymisierungskonzept sowie Verantwortlichkeiten sind vor dem Produktivbetrieb festzulegen.

Telefonaufzeichnungen und Transkripte werden nicht standardmäßig vorausgesetzt. Vor ihrer Einführung sind Datenschutz-, Einwilligungs-, Aufbewahrungs- und Anbieterfragen gesondert zu prüfen.

## 13. Fehlerbehandlung und sichere Ausfälle

Mögliche standardisierte interne Result-Codes:

- `success`
- `invalid_input`
- `unauthenticated`
- `session_expired`
- `session_revoked`
- `recipient_required`
- `recipient_not_authorized`
- `action_not_authorized`
- `target_not_found`
- `target_not_accessible`
- `invalid_status`
- `confirmation_required`
- `confirmation_invalid`
- `action_expired`
- `conflict`
- `already_processed`
- `temporarily_unavailable`
- `internal_error`

Anrufer erhalten verständliche Meldungen ohne interne IDs, SQL-Fehler, Berechtigungsdetails oder Sicherheitsmechanismen.

Bei Backend-Ausfall, unklarem Ergebnis oder fehlender Verfügbarkeit wird keine unbestätigte Aktion ausgeführt. Die KI darf keinen Erfolg behaupten, bevor das Backend das Ergebnis bestätigt hat.

## 14. Sicherheitsanforderungen an Datenbank und Funktionen

Für alle späteren Voice-Datenbankobjekte gelten:

- RLS explizit aktivieren und passende Rechte separat festlegen.
- Direkten Tabellenzugriff für normale Clients verhindern.
- Breite Default-Privileges berücksichtigen und unmittelbar einschränken.
- Funktionen nur für die tatsächlich benötigten Backend-Aufrufer freigeben.
- `SECURITY DEFINER` nur bei begründetem Bedarf.
- Fester sicherer `search_path`, vorzugsweise `pg_catalog, public`, und schemaqualifizierte Objekte.
- Möglichst eigener, nicht privilegierter Funktionsinhaber statt pauschal `postgres`.
- Keine Ausführung durch `anon`.
- Keine Freigabe beliebiger RPCs an das Modell.
- Keine Umgehung von RLS, MFA, `auth.uid()` oder Organisationsgrenzen.
- Keine Verwendung des Voice-PIN als Supabase-AAL2-Nachweis.

Die tatsächliche Umsetzbarkeit eines dedizierten, minimal privilegierten Funktionsinhabers und die Supabase-spezifischen Eigentümer-/RLS-Effekte müssen vor Migration praktisch getestet werden.

## 15. Vorläufiges Datenmodell

V4 enthält folgende vorgeschlagene Tabellen. Sie sind in der geprüften lokalen Datenbank noch nicht vorhanden:

1. `voice_identities`
2. `voice_phone_numbers`
3. `voice_identity_phones`
4. `voice_pin_credentials`
5. `voice_otp_challenges`
6. `voice_sessions`
7. `voice_pending_actions`
8. `voice_audit_events`

Dieses Modell ist noch nicht migrationsreif. Vor einer SQL-Erstellung müssen unter anderem folgende Punkte abschließend modelliert werden:

- OTP-Statusmodell aus Abschnitt 4 vollständig in der Tabellendefinition abbilden.
- PIN-Versuchsreservierung und parallele Prüfungen mit einer vollständigen Attempt-Struktur lösen.
- Aktions-Session-Identitätsbindung mit zusammengesetzten Fremdschlüsseln erzwingen.
- Aktions- und Zieltypen durch konsistente CHECK-Regeln koppeln.
- Status-/Zeitstempel-Konsistenz für Aktionen definieren.
- Payload-Fingerprint und unveränderliche Aktionsfelder technisch absichern.
- Session- und Telefonnummernstatus bei jeder Aktion prüfen.
- Lösch- und Deaktivierungsstrategie so gestalten, dass Audit und Sicherheitsnachweise erhalten bleiben.
- Indizes und partielle Unique-Indizes mit tatsächlichen Transaktionsabläufen abgleichen.
- Rechte, Funktionsinhaber und Default-Privileges vollständig planen.

Die Tabellenstruktur aus V4 darf nicht ungeprüft übernommen werden.

## 16. Test- und Abnahmekriterien

### Identität und Authentifizierung

- Senior mit und ohne App-Konto.
- Angehöriger mit einem und mehreren Senioren.
- Gemeinsame Telefonnummer.
- Mehrere Telefonnummern pro Person.
- Nicht verifizierte oder deaktivierte Nummer.
- Falsche PIN, parallele PIN-Versuche, Sperre und Recovery.
- OTP abgelaufen, superseded, verbraucht oder gesperrt.
- Verspätete Zustellung eines alten OTP.
- Keine PIN-/OTP-Daten in Logs oder KI-Kontext.

### Berechtigungen

- Angehöriger mit `view` darf keine Änderungen ausführen.
- Angehöriger mit `manage` nur für zugeordnete Senioren.
- Auswahl eines Seniors bei jedem neuen Anruf.
- Helfer darf nur eigene zugewiesene Termine bearbeiten.
- Helfer darf keinen fremden Termin bearbeiten.
- Dienstleister darf keine fremde Organisation sehen oder ändern.
- Plattformadministration wird nicht aus normalen Rollen abgeleitet.
- Widerruf einer Berechtigung zwischen Vorbereitung und Ausführung blockiert die Aktion.

### Aktionen und Parallelität

- Einzelterminabsage versus Gesamtbuchungsabsage.
- Unklare Absageformulierung erzwingt Rückfrage.
- Verschiebung mit Konflikt oder fehlender Verfügbarkeit.
- Zielobjekt zwischen Bestätigung und Ausführung geändert.
- Payload nach Bestätigung verändert.
- Abgelaufene Session oder Aktion.
- Doppelte und parallele Bestätigungen.
- Gleicher Idempotenzschlüssel mit anderem Payload.
- Erfolgreiche Geschäftsaktion mit verlorener Antwort.
- Backend-Ausfall während Bestätigung oder Ausführung.

### Datenbank und Sicherheit

- Direkter Zugriff durch `anon` und normale Clients.
- RLS und MFA bleiben wirksam.
- Funktionsrechte und Default-Privileges.
- `SECURITY DEFINER`-Rechte und `search_path`.
- Audit-Manipulation über UPDATE, DELETE, TRUNCATE und Eigentümerrechte.
- Lösch- und Konvertierungsprozesse.
- Race Conditions bei Identitätsanlage und Telefonnummernzuordnung.
- Provider-Webhook-Signatur, Replay und doppelte Call-ID.

Ein Test gilt nur als bestanden, wenn sowohl der erlaubte Zugriff funktioniert als auch der entsprechende unzulässige Zugriff zuverlässig blockiert wird.

## 17. Offene Entscheidungen vor Implementierung

Folgende Punkte sind noch nicht festgelegt:

1. Telefonieanbieter und Webhook-Sicherheitsmodell.
2. STT-/TTS-Anbieter und Sprachqualität.
3. LLM-Anbieter, Modell und Datenverarbeitungsbedingungen.
4. PIN-Länge und konkrete Sperrparameter.
5. OTP-Länge, Gültigkeit und Rate-Limits.
6. Argon2id-Bibliothek und Parameter für die eingesetzte Deno-/Edge-Runtime.
7. Aufbewahrung und Löschung von Auditdaten.
8. Ob und unter welchen Bedingungen Transkripte oder Aufzeichnungen gespeichert werden.
9. Aufteilung der Edge Functions und Backend-RPCs.
10. Konkrete Rollen- und Freigabegrenzen für Dienstleister.
11. Verfügbarkeit und Konfliktregeln für Terminverschiebungen.
12. Datenschutzrechtliche Prüfung, Auftragsverarbeitung, Speicherort und mögliche Drittlandtransfers.

Keine dieser Entscheidungen wird stillschweigend durch eine technische Annahme ersetzt.

## 18. Umsetzungsreihenfolge

1. Dieses Konzept fachlich und technisch prüfen.
2. Offene Entscheidungen dokumentieren.
3. Datenmodell und Berechtigungsmodell vollständig konsolidieren.
4. Separaten SQL-Migrationsentwurf erstellen.
5. SQL statisch prüfen und in einer isolierten lokalen Umgebung testen.
6. Sicherheits-, RLS-, Parallelitäts- und Rollentests durchführen.
7. Erst nach ausdrücklicher Freigabe Migration lokal anwenden.
8. Backend- und Edge-Function-Implementierung getrennt entwickeln.
9. Telefonieanbieter und KI-Komponenten integrieren.
10. MVP mit Testidentitäten und kontrollierten Anrufen abnehmen.
11. Erst nach erfolgreicher Abnahme produktiv bereitstellen.

---

## Versions- und Änderungsregeln

- V4 bleibt als historischer Entwurf unverändert.
- Dieses V5-Dokument ist die konzeptionelle Arbeitsgrundlage.
- SQL-Migrationen werden in einer separaten Datei geführt.
- Keine Datenbankmigration, kein Deployment, keine n8n-Änderung und kein Git-Commit ohne ausdrückliche Freigabe.
- Bestehende, nicht zu diesem Vorhaben gehörende lokale Änderungen bleiben unangetastet.

**ENDE – ALLTAGSNAH VOICE-PLATTFORM V5 KONZEPT**  
**LOKALER KONZEPTENTWURF – NICHT AUSFÜHREN**
