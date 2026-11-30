'use client';

import { useCallback, useEffect, useState } from 'react';
import { CalendarDays } from 'lucide-react';
import { useAuth } from '@/components/auth-provider';
import { CareActivityOverview, type CompletedService, type UpcomingAppointment } from '@/components/family/care-activity-overview';
import { ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { fetchRecipientRefs } from '@/lib/queries';
import { supabase } from '@/lib/supabase';
import { FREQUENCY_LABELS } from '@/lib/format';
import type { Appointment, Frequency } from '@/lib/types';

type AppointmentRow = Appointment & {
  profiles: { full_name: string } | null;
  bookings: {
    id: string;
    frequency: Frequency;
    care_recipients: { id: string; full_name: string } | null;
    service_categories: { name: string } | null;
    organizations: { name: string; phone: string | null; email: string | null } | null;
  } | null;
};
type ReleasedRecordRow = {
  id: string;
  appointment_id: string;
  started_at: string;
  ended_at: string;
  tasks: string[];
  released_at: string | null;
  profiles: { full_name: string } | null;
  appointments: {
    booking_id: string;
    bookings: {
      id: string;
      care_recipients: { id: string; full_name: string } | null;
      service_categories: { name: string } | null;
    } | null;
  } | null;
};

export default function AppointmentsPage() {
  const { session } = useAuth();
  const [upcoming, setUpcoming] = useState<UpcomingAppointment[] | null>(null);
  const [completed, setCompleted] = useState<CompletedService[]>([]);
  const [monthlySummary, setMonthlySummary] = useState({ completedCount: 0, totalMinutes: 0 });
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const userId = session?.user.id;
    if (!userId) return;
    setFailed(false);
    try {
      const [appointmentsResult, recordsResult, recipientRefs] = await Promise.all([
        supabase
          .from('appointments')
          .select('id, booking_id, organization_id, helper_id, starts_at, ends_at, status, profiles(full_name), bookings(id, frequency, care_recipients(id, full_name), service_categories(name), organizations(name, phone, email))')
          .neq('status', 'cancelled')
          .gte('ends_at', new Date().toISOString())
          .order('starts_at')
          .limit(200),
        supabase
          .from('service_records')
          .select('id, appointment_id, started_at, ended_at, tasks, released_at, profiles!service_records_helper_id_fkey(full_name), appointments(booking_id, bookings(id, care_recipients(id, full_name), service_categories(name)))')
          .eq('status', 'released')
          .order('started_at', { ascending: false })
          .limit(500),
        fetchRecipientRefs(userId),
      ]);
      if (appointmentsResult.error || recordsResult.error) {
        throw appointmentsResult.error ?? recordsResult.error;
      }

      const rows = (appointmentsResult.data ?? []) as unknown as AppointmentRow[];
      const records = (recordsResult.data ?? []) as unknown as ReleasedRecordRow[];

      const now = new Date();
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
      const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      const canManageRecipient = new Map(recipientRefs.map((recipient) => [recipient.id, recipient.canManage]));
      const visibleUpcoming = rows
        .filter((row) => row.ends_at >= now.toISOString() && row.status !== 'done' && !!row.bookings)
        .sort((a, b) => a.starts_at.localeCompare(b.starts_at))
        .map((row): UpcomingAppointment => ({
          id: row.id,
          bookingId: row.booking_id,
          startsAt: row.starts_at,
          endsAt: row.ends_at,
          status: row.status,
          helperName: row.profiles?.full_name ?? null,
          serviceName: row.bookings?.service_categories?.name ?? 'Unterstützung',
          recipientName: row.bookings?.care_recipients?.full_name ?? 'Angehörige/r',
          providerName: row.bookings?.organizations?.name ?? 'Anbieter',
          providerPhone: row.bookings?.organizations?.phone ?? null,
          providerEmail: row.bookings?.organizations?.email ?? null,
          frequencyLabel: FREQUENCY_LABELS[row.bookings?.frequency ?? 'once'],
          isRecurring: row.bookings?.frequency !== 'once',
          canManage: canManageRecipient.get(row.bookings?.care_recipients?.id ?? '') ?? false,
        }));

      const visibleCompleted = records
        .map((record): CompletedService | null => {
          const booking = record.appointments?.bookings;
          if (!booking) return null;
          const minutes = Math.max(0, Math.round((new Date(record.ended_at).getTime() - new Date(record.started_at).getTime()) / 60_000));
          return {
            id: record.id,
            bookingId: record.appointments?.booking_id ?? '',
            completedAt: record.released_at ?? record.ended_at,
            startedAt: record.started_at,
            endedAt: record.ended_at,
            durationMinutes: minutes,
            serviceName: booking.service_categories?.name ?? 'Unterstützung',
            recipientName: booking.care_recipients?.full_name ?? 'Angehörige/r',
            helperName: record.profiles?.full_name ?? null,
            tasks: record.tasks ?? [],
          };
        })
        .filter((record): record is CompletedService => record !== null)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      const thisMonth = visibleCompleted.filter(
        (record) => record.startedAt >= monthStart.toISOString() && record.startedAt < nextMonthStart.toISOString()
      );

      setUpcoming(visibleUpcoming);
      setCompleted(visibleCompleted);
      setMonthlySummary({
        completedCount: thisMonth.length,
        totalMinutes: thisMonth.reduce((total, record) => total + record.durationMinutes, 0),
      });
    } catch (error) {
      console.error('family appointments load failed', error);
      setFailed(true);
    }
  }, [session?.user.id]);

  // This effect starts the family data load; state changes happen after the Supabase requests settle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const monthLabel = new Intl.DateTimeFormat('de-DE', { month: 'long', year: 'numeric' }).format(new Date());

  return (
    <div>
      <PageHeader title="Termine & Hilfe" text="Kommende Besuche, abgeschlossene Unterstützung und Ihre Monatsübersicht." />
      {failed ? (
        <ErrorNotice text="Die Termine konnten nicht geladen werden." onRetry={() => void load()} />
      ) : upcoming === null ? (
        <LoadingBlock rows={3} />
      ) : (
        <CareActivityOverview
          upcoming={upcoming}
          completed={completed}
          monthLabel={monthLabel}
          monthlySummary={monthlySummary}
        />
      )}
      {upcoming !== null && !failed && upcoming.length === 0 && completed.length === 0 && (
        <div className="mt-6 rounded-2xl border border-dashed p-5 text-center text-sm text-muted-foreground">
          <CalendarDays className="mx-auto mb-2 h-5 w-5 text-primary" />
          Sobald Termine geplant oder Leistungen freigegeben wurden, erscheinen sie hier.
        </div>
      )}
    </div>
  );
}
