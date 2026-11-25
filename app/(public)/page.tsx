import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  CalendarCheck2,
  FileCheck2,
  HeartHandshake,
  Lock,
  ShieldCheck,
  UserRound,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { ServiceGrid } from '@/components/site/service-grid';

const AUDIENCES = [
  {
    icon: Users,
    title: 'Für Angehörige',
    text: 'Organisieren Sie Unterstützung für Mutter, Vater oder Großeltern – auch aus der Ferne. Alle Termine und Nachweise an einem Ort.',
  },
  {
    icon: UserRound,
    title: 'Für Seniorinnen & Senioren',
    text: 'Große Schrift, klare Sprache, wenige Klicks. Finden Sie selbst Hilfe – oder lassen Sie sich von Ihrer Familie unterstützen.',
  },
  {
    icon: Building2,
    title: 'Für Anbieter',
    text: 'Anfragen, Einsätze, Helfer und Leistungsnachweise in einer Software. Ohne Installation, ohne Papierchaos.',
  },
];

const STEPS = [
  { title: 'Person anlegen', text: 'Sie legen fest, für wen Hilfe gebraucht wird. Adresse und Hinweise bleiben geschützt.' },
  { title: 'Hilfe auswählen', text: 'Haushalt, Einkauf, Begleitung oder Gesellschaft – einmalig oder regelmäßig.' },
  { title: 'Anbieter anfragen', text: 'Wählen Sie einen Anbieter aus Rheine und Umgebung und senden Sie Ihre Anfrage.' },
  { title: 'Entspannt verfolgen', text: 'Sie sehen Bestätigung, Termin, Helfer und den freigegebenen Leistungsnachweis.' },
];

const FAQ = [
  {
    q: 'Was kostet Alltagsnah für Familien?',
    a: 'Die Nutzung der Plattform ist für Angehörige sowie Seniorinnen und Senioren kostenlos. Sie bezahlen nur die Leistung des Anbieters zu dessen angegebenem Stundensatz.',
  },
  {
    q: 'Kann ich den Entlastungsbetrag der Pflegekasse nutzen?',
    a: 'Viele anerkannte Anbieter für Alltagshilfe können über den Entlastungsbetrag (§ 45b SGB XI) abrechnen. Fragen Sie den jeweiligen Anbieter direkt in Ihrer Anfrage danach.',
  },
  {
    q: 'Wer sieht die Adresse und Hinweise meiner Angehörigen?',
    a: 'Nur Sie, Personen, denen Sie Zugriff geben, und der Anbieter, an den Sie eine Anfrage senden. Helfer sehen ausschließlich die Angaben, die sie für ihren Einsatz benötigen.',
  },
  {
    q: 'Kann meine Mutter einen eigenen Zugang bekommen?',
    a: 'Ja. Sie erstellen einen Einladungscode und entscheiden, ob die Person nur ansehen oder auch selbst Termine verwalten darf.',
  },
  {
    q: 'In welchen Orten gibt es Alltagsnah?',
    a: 'Wir starten in Rheine, Neuenkirchen, Hörstel und der direkten Umgebung. Weitere Orte im Kreis Steinfurt folgen.',
  },
];

