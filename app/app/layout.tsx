'use client';

import { Bell, CalendarDays, FileText, HandHeart, Home, Inbox, Settings, Sparkles, Users } from 'lucide-react';
import { AppShell, type NavItem } from '@/components/app-shell';

const NAV: NavItem[] = [
  { href: '/app/dashboard', label: 'Übersicht', icon: Home, mobile: true },
  { href: '/app/family', label: 'Meine Angehörigen', icon: Users, mobile: true },
  { href: '/app/bookings', label: 'Anfragen', icon: Inbox },
  { href: '/app/appointments', label: 'Termine', icon: CalendarDays, mobile: true },
  { href: '/app/reminders', label: 'Erinnerungen', icon: Bell },
  { href: '/app/notifications', label: 'Mitteilungen', icon: Bell },
  { href: '/app/documents', label: 'Dokumente', icon: FileText },
  { href: '/app/neighborhood-help', label: 'Nachbarschaftshilfe', icon: HandHeart },
  { href: '/app/assistant', label: 'Assistent', icon: Sparkles },
  { href: '/app/settings', label: 'Einstellungen', icon: Settings, mobile: true },
];

export default function FamilyLayout({ children }: { children: React.ReactNode }) {
  return (
    <AppShell area="family" nav={NAV} areaLabel="Familienbereich" homeHref="/app/dashboard">
      {children}
    </AppShell>
  );
}
