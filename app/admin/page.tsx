'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, type LucideIcon, CalendarClock, CircleAlert, ClipboardCheck, Hourglass, Radar, Store, Users, UserRound } from 'lucide-react';
import { ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type Overview = Record<
  | 'accounts' | 'families' | 'providers_active' | 'providers_pending' | 'providers_suspended' | 'helpers'
  | 'bookings_open' | 'bookings_completed' | 'appointments_next_7_days' | 'requests_open' | 'requests_no_match' | 'requests_accepted',
  number
>;

function Stat({ icon: Icon, label, value, tone = 'neutral' }: { icon: LucideIcon; label: string; value: number; tone?: 'neutral' | 'warning' | 'error' }) {
  return (
    <div className={cn('rounded-2xl border bg-white p-5', tone === 'warning' && value > 0 && 'border-amber-300 bg-amber-50', tone === 'error' && value > 0 && 'border-red-200 bg-red-50')}>
      <Icon className="h-5 w-5 text-primary" />
      <p className="mt-3 font-display text-3xl">{value}</p>
      <p className="text-sm font-bold text-muted-foreground">{label}</p>
    </div>
  );
}

export default function AdminOverviewPage() {
  const [data, setData] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.rpc('admin_overview');
    if (error || !data || typeof data !== 'object') {
      console.error('admin overview failed', error);
      setFailed(true);
      return;
    }
    setData(data as Overview);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (failed) return <ErrorNotice text="Die Übersicht konnte nicht geladen werden." onRetry={load} />;
  if (!data) return <LoadingBlock rows={4} />;

  const todos = [
    data.providers_pending > 0 && { href: '/admin/providers', text: `${data.providers_pending} Anbieter warten auf Prüfung` },
    data.requests_no_match > 0 && { href: '/admin/requests', text: `${data.requests_no_match} Anfragen ohne passenden Anbieter` },
  ].filter(Boolean) as { href: string; text: string }[];

  return (
    <div>
      <PageHeader title="Plattform-Übersicht" text="Kennzahlen ohne personenbezogene Daten. Details sehen Sie nur dort, wo sie für Prüfung und Vermittlung nötig sind." />

      {todos.length > 0 && (
        <div className="mb-8 space-y-2">
          {todos.map((t) => (
            <Link key={t.href} href={t.href} className="group flex items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 font-bold text-amber-900 transition-shadow hover:shadow-md">
              <CircleAlert className="h-5 w-5" /> <span className="flex-1">{t.text}</span>
              <ArrowRight className="h-5 w-5 transition-transform group-hover:translate-x-1" />
            </Link>
          ))}
        </div>
      )}

      <h2 className="mb-3 text-lg font-bold">Konten und Anbieter</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Users} label="Konten gesamt" value={data.accounts} />
        <Stat icon={UserRound} label="Familien" value={data.families} />
        <Stat icon={Store} label="Verifizierte Anbieter" value={data.providers_active} />
        <Stat icon={Hourglass} label="Anbieter in Prüfung" value={data.providers_pending} tone="warning" />
        <Stat icon={Store} label="Gesperrte Anbieter" value={data.providers_suspended} />
        <Stat icon={Users} label="Helfer/innen" value={data.helpers} />
      </div>

      <h2 className="mb-3 mt-8 text-lg font-bold">Vermittlung und Einsätze</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat icon={Radar} label="Offene Anfragen" value={data.requests_open} />
        <Stat icon={CircleAlert} label="Ohne Anbieter" value={data.requests_no_match} tone="error" />
        <Stat icon={ClipboardCheck} label="Vermittelt" value={data.requests_accepted} />
        <Stat icon={ClipboardCheck} label="Laufende Aufträge" value={data.bookings_open} />
        <Stat icon={ClipboardCheck} label="Abgeschlossene Aufträge" value={data.bookings_completed} />
        <Stat icon={CalendarClock} label="Termine nächste 7 Tage" value={data.appointments_next_7_days} />
      </div>
    </div>
  );
}
