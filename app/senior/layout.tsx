'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CalendarDays, HandHeart, Home, Loader as Loader2, LogOut, Phone } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { useAreaGuard } from '@/components/area-guard';
import { useAuth } from '@/components/auth-provider';
import { SeniorContext, SUPPORT_PHONE, SUPPORT_PHONE_HREF } from '@/components/senior/senior-context';
import { SeniorSetup } from '@/components/senior/senior-setup';
import { SeniorError, SeniorLinkButton, SeniorLoading, SeniorPageTitle } from '@/components/senior/senior-ui';
import { useFeatureFlags } from '@/lib/feature-flags';
import { supabase } from '@/lib/supabase';
import type { CareRecipient } from '@/lib/types';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/senior', label: 'Start', icon: Home },
  { href: '/senior/hilfe', label: 'Hilfe holen', icon: HandHeart },
  { href: '/senior/termine', label: 'Termine', icon: CalendarDays },
  { href: '/senior/kontakt', label: 'Kontakt', icon: Phone },
];

export default function SeniorLayout({ children }: { children: React.ReactNode }) {
  const { session, signOut, refresh } = useAuth();
  const guard = useAreaGuard('senior');
  const { loading: flagsLoading, isOn } = useFeatureFlags();
  const pathname = usePathname();
  const router = useRouter();
  const [self, setSelf] = useState<CareRecipient | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const uid = session?.user.id;

  const loadSelf = useCallback(async () => {
    if (!uid) return;
    setFailed(false);
    const { data, error } = await supabase
      .from('care_recipients')
      .select('id, full_name, birth_year, street, postal_code, city, phone, care_level, notes, created_by, self_user_id')
      .eq('self_user_id', uid)
      .maybeSingle();
    if (error) {
      console.error('senior self load failed', error);
      setFailed(true);
      return;
    }
    setSelf((data as CareRecipient | null) ?? null);
  }, [uid]);

  useEffect(() => {
    if (guard === 'allowed') loadSelf();
  }, [guard, loadSelf]);

  const handleSignOut = async () => {
    await signOut();
    router.replace('/');
  };

  const isActive = (href: string) => (href === '/senior' ? pathname === href : pathname.startsWith(href));

  let content: React.ReactNode;
  if (guard === 'profile-error') {
    content = <SeniorError text="Ihr Konto konnte nicht geladen werden." onRetry={refresh} />;
  } else if (guard !== 'allowed' || flagsLoading || (self === undefined && !failed)) {
    content = <SeniorLoading />;
  } else if (!isOn('senior_portal')) {
    content = (
      <div>
        <SeniorPageTitle title="Gerade nicht verfügbar" text="Dieser Bereich ist im Moment ausgeschaltet. Rufen Sie uns gerne an – wir helfen Ihnen weiter." />
        <SeniorLinkButton href={SUPPORT_PHONE_HREF} icon={Phone}>{SUPPORT_PHONE} anrufen</SeniorLinkButton>
      </div>
    );
  } else if (failed) {
    content = <SeniorError text="Ihre Daten konnten nicht geladen werden." onRetry={loadSelf} />;
  } else if (!self) {
    content = <SeniorSetup onDone={loadSelf} />;
  } else {
    content = (
      <SeniorContext.Provider value={{ self, reload: loadSelf }}>
        {pathname !== '/senior' && (
          <Link href="/senior" className="mb-6 inline-flex min-h-[48px] items-center gap-2 rounded-xl px-2 text-xl font-bold text-primary underline-offset-4 hover:underline">
            <ArrowLeft className="h-6 w-6" /> Zur Startseite
          </Link>
        )}
        {children}
      </SeniorContext.Provider>
    );
  }

  const showNav = guard === 'allowed' && !!self && isOn('senior_portal');

  if (guard === 'loading' || guard === 'redirecting' || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#fbf8f2]">
        <Loader2 className="h-10 w-10 animate-spin text-primary" aria-label="Wird geladen" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#fbf8f2] text-[17px] text-foreground">
      <header className="sticky top-0 z-30 border-b-[3px] border-foreground/10 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Logo href="/senior" />
          <button
            onClick={handleSignOut}
            className="flex min-h-[56px] items-center gap-2 rounded-2xl border-[3px] border-foreground/20 px-4 text-lg font-bold hover:bg-secondary focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/40"
          >
            <LogOut className="h-6 w-6" /> Abmelden
          </button>
        </div>
        {showNav && (
          <nav className="mx-auto hidden max-w-4xl gap-2 px-6 pb-4 sm:flex" aria-label="Hauptmenü">
            {NAV.map((n) => (
              <Link
                key={n.href}
                href={n.href}
                className={cn(
                  'flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-2xl border-[3px] text-lg font-bold transition-colors',
                  isActive(n.href) ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/15 bg-white hover:border-primary'
                )}
              >
                <n.icon className="h-6 w-6" /> {n.label}
              </Link>
            ))}
          </nav>
        )}
      </header>

      <main id="inhalt" tabIndex={-1} className={cn('mx-auto max-w-4xl px-4 pt-8 focus:outline-none sm:px-6', showNav ? 'pb-36 sm:pb-16' : 'pb-16')}>
        <div className="animate-fade-up">{content}</div>
      </main>

      {showNav && (
        <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t-[3px] border-foreground/10 bg-white pb-[env(safe-area-inset-bottom)] sm:hidden" aria-label="Hauptmenü">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className={cn('flex min-h-[80px] flex-col items-center justify-center gap-1 text-base font-bold', isActive(n.href) ? 'bg-primary text-primary-foreground' : 'text-foreground')}
            >
              <n.icon className="h-8 w-8" />
              {n.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}
