import Link from 'next/link';
import { CalendarClock, ClipboardCheck, HandHeart, KeyRound, Search, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';

export const metadata = { title: "So funktioniert's" };

const FAMILY_STEPS = [
  { icon: UserPlus, title: 'Kostenlos registrieren', text: 'Mit E-Mail und Passwort – in unter zwei Minuten.' },
  { icon: HandHeart, title: 'Angehörige anlegen', text: 'Legen Sie fest, für wen Sie Hilfe organisieren. Adresse und Hinweise bleiben geschützt.' },
  { icon: Search, title: 'Hilfe auswählen', text: 'Leistung, Wunschtermin und Häufigkeit wählen – Schritt für Schritt, ohne langes Formular.' },
  { icon: CalendarClock, title: 'Bestätigung erhalten', text: 'Der Anbieter bestätigt Ihre Anfrage, plant einen Termin und teilt eine Helferin oder einen Helfer zu.' },
  { icon: ClipboardCheck, title: 'Nachweis einsehen', text: 'Nach dem Einsatz sehen Sie den vom Anbieter freigegebenen Leistungsnachweis.' },
];

export default function HowItWorksPage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6 lg:py-16">
      <p className="font-bold uppercase tracking-widest text-clay-600">So funktioniert&apos;s</p>
      <h1 className="mt-3 font-display text-4xl sm:text-5xl">Einfach für Familien. Verlässlich für alle.</h1>
      <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
        Ob Sie für Ihre Mutter Hilfe organisieren oder selbst Unterstützung suchen – so läuft es ab.
      </p>

      <ol className="relative mt-14 space-y-6 before:absolute before:left-7 before:top-4 before:h-[calc(100%-2rem)] before:w-px before:bg-border">
        {FAMILY_STEPS.map((s, i) => (
          <li key={s.title} className="relative flex gap-6">
            <span className="relative z-10 flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
              <s.icon className="h-6 w-6" />
            </span>
            <div className="flex-1 rounded-2xl border bg-white p-6">
              <p className="text-sm font-bold text-clay-600">Schritt {i + 1}</p>
              <h2 className="mt-1 text-xl font-bold">{s.title}</h2>
              <p className="mt-1 text-muted-foreground">{s.text}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-16 grid gap-6 md:grid-cols-2">
        <div className="rounded-3xl bg-secondary p-8">
          <KeyRound className="h-8 w-8 text-primary" />
          <h2 className="mt-4 font-display text-2xl">Gemeinsam organisieren</h2>
          <p className="mt-2 text-foreground/80">
            Geben Sie Geschwistern oder der betreuten Person selbst Zugriff per Einladungscode – wahlweise zum Verwalten
            oder nur zum Ansehen. Niemand wird automatisch zum Besitzer aller Daten.
          </p>
        </div>
        <div className="rounded-3xl bg-secondary p-8">
          <HandHeart className="h-8 w-8 text-primary" />
          <h2 className="mt-4 font-display text-2xl">Gemacht für jedes Alter</h2>
          <p className="mt-2 text-foreground/80">
            Große Schrift, starke Kontraste, klare Sprache und wenige Klicks – auf dem Smartphone, Tablet und Computer.
          </p>
        </div>
      </div>

      <div className="mt-14 flex flex-col items-center gap-4 text-center">
        <h2 className="font-display text-3xl">Bereit für den ersten Schritt?</h2>
        <Button asChild size="lg">
          <Link href="/registrieren">Kostenlos registrieren</Link>
        </Button>
      </div>
    </div>
  );
}
