'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { MapPin, Phone, Search, UserRound } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { PROVIDER_BOOKING_SELECT, type ProviderBooking } from '@/components/provider/data';
import { useOrg } from '@/components/provider/org-context';
import { BOOKING_STATUS, CARE_LEVELS, formatDate, initials } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type Customer = {
  id: string;
  recipient: NonNullable<ProviderBooking['care_recipients']>;
  contact: ProviderBooking['profiles'];
  bookings: ProviderBooking[];
};

export default function ProviderCustomersPage() {
  const { orgId } = useOrg();
  const [bookings, setBookings] = useState<ProviderBooking[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('bookings')
      .select(PROVIDER_BOOKING_SELECT)
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('customers load failed', error);
      setFailed(true);
      return;
    }
    setBookings((data ?? []) as unknown as ProviderBooking[]);
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  const customers = useMemo(() => {
    const map = new Map<string, Customer>();
    for (const b of bookings ?? []) {
      if (!b.care_recipients) continue;
      const existing = map.get(b.recipient_id);
      if (existing) existing.bookings.push(b);
      else map.set(b.recipient_id, { id: b.recipient_id, recipient: b.care_recipients, contact: b.profiles, bookings: [b] });
    }
    const q = query.trim().toLowerCase();
    return Array.from(map.values()).filter(
      (c) => !q || c.recipient.full_name.toLowerCase().includes(q) || c.recipient.city.toLowerCase().includes(q)
    );
  }, [bookings, query]);

  return (
    <div>
      <PageHeader title="Kunden" text="Alle Personen, für die Ihr Dienst Anfragen erhalten hat." />
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-12" placeholder="Name oder Ort suchen" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Kunden suchen" />
      </div>
      <div className="mt-6">
        {failed ? (
          <ErrorNotice text="Die Kunden konnten nicht geladen werden." onRetry={load} />
        ) : bookings === null ? (
          <LoadingBlock rows={3} />
        ) : customers.length === 0 ? (
          <EmptyState
            icon={UserRound}
            title={query ? 'Keine Treffer' : 'Noch keine Kunden'}
            text={query ? 'Versuchen Sie einen anderen Suchbegriff.' : 'Sobald eine Familie eine Anfrage an Ihren Dienst sendet, erscheint die Person hier.'}
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {customers.map((c) => {
              const latest = c.bookings[0];
              const active = c.bookings.filter((b) => b.status === 'requested' || b.status === 'confirmed').length;
              const status = BOOKING_STATUS[latest.status];
              return (
                <article key={c.id} className="flex flex-col rounded-3xl border bg-white p-6 transition-shadow hover:shadow-md">
                  <div className="flex items-start gap-4">
                    <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-secondary font-bold text-primary">{initials(c.recipient.full_name)}</span>
                    <div className="min-w-0 flex-1">
                      <h2 className="truncate text-lg font-bold">{c.recipient.full_name}</h2>
                      <p className="text-muted-foreground">{CARE_LEVELS[c.recipient.care_level] ?? CARE_LEVELS.none}</p>
                    </div>
                    {active > 0 && <span className="rounded-full bg-accent px-3 py-1 text-sm font-bold text-primary">{active} aktiv</span>}
                  </div>
                  <p className="mt-4 flex gap-2"><MapPin className="mt-1 h-4 w-4 shrink-0 text-primary" /> {c.recipient.street}, {c.recipient.postal_code} {c.recipient.city}</p>
                  {c.recipient.phone && (
                    <a href={`tel:${c.recipient.phone}`} className="mt-2 flex items-center gap-2 font-bold text-primary hover:underline"><Phone className="h-4 w-4" /> {c.recipient.phone}</a>
                  )}
                  {c.contact?.full_name && (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Ansprechperson: {c.contact.full_name}{c.contact.phone && ` · ${c.contact.phone}`}
                    </p>
                  )}
                  <Link href={`/provider/orders/${latest.id}`} className="mt-5 flex items-center justify-between gap-3 rounded-2xl bg-muted/60 px-4 py-3 transition-colors hover:bg-muted">
                    <span className="min-w-0">
                      <span className="block truncate font-bold">{latest.service_categories?.name}</span>
                      <span className="text-sm text-muted-foreground">Letzte Anfrage {formatDate(latest.created_at, 'd. MMM yyyy')} · {c.bookings.length} gesamt</span>
                    </span>
                    <StatusBadge label={status.label} tone={status.tone} />
                  </Link>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
