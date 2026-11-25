'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, CalendarHeart, Inbox, Plus, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { BOOKING_SELECT, BookingRow, type BookingWithRefs } from '@/components/family/booking-row';
import { FamilyOverview } from '@/components/family/family-overview';
import { useFeatureFlags } from '@/lib/feature-flags';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type NextAppointment = {
  id: string;
  starts_at: string;
  profiles: { full_name: string } | null;
  bookings: { care_recipients: { full_name: string } | null; service_categories: { name: string } | null } | null;
};

export default function FamilyDashboard() {
  const { profile } = useAuth();
  const { isOn } = useFeatureFlags();
  const [bookings, setBookings] = useState<BookingWithRefs[] | null>(null);
  const [next, setNext] = useState<NextAppointment | null>(null);
  const [recipientCount, setRecipientCount] = useState(0);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const [b, a, r] = await Promise.all([
      supabase.from('bookings').select(BOOKING_SELECT).order('created_at', { ascending: false }).limit(5),
      supabase
        .from('appointments')
        .select('id, starts_at, profiles(full_name), bookings(care_recipients(full_name), service_categories(name))')
        .in('status', ['scheduled', 'assigned'])
        .gte('starts_at', new Date().toISOString())
        .order('starts_at')
        .limit(1)
        .maybeSingle(),
      supabase.from('care_recipients').select('id', { count: 'exact', head: true }),
    ]);
    if (b.error || a.error || r.error) {
      console.error('dashboard load failed', b.error ?? a.error ?? r.error);
      setFailed(true);
      return;
    }
    setBookings((b.data ?? []) as unknown as BookingWithRefs[]);
    setNext(a.data as unknown as NextAppointment | null);
    setRecipientCount(r.count ?? 0);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const firstName = profile?.full_name.split(' ')[0];
  const open = bookings?.filter((b) => b.status === 'requested').length ?? 0;

  return (
    <div>
      <h1 className="font-display text-3xl sm:text-4xl">Guten Tag{firstName ? `, ${firstName}` : ''}</h1>
      <p className="mt-2 text-lg text-muted-foreground">Hier sehen Sie alles Wichtige auf einen Blick.</p>

      {failed && <div className="mt-6"><ErrorNotice text="Die Übersicht konnte nicht geladen werden." onRetry={load} /></div>}

      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        <div className="relative overflow-hidden rounded-3xl bg-primary p-7 text-primary-foreground lg:col-span-2">
          <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/5" aria-hidden />
          <p className="flex items-center gap-2 font-bold text-white/80"><CalendarHeart className="h-5 w-5" /> Nächster Termin</p>
          {next ? (
            <>
              <p className="mt-4 font-display text-3xl">{formatDateTime(next.starts_at)}</p>
              <p className="mt-2 text-lg text-white/85">
                {next.bookings?.service_categories?.name} für {next.bookings?.care_recipients?.full_name}
                {next.profiles?.full_name && ` · mit ${next.profiles.full_name}`}
              </p>
              <Button asChild variant="secondary" className="mt-6">
                <Link href="/app/appointments">Alle Termine <ArrowRight className="h-4 w-4" /></Link>
              </Button>
            </>
          ) : (
            <>
              <p className="mt-4 font-display text-3xl">Noch kein Termin geplant</p>
              <p className="mt-2 text-white/85">Sobald ein Anbieter einen Termin einplant, erscheint er hier.</p>
            </>
          )}
        </div>
        <div className="grid gap-5">
          <Stat label="Offene Anfragen" value={open} icon={Inbox} />
          <Stat label="Betreute Personen" value={recipientCount} icon={UserPlus} />
        </div>
      </div>

      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <QuickAction href="/app/bookings/new" icon={Plus} title="Neue Anfrage stellen" text="Hilfe für Haushalt, Einkauf oder Begleitung" />
        <QuickAction href="/app/family" icon={UserPlus} title="Angehörige verwalten" text="Personen anlegen und Zugriffe teilen" />
      </div>

      {isOn('family_assistant') && !failed && bookings !== null && <FamilyOverview recipientCount={recipientCount} />}

      <div className="mt-12">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-2xl">Letzte Anfragen</h2>
          <Link href="/app/bookings" className="font-bold text-primary hover:underline">Alle ansehen</Link>
        </div>
        {bookings === null && !failed ? (
          <LoadingBlock rows={2} />
        ) : bookings && bookings.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title="Noch keine Anfragen"
            text={recipientCount === 0 ? 'Legen Sie zuerst die Person an, für die Sie Hilfe suchen – danach geht die Anfrage ganz schnell.' : 'Stellen Sie Ihre erste Anfrage bei einem Anbieter aus Ihrer Nähe.'}
            action={
              <Button asChild>
                <Link href={recipientCount === 0 ? '/app/family' : '/app/bookings/new'}>
                  {recipientCount === 0 ? 'Person anlegen' : 'Anfrage stellen'}
                </Link>
              </Button>
            }
          />
        ) : (
          <div className="space-y-3">
            {bookings?.map((b) => <BookingRow key={b.id} booking={b} href={`/app/bookings/${b.id}`} />)}
          </div>
        )}
      </div>
    </div>
  );
}

function Stat({ label, value, icon: Icon }: { label: string; value: number; icon: typeof Inbox }) {
  return (
    <div className="flex items-center justify-between rounded-3xl border bg-white p-6">
      <div>
        <p className="text-muted-foreground">{label}</p>
        <p className="mt-1 font-display text-4xl">{value}</p>
      </div>
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-secondary text-primary"><Icon className="h-6 w-6" /></span>
    </div>
  );
}

function QuickAction({ href, icon: Icon, title, text }: { href: string; icon: typeof Inbox; title: string; text: string }) {
  return (
    <Link href={href} className="group flex items-center gap-4 rounded-2xl border bg-white p-5 transition-all duration-200 hover:border-primary/30 hover:shadow-md">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-clay-50 text-clay-600 transition-colors group-hover:bg-clay-500 group-hover:text-white">
        <Icon className="h-6 w-6" />
      </span>
      <div className="flex-1">
        <p className="text-lg font-bold">{title}</p>
        <p className="text-muted-foreground">{text}</p>
      </div>
      <ArrowRight className="h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-1" />
    </Link>
  );
}
