import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  BadgeCheck,
  Briefcase,
  Building2,
  CalendarCheck2,
  Check,
  EyeOff,
  FileCheck2,
  HandHeart,
  HandHelping,
  KeyRound,
  Lock,
  Mail,
  MapPin,
  Phone,
  ScrollText,
  UserRound,
  Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { ServiceGrid } from '@/components/site/service-grid';
import { SocialLinks, hasSocialLinks } from '@/components/site/social-links';
import { NearbyRings } from '@/components/site/nearby-rings';

export const metadata = {
  title: { absolute: 'Alltagsnah – Alltag einfach organisiert. Alltagshilfe in Rheine und Umgebung' },
  alternates: { canonical: '/' },
};

const ENTRY_POINTS = [
  { href: '#senioren', icon: HandHeart, title: 'Ich brauche Hilfe', text: 'Unterstützung im Alltag – für mich selbst.' },
  { href: '#familien', icon: Users, title: 'Ich bin Angehörige/r', text: 'Hilfe für Eltern oder Großeltern organisieren.' },
  { href: '#helfer', icon: HandHelping, title: 'Ich möchte helfen', text: 'Im Team eines Dienstes Menschen unterstützen.' },
  { href: '#selbststaendige', icon: Briefcase, title: 'Ich bin selbstständig', text: 'Alltagshilfe als eigenes Angebot.' },
  { href: '#anbieter', icon: Building2, title: 'Ich führe einen Dienst', text: 'Anfragen, Team und Nachweise digital.' },
];

const STEPS = [
  { title: 'Person anlegen', text: 'Sie legen fest, für wen Hilfe gebraucht wird. Adresse und Hinweise bleiben geschützt.' },
  { title: 'Hilfe auswählen', text: 'Haushalt, Einkauf, Begleitung oder Gesellschaft – einmalig oder regelmäßig.' },
  { title: 'Anbieter anfragen', text: 'Sie wählen einen Anbieter aus Rheine und Umgebung und senden Ihre Anfrage.' },
  { title: 'Entspannt verfolgen', text: 'Bestätigung, Termin, Helfer und freigegebener Leistungsnachweis an einem Ort.' },
];

const TRUST = [
  { icon: KeyRound, title: 'Sie entscheiden über den Zugriff', text: 'Mehrere Angehörige, klare Rollen: verwalten oder nur ansehen. Die betreute Person bleibt im Mittelpunkt.' },
  { icon: EyeOff, title: 'Nur das Nötige für Helfer', text: 'Helfer sehen ausschließlich ihre eigenen Einsätze – keine vollständige Kundenakte, keine Gesundheitsdaten.' },
  { icon: ScrollText, title: 'Nachvollziehbare Nachweise', text: 'Jeder Einsatz wird dokumentiert und vom Anbieter freigegeben. Spätere Änderungen sind protokolliert.' },
  { icon: BadgeCheck, title: 'Geprüfte Anbieter', text: 'Anbieter werden vor der Freischaltung von uns geprüft. Wir zeigen nur Angaben, die wir bestätigt haben.' },
  { icon: Lock, title: 'Geschützte Dokumente', text: 'Dokumente liegen in privatem Speicher, werden vor der Freigabe geprüft und sind nur für Berechtigte sichtbar.' },
  { icon: MapPin, title: 'Regional verankert', text: 'Anbieter aus Rheine, Neuenkirchen, Hörstel und Umgebung – Menschen, die Ihre Nachbarschaft kennen.' },
];

