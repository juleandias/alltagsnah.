'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, ClipboardX, Loader as Loader2, MapPin, Phone, User, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { BookingTimeline } from '@/components/booking-details';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { CancelAppointmentButton, HelperSelect } from '@/components/provider/appointment-actions';
import { BookingChangeRequestCard, type ProviderBookingChangeRequest } from '@/components/provider/booking-change-request-card';
import { PROVIDER_BOOKING_SELECT, useTeam, type ProviderBooking } from '@/components/provider/data';
import { useOrg } from '@/components/provider/org-context';
import { ScheduleDialog } from '@/components/provider/schedule-dialog';
import { APPOINTMENT_STATUS, BOOKING_STATUS, CARE_LEVELS, FREQUENCY_LABELS, formatDate, formatDateTime, formatDuration, formatTime, shortTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Appointment, BookingEvent } from '@/lib/types';

export default function ProviderOrderDetail() {
  const { id } = useParams<{ id: string }>();
  const { orgId } = useOrg();
  const { team } = useTeam(orgId);
  const [booking, setBooking] = useState<ProviderBooking | null | undefined>(undefined);
  const [events, setEvents] = useState<BookingEvent[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [changeRequests, setChangeRequests] = useState<ProviderBookingChangeRequest[]>([]);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState('');
  const [responding, setResponding] = useState<'accept' | 'reject' | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const [b, e, a, requests] = await Promise.all([
      supabase.from('bookings').select(PROVIDER_BOOKING_SELECT).eq('id', id).eq('organization_id', orgId).maybeSingle(),
      supabase.from('booking_events').select('id, booking_id, event, detail, created_at').eq('booking_id', id).order('created_at'),
      supabase.from('appointments').select('*').eq('booking_id', id).order('starts_at'),
      supabase.from('booking_change_requests').select('id, request_type, message, status, provider_response, created_at, responded_at').eq('booking_id', id).order('created_at', { ascending: false }),
    ]);
    if (b.error || e.error || a.error || requests.error) {
      console.error('order detail failed', b.error ?? e.error ?? a.error ?? requests.error);
      setFailed(true);
      return;
    }
    setBooking(b.data as unknown as ProviderBooking | null);
    setEvents((e.data ?? []) as BookingEvent[]);
    setAppointments((a.data ?? []) as Appointment[]);
    setChangeRequests((requests.data ?? []) as ProviderBookingChangeRequest[]);
  }, [id, orgId]);

  // This effect starts the provider order load; state changes happen after the Supabase requests settle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const respond = async (accept: boolean) => {
    setResponding(accept ? 'accept' : 'reject');
    const { error } = await supabase.rpc('respond_to_booking', { p_booking: id, p_accept: accept, p_note: note.trim() });
    setResponding(null);
    if (error) {
      console.error('respond failed', error);
      toast.error('Die Antwort konnte nicht gespeichert werden.');
      return;
    }
    toast.success(accept ? 'Anfrage bestätigt. Jetzt Termin planen.' : 'Anfrage abgelehnt.');
    setNote('');
    load();
  };

  if (failed) return <ErrorNotice text="Der Auftrag konnte nicht geladen werden." onRetry={load} />;
  if (booking === undefined) return <LoadingBlock rows={4} />;
  if (booking === null) return <EmptyState icon={ClipboardX} title="Auftrag nicht gefunden" text="Dieser Auftrag existiert nicht oder gehört nicht zu Ihrem Dienst." />;

  const status = BOOKING_STATUS[booking.status];
  const r = booking.care_recipients;

  return (
    <div>
      <Link href="/provider/orders" className="inline-flex items-center gap-2 font-bold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Alle Aufträge
      </Link>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-primary"><ServiceIcon name={booking.service_categories?.icon ?? ''} className="h-8 w-8" /></span>
        <div className="flex-1">
          <h1 className="font-display text-3xl sm:text-4xl">{booking.service_categories?.name} für {r?.full_name}</h1>
          <p className="mt-1 text-lg text-muted-foreground">Eingegangen am {formatDateTime(booking.created_at)}</p>
        </div>
        <StatusBadge label={status.label} tone={status.tone} className="self-start px-4 py-2 text-base sm:self-center" />
      </div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-6">
          {booking.status === 'requested' && (
            <section className="rounded-3xl border-2 border-amber-200 bg-amber-50/60 p-6">
              <h2 className="text-xl font-bold">Anfrage beantworten</h2>
              <p className="mt-1 text-muted-foreground">Die Familie sieht Ihre Nachricht in ihrer Anfrage.</p>
              <Textarea className="mt-4" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="z. B. Gerne! Wir melden uns telefonisch zur Abstimmung." />
              <div className="mt-4 flex flex-wrap gap-3">
                <Button size="lg" onClick={() => respond(true)} disabled={!!responding}>
                  {responding === 'accept' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Check className="h-5 w-5" />} Bestätigen
                </Button>
                <Button size="lg" variant="outline" onClick={() => respond(false)} disabled={!!responding} className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-800">
                  {responding === 'reject' ? <Loader2 className="h-5 w-5 animate-spin" /> : <X className="h-5 w-5" />} Ablehnen
                </Button>
              </div>
            </section>
          )}

          <section className="rounded-3xl border bg-white p-6">
            <h2 className="text-xl font-bold">Wunsch der Familie</h2>
            <dl className="mt-4 grid gap-4 sm:grid-cols-2">
              <div><dt className="text-sm font-bold text-muted-foreground">Häufigkeit</dt><dd className="text-lg">{FREQUENCY_LABELS[booking.frequency]}</dd></div>
              <div><dt className="text-sm font-bold text-muted-foreground">Ab</dt><dd className="text-lg">{formatDate(booking.preferred_date)}</dd></div>
              <div><dt className="text-sm font-bold text-muted-foreground">Zeitfenster</dt><dd className="text-lg">{shortTime(booking.time_from)}–{shortTime(booking.time_to)} Uhr</dd></div>
              <div><dt className="text-sm font-bold text-muted-foreground">Dauer</dt><dd className="text-lg">{formatDuration(booking.duration_minutes)}</dd></div>
            </dl>
            {booking.notes && <p className="mt-5 whitespace-pre-line rounded-2xl bg-secondary p-4">{booking.notes}</p>}
            {booking.provider_note && <p className="mt-4 text-muted-foreground"><span className="font-bold">Ihre Antwort:</span> {booking.provider_note}</p>}
          </section>

          {changeRequests.length > 0 && (
            <section className="rounded-3xl border bg-secondary/30 p-5 sm:p-6">
              <div className="mb-4">
                <h2 className="text-xl font-bold">Änderungsanfragen der Familie</h2>
                <p className="mt-1 text-sm text-muted-foreground">Anfragen werden nicht automatisch auf Termine oder wiederkehrende Aufträge angewendet.</p>
              </div>
              <div className="space-y-3">
                {changeRequests.map((request) => (
                  <BookingChangeRequestCard key={request.id} request={request} onResponded={load} />
                ))}
              </div>
            </section>
          )}

          <section>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold">Termine</h2>
              {booking.status === 'confirmed' && <ScheduleDialog booking={booking} team={team ?? []} onScheduled={load} />}
            </div>
            {appointments.length === 0 ? (
              <EmptyState icon={ClipboardX} title="Noch keine Termine" text={booking.status === 'confirmed' ? 'Planen Sie den ersten Termin und teilen Sie eine Helferin oder einen Helfer zu.' : 'Termine können geplant werden, sobald die Anfrage bestätigt ist.'} />
            ) : (
              <ul className="space-y-3">
                {appointments.map((a) => {
                  const s = APPOINTMENT_STATUS[a.status];
                  const editable = a.status === 'scheduled' || a.status === 'assigned';
                  return (
                    <li key={a.id} className="flex flex-col gap-3 rounded-2xl border bg-white p-4 sm:flex-row sm:items-center">
                      <div className="flex-1">
                        <p className="text-lg font-bold">{formatDate(a.starts_at, 'EEEE, d. MMMM')}</p>
                        <p className="text-muted-foreground">{formatTime(a.starts_at)}–{formatTime(a.ends_at)} Uhr</p>
                      </div>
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
        </div>

        <aside className="space-y-6">
          <section className="rounded-3xl border bg-white p-6">
            <h2 className="text-xl font-bold">Kunde</h2>
            <p className="mt-3 text-lg font-bold">{r?.full_name}</p>
            <p className="text-muted-foreground">{CARE_LEVELS[r?.care_level ?? 'none']}</p>
            <p className="mt-3 flex gap-2"><MapPin className="mt-1 h-4 w-4 shrink-0 text-primary" /> <span>{r?.street}<br />{r?.postal_code} {r?.city}</span></p>
            {r?.phone && <a href={`tel:${r.phone}`} className="mt-2 flex items-center gap-2 font-bold text-primary hover:underline"><Phone className="h-4 w-4" /> {r.phone}</a>}
            <div className="mt-5 border-t pt-4">
              <p className="text-sm font-bold text-muted-foreground">Angefragt von</p>
              <p className="mt-1 flex items-center gap-2"><User className="h-4 w-4 text-primary" /> {booking.profiles?.full_name || 'Angehörige/r'}</p>
              {booking.profiles?.phone && <a href={`tel:${booking.profiles.phone}`} className="mt-1 flex items-center gap-2 font-bold text-primary hover:underline"><Phone className="h-4 w-4" /> {booking.profiles.phone}</a>}
            </div>
          </section>
          <section className="rounded-3xl border bg-white p-6">
            <h2 className="mb-5 text-xl font-bold">Verlauf</h2>
            <BookingTimeline events={events} />
          </section>
        </aside>
      </div>
    </div>
  );
}
