# Alltagsnah – Voice-Plattform V5.1
## Ergänzung zum Konzept V5.0: Termin- und Ereignisarchitektur

**Status:** Konzeptergänzung – nicht produktiv, nicht migriert  
**Version:** 5.1  
**Stand:** 30.11.2026  
**Basis:** voice-platform-v5-concept.md sowie die read-only geprüften Definitionen von appointments, schedule_appointment(), events_from_appointments() und emit_platform_event().

> **Wichtig:** Dieses Dokument ist ausschließlich ein fachlich-technisches Konzept. Es enthält keine ausführbare SQL-Migration. Es verändert weder die lokale Datenbank noch bestehende Funktionen, Trigger, n8n-Workflows oder Dateien.

---

## 1. Zweck und Geltungsbereich

V5.1 ergänzt V5.0 um verbindliche Anforderungen für:

1. die sichere Planung und Verschiebung von Terminen,
2. den Schutz vor Doppelbelegungen bei parallelen Schreibzugriffen,
3. die korrekte Erzeugung und Deduplizierung von Plattformereignissen,
4. die zuverlässige Weiterverarbeitung der Ereignisse durch Backend und n8n,
5. die spätere Anbindung von Benachrichtigungskanälen wie WhatsApp und Telegram.

Die Ergänzung gilt für alle Kanäle, die Termine oder terminbezogene Ereignisse verändern können – nicht nur für die Telefon-KI. Web-App, Familienportal, Dienstleisterportal, Helferfunktionen und Voice müssen dieselben serverseitigen Regeln einhalten.

## 2. Read-only geprüfter Ist-Zustand

### 2.1 Tabelle appointments

Vorhandene relevante Spalten:

- id
- booking_id
- organization_id
- helper_id (nullable)
- starts_at und ends_at (timestamptz)
- status

Vorhandene Constraints:

- ends_at > starts_at
- Status ausschließlich scheduled, assigned, done, cancelled
- Fremdschlüssel auf Buchung, Organisation und Helfer

Vorhandene Indizes:

- appointments_booking_idx auf booking_id
- appointments_helper_idx auf (helper_id, starts_at)
- appointments_org_idx auf (organization_id, starts_at)
- Primärschlüsselindex auf id

Es wurde kein vorhandener Constraint und kein Trigger gefunden, der zeitliche Überschneidungen eines Helfers verhindert.

### 2.2 Bestehende Funktion schedule_appointment()

Die geprüfte Funktion:

- verlangt einen Organisationsadmin über is_org_admin(v_org),
- verlangt den Buchungsstatus confirmed,
- prüft p_ends > p_starts,
- begrenzt die Termindauer auf höchstens zwölf Stunden,
- prüft bei gesetztem Helfer eine Mitgliedschaft in organization_members,
- legt den Termin als scheduled oder assigned an,
- protokolliert appointment_scheduled.

In der geprüften Definition sind dagegen keine expliziten Prüfungen erkennbar für:

- Überschneidungen mit anderen Terminen desselben Helfers,
- eine Buchungssperre mittels FOR UPDATE,
- einen Terminbeginn in der Zukunft,
- den Account-Typ helper des zugewiesenen Profils,
- eine parallele Vergabe desselben Zeitfensters.

Diese Feststellungen beziehen sich auf die geprüfte Funktionsdefinition. Sie schließen nicht aus, dass außerhalb dieser Funktion weitere Anwendungskontrollen bestehen. Solche Kontrollen ersetzen jedoch keine transaktionssichere Datenbankregel.

### 2.3 Trigger appointments_events

Der vorhandene Trigger appointments_events läuft nach INSERT oder UPDATE und ruft events_from_appointments() auf.

Die geprüfte Triggerfunktion erzeugt unter anderem:

- appointment.scheduled bei INSERT,
- helper.assigned, wenn ein Helfer neu gesetzt oder geändert wird,
- appointment.changed, wenn Startzeit, Endzeit oder der Wechsel in den Status cancelled erkannt wird,
- visit.completed, wenn der Status auf done wechselt.

### 2.4 Funktion emit_platform_event()

