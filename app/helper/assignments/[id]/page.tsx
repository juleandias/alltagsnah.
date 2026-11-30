'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { ArrowLeft, Building2, CircleAlert as AlertCircle, CircleCheck as CheckCircle2, Clock, EyeOff, MapPin, MessageSquareText, Navigation, Phone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { RecordForm } from '@/components/helper/record-form';
import { RequestSubstitutionButton } from '@/components/notifications/request-substitution-button';
import { addressLine, mapsUrl, needsDocumentation, useAssignments } from '@/components/helper/data';
import { APPOINTMENT_STATUS, RECORD_STATUS, formatDate, formatTime } from '@/lib/format';

export default function AssignmentDetail() {
  const { id } = useParams<{ id: string }>();
  const { assignments, failed, reload } = useAssignments();
  const a = assignments?.find((x) => x.appointment_id === id);

  const back = (
    <Link href="/helper/today" className="mb-6 inline-flex items-center gap-2 font-bold text-primary hover:underline">
      <ArrowLeft className="h-5 w-5" /> Zurück
    </Link>
  );

  if (failed) return <div>{back}<ErrorNotice text="Der Einsatz konnte nicht geladen werden." onRetry={reload} /></div>;
  if (!assignments) return <div>{back}<LoadingBlock rows={2} /></div>;
  if (!a) {
    return (
      <div>
        {back}
        <EmptyState icon={AlertCircle} title="Einsatz nicht gefunden" text="Dieser Einsatz ist Ihnen nicht (mehr) zugeteilt oder wurde abgesagt." />
      </div>
    );
  }

  const badge = a.record_status ? RECORD_STATUS[a.record_status] : APPOINTMENT_STATUS[a.appointment_status];
  const canDocument = needsDocumentation(a);
  const address = addressLine(a);

  return (
    <div className="mx-auto max-w-3xl">
      {back}
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge label={badge.label} tone={badge.tone} />
        <span className="font-bold text-muted-foreground">{a.service_name}</span>
      </div>
      <h1 className="mt-3 font-display text-3xl sm:text-4xl">{a.recipient_name}</h1>
      <p className="mt-2 flex items-center gap-2 text-xl font-bold">
        <Clock className="h-5 w-5 text-primary" />
        {formatDate(a.starts_at, 'EEEE, d. MMMM')} · {formatTime(a.starts_at)}–{formatTime(a.ends_at)} Uhr
      </p>

      {a.details_hidden && (
        <p className="mt-6 flex items-start gap-3 rounded-2xl bg-secondary p-5">
          <EyeOff className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
          Adresse, Telefonnummer und Hinweise sind aus Datenschutzgründen ausgeblendet, weil dieser Einsatz bereits vorbei ist.
        </p>
      )}

      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {address && !a.details_hidden && (
          <Button asChild size="lg" variant="outline" className="h-16 justify-start text-lg">
            <a href={mapsUrl(a)} target="_blank" rel="noopener noreferrer"><Navigation className="h-6 w-6" /> Route starten</a>
          </Button>
        )}
        {a.recipient_phone && (
          <Button asChild size="lg" variant="outline" className="h-16 justify-start text-lg">
            <a href={`tel:${a.recipient_phone.replace(/[^\d+]/g, '')}`}><Phone className="h-6 w-6" /> Anrufen</a>
          </Button>
        )}
      </div>

      <dl className="mt-6 divide-y rounded-3xl border bg-white">
        {address && (
          <div className="flex gap-4 p-5">
            <MapPin className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
            <div><dt className="text-sm font-bold text-muted-foreground">Adresse</dt><dd className="text-lg">{address}</dd></div>
          </div>
        )}
        {a.recipient_phone && (
          <div className="flex gap-4 p-5">
            <Phone className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
            <div><dt className="text-sm font-bold text-muted-foreground">Telefon</dt><dd className="text-lg">{a.recipient_phone}</dd></div>
          </div>
        )}
        {!a.details_hidden && (
        <div className="flex gap-4 p-5">
          <MessageSquareText className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
          <div>
            <dt className="text-sm font-bold text-muted-foreground">Hinweise der Familie</dt>
            <dd className="whitespace-pre-line text-lg">{a.booking_notes || 'Keine besonderen Hinweise.'}</dd>
          </div>
        </div>
        )}
        <div className="flex gap-4 p-5">
          <Building2 className="mt-0.5 h-6 w-6 shrink-0 text-primary" />
          <div><dt className="text-sm font-bold text-muted-foreground">Dienst</dt><dd className="text-lg">{a.organization_name}</dd></div>
        </div>
      </dl>

      {a.appointment_status === 'assigned' && new Date(a.starts_at).getTime() > Date.now() && (
        <RequestSubstitutionButton appointmentId={a.appointment_id} />
      )}

      <section className="mt-10">
        <h2 className="font-display text-2xl">Leistungsnachweis</h2>
        {a.record_status === 'returned' && (
          <div role="alert" className="mt-4 rounded-2xl border border-red-200 bg-red-50 p-5 text-red-900">
            <p className="font-bold">Ihr Dienst bittet um eine Korrektur:</p>
            <p className="mt-1 whitespace-pre-line">{a.record_comment || 'Bitte prüfen Sie Ihre Angaben.'}</p>
          </div>
        )}
        <div className="mt-4">
          {canDocument ? (
            <RecordForm a={a} onSaved={reload} />
          ) : a.record_status ? (
            <div className="flex items-start gap-4 rounded-3xl border bg-emerald-50 p-6 text-emerald-900">
              <CheckCircle2 className="h-7 w-7 shrink-0" />
              <p className="text-lg">
                {a.record_status === 'released'
                  ? 'Der Nachweis wurde vom Dienst freigegeben. Vielen Dank!'
                  : 'Ihr Nachweis liegt beim Dienst zur Prüfung.'}
              </p>
            </div>
          ) : (
            <p className="rounded-3xl border border-dashed bg-white/60 p-6 text-lg text-muted-foreground">
              Sie können den Nachweis ab Beginn des Einsatzes ({formatTime(a.starts_at)} Uhr) ausfüllen.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
