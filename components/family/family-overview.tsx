'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { addDays } from 'date-fns';
import { Activity, ArrowRight, Bell, Lightbulb, NotebookPen, Search, UserPlus } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import { CARE_REQUEST_SELECT, CareRequestRow, type CareRequestWithRefs } from '@/components/family/care-request-row';
import { MaturityBadge } from '@/components/maturity-badge';
import { EVENT_LABELS, MATCHING_STATUS, formatDateTime } from '@/lib/format';
import { REMINDER_SELECT, type Reminder } from '@/lib/senior-data';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type ActivityItem = { id: string; at: string; text: string; href: string };
type Suggestion = { key: string; icon: LucideIcon; title: string; text: string; href: string };
type BookingEventRow = { id: string; booking_id: string; event: string; created_at: string; bookings: { care_recipients: { full_name: string } | null; service_categories: { name: string } | null } | null };

export function FamilyOverview({ recipientCount }: { recipientCount: number }) {
  const [reminders, setReminders] = useState<Reminder[] | null>(null);
  const [requests, setRequests] = useState<CareRequestWithRefs[]>([]);
  const [activity, setActivity] = useState<ActivityItem[]>([]);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const [rem, req, ev, recent] = await Promise.all([
      supabase.from('reminders').select(REMINDER_SELECT).eq('status', 'active').lte('due_at', addDays(new Date(), 1).toISOString()).order('due_at').limit(5),
      supabase.from('care_requests').select(CARE_REQUEST_SELECT).in('matching_status', ['unmatched', 'offered', 'no_match']).order('created_at', { ascending: false }).limit(5),
      supabase.from('booking_events').select('id, booking_id, event, created_at, bookings(care_recipients(full_name), service_categories(name))').order('created_at', { ascending: false }).limit(8),
      supabase.from('care_requests').select('id, matching_status, updated_at, care_recipients(full_name), service_categories(name)').order('updated_at', { ascending: false }).limit(5),
    ]);
    const err = rem.error ?? req.error ?? ev.error ?? recent.error;
    if (err) {
      console.error('family overview load failed', err);
      setFailed(true);
      return;
    }
    setReminders((rem.data ?? []) as Reminder[]);
    setRequests((req.data ?? []) as unknown as CareRequestWithRefs[]);
    const items: ActivityItem[] = [
      ...((ev.data ?? []) as unknown as BookingEventRow[]).map((e) => ({
        id: `b-${e.id}`,
        at: e.created_at,
        text: `${EVENT_LABELS[e.event] ?? 'Aktualisiert'} · ${e.bookings?.service_categories?.name ?? 'Auftrag'} für ${e.bookings?.care_recipients?.full_name ?? 'Angehörige/n'}`,
        href: `/app/bookings/${e.booking_id}`,
      })),
      ...((recent.data ?? []) as unknown as { id: string; matching_status: keyof typeof MATCHING_STATUS; updated_at: string; care_recipients: { full_name: string } | null; service_categories: { name: string } | null }[]).map((r) => ({
        id: `r-${r.id}`,
        at: r.updated_at,
        text: `Anfrage: ${MATCHING_STATUS[r.matching_status].label} · ${r.service_categories?.name ?? 'Hilfe'} für ${r.care_recipients?.full_name ?? 'Angehörige/n'}`,
        href: `/app/requests/${r.id}`,
      })),
    ];
    setActivity(items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 8));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (failed) return <ErrorNotice text="Die Familienübersicht konnte nicht geladen werden." onRetry={load} />;
  if (reminders === null) return <LoadingBlock rows={2} />;

  const now = new Date();
  const dueNow = reminders.filter((r) => new Date(r.due_at) <= now);
  const noMatch = requests.find((r) => r.matching_status === 'no_match');
  const suggestions: Suggestion[] = [];
  if (recipientCount === 0) suggestions.push({ key: 'person', icon: UserPlus, title: 'Person anlegen', text: 'Legen Sie an, für wen Sie Hilfe organisieren.', href: '/app/family' });
  if (noMatch) suggestions.push({ key: 'nomatch', icon: Search, title: 'Anfrage braucht Aufmerksamkeit', text: `Für ${noMatch.service_categories?.name ?? 'eine Anfrage'} wurde noch niemand gefunden. Prüfen Sie Termin oder Zeitfenster.`, href: `/app/requests/${noMatch.id}` });
  if (dueNow.length > 0) suggestions.push({ key: 'due', icon: Bell, title: `${dueNow.length} Erinnerung${dueNow.length > 1 ? 'en' : ''} fällig`, text: dueNow[0].title, href: '/app/reminders' });

  return (
    <section className="mt-12 space-y-8">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-display text-2xl">Familienübersicht</h2>
        <MaturityBadge maturity="beta" />
      </div>

      {suggestions.length > 0 && (
        <div>
          <p className="mb-3 flex items-center gap-2 font-bold text-muted-foreground"><Lightbulb className="h-5 w-5" /> Vorgeschlagene nächste Schritte</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {suggestions.map((s) => (
              <Link key={s.key} href={s.href} className="group flex gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 transition-all hover:border-amber-300 hover:shadow-sm">
                <s.icon className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" />
                <span className="min-w-0">
                  <span className="block font-bold text-amber-950">{s.title}</span>
                  <span className="block truncate text-sm text-amber-900/80">{s.text}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Erinnerungen bis morgen" href="/app/reminders" icon={Bell}>
          {reminders.length === 0 ? (
            <p className="text-muted-foreground">Nichts fällig. <Link href="/app/reminders" className="font-bold text-primary hover:underline">Erinnerung anlegen</Link></p>
          ) : (
            <ul className="space-y-2">
              {reminders.map((r) => (
                <li key={r.id} className={cn('flex items-center justify-between gap-3 rounded-xl px-3 py-2', new Date(r.due_at) <= now ? 'bg-amber-50 text-amber-950' : 'bg-muted/50')}>
                  <span className="truncate font-bold">{r.title}</span>
                  <span className="shrink-0 text-sm">{formatDateTime(r.due_at)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel title="Letzte Aktivitäten" icon={Activity}>
          {activity.length === 0 ? (
            <p className="text-muted-foreground">Noch keine Aktivitäten.</p>
          ) : (
            <ul className="space-y-1">
              {activity.map((a) => (
                <li key={a.id}>
                  <Link href={a.href} className="flex items-baseline justify-between gap-3 rounded-lg px-2 py-1.5 transition-colors hover:bg-accent">
                    <span className="truncate">{a.text}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{formatDateTime(a.at)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      {requests.length > 0 && (
        <div>
          <h3 className="mb-3 font-display text-xl">Offene Hilfe-Anfragen</h3>
          <div className="space-y-3">{requests.map((r) => <CareRequestRow key={r.id} request={r} />)}</div>
        </div>
      )}

      <p className="flex items-start gap-2 rounded-2xl border border-dashed p-4 text-sm text-muted-foreground">
        <NotebookPen className="mt-0.5 h-4 w-4 shrink-0" />
        Gemeinsame Notizen für die Familie sind in Planung. Gesundheitsdaten werden in dieser Übersicht grundsätzlich nicht angezeigt.
      </p>
    </section>
  );
}

function Panel({ title, href, icon: Icon, children }: { title: string; href?: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="rounded-3xl border bg-white p-6">
      <div className="mb-4 flex items-center justify-between">
        <p className="flex items-center gap-2 font-bold"><Icon className="h-5 w-5 text-primary" /> {title}</p>
        {href && <Link href={href} className="inline-flex items-center gap-1 text-sm font-bold text-primary hover:underline">Alle <ArrowRight className="h-4 w-4" /></Link>}
      </div>
      {children}
    </div>
  );
}
