'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, CalendarClock, ClipboardX, Loader as Loader2, User } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { BookingTimeline, FAMILY_RECORD_SELECT, ServiceRecordCard, type RecordWithHelper } from '@/components/booking-details';
import { BookingChangeRequests } from '@/components/family/booking-change-requests';
import { BOOKING_SELECT, type BookingWithRefs } from '@/components/family/booking-row';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { APPOINTMENT_STATUS, BOOKING_STATUS, FREQUENCY_LABELS, formatDate, formatDateTime, formatDuration, formatTime, shortTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Appointment, BookingEvent } from '@/lib/types';

type AppointmentWithHelper = Appointment & { profiles: { full_name: string } | null };

export default function BookingDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [booking, setBooking] = useState<BookingWithRefs | null | undefined>(undefined);
  const [events, setEvents] = useState<BookingEvent[]>([]);
  const [appointments, setAppointments] = useState<AppointmentWithHelper[]>([]);
  const [records, setRecords] = useState<RecordWithHelper[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [failed, setFailed] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const [b, e, a] = await Promise.all([
      supabase.from('bookings').select(BOOKING_SELECT).eq('id', id).maybeSingle(),
      supabase.from('booking_events').select('id, booking_id, event, detail, created_at').eq('booking_id', id).order('created_at'),
      supabase.from('appointments').select('*, profiles(full_name)').eq('booking_id', id).order('starts_at'),
    ]);
    if (b.error || e.error || a.error) {
      console.error('booking detail failed', b.error ?? e.error ?? a.error);
      setFailed(true);
      return;
    }
    const appts = (a.data ?? []) as unknown as AppointmentWithHelper[];
    let manager = false;
    if (b.data?.recipient_id) {
      const permission = await supabase.rpc('can_manage_recipient', { p_recipient: b.data.recipient_id });
      if (permission.error) console.error('recipient permission check failed', permission.error);
      manager = permission.data === true;
    }
    let recs: RecordWithHelper[] = [];
    if (appts.length) {
      const r = await supabase.from('service_records').select(FAMILY_RECORD_SELECT).in('appointment_id', appts.map((x) => x.id)).eq('status', 'released');
      if (r.error) console.error('records load failed', r.error);
      recs = (r.data ?? []) as unknown as RecordWithHelper[];
    }
    setBooking(b.data as unknown as BookingWithRefs | null);
    setEvents((e.data ?? []) as BookingEvent[]);
    setAppointments(appts);
    setRecords(recs);
    setCanManage(manager);
  }, [id]);

  // This effect starts the booking data load; state changes happen after the Supabase requests settle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const cancel = async () => {
    setCancelling(true);
    const { error } = await supabase.rpc('cancel_booking', { p_booking: id, p_reason: reason.trim() });
    setCancelling(false);
    if (error) {
      console.error('cancel failed', error);
      toast.error('Die Anfrage konnte nicht storniert werden.');
      return;
    }
    setCancelOpen(false);
    toast.success('Anfrage storniert.');
    load();
  };

  if (failed) return <ErrorNotice text="Die Anfrage konnte nicht geladen werden." onRetry={load} />;
  if (booking === undefined) return <LoadingBlock rows={4} />;
  if (booking === null) return <EmptyState icon={ClipboardX} title="Anfrage nicht gefunden" text="Diese Anfrage existiert nicht oder Sie haben keinen Zugriff." />;

  const status = BOOKING_STATUS[booking.status];
  const cancellable = canManage && (booking.status === 'requested' || booking.status === 'confirmed');
  const recurring = booking.frequency !== 'once';

  return (
    <div>
      <Link href="/app/bookings" className="inline-flex items-center gap-2 font-bold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Alle Anfragen
      </Link>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-primary">
          <ServiceIcon name={booking.service_categories?.icon ?? ''} className="h-8 w-8" />
        </span>
        <div className="flex-1">
          <h1 className="font-display text-3xl sm:text-4xl">{booking.service_categories?.name}</h1>
          <p className="mt-1 text-lg text-muted-foreground">für {booking.care_recipients?.full_name} bei {booking.organizations?.name}</p>
        </div>
        <StatusBadge label={status.label} tone={status.tone} className="self-start px-4 py-2 text-base sm:self-center" />
      </div>

      {booking.status === 'requested' && (
        <p className="mt-6 rounded-2xl bg-amber-50 p-5 text-amber-900">Ihre Anfrage liegt beim Anbieter. Sie werden hier sehen, sobald sie bestätigt wurde.</p>
      )}
      {booking.provider_note && (
        <p className="mt-6 rounded-2xl bg-secondary p-5"><span className="font-bold">Nachricht vom Anbieter:</span> {booking.provider_note}</p>
      )}

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          <section className="rounded-3xl border bg-white p-6">
            <h2 className="text-xl font-bold">Ihre Wünsche</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-sm font-bold text-muted-foreground">Häufigkeit</dt><dd className="text-lg">{FREQUENCY_LABELS[booking.frequency]}</dd></div>
              <div><dt className="text-sm font-bold text-muted-foreground">Ab</dt><dd className="text-lg">{formatDate(booking.preferred_date)}</dd></div>
              <div><dt className="text-sm font-bold text-muted-foreground">Zeitfenster</dt><dd className="text-lg">{shortTime(booking.time_from)}–{shortTime(booking.time_to)} Uhr</dd></div>
              <div><dt className="text-sm font-bold text-muted-foreground">Dauer</dt><dd className="text-lg">{formatDuration(booking.duration_minutes)}</dd></div>
            </dl>
            {booking.notes && <p className="mt-5 whitespace-pre-line rounded-2xl bg-secondary p-4">{booking.notes}</p>}
          </section>

          <section>
            <h2 className="mb-4 text-xl font-bold">Termine</h2>
            {appointments.length === 0 ? (
              <EmptyState icon={CalendarClock} title="Noch keine Termine" text="Sobald der Anbieter einen Termin plant, erscheint er hier." />
            ) : (
              <ul className="space-y-3">
                {appointments.map((a) => {
                  const s = APPOINTMENT_STATUS[a.status];
                  return (
                    <li key={a.id} className="flex flex-wrap items-center gap-4 rounded-2xl border bg-white p-5">
                      <div className="flex-1">
                        <p className="text-lg font-bold">{formatDateTime(a.starts_at)}</p>
                        <p className="text-muted-foreground">bis {formatTime(a.ends_at)} Uhr</p>
                        {a.profiles?.full_name && <p className="mt-1 flex items-center gap-2"><User className="h-4 w-4 text-primary" /> {a.profiles.full_name}</p>}
                      </div>
                      <StatusBadge label={s.label} tone={s.tone} />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {records.length > 0 && (
            <section>
              <h2 className="mb-4 text-xl font-bold">Leistungsnachweise</h2>
              <div className="space-y-4">{records.map((r) => <ServiceRecordCard key={r.id} record={r} />)}</div>
            </section>
          )}
        </div>

        <aside className="space-y-6">
          <section className="rounded-3xl border bg-white p-6">
            <h2 className="mb-5 text-xl font-bold">Verlauf</h2>
            <BookingTimeline events={events} />
          </section>
          {cancellable && (
            <Button variant="outline" size="lg" className="w-full border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800" onClick={() => setCancelOpen(true)}>
              {recurring ? 'Wiederkehrende Hilfe beenden' : 'Anfrage stornieren'}
            </Button>
          )}
        </aside>
      </div>

      {(booking.status === 'requested' || booking.status === 'confirmed') && (
        <div className="mt-8">
          <BookingChangeRequests
            bookingId={booking.id}
            frequency={booking.frequency}
            canManage={canManage}
          />
        </div>
      )}

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{recurring ? 'Wiederkehrende Hilfe beenden?' : 'Anfrage stornieren?'}</AlertDialogTitle>
            <AlertDialogDescription>
              Der Anbieter wird informiert. {recurring ? 'Alle noch geplanten Termine dieser regelmäßigen Hilfe werden abgesagt.' : 'Geplante Termine werden abgesagt.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <Textarea maxLength={500} placeholder="Grund (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <AlertDialogFooter>
            <AlertDialogCancel>Zurück</AlertDialogCancel>
            <Button variant="destructive" onClick={cancel} disabled={cancelling}>
              {cancelling && <Loader2 className="h-4 w-4 animate-spin" />} Stornieren
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