const FAQ = [
  {
    q: 'Was kostet Alltagsnah für Familien?',
    a: 'Die Nutzung der Plattform ist für Angehörige sowie Seniorinnen und Senioren kostenlos. Sie bezahlen nur die Leistung des Anbieters zu dessen angegebenem Stundensatz.',
  },
  {
    q: 'Kann ich den Entlastungsbetrag der Pflegekasse nutzen?',
    a: 'Viele anerkannte Anbieter für Alltagshilfe können über den Entlastungsbetrag (§ 45b SGB XI) abrechnen. Ob das im Einzelfall möglich ist, entscheidet Ihre Pflegekasse – fragen Sie den jeweiligen Anbieter direkt in Ihrer Anfrage danach.',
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
    q: 'Erbringt Alltagsnah selbst Pflege oder Betreuung?',
    a: 'Nein. Alltagsnah ist eine Software-Plattform. Die Leistungen erbringen die Anbieter und ihre Helferinnen und Helfer.',
  },
  {
    q: 'In welchen Orten gibt es Alltagsnah?',
    a: 'Wir starten in Rheine, Neuenkirchen, Hörstel und der direkten Umgebung. Weitere Orte im Kreis Steinfurt folgen.',
  },
];

function CheckList({ items, className }: { items: string[]; className?: string }) {
  return (
    <ul className={className ?? 'mt-6 space-y-3'}>
      {items.map((i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent text-accent-foreground">
            <Check className="h-4 w-4" aria-hidden />
          </span>
          <span className="text-foreground/85">{i}</span>
        </li>
      ))}
    </ul>
  );
}