Die geprüfte Funktion fügt ein Ereignis in platform_events ein und verwendet:

ON CONFLICT (dedupe_key) DO NOTHING

Auf platform_events.dedupe_key liegt ein UNIQUE-Index. Die Tabelle besitzt unter anderem id, occurred_at, delivery_status, attempts, locked_until, last_error und delivered_at.

Damit ist die Deduplizierung technisch wirksam: Ein bereits vorhandener Schlüssel verhindert einen weiteren INSERT. Das ist für Wiederholungen erwünscht, kann aber bei einem nicht ausreichend eindeutigen Schlüssel unterschiedliche Änderungen fälschlich als dasselbe Ereignis behandeln.

## 3. Festgestelltes Problem der Event-Deduplizierung

Der bestehende Schlüssel für appointment.changed wird aus folgenden Bestandteilen gebildet:

- Termin-ID,
- Status,
- Unix-Zeit des Startzeitpunkts.

Die Endzeit ist nicht Bestandteil dieses Schlüssels.

Daraus folgen zwei konkrete Fehlerfälle:

1. **Nur die Endzeit ändert sich:** Bleiben Termin-ID, Status und Startzeit gleich, bleibt auch der Deduplizierungsschlüssel gleich. Das neue Änderungsereignis kann durch den UNIQUE-Konflikt unterdrückt werden.
2. **Eine Änderung wird später wiederholt:** Wird ein Termin mehrfach geändert und kehrt später zu einer Kombination aus derselben Startzeit und demselben Status zurück, kann derselbe Schlüssel erneut auftreten. Das spätere Ereignis kann dann ebenfalls unterdrückt werden.

Das Problem liegt nicht in ON CONFLICT selbst, sondern in der fehlenden eindeutigen Identität jeder tatsächlichen Änderung.

### Verbindliche Anforderung

Jede relevante Terminänderung muss eine eigene, stabile Ereignisidentität erhalten. Der Schlüssel darf nicht ausschließlich aus einem Teil der veränderbaren Terminwerte abgeleitet werden.

Bevorzugte Lösungsrichtung:

- eine monotone Terminversionsnummer oder eine eigene Änderungs-ID,
- Erhöhung/Erzeugung innerhalb derselben Datenbanktransaktion wie die Terminänderung,
- eindeutiger Event-Deduplizierungsschlüssel auf Basis dieser Version bzw. Änderungs-ID.

Eine zufällige neue ID bei jedem Zustellversuch ist ausdrücklich nicht zulässig. Die Ereignisidentität muss bei einem Retry gleich bleiben.

## 4. Atomare Outbox-Verarbeitung

Die Terminänderung und das dazugehörige platform_events-Ereignis müssen in derselben Datenbanktransaktion entstehen.

Verbindlicher Ablauf:

1. Backend validiert Identität, Rolle, Berechtigung, Zieltermin und Änderungswunsch.
2. Datenbank sperrt die betroffenen Datensätze in einer einheitlich festgelegten Reihenfolge.
3. Datenbank prüft Geschäftsregeln und Verfügbarkeit erneut.
4. Termin wird geändert.
5. Trigger oder kontrollierte Datenbankfunktion erzeugt das zugehörige Outbox-Ereignis.
6. Erst wenn die gesamte Transaktion erfolgreich committet, sind Terminänderung und Ereignis sichtbar.
7. Bei Rollback werden sowohl Änderung als auch Ereignis zurückgerollt.

n8n darf nicht direkt aus einer noch nicht bestätigten Dialogantwort der KI heraus benachrichtigen. Maßgeblich ist ausschließlich ein erfolgreich gespeichertes Plattformereignis.

## 5. Anforderungen an die Terminplanung

### 5.1 Überschneidungen

Für einen Helfer dürfen sich aktive Termine zeitlich nicht überschneiden.

Als aktive Belegungsstatus gelten zunächst:

- scheduled
- assigned

Die Status done und cancelled blockieren keine zukünftige Verfügbarkeit.

