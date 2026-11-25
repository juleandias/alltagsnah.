'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Clock, User } from 'lucide-react';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { APPOINTMENT_STATUS, formatDate, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Appointment } from '@/lib/types';

type Row = Appointment & {
  profiles: { full_name: string } | null;
  bookings: {
    care_recipients: { full_name: string } | null;
    service_categories: { name: string; icon: string } | null;
    organizations: { name: string } | null;
  } | null;
};

export default function AppointmentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('appointments')
      .select('*, profiles(full_name), bookings(care_recipients(full_name), service_categories(name, icon), organizations(name))')
      .neq('status', 'cancelled')
      .order('starts_at');
    if (error) {
      console.error('appointments load failed', error);
      setFailed(true);
      return;
    }
    setRows((data ?? []) as unknown as Row[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const now = new Date().toISOString();
  const upcoming = rows?.filter((r) => r.ends_at >= now && r.status !== 'done') ?? [];
  const past = (rows?.filter((r) => r.ends_at < now || r.status === 'done') ?? []).reverse();

  return (
    <div>
      <PageHeader title="Termine" text="Wann kommt wer? Alle geplanten Einsätze auf einen Blick." />
      {failed ? (
        <ErrorNotice text="Die Termine konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Noch keine Termine" text="Sobald ein Anbieter Ihre Anfrage bestätigt und einen Termin plant, sehen Sie ihn hier." />
      ) : (
        <div className="space-y-10">
          <AppointmentGroup title="Kommende Termine" rows={upcoming} empty="Keine kommenden Termine." />
          {past.length > 0 && <AppointmentGroup title="Vergangene Termine" rows={past} muted />}
        </div>
      )}
    </div>
  );
}

function AppointmentGroup({ title, rows, empty, muted }: { title: string; rows: Row[]; empty?: string; muted?: boolean }) {
  return (
    <section>
      <h2 className="mb-4 text-xl font-bold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-muted-foreground">{empty}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const s = APPOINTMENT_STATUS[r.status];
            return (
              <li key={r.id}>
                <Link
                  href={`/app/bookings/${r.booking_id}`}
                  className={`flex items-center gap-4 rounded-2xl border bg-white p-4 transition-all hover:border-primary/30 hover:shadow-md sm:p-5 ${muted ? 'opacity-80' : ''}`}
                >
                  <div className="flex w-16 shrink-0 flex-col items-center rounded-xl bg-accent py-2 text-primary">
                    <span className="text-xs font-bold uppercase">{formatDate(r.starts_at, 'MMM')}</span>
                    <span className="font-display text-2xl leading-none">{formatDate(r.starts_at, 'd')}</span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 truncate text-lg font-bold">
                      <ServiceIcon name={r.bookings?.service_categories?.icon ?? ''} className="h-4 w-4 text-primary" />
                      {r.bookings?.service_categories?.name} · {r.bookings?.care_recipients?.full_name}
                    </p>
                    <p className="flex items-center gap-2 text-muted-foreground">
                      <Clock className="h-4 w-4" /> {formatDate(r.starts_at, 'EEEE')}, {formatTime(r.starts_at)}–{formatTime(r.ends_at)} Uhr
                    </p>
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <User className="h-4 w-4" /> {r.profiles?.full_name ?? 'Helfer/in wird noch zugeteilt'} · {r.bookings?.organizations?.name}
                    </p>
                  </div>
                  <StatusBadge label={s.label} tone={s.tone} className="hidden sm:inline-flex" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
