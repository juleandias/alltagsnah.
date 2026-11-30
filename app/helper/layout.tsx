'use client';

import { Bell, CalendarDays, Sun, UserRound } from 'lucide-react';
import { AppShell, type NavItem } from '@/components/app-shell';
import { HelperGate } from '@/components/helper/helper-gate';

const NAV: NavItem[] = [
  { href: '/helper/today', label: 'Heute', icon: Sun, mobile: true },
  { href: '/helper/assignments', label: 'Alle Einsätze', icon: CalendarDays, mobile: true },
  { href: '/helper/settings', label: 'Profil', icon: UserRound, mobile: true },
  { href: '/helper/notifications', label: 'Mitteilungen', icon: Bell },
];

export default function HelperLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="helper" nav={NAV} areaLabel="Helferbereich" homeHref="/helper/today">
      <HelperGate>{children}</HelperGate>
    </AppShell>
  );
}