Zeitintervalle sollen halboffen behandelt werden ([start, end)). Dadurch darf ein Termin direkt an den vorherigen anschließen, ohne als Überschneidung zu gelten. Beispiel: 10:00–11:00 und 11:00–12:00 sind ohne zusätzlichen Puffer zulässig.

**Offene fachliche Entscheidung:** Ob zwischen zwei Terminen ein Wege- oder Ruhepuffer erforderlich ist und wie groß dieser sein soll, muss vor Implementierung festgelegt werden. Ein solcher Puffer darf nicht stillschweigend erfunden werden.

### 5.2 Schutz vor parallelen Schreibzugriffen

Eine reine SELECT-Prüfung vor dem INSERT reicht nicht aus. Zwei parallele Transaktionen könnten gleichzeitig feststellen, dass ein Zeitfenster frei ist, und anschließend beide einen Termin eintragen.

Die endgültige Lösung muss deshalb auf Datenbankebene gegen Race Conditions abgesichert werden.

Zu prüfende technische Optionen:

- PostgreSQL-Exclusion-Constraint mit Zeitbereich und Helfer-ID,
- alternativ eine transaktionssichere Sperrstrategie, die alle konkurrierenden Planungs- und Verschiebungswege für denselben Helfer zuverlässig serialisiert.

Eine Exclusion-Constraint mit Gleichheitsvergleich auf der Helfer-ID und Überlappungsprüfung auf einem tstzrange kann eine geeignete Lösung sein. Dafür kann btree_gist erforderlich sein. Bei der Bestandsprüfung war btree_gist nicht installiert; pgcrypto war installiert. Vor einer Umsetzung muss geprüft werden, ob btree_gist in der konkreten Supabase-Umgebung verfügbar und installierbar ist.

Wird eine Sperrstrategie statt einer Constraint gewählt, müssen sämtliche Schreibwege dieselbe Sperrkonvention verwenden. Eine nur in der Voice-Funktion verwendete Sperre wäre unzureichend, wenn andere Anwendungspfade sie umgehen.

### 5.3 Weitere Validierungen

Vor einer Terminplanung oder Verschiebung müssen serverseitig geprüft werden:

- Buchung existiert und gehört zur erwarteten Organisation.
- Buchungsstatus ist für die Aktion zulässig.
- Helfer ist der Organisation zugeordnet.
- Helferprofil hat den erwarteten Account-Typ.
- Helfer ist für den Zeitraum verfügbar.
- Start und Ende sind gültig; maximale Dauer wird eingehalten.
- Zeitzone und lokale Anzeige sind eindeutig.
- Berechtigung der handelnden Person besteht weiterhin zum Ausführungszeitpunkt.

Eine Zukunfts- oder Mindestvorlaufregel muss fachlich definiert werden. Die bestehende Funktion enthält in der geprüften Definition keine explizite Zukunftsprüfung.

### 5.4 Verschiebung

Eine Verschiebung ist eine Änderung eines bestehenden Termins und kein unkontrolliertes Löschen mit anschließendem Neuanlegen.

Die spätere Implementierung muss:

- den bestehenden Termin sperren,
- Identität und Berechtigung erneut prüfen,
- neue Zeiten validieren,
- Helferverfügbarkeit transaktionssicher prüfen,
- Überschneidungen verhindern,
- die Änderung atomar speichern,
- ein eigenes Änderungsereignis erzeugen,
- die Änderung auditieren.

Wenn der Helfer gewechselt wird, müssen sowohl die bisherige als auch die neue Helferbelegung gegen parallele Änderungen abgesichert werden. Die Sperrreihenfolge muss einheitlich sein, um Deadlocks möglichst zu vermeiden.

## 6. Benachrichtigungsarchitektur

Die Plattformereignisse bleiben die zentrale Quelle für nachgelagerte Benachrichtigungen.

Zielablauf:

Geschäftsaktion → Datenbanktransaktion → platform_events → Event-Verarbeitung → Kanaladapter → Empfänger

Mögliche Kanäle:

- In-App-Benachrichtigung,
- WhatsApp,
- Telegram,
- E-Mail,
- später weitere freigegebene Kanäle.

