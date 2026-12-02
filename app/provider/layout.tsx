'use client';

import { Bell, CalendarDays, ClipboardCheck, HandHeart, Home, Inbox, Radar, ReceiptText, Settings, UserRound, Users } from 'lucide-react';
import { AppShell, type NavItem } from '@/components/app-shell';
import { ProviderGate } from '@/components/provider/org-context';

const NAV: NavItem[] = [
  { href: '/provider/dashboard', label: 'Übersicht', icon: Home, mobile: true },
  { href: '/provider/orders', label: 'Aufträge', icon: Inbox, mobile: true },
  { href: '/provider/requests', label: 'Offene Anfragen', icon: Radar },
  { href: '/provider/calendar', label: 'Einsatzplan', icon: CalendarDays, mobile: true },
  { href: '/provider/documentation', label: 'Nachweise', icon: ClipboardCheck, mobile: true },
  { href: '/provider/invoices', label: 'Rechnungen', icon: ReceiptText, mobile: true },
  { href: '/provider/customers', label: 'Kunden', icon: UserRound },
  { href: '/provider/helpers', label: 'Helfer-Team', icon: Users },
  { href: '/provider/services', label: 'Leistungen', icon: HandHeart },
  { href: '/provider/settings', label: 'Einstellungen', icon: Settings, mobile: true },
  { href: '/provider/notifications', label: 'Mitteilungen', icon: Bell },
];

export default function ProviderLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="provider" nav={NAV} areaLabel="Anbieterbereich" homeHref="/provider/dashboard">
      <ProviderGate>{children}</ProviderGate>
    </AppShell>
  );
}
