'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, addWeeks, format, isSameDay, isToday, parseISO, startOfWeek } from 'date-fns';
import { de } from 'date-fns/locale';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { CancelAppointmentButton, HelperSelect } from '@/components/provider/appointment-actions';
import { useTeam } from '@/components/provider/data';
import { useOrg } from '@/components/provider/org-context';
import { APPOINTMENT_STATUS, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { Appointment } from '@/lib/types';

type Row = Appointment & { bookings: { care_recipients: { full_name: string; city: string } | null; service_categories: { name: string } | null } | null };

export default function ProviderCalendarPage() {
  const { orgId } = useOrg();
  const { team } = useTeam(orgId);
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date(), { weekStartsOn: 1 }));
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('appointments')
      .select('*, bookings(care_recipients(full_name, city), service_categories(name))')
      .eq('organization_id', orgId)
      .neq('status', 'cancelled')
      .gte('starts_at', weekStart.toISOString())
      .lt('starts_at', addDays(weekStart, 7).toISOString())
      .order('starts_at');
    if (error) {
      console.error('calendar load failed', error);
      setFailed(true);
      return;
    }
    setRows((data ?? []) as unknown as Row[]);
  }, [orgId, weekStart]);

  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)), [weekStart]);
  const unassigned = rows?.filter((r) => r.status === 'scheduled').length ?? 0;

  return (
    <div>
      <PageHeader title="Einsatzplan" text="Alle Termine der Woche. Teilen Sie offene Einsätze direkt Ihrem Team zu." />
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white p-3">
        <Button variant="ghost" size="icon" onClick={() => setWeekStart((w) => addWeeks(w, -1))} aria-label="Vorherige Woche"><ChevronLeft className="h-5 w-5" /></Button>
        <div className="text-center">
          <p className="text-lg font-bold">{format(weekStart, 'd. MMM', { locale: de })} – {format(addDays(weekStart, 6), 'd. MMM yyyy', { locale: de })}</p>
          {rows && <p className={cn('text-sm font-bold', unassigned ? 'text-red-700' : 'text-muted-foreground')}>{rows.length} Termine{unassigned > 0 && ` · ${unassigned} ohne Helfer`}</p>}
        </div>
        <Button variant="ghost" size="icon" onClick={() => setWeekStart((w) => addWeeks(w, 1))} aria-label="Nächste Woche"><ChevronRight className="h-5 w-5" /></Button>
      </div>
      <button onClick={() => setWeekStart(startOfWeek(new Date(), { weekStartsOn: 1 }))} className="mt-3 font-bold text-primary hover:underline">Diese Woche</button>

      <div className="mt-6">
        {failed ? (
          <ErrorNotice text="Der Einsatzplan konnte nicht geladen werden." onRetry={load} />
        ) : rows === null ? (
          <LoadingBlock rows={4} />
        ) : (
          <div className="space-y-5">
            {days.map((day) => {
              const items = rows.filter((r) => isSameDay(parseISO(r.starts_at), day));
              return (
                <section key={day.toISOString()} className="grid gap-3 sm:grid-cols-[8rem_1fr]">
                  <div className={cn('pt-2', isToday(day) && 'text-primary')}>
                    <p className="font-bold">{format(day, 'EEEE', { locale: de })}</p>
                    <p className="text-sm text-muted-foreground">{format(day, 'd. MMMM', { locale: de })}</p>
                  </div>
                  {items.length === 0 ? (
                    <p className="rounded-2xl border border-dashed px-4 py-3 text-muted-foreground">Keine Termine</p>
                  ) : (
                    <ul className="space-y-2">
                      {items.map((a) => {
                        const s = APPOINTMENT_STATUS[a.status];
                        const editable = a.status === 'scheduled' || a.status === 'assigned';
                        return (
                          <li key={a.id} className={cn('flex flex-col gap-3 rounded-2xl border bg-white p-4 sm:flex-row sm:items-center', a.status === 'scheduled' && 'border-red-200')}>
                            <Link href={`/provider/orders/${a.booking_id}`} className="min-w-0 flex-1 hover:underline">
                              <p className="font-bold">{formatTime(a.starts_at)}–{formatTime(a.ends_at)} · {a.bookings?.care_recipients?.full_name}</p>
                              <p className="truncate text-sm text-muted-foreground">{a.bookings?.service_categories?.name} · {a.bookings?.care_recipients?.city}</p>
                            </Link>
                            {editable && team ? (
                              <div className="flex items-center gap-2">
                                <HelperSelect appointmentId={a.id} helperId={a.helper_id} team={team} onChanged={load} />
                                <CancelAppointmentButton appointmentId={a.id} onChanged={load} />
                              </div>
                            ) : (
                              <StatusBadge label={s.label} tone={s.tone} />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
