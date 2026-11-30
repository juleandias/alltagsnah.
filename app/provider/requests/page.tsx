'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Check, Loader as Loader2, MapPin, Radar, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { useOrg } from '@/components/provider/org-context';
import { FREQUENCY_LABELS, OFFER_STATUS, SOURCE_LABELS, formatDate, formatDuration, shortTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { CareRequest, CareRequestOffer } from '@/lib/types';

type OfferRow = CareRequestOffer & {
  care_requests: (CareRequest & { service_categories: { name: string; icon: string } | null }) | null;
};

const SELECT =
  'id, request_id, organization_id, status, offer_version, note, created_at, responded_at, care_requests(id, description, requirements, preferred_date, time_from, time_to, duration_minutes, frequency, postal_code, city, source, matching_status, booking_id, service_categories(name, icon))';

function responseErrorText(message: string, accept: boolean) {
  if (message.includes('Offer version is stale'))
    return 'Dieses Angebot wurde inzwischen geändert. Bitte prüfen Sie die aktualisierte Anfrage.';
  if (message.includes('No longer available'))
    return 'Diese Anfrage wurde bereits von einem anderen Anbieter übernommen oder zurückgezogen. Die Liste wurde aktualisiert.';
  if (message.includes('Organization not verified'))
    return 'Ihr Betrieb ist derzeit nicht freigeschaltet. Bitte wenden Sie sich an das Alltagsnah-Team.';
  if (message.includes('Not authorized'))
    return 'Ihnen fehlt die Berechtigung für diese Aktion. Bitte melden Sie sich erneut an.';
  if (message.includes('Failed to fetch') || message.includes('NetworkError'))
    return 'Keine Verbindung. Bitte prüfen Sie Ihre Internetverbindung und versuchen Sie es erneut.';
  return accept
    ? 'Die Anfrage konnte nicht übernommen werden. Bitte versuchen Sie es in einem Moment erneut.'
    : 'Die Anfrage konnte nicht abgelehnt werden. Bitte versuchen Sie es erneut.';
}

export default function ProviderRequestsPage() {
  const { orgId, orgStatus } = useOrg();
  const router = useRouter();
  const [rows, setRows] = useState<OfferRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<'open' | 'closed'>('open');
  const [busy, setBusy] = useState<string | null>(null);
  const [declining, setDeclining] = useState<OfferRow | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('care_request_offers')
      .select(SELECT)
      .eq('organization_id', orgId)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('offers load failed', error);
      setFailed(true);
      return;
    }
    setRows((data ?? []) as unknown as OfferRow[]);
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  const respond = async (offer: OfferRow, accept: boolean) => {
    setBusy(offer.id);
    const { data, error } = await supabase.rpc('respond_to_care_request_offer', { p_offer: offer.id, p_accept: accept, p_note: '', p_expected_version: offer.offer_version });
    setBusy(null);
    setDeclining(null);
    if (error) {
      console.error('offer response failed', error);
      toast.error(responseErrorText(error.message ?? '', accept));
      load();
      return;
    }
    if (accept && typeof data === 'string') {
      toast.success('Anfrage übernommen. Der Auftrag ist angelegt – planen Sie jetzt den Termin.');
      router.push(`/provider/orders/${data}`);
      return;
    }
    toast.success('Anfrage abgelehnt.');
    load();
  };

  const open = rows?.filter((r) => r.status === 'offered') ?? [];
  const closed = rows?.filter((r) => r.status !== 'offered') ?? [];
  const visible = tab === 'open' ? open : closed;

  return (
    <div>
      <PageHeader
        title="Offene Anfragen"
        text="Anfragen aus Ihrer Region, die zu Ihren Leistungen passen. Wer zuerst übernimmt, erhält den Auftrag. Name und Adresse sehen Sie nach der Übernahme."
      />
      {orgStatus !== 'active' && (
        <p className="mb-6 rounded-2xl border bg-white p-4 text-muted-foreground">Sobald Ihr Profil verifiziert ist, erhalten Sie hier passende Anfragen.</p>
      )}
      <div className="flex flex-wrap gap-2" role="tablist">
        {([['open', 'Neu', open.length], ['closed', 'Bearbeitet', closed.length]] as const).map(([key, label, count]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={cn(
              'rounded-full border-2 px-5 py-2.5 font-bold transition-all',
              tab === key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-white hover:border-primary/40'
            )}
          >
            {label} <span className="ml-1 opacity-70">{count}</span>
          </button>
        ))}
      </div>

      <div className="mt-6 space-y-4">
        {failed ? (
          <ErrorNotice text="Die Anfragen konnten nicht geladen werden." onRetry={load} />
        ) : rows === null ? (
          <LoadingBlock rows={3} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={Radar}
            title={tab === 'open' ? 'Keine neuen Anfragen' : 'Noch nichts bearbeitet'}
            text="Neue Anfragen erscheinen hier automatisch, wenn Familien in Ihrem Einsatzgebiet Hilfe suchen."
          />
        ) : (
          visible.map((o) => {
            const r = o.care_requests;
            const s = OFFER_STATUS[o.status];
            return (
              <article key={o.id} className="rounded-2xl border bg-white p-5 transition-shadow hover:shadow-md sm:p-6">
                <div className="flex flex-wrap items-start gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
                    <ServiceIcon name={r?.service_categories?.icon ?? ''} className="h-6 w-6" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-lg font-bold">{r?.service_categories?.name ?? 'Anfrage'}</p>
                    <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5"><MapPin className="h-4 w-4" />{r?.postal_code} {r?.city}</span>
                      {r?.preferred_date && (
                        <span className="inline-flex items-center gap-1.5">
                          <CalendarClock className="h-4 w-4" />
                          {FREQUENCY_LABELS[r.frequency]} ab {formatDate(r.preferred_date, 'd. MMM yyyy')}
                          {r.time_from && r.time_to && `, ${shortTime(r.time_from)}–${shortTime(r.time_to)} Uhr`}
                        </span>
                      )}
                      {r?.duration_minutes && <span>ca. {formatDuration(r.duration_minutes)}</span>}
                    </p>
                  </div>
                  <StatusBadge label={s.label} tone={s.tone} />
                </div>
                {r?.description && <p className="mt-4 whitespace-pre-line rounded-xl bg-muted/60 p-4 leading-relaxed">{r.description}</p>}
                {r && r.requirements.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {r.requirements.map((q) => <li key={q} className="rounded-full bg-secondary px-3 py-1 text-sm font-bold text-primary">{q}</li>)}
                  </ul>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-sm text-muted-foreground">Eingegangen {formatDate(o.created_at, "d. MMM 'um' HH:mm")} · über {r ? SOURCE_LABELS[r.source] : '–'}</p>
                  {o.status === 'offered' && (
                    <div className="flex gap-2">
                      <Button variant="outline" disabled={busy === o.id} onClick={() => setDeclining(o)}>
                        <X className="h-4 w-4" /> Ablehnen
                      </Button>
                      <Button disabled={busy === o.id || orgStatus !== 'active'} onClick={() => respond(o, true)}>
                        {busy === o.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Übernehmen
                      </Button>
                    </div>
                  )}
                  {o.status === 'accepted' && r?.booking_id && (
                    <Button variant="outline" onClick={() => router.push(`/provider/orders/${r.booking_id}`)}>Zum Auftrag</Button>
                  )}
                </div>
              </article>
            );
          })
        )}
      </div>

      <AlertDialog open={declining !== null} onOpenChange={(v) => !v && setDeclining(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Anfrage ablehnen?</AlertDialogTitle>
            <AlertDialogDescription>Die Anfrage bleibt für andere Anbieter verfügbar. Sie können das nicht rückgängig machen.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Abbrechen</AlertDialogCancel>
            <AlertDialogAction onClick={() => declining && respond(declining, false)}>Ablehnen</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