Die Telefon-KI löst keine direkte WhatsApp- oder Telegram-Nachricht aus. Sie fordert eine Geschäftsaktion an; nach erfolgreicher Ausführung verarbeitet die Ereignisarchitektur das gespeicherte Ereignis.

### 6.1 Idempotenz

Es sind zwei Ebenen zu unterscheiden:

**Ereigniserzeugung:** Jede tatsächliche Änderung erhält eine eigene Event-Identität. Dieselbe Änderung darf bei einem technischen Retry nicht als zweites fachliches Ereignis entstehen.

**Zustellung:** Wiederholte Verarbeitung derselben Event-ID darf nicht unkontrolliert doppelte Benachrichtigungen erzeugen. Kanaladapter benötigen dafür eine persistente Idempotenzstrategie. Ob ein externer Kanal eine Zustellung tatsächlich garantiert deduplizieren kann, hängt von dessen API ab und muss separat geprüft werden.

Ein Datenbank-Event kann zuverlässig gespeichert sein, obwohl ein externer Versand fehlschlägt. Versandstatus und fachlicher Terminstatus müssen deshalb getrennt behandelt werden.

### 6.2 Fehler und Wiederholungen

- Nicht zugestellte Events bleiben gemäß dem vorhandenen Zustellmodell erneut verarbeitbar.
- Wiederholungen verwenden dieselbe Event-ID.
- Fehler werden mit begrenzten, kontrollierten Wiederholungsversuchen behandelt.
- Dauerhafte Fehler werden sichtbar und benötigen einen nachvollziehbaren Eskalationsweg.
- Ein Benachrichtigungsfehler darf eine bereits erfolgreich gespeicherte Terminänderung nicht rückgängig machen.
- Eine verspätete oder doppelte Nachricht darf nicht als neue Geschäftsaktion interpretiert werden.

Die konkrete Semantik der vorhandenen delivery_status-Werte, Sperrfristen und Retry-Grenzen muss vor einer Implementierung anhand der vollständigen Event-Verarbeitungsfunktionen geprüft werden.

## 7. Ereignisinhalte und Datenschutz

Ereignisse sollen nur die Informationen enthalten, die für die nachgelagerte Verarbeitung erforderlich sind.

Insbesondere:

- keine PINs, OTPs, Session-Tokens oder Bestätigungstokens,
- keine unnötigen Gesprächstranskripte,
- keine vollständigen Gesundheits- oder Pflegeinformationen,
- keine unnötigen Telefonnummern oder Adressdaten.

Der Kanaladapter lädt weitere Informationen nur über ein ausdrücklich berechtigtes Backend-Tool nach. Empfänger und Organisation werden vor dem Versand erneut geprüft. Benachrichtigungen sollen keine sensiblen Details offenlegen, wenn das Endgerät oder der Kommunikationskanal nicht hinreichend geschützt ist.

## 8. Voice-spezifische Bestätigung

Bei einer Terminverschiebung muss die KI mindestens folgende Angaben verständlich vorlesen:

- betroffener Senior bzw. Buchungskontext,
- bisheriger Termin,
- neuer Termin,
- gegebenenfalls betroffener Helfer,
- erkennbare Auswirkungen auf weitere Termine.

Die KI fragt anschließend nach einer ausdrücklichen Bestätigung. Das Backend bindet die bestätigte Aktion an Identität, Session, Zieltermin, neue Zeiten und Payload-Fingerprint. Vor Ausführung werden Berechtigung und Verfügbarkeit erneut geprüft.

Eine bloße Äußerung wie „ja“ darf nicht eine andere oder zwischenzeitlich veränderte Aktion bestätigen. Bei geänderten Aktionsdaten ist eine neue Bestätigung erforderlich.

## 9. Test- und Abnahmekriterien

Vor Freigabe müssen mindestens folgende Tests erfolgreich sein:

### Terminplanung

