'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { BOOKING_SELECT, BookingRow, type BookingWithRefs } from '@/components/family/booking-row';
import { CARE_REQUEST_SELECT, CareRequestRow, type CareRequestWithRefs } from '@/components/family/care-request-row';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { BookingStatus } from '@/lib/types';

const FILTERS: { key: string; label: string; statuses: BookingStatus[] }[] = [
  { key: 'active', label: 'Laufend', statuses: ['requested', 'confirmed'] },
  { key: 'done', label: 'Abgeschlossen', statuses: ['completed'] },
  { key: 'closed', label: 'Abgelehnt / storniert', statuses: ['rejected', 'cancelled'] },
];

export default function BookingsPage() {
  const [bookings, setBookings] = useState<BookingWithRefs[] | null>(null);
  const [requests, setRequests] = useState<CareRequestWithRefs[]>([]);
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState('active');

  const load = useCallback(async () => {
    setFailed(false);
    const [b, r] = await Promise.all([
      supabase.from('bookings').select(BOOKING_SELECT).order('created_at', { ascending: false }),
      supabase
        .from('care_requests')
        .select(CARE_REQUEST_SELECT)
        .in('matching_status', ['unmatched', 'offered', 'no_match'])
        .order('created_at', { ascending: false }),
    ]);
    if (b.error || r.error) {
      console.error('bookings load failed', b.error ?? r.error);
      setFailed(true);
      return;
    }
    setBookings((b.data ?? []) as unknown as BookingWithRefs[]);
    setRequests((r.data ?? []) as unknown as CareRequestWithRefs[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const current = FILTERS.find((f) => f.key === filter)!;
  const visible = bookings?.filter((b) => current.statuses.includes(b.status)) ?? [];

  return (
    <div>
      <PageHeader
        title="Anfragen"
        text="Alle Anfragen an Anbieter und ihr aktueller Stand."
        action={<Button asChild size="lg"><Link href="/app/bookings/new"><Plus className="h-5 w-5" /> Neue Anfrage</Link></Button>}
      />
      <div className="mt-8 flex flex-wrap gap-2" role="tablist">
        {FILTERS.map((f) => {
          const count = (bookings?.filter((b) => f.statuses.includes(b.status)).length ?? 0) + (f.key === 'active' ? requests.length : 0);
          return (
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
              {f.label} <span className="ml-1 opacity-70">{count}</span>
            </button>
          );
        })}
      </div>
      <div className="mt-6 space-y-3">
        {failed ? (
          <ErrorNotice text="Ihre Anfragen konnten nicht geladen werden." onRetry={load} />
        ) : bookings === null ? (
          <LoadingBlock rows={3} />
        ) : visible.length === 0 && (filter !== 'active' || requests.length === 0) ? (
          <EmptyState icon={ClipboardList} title="Keine Anfragen" text={filter === 'active' ? 'Sie haben gerade keine laufenden Anfragen.' : 'Hier ist noch nichts.'} />
        ) : (
          <>
            {filter === 'active' && requests.map((r) => <CareRequestRow key={r.id} request={r} />)}
            {visible.map((b) => <BookingRow key={b.id} booking={b} href={`/app/bookings/${b.id}`} />)}
          </>
        )}
      </div>
    </div>
  );
}