export default function HomePage() {
  const social = hasSocialLinks();

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden" aria-labelledby="hero-title">
        <div className="relative mx-auto grid max-w-7xl items-center gap-12 px-4 pb-16 pt-8 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pb-24 lg:pt-14">
          <div className="animate-fade-up">
            <p className="inline-flex items-center gap-2 rounded-full border bg-card px-4 py-1.5 text-sm font-bold text-primary shadow-soft">
              <MapPin className="h-4 w-4" aria-hidden /> Alltagshilfe in Rheine und Umgebung
            </p>
            <h1 id="hero-title" className="mt-6 font-display text-[2.6rem] leading-[1.06] sm:text-6xl lg:text-[4.25rem]">
              Alltag einfach organisiert. <span className="text-primary">Ganz in der Nähe.</span>
            </h1>
            <p className="mt-6 max-w-xl text-xl text-muted-foreground">
              Haushalt, Einkauf, Begleitung und Gesellschaft – Alltagsnah verbindet Seniorinnen, Senioren und ihre
              Familien mit Alltagshilfe aus der Region. Einfach anfragen, gemeinsam im Blick behalten.
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/hilfe-finden" data-testid="cta-find-help">
                  Hilfe finden <ArrowRight className="h-5 w-5" aria-hidden />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="#helfer" data-testid="cta-become-helper">Helfer werden</Link>
              </Button>
            </div>
            <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-3 text-foreground/80">
              {[
                [BadgeCheck, 'Geprüfte Anbieter aus der Region'],
                [Lock, 'Daten geschützt'],
                [HandHeart, 'Für Familien kostenlos'],
              ].map(([Icon, label]) => {
                const I = Icon as typeof BadgeCheck;
                return (
                  <li key={label as string} className="flex items-center gap-2 font-bold">
                    <I className="h-5 w-5 text-primary" aria-hidden /> {label as string}
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="relative animate-fade-up [animation-delay:120ms]">
            <NearbyRings className="pointer-events-none absolute -right-24 -top-20 hidden h-[34rem] w-[34rem] text-sage/50 lg:block" />
            <div className="relative aspect-[4/3] overflow-hidden rounded-[1.75rem] shadow-lift lg:aspect-[5/6]">
              <Image src="/hero-care.webp" alt="Seniorin und Alltagshelferin lachen gemeinsam am Küchentisch" fill priority className="object-cover" sizes="(min-width: 1024px) 50vw, 100vw" />
            </div>
            <div className="absolute -left-3 bottom-6 max-w-[17rem] rounded-2xl border bg-card p-4 shadow-lift sm:-left-8" aria-hidden>
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                  <CalendarCheck2 className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-bold">Termin bestätigt</p>
                  <p className="text-sm text-muted-foreground">Beispiel: Do., 9:00 Uhr · Einkauf</p>
                </div>
              </div>
            </div>
            <div className="absolute -right-2 top-6 hidden rounded-2xl border bg-card p-4 shadow-lift sm:block lg:-right-5" aria-hidden>
              <div className="flex items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-secondary text-clay-700">
                  <FileCheck2 className="h-6 w-6" />
                </span>
                <div>
                  <p className="font-bold">Nachweis freigegeben</p>
                  <p className="text-sm text-muted-foreground">Beispiel: 2 Std. Haushaltshilfe</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Entry points */}
      <section aria-labelledby="entry-title" className="border-y bg-card">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6">
          <h2 id="entry-title" className="font-display text-2xl sm:text-3xl">Wer sind Sie?</h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5" data-testid="entry-points">
            {ENTRY_POINTS.map((e) => (
              <li key={e.href}>
                <Link
                  href={e.href}
                  className="group flex h-full flex-col rounded-2xl border bg-background p-5 transition-colors duration-200 hover:border-primary/40 hover:bg-accent/60"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                    <e.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="mt-4 flex items-center gap-1.5 text-lg font-bold">
                    {e.title}
                    <ArrowRight className="h-4 w-4 text-primary transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </span>
                  <span className="mt-1 text-muted-foreground">{e.text}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* How it works */}
      <section id="so-funktionierts" aria-labelledby="how-title" className="py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="eyebrow">So funktioniert&apos;s</p>
            <h2 id="how-title" className="mt-3 font-display text-4xl sm:text-5xl">Von der Anfrage bis zum Nachweis</h2>
          </div>
          <ol className="mt-12 grid gap-px overflow-hidden rounded-2xl border bg-border sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.title} className="bg-card p-7">
                <span className="font-display text-4xl text-sage" aria-hidden>0{i + 1}</span>
                <h3 className="mt-3 text-xl font-bold">
                  <span className="sr-only">Schritt {i + 1}: </span>
                  {s.title}
                </h3>
                <p className="mt-2 text-muted-foreground">{s.text}</p>
              </li>
            ))}
          </ol>
          <Button asChild variant="tertiary" className="mt-6 px-0 hover:bg-transparent hover:underline">
            <Link href="/so-funktionierts">Alle Schritte im Detail <ArrowRight className="h-4 w-4" aria-hidden /></Link>
          </Button>
        </div>
      </section>

      {/* Services */}
      <section id="leistungen" aria-labelledby="services-title" className="border-y bg-secondary/60 py-20 lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="mb-12 max-w-2xl">
            <p className="eyebrow">Leistungen</p>
            <h2 id="services-title" className="mt-3 font-display text-4xl sm:text-5xl">Wobei dürfen wir helfen?</h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Von der Haushaltshilfe bis zur Begleitung zum Arzt – wählen Sie aus, was im Alltag gerade gebraucht wird.
            </p>
          </div>
          <ServiceGrid />
        </div>
      </section>

      {/* Families & seniors */}
      <section aria-labelledby="families-title" className="py-20 lg:py-28">
        <div className="mx-auto grid max-w-7xl items-start gap-14 px-4 sm:px-6 lg:grid-cols-2">
          <div id="familien">
            <div className="relative aspect-[16/10] overflow-hidden rounded-[1.75rem]">
              <Image src="/shopping-help.webp" alt="Helfer trägt Einkäufe für einen Senior in der Innenstadt" fill className="object-cover" sizes="(min-width: 1024px) 50vw, 100vw" />
            </div>
            <p className="eyebrow mt-10">Für Familien</p>
            <h2 id="families-title" className="mt-3 font-display text-3xl sm:text-4xl">Hilfe organisieren – auch aus der Ferne</h2>
            <CheckList
              items={[
                'Mehrere Angehörige teilen sich die Organisation mit klaren Rollen',
                'Termine, Helfer und Nachweise für jede betreute Person an einem Ort',
                'Belege und Dokumente geschützt ablegen und gezielt teilen',
              ]}
            />
            <Button asChild size="lg" className="mt-8">
              <Link href="/registrieren?typ=familie">Als Angehörige/r starten</Link>
            </Button>
          </div>

          <div id="senioren" className="rounded-[1.75rem] bg-primary p-8 text-primary-foreground sm:p-12 lg:mt-24">
            <UserRound className="h-10 w-10 text-sage" aria-hidden />
            <p className="mt-6 text-sm font-bold uppercase tracking-[0.16em] text-primary-foreground/75">Für Seniorinnen &amp; Senioren</p>
            <h2 className="mt-3 font-display text-3xl sm:text-4xl">Große Schrift. Klare Worte. Wenige Klicks.</h2>
            <p className="mt-5 text-xl leading-relaxed text-primary-foreground/90">
              Sie können selbst Hilfe anfragen, Ihre Termine sehen und wissen, wer kommt. Oder Ihre Familie übernimmt
              die Organisation – ganz wie Sie möchten.
            </p>
            <Button asChild size="lg" className="mt-8 bg-primary-foreground text-primary hover:bg-primary-foreground/90">
              <Link href="/registrieren?typ=senior">Hilfe für mich anfragen</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Helpers & self-employed */}
      <section aria-labelledby="helpers-title" className="border-y bg-card py-20 lg:py-28">
        <div className="mx-auto grid max-w-7xl gap-x-16 gap-y-14 px-4 sm:px-6 lg:grid-cols-2">
          <div id="helfer">
            <p className="eyebrow">Für Helferinnen &amp; Helfer</p>
            <h2 id="helpers-title" className="mt-3 font-display text-3xl sm:text-4xl">Gebraucht werden. Ganz in Ihrer Nähe.</h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Sie unterstützen Menschen im Team eines Alltagshilfe-Dienstes? Mit dem Team-Code Ihres Dienstes sehen Sie
              Ihre Einsätze übersichtlich auf dem Smartphone.
            </p>
            <CheckList
              items={[
                'Einsätze des Tages mit allen nötigen Hinweisen',
                'Leistungsnachweis direkt vor Ort erfassen',
                'Sie sehen nur Ihre eigenen Einsätze – nicht mehr',
              ]}
            />
            <Button asChild size="lg" className="mt-8">
              <Link href="/registrieren?typ=helfer">Helfer werden</Link>
            </Button>
          </div>

          <div id="selbststaendige" className="lg:border-l lg:pl-16">
            <p className="eyebrow">Für Selbstständige</p>
            <h2 className="mt-3 font-display text-3xl sm:text-4xl">Ihr eigenes Angebot – professionell organisiert</h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Sie bieten Alltagshilfe selbstständig an? Sie können heute schon als Einzelunternehmen ein Anbieterprofil
              anlegen, Leistungen beschreiben und Anfragen empfangen. Nach der Prüfung wird Ihr Profil freigeschaltet.
            </p>
            <CheckList
              items={[
                'Eigenes Profil mit Leistungen, Einsatzgebiet und Stundensatz',
                'Anfragen, Termine und Nachweise in einer Übersicht',
                'Fragen zu Gewerbe und Steuern klären Sie bitte mit den zuständigen Stellen oder Ihrer Beratung',
              ]}
            />
            <Button asChild size="lg" variant="outline" className="mt-8">
              <Link href="/registrieren?typ=anbieter">Als Einzelunternehmen starten</Link>
            </Button>
          </div>
        </div>
      </section>

      {/* Providers */}
      <section id="anbieter" aria-labelledby="providers-title" className="py-20 lg:py-28">
        <div className="mx-auto grid max-w-7xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
          <div className="relative aspect-[4/3] overflow-hidden rounded-[1.75rem] lg:order-2">
            <Image src="/provider-team.webp" alt="Team eines Alltagshilfe-Dienstes plant Einsätze am Tablet" fill className="object-cover" sizes="(min-width: 1024px) 50vw, 100vw" />
          </div>
          <div>
            <p className="eyebrow">Für Anbieter</p>
            <h2 id="providers-title" className="mt-3 font-display text-4xl sm:text-5xl">Mehr Zeit für Menschen. Weniger für Papier.</h2>
            <p className="mt-4 text-lg text-muted-foreground">
              Anfragen empfangen, Helfer einplanen und Leistungsnachweise digital freigeben – ohne Installation, direkt
              im Browser. In der Pilotphase in Rheine kostenlos.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Button asChild size="lg">
                <Link href="/registrieren?typ=anbieter">Als Anbieter starten</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/fuer-anbieter">Vorteile &amp; Pakete</Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* Trust & safety */}
      <section id="vertrauen" aria-labelledby="trust-title" className="bg-[hsl(170_45%_12%)] py-20 text-white lg:py-28">
        <div className="mx-auto max-w-7xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-sm font-bold uppercase tracking-[0.16em] text-sage">Vertrauen &amp; Sicherheit</p>
            <h2 id="trust-title" className="mt-3 font-display text-4xl sm:text-5xl">Vertrauen ist kein Extra.</h2>
            <p className="mt-4 text-lg text-white/80">
              Wir zeigen nur, was wirklich geprüft ist – und jede Person sieht nur, was sie sehen darf.
            </p>
          </div>
          <ul className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {TRUST.map((t) => (
              <li key={t.title} className="border-t border-white/15 pt-6">
                <t.icon className="h-7 w-7 text-sage" aria-hidden />
                <h3 className="mt-4 text-xl font-bold">{t.title}</h3>
                <p className="mt-2 text-white/75">{t.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" aria-labelledby="faq-title" className="py-20 lg:py-28">
        <div className="mx-auto max-w-3xl px-4 sm:px-6">
          <p className="eyebrow text-center">FAQ</p>
          <h2 id="faq-title" className="mt-3 text-center font-display text-4xl sm:text-5xl">Häufige Fragen</h2>
          <Accordion type="single" collapsible className="mt-10">
            {FAQ.map((f) => (
              <AccordionItem key={f.q} value={f.q}>
                <AccordionTrigger className="min-h-[56px] text-left text-lg font-bold hover:no-underline">{f.q}</AccordionTrigger>
                <AccordionContent className="text-base text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      {/* Contact */}
      <section id="kontakt" aria-labelledby="contact-title" className="px-4 pb-20 sm:px-6 lg:pb-28">
        <div className="mx-auto grid max-w-7xl gap-10 rounded-[1.75rem] border bg-secondary/70 p-8 sm:p-12 lg:grid-cols-[1.3fr_1fr]">
          <div>
            <p className="eyebrow">Kontakt</p>
            <h2 id="contact-title" className="mt-3 font-display text-3xl sm:text-4xl">Fragen? Wir sind für Sie da.</h2>
            <p className="mt-4 max-w-xl text-lg text-muted-foreground">
              Ob Sie Hilfe suchen, mithelfen möchten oder einen Dienst führen – schreiben Sie uns oder rufen Sie an.
            </p>
            {social && (
              <div className="mt-8">
                <p className="font-bold">Alltagsnah in den sozialen Medien</p>
                <SocialLinks withLabels className="mt-3" />
              </div>
            )}
          </div>
          <ul className="space-y-3 self-center">
            <li>
              <a href="mailto:hallo@alltagsnah.de" className="flex min-h-[56px] items-center gap-3 rounded-xl border bg-card px-5 font-bold transition-colors hover:border-primary/40">
                <Mail className="h-5 w-5 text-primary" aria-hidden /> hallo@alltagsnah.de
              </a>
            </li>
            <li>
              <a href="tel:+495971000000" className="flex min-h-[56px] items-center gap-3 rounded-xl border bg-card px-5 font-bold transition-colors hover:border-primary/40">
                <Phone className="h-5 w-5 text-primary" aria-hidden /> 05971 000000
              </a>
            </li>
            <li className="flex min-h-[56px] items-center gap-3 px-5 text-muted-foreground">
              <MapPin className="h-5 w-5 text-primary" aria-hidden /> Rheine, Kreis Steinfurt
            </li>
          </ul>
        </div>
      </section>
    </>
  );
}