1. Zwei aktive Termine desselben Helfers mit überlappenden Zeiten werden nicht beide angenommen.
2. Zwei parallele Transaktionen für denselben Helfer und Zeitraum führen nicht zu einer Doppelbelegung.
3. Direkt aneinander anschließende Termine sind gemäß der festgelegten Intervall- und Pufferregel korrekt behandelt.
4. Abgesagte und erledigte Termine blockieren nicht fälschlich die Verfügbarkeit.
5. Ein Helfer außerhalb der Organisation kann nicht zugewiesen werden.
6. Ein Benutzer mit falschem Account-Typ kann nicht als Helfer zugewiesen werden.
7. Eine Verschiebung prüft die Verfügbarkeit am neuen Zeitfenster und schützt auch die bisherige Belegung.
8. Eine fehlgeschlagene Verschiebung hinterlässt weder einen halbfertigen Termin noch ein irreführendes Ereignis.

### Ereigniserzeugung

1. Änderung ausschließlich der Endzeit erzeugt ein neues Änderungsereignis.
2. Änderung ausschließlich der Startzeit erzeugt ein neues Änderungsereignis.
3. Mehrere aufeinanderfolgende Änderungen desselben Termins erzeugen jeweils unterscheidbare Ereignisse.
4. Ein Retry derselben fachlichen Änderung erzeugt kein zweites fachliches Ereignis.
5. Rollback der Terminänderung hinterlässt kein Event.
6. Erfolgreicher Commit enthält sowohl Terminänderung als auch Event.
7. Wiederholte Zustellung derselben Event-ID erzeugt keine unkontrollierte doppelte Benachrichtigung.

### Berechtigungen und Voice

1. Eine unberechtigte Person kann keinen Termin ändern.
2. Die Berechtigung wird unmittelbar vor Ausführung erneut geprüft.
3. Die KI kann keine beliebigen Event- oder RPC-Namen vorgeben.
4. Fehlgeschlagene externe Benachrichtigung verändert nicht den Terminstatus.
5. Bestätigungstoken sind an die konkrete Aktion gebunden und nur einmal verwendbar.

## 10. Offene Entscheidungen vor SQL-Entwurf

Folgende Punkte bleiben ausdrücklich offen:

1. Soll Doppelbelegung eines Helfers organisationsübergreifend verhindert werden? Empfehlung: ja, wenn es sich um dieselbe natürliche Person handelt.
2. Welcher Wege-/Ruhepuffer ist fachlich erforderlich?
3. Welche Mindestvorlaufzeit und welche Zukunftsregeln gelten?
4. Ist btree_gist in der Zielumgebung verfügbar und darf die Erweiterung installiert werden?
5. Welche Event-Statuswerte, Retry-Grenzen und Worker-Sperrregeln verwendet die bestehende Event-Verarbeitung tatsächlich?
6. Welche Kanaladapter werden zuerst unterstützt und welche Idempotenzmöglichkeiten bieten deren APIs?
7. Wie werden Benachrichtigungseinwilligungen, Widerruf, Telefonnummernwechsel und nicht zustellbare Nachrichten verwaltet?

Bis zur Entscheidung dürfen diese Regeln nicht als bereits implementiert dargestellt werden.

## 11. Änderungsregeln und nächste Schritte

V5.1 ergänzt V5.0, ersetzt es aber nicht automatisch. Vor einem späteren SQL-Entwurf müssen die Ergänzungen in die konsolidierte Konzeptfassung übernommen und auf Widersprüche geprüft werden.

Empfohlene Reihenfolge:

1. V5.1-Ergänzung fachlich prüfen.
2. Offene Entscheidungen festlegen.
3. Bestehende Event-Worker- und ACK-Logik read-only vollständig prüfen.
4. Termin- und Event-Datenmodell konsolidieren.
5. Separaten SQL-Migrationsentwurf erstellen.
6. Migration statisch prüfen und isoliert lokal testen.
7. Erst nach ausdrücklicher Freigabe Änderungen lokal anwenden.

**Keine Migration, kein Deployment, keine n8n-Änderung und kein Git-Commit durch dieses Dokument.**

---

**ENDE – ALLTAGSNAH VOICE-PLATTFORM V5.1 ERGÄNZUNG**  
**LOKALER KONZEPTENTWURF – NICHT AUSFÜHREN**
