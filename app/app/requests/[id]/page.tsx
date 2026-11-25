'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowRight, ClipboardX, Loader as Loader2, Radar } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { CARE_REQUEST_SELECT, type CareRequestWithRefs } from '@/components/family/care-request-row';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { FREQUENCY_LABELS, MATCHING_STATUS, SOURCE_LABELS, formatDate, formatDateTime, formatDuration, shortTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

const STATUS_TEXT: Record<string, string> = {
  unmatched: 'Wir suchen gerade passende Anbieter in Ihrer Nähe.',
  offered: 'Ihre Anfrage liegt bei geprüften Anbietern in Ihrer Nähe. Sobald einer zusagt, wird daraus automatisch ein Auftrag. Name und Adresse sieht nur der Anbieter, der zusagt.',
  no_match: 'Leider hat noch kein Anbieter zugesagt. Unser Team prüft Ihre Anfrage und sucht weiter. Sie können die Anfrage jederzeit zurückziehen.',
  cancelled: 'Sie haben diese Anfrage zurückgezogen.',
  accepted: 'Ein Anbieter hat Ihre Anfrage übernommen.',
};

export default function CareRequestDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [request, setRequest] = useState<CareRequestWithRefs | null | undefined>(undefined);
  const [openOffers, setOpenOffers] = useState(0);
  const [failed, setFailed] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const [r, o] = await Promise.all([
      supabase.from('care_requests').select(CARE_REQUEST_SELECT).eq('id', id).maybeSingle(),
      supabase.from('care_request_offers').select('id', { count: 'exact', head: true }).eq('request_id', id).eq('status', 'offered'),
    ]);
    if (r.error || o.error) {
      console.error('care request load failed', r.error ?? o.error);
      setFailed(true);
      return;
    }
    setRequest(r.data as unknown as CareRequestWithRefs | null);
    setOpenOffers(o.count ?? 0);
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const cancel = async () => {
    setCancelling(true);
    const { error } = await supabase.rpc('cancel_care_request', { p_request: id });
    setCancelling(false);
    if (error) {
      console.error('cancel care request failed', error);
      toast.error('Die Anfrage konnte nicht zurückgezogen werden.');
      return;
    }
    setCancelOpen(false);
    toast.success('Anfrage zurückgezogen.');
    load();
  };

  if (failed) return <ErrorNotice text="Die Anfrage konnte nicht geladen werden." onRetry={load} />;
  if (request === undefined) return <LoadingBlock rows={4} />;
  if (request === null) return <EmptyState icon={ClipboardX} title="Anfrage nicht gefunden" text="Diese Anfrage existiert nicht oder Sie haben keinen Zugriff." />;

  const status = MATCHING_STATUS[request.matching_status];
  const cancellable = ['unmatched', 'offered', 'no_match'].includes(request.matching_status);

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/app/bookings" className="inline-flex items-center gap-2 font-bold text-primary hover:underline">
        <ArrowLeft className="h-4 w-4" /> Alle Anfragen
      </Link>

      <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent text-primary">
          <ServiceIcon name={request.service_categories?.icon ?? ''} className="h-8 w-8" />
        </span>
        <div className="flex-1">
          <h1 className="font-display text-3xl sm:text-4xl">{request.service_categories?.name}</h1>
          <p className="mt-1 text-lg text-muted-foreground">für {request.care_recipients?.full_name ?? 'Angehörige/n'}</p>
        </div>
        <StatusBadge label={status.label} tone={status.tone} className="self-start px-4 py-2 text-base sm:self-center" />
      </div>

      <div className="mt-6 flex items-start gap-4 rounded-2xl bg-secondary p-5">
        <Radar className={`mt-0.5 h-6 w-6 shrink-0 text-primary ${request.matching_status === 'offered' ? 'animate-pulse' : ''}`} />
        <div>
          <p className="text-lg">{STATUS_TEXT[request.matching_status]}</p>
          {request.matching_status === 'offered' && openOffers > 0 && (
            <p className="mt-1 font-bold text-primary">Angefragt bei {openOffers} {openOffers === 1 ? 'Anbieter' : 'Anbietern'}</p>
          )}
        </div>
      </div>

      {request.booking_id && (
        <Button asChild size="lg" className="mt-6">
          <Link href={`/app/bookings/${request.booking_id}`}>Zum Auftrag <ArrowRight className="h-5 w-5" /></Link>
        </Button>
      )}

      <section className="mt-8 rounded-3xl border bg-white p-6">
        <h2 className="text-xl font-bold">Ihre Wünsche</h2>
        <dl className="mt-4 grid gap-4 sm:grid-cols-2">
          <div><dt className="text-sm font-bold text-muted-foreground">Häufigkeit</dt><dd className="text-lg">{FREQUENCY_LABELS[request.frequency]}</dd></div>
          {request.preferred_date && <div><dt className="text-sm font-bold text-muted-foreground">Ab</dt><dd className="text-lg">{formatDate(request.preferred_date)}</dd></div>}
          {request.time_from && request.time_to && (
            <div><dt className="text-sm font-bold text-muted-foreground">Zeitfenster</dt><dd className="text-lg">{shortTime(request.time_from)}–{shortTime(request.time_to)} Uhr</dd></div>
          )}
          {request.duration_minutes && <div><dt className="text-sm font-bold text-muted-foreground">Dauer</dt><dd className="text-lg">{formatDuration(request.duration_minutes)}</dd></div>}
          <div><dt className="text-sm font-bold text-muted-foreground">Region</dt><dd className="text-lg">{request.postal_code} {request.city}</dd></div>
          <div><dt className="text-sm font-bold text-muted-foreground">Erstellt</dt><dd className="text-lg">{formatDateTime(request.created_at)} · {SOURCE_LABELS[request.source]}</dd></div>
        </dl>
        {request.description && <p className="mt-5 whitespace-pre-line rounded-2xl bg-secondary p-4">{request.description}</p>}
      </section>

      {cancellable && (
        <Button variant="outline" size="lg" className="mt-6 text-destructive" onClick={() => setCancelOpen(true)}>
          Anfrage zurückziehen
        </Button>
      )}

      <AlertDialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Anfrage zurückziehen?</AlertDialogTitle>
            <AlertDialogDescription>Die angefragten Anbieter sehen die Anfrage danach nicht mehr. Sie können jederzeit eine neue Anfrage stellen.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Behalten</AlertDialogCancel>
            <Button variant="destructive" onClick={cancel} disabled={cancelling}>
              {cancelling && <Loader2 className="h-4 w-4 animate-spin" />} Zurückziehen
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
