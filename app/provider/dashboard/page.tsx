'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CalendarClock, ClipboardCheck, Inbox, UserX, type LucideIcon } from 'lucide-react';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { useOrg } from '@/components/provider/org-context';
import { PROVIDER_BOOKING_SELECT, type ProviderBooking } from '@/components/provider/data';
import { FREQUENCY_LABELS, formatDate, formatTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Appointment } from '@/lib/types';

type TodayRow = Appointment & { profiles: { full_name: string } | null; bookings: { care_recipients: { full_name: string } | null; service_categories: { name: string } | null } | null };

export default function ProviderDashboard() {
  const { orgId, orgName } = useOrg();
  const [data, setData] = useState<{ requests: ProviderBooking[]; openSlots: number; toReview: number; upcoming: TodayRow[] } | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const now = new Date();
    const weekAhead = new Date(now.getTime() + 7 * 864e5).toISOString();
    const [req, open, review, upcoming] = await Promise.all([
      supabase.from('bookings').select(PROVIDER_BOOKING_SELECT).eq('organization_id', orgId).eq('status', 'requested').order('created_at'),
      supabase.from('appointments').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'scheduled').gte('starts_at', now.toISOString()),
      supabase.from('service_records').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).eq('status', 'submitted'),
      supabase
        .from('appointments')
        .select('*, profiles(full_name), bookings(care_recipients(full_name), service_categories(name))')
        .eq('organization_id', orgId)
        .in('status', ['scheduled', 'assigned'])
        .gte('ends_at', now.toISOString())
        .lte('starts_at', weekAhead)
        .order('starts_at')
        .limit(8),
    ]);
    const err = req.error ?? open.error ?? review.error ?? upcoming.error;
    if (err) {
      console.error('provider dashboard failed', err);
      setFailed(true);
      return;
    }
    setData({
      requests: (req.data ?? []) as unknown as ProviderBooking[],
      openSlots: open.count ?? 0,
      toReview: review.count ?? 0,
      upcoming: (upcoming.data ?? []) as unknown as TodayRow[],
    });
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <p className="font-bold text-primary">{orgName}</p>
      <h1 className="mt-1 font-display text-3xl sm:text-4xl">Guten Tag!</h1>
      <p className="mt-2 text-lg text-muted-foreground">Das steht heute an.</p>

      {failed ? (
        <div className="mt-8"><ErrorNotice text="Die Übersicht konnte nicht geladen werden." onRetry={load} /></div>
      ) : !data ? (
        <div className="mt-8"><LoadingBlock rows={3} /></div>
      ) : (
        <>
          <div className="mt-8 grid gap-4 sm:grid-cols-3">
            <Stat icon={Inbox} value={data.requests.length} label="Neue Anfragen" href="/provider/orders" tone="bg-amber-50 text-amber-800" />
            <Stat icon={UserX} value={data.openSlots} label="Termine ohne Helfer" href="/provider/calendar" tone="bg-red-50 text-red-800" />
            <Stat icon={ClipboardCheck} value={data.toReview} label="Nachweise zu prüfen" href="/provider/documentation" tone="bg-emerald-50 text-emerald-800" />
          </div>

          <div className="mt-10 grid gap-8 lg:grid-cols-2">
            <section>
              <SectionTitle title="Neue Anfragen" href="/provider/orders" />
              {data.requests.length === 0 ? (
                <EmptyState icon={Inbox} title="Alles beantwortet" text="Neue Anfragen von Familien erscheinen hier." />
              ) : (
                <ul className="space-y-3">
                  {data.requests.slice(0, 5).map((b) => (
                    <li key={b.id}>
                      <Link href={`/provider/orders/${b.id}`} className="flex items-center gap-4 rounded-2xl border bg-white p-4 transition-all hover:border-primary/30 hover:shadow-md">
                        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-800"><ServiceIcon name={b.service_categories?.icon ?? ''} className="h-5 w-5" /></span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold">{b.service_categories?.name} · {b.care_recipients?.full_name}</p>
                          <p className="truncate text-sm text-muted-foreground">{FREQUENCY_LABELS[b.frequency]} ab {formatDate(b.preferred_date, 'd. MMM')} · {b.care_recipients?.city}</p>
                        </div>
                        <ArrowRight className="h-5 w-5 text-muted-foreground" />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section>
              <SectionTitle title="Die nächsten 7 Tage" href="/provider/calendar" />
              {data.upcoming.length === 0 ? (
                <EmptyState icon={CalendarClock} title="Keine Einsätze geplant" text="Geplante Termine erscheinen hier." />
              ) : (
                <ul className="divide-y rounded-2xl border bg-white">
                  {data.upcoming.map((a) => (
                    <li key={a.id} className="flex items-center gap-4 p-4">
                      <div className="w-20 shrink-0 text-sm font-bold text-primary">{formatDate(a.starts_at, 'EEE d.M.')}<br /><span className="text-foreground">{formatTime(a.starts_at)} Uhr</span></div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-bold">{a.bookings?.care_recipients?.full_name}</p>
                        <p className="truncate text-sm text-muted-foreground">{a.bookings?.service_categories?.name}</p>
                      </div>
                      <span className={`truncate text-sm font-bold ${a.profiles ? 'text-foreground' : 'text-red-700'}`}>{a.profiles?.full_name ?? 'Kein Helfer'}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ icon: Icon, value, label, href, tone }: { icon: LucideIcon; value: number; label: string; href: string; tone: string }) {
  return (
    <Link href={href} className="group rounded-3xl border bg-white p-6 transition-all hover:-translate-y-0.5 hover:shadow-lg">
      <span className={`flex h-11 w-11 items-center justify-center rounded-xl ${tone}`}><Icon className="h-5 w-5" /></span>
      <p className="mt-4 font-display text-4xl">{value}</p>
      <p className="mt-1 font-bold text-muted-foreground group-hover:text-foreground">{label}</p>
    </Link>
  );
}

function SectionTitle({ title, href }: { title: string; href: string }) {
  return (
    <div className="mb-4 flex items-center justify-between">
      <h2 className="text-xl font-bold">{title}</h2>
      <Link href={href} className="font-bold text-primary hover:underline">Alle</Link>
    </div>
  );
}
