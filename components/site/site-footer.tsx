import Link from 'next/link';
import { Mail, MapPin, Phone } from 'lucide-react';
import { Logo } from '@/components/brand/logo';

const COLUMNS = [
  {
    title: 'Für Familien',
    links: [
      { href: '/hilfe-finden', label: 'Hilfe finden' },
      { href: '/anbieter', label: 'Anbieter in Rheine' },
      { href: '/so-funktionierts', label: "So funktioniert's" },
      { href: '/pflege-interesse', label: 'Interesse an künftigen Pflegeleistungen' },
      { href: '/registrieren', label: 'Registrieren' },
    ],
  },
  {
    title: 'Für Anbieter',
    links: [
      { href: '/fuer-anbieter', label: 'Vorteile & Pakete' },
      { href: '/registrieren?typ=anbieter', label: 'Als Anbieter starten' },
      { href: '/registrieren?typ=helfer', label: 'Als Helfer beitreten' },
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
  return (
    <footer className="border-t bg-[#0f3b31] text-white">
      <div className="mx-auto grid max-w-7xl gap-12 px-4 py-16 sm:px-6 md:grid-cols-2 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <div className="inline-block rounded-2xl bg-background px-3 py-2">
            <Logo />
          </div>
          <p className="mt-5 max-w-sm text-white/80">
            Alltagshilfe aus der Nachbarschaft – für Seniorinnen, Senioren und ihre Familien in Rheine, Neuenkirchen,
            Hörstel und Umgebung.
          </p>
          <ul className="mt-6 space-y-2 text-white/80">
            <li className="flex items-center gap-2"><MapPin className="h-4 w-4" /> Rheine, Kreis Steinfurt</li>
            <li className="flex items-center gap-2"><Phone className="h-4 w-4" /> 05971 000000</li>
            <li className="flex items-center gap-2"><Mail className="h-4 w-4" /> hallo@alltagsnah.de</li>
          </ul>
        </div>
        {COLUMNS.map((c) => (
          <div key={c.title}>
            <h3 className="font-bold text-white">{c.title}</h3>
            <ul className="mt-4 space-y-3">
              {c.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-white/75 transition-colors hover:text-white">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <p className="mx-auto max-w-7xl px-4 py-6 text-sm text-white/60 sm:px-6">
          © {new Date().getFullYear()} Alltagsnah · Pilotphase Rheine · Mit Sorgfalt im Münsterland entwickelt
        </p>
      </div>
    </footer>
  );
}
