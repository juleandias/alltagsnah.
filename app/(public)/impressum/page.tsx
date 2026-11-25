export const metadata = { title: 'Impressum' };

export default function ImprintPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-12 sm:px-6 lg:py-16">
      <h1 className="font-display text-4xl">Impressum</h1>
      <div className="mt-8 space-y-6 text-lg text-foreground/85">
        <p className="rounded-2xl bg-amber-50 p-4 text-base text-amber-900">
          Platzhalter: Bitte vor dem Live-Betrieb mit den vollständigen Angaben des Betreibers ergänzen.
        </p>
        <section>
          <h2 className="text-xl font-bold">Angaben gemäß § 5 DDG</h2>
          <p className="mt-2">Alltagsnah (Betreibername)<br />Musterstraße 1<br />48431 Rheine</p>
        </section>
        <section>
          <h2 className="text-xl font-bold">Kontakt</h2>
          <p className="mt-2">Telefon: 05971 000000<br />E-Mail: hallo@alltagsnah.de</p>
        </section>
        <section>
          <h2 className="text-xl font-bold">Verantwortlich für den Inhalt</h2>
          <p className="mt-2">Vorname Nachname, Anschrift wie oben</p>
        </section>
      </div>
    </article>
  );
}