export default function HomePage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div className="grain absolute inset-0" aria-hidden />
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-2 lg:pb-28 lg:pt-16">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border bg-white px-4 py-1.5 text-sm font-bold text-primary">
              <span className="h-2 w-2 animate-pulse rounded-full bg-clay-500" /> Jetzt in Rheine und Umgebung
            </span>
            <h1 className="mt-6 font-display text-5xl leading-[1.08] sm:text-6xl lg:text-7xl">
              Hilfe im Alltag. <span className="text-primary">Ganz in Ihrer Nähe.</span>
            </h1>
            <p className="mt-6 max-w-xl text-xl text-muted-foreground">
              Alltagshilfe in Rheine für Seniorinnen, Senioren und ihre Familien: Haushalt, Einkauf, Begleitung und
              Gesellschaft – einfach anfragen, sicher organisieren.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/hilfe-finden">
                  Passende Hilfe finden <ArrowRight className="h-5 w-5" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/so-funktionierts">So funktioniert&apos;s</Link>
              </Button>
            </div>
            <ul className="mt-10 grid gap-3 text-foreground/80 sm:grid-cols-3">
              {[
                [BadgeCheck, 'Anbieter aus der Region'],
                [Lock, 'Daten geschützt'],
                [HeartHandshake, 'Für Familien kostenlos'],
              ].map(([Icon, label]) => {
                const I = Icon as typeof BadgeCheck;
                return (
                  <li key={label as string} className="flex items-center gap-2 font-bold">
                    <I className="h-5 w-5 text-primary" /> {label as string}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="relative animate-fade-up [animation-delay:150ms]">
            <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] shadow-2xl shadow-primary/10 lg:aspect-[5/6]">
              <Image src="/hero-care.webp" alt="Seniorin und Alltagshelferin lachen gemeinsam am Küchentisch" fill priority className="object-cover" sizes="(min-width: 1024px) 50vw, 100vw" />
            </div>
            <div className="absolute -left-4 bottom-8 max-w-[17rem] rounded-2xl border bg-white p-4 shadow-xl sm:-left-10">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <CalendarCheck2 className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-bold">Termin bestätigt</p>
                  <p className="text-sm text-muted-foreground">Do., 9:00 Uhr · Einkauf</p>
                </div>
              </div>
            </div>
            <div className="absolute -right-2 top-8 hidden rounded-2xl border bg-white p-4 shadow-xl sm:block lg:-right-6">
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-clay-50 text-clay-600">
                  <FileCheck2 className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-bold">Nachweis freigegeben</p>
                  <p className="text-sm text-muted-foreground">2 Std. Haushaltshilfe</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="border-y bg-white py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-12 max-w-2xl">
            <p className="font-bold uppercase tracking-widest text-clay-600">Leistungen</p>
            <h2 className="mt-3 font-display text-4xl sm:text-5xl">Wobei dürfen wir helfen?</h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Von der Haushaltshilfe bis zur Begleitung zum Arzt – wählen Sie aus, was im Alltag gerade gebraucht wird.
            </p>
          </div>
          <ServiceGrid />
        </div>
      </section>

      <section className="py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <h2 className="max-w-2xl font-display text-4xl sm:text-5xl">Eine Plattform. Für alle, die zusammen helfen.</h2>
          <div className="mt-12 grid gap-6 md:grid-cols-3">
            {AUDIENCES.map((a, i) => (
              <div key={a.title} className="rounded-3xl border bg-white p-8 transition-shadow duration-300 hover:shadow-lg" style={{ animationDelay: `${i * 80}ms` }}>
                <a.icon className="h-9 w-9 text-primary" />
                <h3 className="mt-5 font-display text-2xl">{a.title}</h3>
                <p className="mt-3 text-muted-foreground">{a.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="bg-secondary py-20 lg:py-28">
        <div className="mx-auto grid max-w-7xl items-center gap-14 px-4 sm:px-6 lg:grid-cols-2">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem]">
            <Image src="/shopping-help.webp" alt="Helfer trägt Einkäufe für einen Senior in der Innenstadt" fill className="object-cover" sizes="(min-width: 1024px) 50vw, 100vw" />
          </div>
          <div>
            <p className="font-bold uppercase tracking-widest text-clay-600">In vier Schritten</p>
            <h2 className="mt-3 font-display text-4xl sm:text-5xl">Von der Anfrage bis zum Nachweis</h2>
            <ol className="mt-10 space-y-6">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex gap-5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-primary font-display text-xl text-primary-foreground">
                    {i + 1}
                  </span>
                  <div>
                    <h3 className="text-xl font-bold">{s.title}</h3>
                    <p className="mt-1 text-foreground/75">{s.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="lg:col-span-1">
              <ShieldCheck className="h-10 w-10 text-primary" />
              <h2 className="mt-4 font-display text-4xl">Vertrauen ist kein Extra.</h2>
              <p className="mt-4 text-lg text-muted-foreground">
                Familien entscheiden, wer was sehen darf. Anbieter sehen nur ihre eigenen Kundinnen und Kunden.
              </p>
            </div>
            {[
              ['Familien-Berechtigungen', 'Mehrere Angehörige, klare Rollen: verwalten oder nur ansehen. Die betreute Person bleibt im Mittelpunkt.'],
              ['Nur das Nötige für Helfer', 'Helfer sehen ausschließlich ihre eigenen Einsätze – keine vollständige Kundenakte, keine Gesundheitsdaten.'],
              ['Nachvollziehbare Nachweise', 'Jeder Einsatz wird dokumentiert, vom Anbieter freigegeben und lässt sich danach nicht mehr unbemerkt ändern.'],
              ['Regional verankert', 'Anbieter aus Rheine, Neuenkirchen, Hörstel und Umgebung – Menschen, die Ihre Nachbarschaft kennen.'],
            ].map(([t, d]) => (
              <div key={t} className="rounded-3xl border bg-white p-7">
                <h3 className="text-xl font-bold">{t}</h3>
                <p className="mt-2 text-muted-foreground">{d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 sm:px-6">
        <div className="relative mx-auto max-w-7xl overflow-hidden rounded-[2.5rem] bg-primary px-8 py-16 text-primary-foreground sm:px-14 lg:py-20">
          <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-white/5" aria-hidden />
          <div className="absolute -bottom-32 right-40 h-80 w-80 rounded-full bg-clay-500/20" aria-hidden />
          <div className="relative grid items-center gap-10 lg:grid-cols-[1.4fr_1fr]">
            <div>
              <h2 className="font-display text-4xl sm:text-5xl">Sie bieten Alltagshilfe an?</h2>
              <p className="mt-4 max-w-xl text-lg text-white/85">
                Werden Sie Pilotpartner in Rheine: Anfragen empfangen, Helfer einplanen und Nachweise digital freigeben.
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
              <Button asChild size="lg" className="bg-white text-primary hover:bg-white/90">
                <Link href="/registrieren?typ=anbieter">Als Anbieter starten</Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="border-white/40 bg-transparent text-white hover:bg-white/10 hover:text-white">
                <Link href="/fuer-anbieter">Mehr erfahren</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      <section className="py-20 lg:py-28">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <h2 className="text-center font-display text-4xl sm:text-5xl">Häufige Fragen</h2>
          <Accordion type="single" collapsible className="mt-10">
            {FAQ.map((f) => (
              <AccordionItem key={f.q} value={f.q}>
                <AccordionTrigger className="text-left text-lg font-bold hover:no-underline">{f.q}</AccordionTrigger>
                <AccordionContent className="text-base text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>
    </>
  );
}
