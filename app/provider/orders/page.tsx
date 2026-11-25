'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ChevronRight, Inbox, Radar } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { useOrg } from '@/components/provider/org-context';
import { PROVIDER_BOOKING_SELECT, type ProviderBooking } from '@/components/provider/data';
import { BOOKING_STATUS, FREQUENCY_LABELS, formatDate, shortTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { BookingStatus } from '@/lib/types';

const FILTERS: { key: string; label: string; statuses: BookingStatus[] }[] = [
  { key: 'new', label: 'Neu', statuses: ['requested'] },
  { key: 'active', label: 'Laufend', statuses: ['confirmed'] },
  { key: 'done', label: 'Abgeschlossen', statuses: ['completed'] },
  { key: 'closed', label: 'Abgelehnt / storniert', statuses: ['rejected', 'cancelled'] },
];

export default function ProviderOrdersPage() {
  const { orgId } = useOrg();
  const [rows, setRows] = useState<ProviderBooking[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState('new');

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.from('bookings').select(PROVIDER_BOOKING_SELECT).eq('organization_id', orgId).order('created_at', { ascending: false });
    if (error) {
      console.error('orders load failed', error);
      setFailed(true);
      return;
    }
    setRows((data ?? []) as unknown as ProviderBooking[]);
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  const current = FILTERS.find((f) => f.key === filter)!;
  const visible = rows?.filter((r) => current.statuses.includes(r.status)) ?? [];

  return (
    <div>
      <PageHeader
        title="Aufträge"
        text="Anfragen von Familien prüfen, bestätigen und Termine planen."
        action={
          <Button asChild variant="outline">
            <Link href="/provider/requests"><Radar className="h-5 w-5" /> Offene Anfragen aus der Region</Link>
          </Button>
        }
      />
      <div className="flex flex-wrap gap-2" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn(
              'rounded-full border-2 px-5 py-2.5 font-bold transition-all',
              filter === f.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-white hover:border-primary/40'
            )}
          >
            {f.label} <span className="ml-1 opacity-70">{rows?.filter((r) => f.statuses.includes(r.status)).length ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="mt-6 space-y-3">
        {failed ? (
          <ErrorNotice text="Die Aufträge konnten nicht geladen werden." onRetry={load} />
        ) : rows === null ? (
          <LoadingBlock rows={4} />
        ) : visible.length === 0 ? (
          <EmptyState icon={Inbox} title="Keine Aufträge" text="In dieser Ansicht gibt es gerade nichts zu tun." />
        ) : (
          visible.map((b) => {
            const s = BOOKING_STATUS[b.status];
            return (
              <Link key={b.id} href={`/provider/orders/${b.id}`} className="group flex items-center gap-4 rounded-2xl border bg-white p-4 transition-all hover:border-primary/30 hover:shadow-md sm:p-5">
                <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-primary sm:flex"><ServiceIcon name={b.service_categories?.icon ?? ''} className="h-6 w-6" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-bold">{b.care_recipients?.full_name} · {b.service_categories?.name}</p>
                  <p className="truncate text-muted-foreground">{b.care_recipients?.postal_code} {b.care_recipients?.city} · angefragt von {b.profiles?.full_name || 'Angehörige/r'}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{FREQUENCY_LABELS[b.frequency]} ab {formatDate(b.preferred_date, 'd. MMM yyyy')}, {shortTime(b.time_from)}–{shortTime(b.time_to)} Uhr</p>
                </div>
                <StatusBadge label={s.label} tone={s.tone} />
                <ChevronRight className="hidden h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-1 sm:block" />
              </Link>
            );
          })
        )}
      </div>
    </div>
  );
}
