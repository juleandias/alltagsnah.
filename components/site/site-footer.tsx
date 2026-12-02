import Link from 'next/link';
import { Mail, MapPin, Phone } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { SocialLinks, hasSocialLinks } from '@/components/site/social-links';

const COLUMNS = [
  {
    title: 'Hilfe bekommen',
    links: [
      { href: '/hilfe-finden', label: 'Hilfe finden' },
      { href: '/anbieter', label: 'Anbieter in Rheine' },
      { href: '/helfer', label: 'Freigegebene Helferprofile' },
      { href: '/so-funktionierts', label: "So funktioniert's" },
      { href: '/pflege-interesse', label: 'Interesse an künftigen Pflegeleistungen' },
      { href: '/registrieren?typ=familie', label: 'Als Angehörige registrieren' },
    ],
  },
  {
    title: 'Mitmachen',
    links: [
      { href: '/registrieren?typ=helfer', label: 'Helfer werden' },
      { href: '/#selbststaendige', label: 'Für Selbstständige' },
      { href: '/fuer-anbieter', label: 'Für Anbieter: Vorteile & Pakete' },
      { href: '/registrieren?typ=anbieter', label: 'Als Anbieter starten' },
    ],
  },
  {
    title: 'Rechtliches',
    links: [
      { href: '/impressum', label: 'Impressum' },
      { href: '/datenschutz', label: 'Datenschutz' },
    ],
  },
];

export function SiteFooter() {
  const social = hasSocialLinks();
  return (
    <footer className="bg-[hsl(170_45%_12%)] text-white">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 md:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <Logo tone="light" />
          <p className="mt-5 max-w-sm text-white/80">
            Alltagshilfe aus der Nachbarschaft – für Seniorinnen, Senioren und ihre Familien in Rheine, Neuenkirchen,
            Hörstel und Umgebung.
          </p>
          <ul className="mt-6 space-y-2 text-white/80">
            <li className="flex items-center gap-2"><MapPin className="h-4 w-4" aria-hidden /> Rheine, Kreis Steinfurt</li>
            <li className="flex items-center gap-2"><Phone className="h-4 w-4" aria-hidden /> 05971 000000</li>
            <li className="flex items-center gap-2"><Mail className="h-4 w-4" aria-hidden /> hallo@alltagsnah.de</li>
          </ul>
          {social && (
            <div className="mt-6">
              <p className="text-sm font-bold text-white/70">Folgen Sie uns</p>
              <SocialLinks tone="dark" className="mt-3" />
            </div>
          )}
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2 className="font-bold text-white">{c.title}</h2>
            <ul className="mt-4 space-y-1">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="inline-flex min-h-[40px] items-center rounded-md text-white/75 transition-colors hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-7xl px-4 py-6 text-sm text-white/65 sm:px-6">
          © {new Date().getFullYear()} Alltagsnah · Pilotphase Rheine · Alltagsnah ist eine Software-Plattform und erbringt selbst keine Pflege- oder Betreuungsleistungen.
        </p>
      </div>
    </footer>
  );
}
