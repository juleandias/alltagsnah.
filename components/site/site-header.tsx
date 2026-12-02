'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-provider';
import { homePathFor } from '@/lib/access';
import { cn } from '@/lib/utils';

const LINKS = [
  { href: '/hilfe-finden', label: 'Hilfe finden' },
  { href: '/anbieter', label: 'Anbieter' },
  { href: '/helfer', label: 'Helferprofile' },
  { href: '/so-funktionierts', label: "So funktioniert's" },
  { href: '/#helfer', label: 'Helfer werden' },
  { href: '/fuer-anbieter', label: 'Für Anbieter' },
];

const isCurrent = (pathname: string, href: string) => !href.includes('#') && pathname.startsWith(href);

export function SiteHeader() {
  const pathname = usePathname();
  const { session, profile } = useAuth();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  return (
    <header
      className={cn(
        'sticky top-0 z-40 border-b transition-all duration-300',
        scrolled || open ? 'border-border bg-background/95 shadow-soft backdrop-blur' : 'border-transparent bg-background'
      )}
    >
      <div className="mx-auto flex h-[4.5rem] max-w-7xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Hauptnavigation">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={isCurrent(pathname, l.href) ? 'page' : undefined}
              className={cn(
                'rounded-xl px-3.5 py-2 font-bold transition-colors hover:bg-accent hover:text-accent-foreground',
                isCurrent(pathname, l.href) ? 'text-primary' : 'text-foreground/75'
              )}
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 lg:flex">
          {session ? (
            <Button asChild>
              <Link href={homePathFor(profile?.account_type)}>Mein Bereich</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link href="/anmelden">Anmelden</Link>
              </Button>
              <Button asChild>
                <Link href="/registrieren">Kostenlos registrieren</Link>
              </Button>
            </>
          )}
        </div>
        <button
          className="flex h-11 w-11 items-center justify-center rounded-xl hover:bg-muted lg:hidden"
          onClick={() => setOpen((v) => !v)}
          aria-label={open ? 'Menü schließen' : 'Menü öffnen'}
          aria-expanded={open}
          aria-controls="mobile-menu"
        >
          {open ? <X className="h-7 w-7" /> : <Menu className="h-7 w-7" />}
        </button>
      </div>
      {open && (
        <div id="mobile-menu" className="animate-fade-up border-t px-4 pb-6 pt-2 lg:hidden">
          <nav className="flex flex-col" aria-label="Hauptnavigation">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className="rounded-xl px-3 py-3.5 text-lg font-bold hover:bg-accent">
                {l.label}
              </Link>
            ))}
          </nav>
          <div className="mt-4 grid gap-2">
            {session ? (
              <Button asChild size="lg">
                <Link href={homePathFor(profile?.account_type)}>Mein Bereich</Link>
              </Button>
            ) : (
              <>
                <Button asChild size="lg">
                  <Link href="/registrieren">Kostenlos registrieren</Link>
                </Button>
                <Button asChild size="lg" variant="outline">
                  <Link href="/anmelden">Anmelden</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
