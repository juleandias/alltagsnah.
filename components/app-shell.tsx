'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { Loader2, LogOut, RotateCw, type LucideIcon } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { UserAvatar } from '@/components/account/user-avatar';
import { useAreaGuard } from '@/components/area-guard';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import type { Area } from '@/lib/access';
import { cn } from '@/lib/utils';

export type NavItem = { href: string; label: string; icon: LucideIcon; mobile?: boolean };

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

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + '/');
  const name = profile?.full_name || session.user.email || '';

  return (
    <div className="min-h-screen bg-background lg:flex">
      <aside className="sticky top-0 hidden h-screen w-72 shrink-0 flex-col border-r bg-white/70 px-5 py-6 backdrop-blur lg:flex">
        <Logo href={homeHref} />
        <p className="mt-6 px-3 text-xs font-bold uppercase tracking-widest text-muted-foreground">{areaLabel}</p>
        <nav className="mt-3 flex flex-1 flex-col gap-1">
          {nav.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'group flex items-center gap-3 rounded-xl px-3 py-3 font-bold transition-all duration-200',
                isActive(item.href)
                  ? 'bg-primary text-primary-foreground shadow-sm'
                  : 'text-foreground/80 hover:bg-accent hover:text-accent-foreground'
              )}
            >
              <item.icon className="h-5 w-5 shrink-0 transition-transform group-hover:scale-110" />
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-3 rounded-2xl border bg-white p-3">
          <UserAvatar path={profile?.avatar_path} name={name} className="h-10 w-10" />
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold">{name}</p>
            <p className="truncate text-sm text-muted-foreground">{session.user.email}</p>
          </div>
          <button
            onClick={handleSignOut}
            className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            aria-label="Abmelden"
            title="Abmelden"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/90 px-4 py-3 backdrop-blur lg:hidden">
        <Logo href={homeHref} />
        <button
          onClick={handleSignOut}
          className="flex items-center gap-2 rounded-xl px-3 py-2 font-bold text-muted-foreground hover:bg-muted"
        >
          <LogOut className="h-5 w-5" /> Abmelden
        </button>
      </header>

      <main className="flex-1 px-4 pb-32 pt-6 sm:px-8 lg:px-12 lg:pb-12 lg:pt-10">
        <div className="mx-auto max-w-6xl animate-fade-up">{children}</div>
      </main>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid border-t bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        style={{ gridTemplateColumns: `repeat(${nav.filter((n) => n.mobile).length}, minmax(0, 1fr))` }}
      >
        {nav
          .filter((n) => n.mobile)
          .map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex flex-col items-center gap-1 py-3 text-sm font-bold transition-colors',
                isActive(item.href) ? 'text-primary' : 'text-muted-foreground'
              )}
            >
              <span className={cn('rounded-full px-4 py-1 transition-colors', isActive(item.href) && 'bg-accent')}>
                <item.icon className="h-6 w-6" />
              </span>
              {item.label}
            </Link>
          ))}
      </nav>
    </div>
  );
}
