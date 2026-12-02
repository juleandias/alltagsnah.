'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2, LogOut, RotateCw, type LucideIcon } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { UserAvatar } from '@/components/account/user-avatar';
import { useAreaGuard } from '@/components/area-guard';
import { useAuth } from '@/components/auth-provider';
import { Breadcrumbs, type Crumb } from '@/components/feedback';
import { Button } from '@/components/ui/button';
import { NotificationBell } from '@/components/notifications/notification-bell';
import type { Area } from '@/lib/access';
import { cn } from '@/lib/utils';

export type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean };

// Complex operational areas get breadcrumbs so deep pages (details, sub-views) stay oriented.
const BREADCRUMB_AREAS: Area[] = ['admin', 'provider'];

function currentNavItem(nav: NavItem[], pathname: string) {
  return nav
    .filter((n) => pathname === n.href || pathname.startsWith(n.href + '/'))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

function buildCrumbs(area: Area, nav: NavItem[], pathname: string, areaLabel: string, homeHref: string): Crumb[] {
  if (!BREADCRUMB_AREAS.includes(area)) return [];
  const item = currentNavItem(nav, pathname);
  const crumbs: Crumb[] = [{ label: areaLabel, href: homeHref }];
  if (item && item.href !== homeHref) crumbs.push({ label: item.label, href: item.href });
  if (item && pathname !== item.href) crumbs.push({ label: 'Details' });
  return crumbs;
}

export function AppShell({
  area,
  nav,
  areaLabel,
  homeHref,
  children,
}: {
  area: Area;
  nav: NavItem[];
  areaLabel: string;
  homeHref: string;
  children: React.ReactNode;
}) {
  const { session, profile, signOut, refresh } = useAuth();
  const guard = useAreaGuard(area);
  const pathname = usePathname();
  const router = useRouter();

  const handleSignOut = async () => {
    await signOut();
    router.replace('/');
  };

  if (guard === 'profile-error') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
        <p className="max-w-md text-lg">Ihr Konto konnte gerade nicht geladen werden. Bitte versuchen Sie es erneut.</p>
        <div className="flex gap-3">
          <Button onClick={refresh}><RotateCw className="h-4 w-4" /> Erneut versuchen</Button>
          <Button variant="outline" onClick={handleSignOut}><LogOut className="h-4 w-4" /> Abmelden</Button>
        </div>
      </div>
    );
  }

  if (guard !== 'allowed' || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Wird geladen" />
      </div>
    );
  }

  const active = currentNavItem(nav, pathname);
  const isActive = (href: string) => active?.href === href;
  const crumbs = buildCrumbs(area, nav, pathname, areaLabel, homeHref);
  const name = profile?.full_name || session.user.email || '';

  return (
    <div className="min-h-screen bg-background lg:flex">
      <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col border-r bg-card px-5 py-6 lg:flex">
        <Logo href={homeHref} />
        <div className="mt-6 flex items-center justify-between px-3">
          <p className="text-xs font-bold uppercase tracking-widest text-muted-foreground">{areaLabel}</p>
          {area !== 'admin' && <NotificationBell area={area} />}
        </div>
        <nav className="mt-3 flex flex-1 flex-col gap-1 overflow-y-auto" aria-label={areaLabel}>
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? 'page' : undefined}
              className={cn(
                'group flex items-center gap-3 rounded-xl px-3 py-2.5 font-bold transition-colors duration-200',
                isActive(item.href)
                  ? 'bg-primary text-primary-foreground shadow-soft'
                  : 'text-foreground/75 hover:bg-accent hover:text-accent-foreground'
              )}
            >
              <item.icon className="h-5 w-5 shrink-0" aria-hidden />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="mt-4 flex items-center gap-3 rounded-2xl border bg-secondary/50 p-3">
          <UserAvatar path={profile?.avatar_path} name={name} className="h-10 w-10" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{name}</p>
            <p className="truncate text-sm text-muted-foreground">{session.user.email}</p>
          </div>
          <button
            onClick={handleSignOut}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-card hover:text-foreground"
            aria-label="Abmelden"
            title="Abmelden"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b bg-background/95 px-4 py-2.5 backdrop-blur lg:hidden">
        <div className="flex items-center justify-between gap-3">
          <Logo href={homeHref} />
          <div className="flex items-center gap-1">
            {area !== 'admin' && <NotificationBell area={area} />}
            <button
              onClick={handleSignOut}
              className="flex min-h-[44px] items-center gap-2 rounded-xl px-3 font-bold text-muted-foreground hover:bg-muted"
            >
              <LogOut className="h-5 w-5" aria-hidden /> Abmelden
            </button>
          </div>
        </div>
        <p className="mt-1 truncate text-sm font-bold text-muted-foreground">
          {areaLabel}{active && active.href !== homeHref ? ` · ${active.label}` : ''}
        </p>
      </header>

      <main id="inhalt" tabIndex={-1} className="flex-1 px-4 pb-32 pt-6 focus:outline-none sm:px-8 lg:px-12 lg:pb-12 lg:pt-10">
        <div className="mx-auto max-w-6xl animate-fade-up">
          {crumbs.length > 1 && <Breadcrumbs items={crumbs} className="mb-5" />}
          {children}
        </div>
      </main>

      <nav aria-label="Schnellnavigation" className="fixed inset-x-0 bottom-0 z-30 grid border-t bg-card/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_16px_-8px_hsl(var(--shadow-color)/0.12)] backdrop-blur lg:hidden"
        style={{ gridTemplateColumns: `repeat(${nav.filter((n) => n.mobile).length}, minmax(0, 1fr))` }}
      >
        {nav
          .filter((n) => n.mobile)
          .map((item) => (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive(item.href) ? 'page' : undefined}
              className={cn(
                'flex min-h-[56px] flex-col items-center justify-center gap-0.5 px-1 py-2 text-xs font-bold transition-colors sm:text-sm',
                isActive(item.href) ? 'text-primary' : 'text-muted-foreground'
              )}
            >
              <span className={cn('rounded-full px-4 py-1 transition-colors', isActive(item.href) && 'bg-accent')}>
                <item.icon className="h-6 w-6" aria-hidden />
              </span>
              <span className="max-w-full truncate">{item.label}</span>
            </Link>
          ))}
      </nav>
    </div>
  );
}
