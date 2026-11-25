import Image from 'next/image';
import Link from 'next/link';
import { CalendarRange, Check, ClipboardList, Inbox, ShieldCheck, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const metadata = { title: 'Software für Anbieter von Alltagshilfe' };

const FEATURES = [
  { icon: Inbox, title: 'Anfragen an einem Ort', text: 'Strukturierte Anfragen mit Leistung, Wunschzeit und Häufigkeit – annehmen oder ablehnen mit einem Klick.' },
  { icon: CalendarRange, title: 'Einsatzplanung', text: 'Termine anlegen, Helfer zuteilen und die Woche im Blick behalten.' },
  { icon: Users, title: 'Helfer-App inklusive', text: 'Ihre Helfer sehen nur ihre eigenen Einsätze – optimiert fürs Smartphone.' },
  { icon: ClipboardList, title: 'Digitale Leistungsnachweise', text: 'Helfer dokumentieren vor Ort, Sie prüfen und geben frei. Schluss mit Zettelwirtschaft.' },
  { icon: ShieldCheck, title: 'Mandantentrennung', text: 'Ihre Kundendaten gehören Ihnen. Andere Anbieter haben keinerlei Zugriff.' },
];

const PLANS = [
  { name: 'Pilot', price: '0 €', note: 'in der Pilotphase Rheine', items: ['Anbieterprofil & Leistungen', 'Anfragen & Einsatzplanung', 'Bis zu 10 Helfer', 'Digitale Nachweise'], highlight: true },
  { name: 'Start', price: '49 €', note: 'pro Monat, ab Version 0.2', items: ['Alles aus Pilot', 'Bis zu 25 Helfer', 'Wiederkehrende Termine', 'Export für Buchhaltung'] },
  { name: 'Wachstum', price: '119 €', note: 'pro Monat, ab Version 0.2', items: ['Alles aus Start', 'Unbegrenzt Helfer', 'Mehrere Standorte', 'Automatische Zuordnung'] },
];

export default function ForProvidersPage() {
  return (
    <>
      <section className="mx-auto grid max-w-7xl items-center gap-12 px-4 py-12 sm:px-6 lg:grid-cols-2 lg:py-20">
        <div>
          <p className="font-bold uppercase tracking-widest text-clay-600">Für Anbieter</p>
          <h1 className="mt-3 font-display text-4xl sm:text-5xl lg:text-6xl">Mehr Zeit für Menschen. Weniger für Papier.</h1>
          <p className="mt-5 text-lg text-muted-foreground">
            Die Software für Alltagshilfe-Dienste im Münsterland: Kundenanfragen, Einsatzplanung, Helfer und
            Leistungsnachweise – ohne Installation, direkt im Browser.
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row">
            <Button asChild size="lg">
              <Link href="/registrieren?typ=anbieter">Kostenlos Pilotpartner werden</Link>
            </Button>
          </div>
        </div>
        <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] shadow-xl">
          <Image src="/provider-team.webp" alt="Team eines Alltagshilfe-Dienstes plant Einsätze am Tablet" fill className="object-cover" sizes="(min-width: 1024px) 50vw, 100vw" />
        </div>
      </section>

      <section className="border-y bg-white py-20">
        <div className="mx-auto grid max-w-7xl gap-5 px-4 sm:px-6 md:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.title} className="rounded-3xl border p-7 transition-all duration-300 hover:-translate-y-1 hover:shadow-lg">
              <f.icon className="h-8 w-8 text-primary" />
              <h2 className="mt-4 text-xl font-bold">{f.title}</h2>
              <p className="mt-2 text-muted-foreground">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-7xl px-4 py-20 sm:px-6">
        <h2 className="text-center font-display text-4xl sm:text-5xl">Faire Pakete</h2>
        <p className="mx-auto mt-4 max-w-xl text-center text-lg text-muted-foreground">
          Während der Pilotphase ist die Nutzung kostenlos. Danach wählen Sie das Paket, das zu Ihrem Dienst passt.
        </p>
        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {PLANS.map((p) => (
            <div key={p.name} className={`flex flex-col rounded-3xl border p-8 ${p.highlight ? 'border-primary bg-primary text-primary-foreground shadow-xl' : 'bg-white'}`}>
              <h3 className="text-xl font-bold">{p.name}</h3>
              <p className="mt-4 font-display text-5xl">{p.price}</p>
              <p className={p.highlight ? 'text-white/80' : 'text-muted-foreground'}>{p.note}</p>
              <ul className="mt-6 flex-1 space-y-3">
                {p.items.map((i) => (
                  <li key={i} className="flex items-center gap-2">
                    <Check className={`h-5 w-5 ${p.highlight ? 'text-white' : 'text-primary'}`} /> {i}
                  </li>
                ))}
              </ul>
              {p.highlight && (
                <Button asChild size="lg" className="mt-8 bg-white text-primary hover:bg-white/90">
                  <Link href="/registrieren?typ=anbieter">Jetzt starten</Link>
                </Button>
              )}
            </div>
          ))}
        </div>
      </section>
    </>
  );
}
