export const metadata = { title: 'Datenschutz' };

const SECTIONS = [
  ['Verantwortliche Stelle', 'Verantwortlich für die Datenverarbeitung auf dieser Plattform ist der im Impressum genannte Betreiber.'],
  ['Welche Daten wir verarbeiten', 'Kontodaten (Name, E-Mail, Telefon), Angaben zu betreuten Personen (Name, Adresse, Hinweise), Anfragen, Termine und Leistungsnachweise.'],
  ['Zweck der Verarbeitung', 'Vermittlung und Organisation von Alltagshilfe zwischen Familien, Anbietern und Helfern sowie die Dokumentation erbrachter Leistungen.'],
  ['Wer Zugriff hat', 'Nur Sie und Personen, denen Sie Zugriff gewähren. Anbieter sehen ausschließlich Daten zu Anfragen, die an sie gerichtet wurden. Helfer sehen nur die für ihren Einsatz notwendigen Angaben.'],
  ['Speicherort', 'Die Daten werden verschlüsselt übertragen und in einer geschützten Datenbank gespeichert. Vor dem Live-Betrieb werden EU-Datenstandort und Auftragsverarbeitungsverträge geprüft.'],
  ['Ihre Rechte', 'Sie haben das Recht auf Auskunft, Berichtigung, Löschung, Einschränkung der Verarbeitung, Datenübertragbarkeit und Beschwerde bei einer Aufsichtsbehörde.'],
];

export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
      <h1 className="font-display text-4xl">Datenschutzerklärung</h1>
      <p className="mt-6 rounded-2xl bg-amber-50 p-4 text-amber-900">
        Entwurf für die Pilotphase mit Testdaten. Vor der Verarbeitung echter personenbezogener Daten ist eine rechtliche
        Prüfung erforderlich.
      </p>
      <div className="mt-8 space-y-8">
        {SECTIONS.map(([t, d]) => (
          <section key={t}>
            <h2 className="text-xl font-bold">{t}</h2>
            <p className="mt-2 text-lg text-foreground/85">{d}</p>
          </section>
        ))}
      </div>
    </article>
  );
}
