'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, ClipboardList, Loader as Loader2, MapPin, Pencil, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { AIRequestReview } from '@/components/admin/ai-request-review';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { MATCHING_STATUS, SOURCE_LABELS, formatDate, formatDateTime, formatPrice } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { MatchingStatus, RequestSource } from '@/lib/types';

type AdminRequest = {
  id: string;
  created_at: string;
  source: RequestSource;
  category_name: string | null;
  category_id: string | null;
  postal_code: string;
  city: string;
  preferred_date: string | null;
  confirmation_status: string;
  matching_status: MatchingStatus;
  offers_open: number;
  offers_declined: number;
  provider_name: string | null;
};

type ManualProvider = {
  organization_id: string;
  organization_name: string;
  city: string;
  postal_code: string;
  service_area: string | null;
  active_categories: string[];
  active_service_count: number;
  matches_category: boolean;
  price_per_hour: number | null;
  existing_offer_id: string | null;
  existing_offer_status: string | null;
  can_offer: boolean;
};

const FILTERS: { key: MatchingStatus | null; label: string }[] = [
  { key: 'no_match', label: 'Ohne Anbieter' },
  { key: 'offered', label: 'Angefragt' },
  { key: 'accepted', label: 'Vermittelt' },
  { key: null, label: 'Alle' },
];

const OPEN: MatchingStatus[] = ['unmatched', 'offered', 'no_match'];

export default function AdminRequestsPage() {
  const [filter, setFilter] = useState<MatchingStatus | null>('no_match');
  const [rows, setRows] = useState<AdminRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [target, setTarget] = useState<AdminRequest | null>(null);
  const [candidates, setCandidates] = useState<ManualProvider[] | null>(null);
  const [exceptionTarget, setExceptionTarget] = useState<string | null>(null);
  const [exceptionReason, setExceptionReason] = useState('');
  const [sending, setSending] = useState<string | null>(null);
  const [scheduleTarget, setScheduleTarget] = useState<AdminRequest | null>(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleFrom, setScheduleFrom] = useState('');
  const [scheduleTo, setScheduleTo] = useState('');
  const [scheduleDuration, setScheduleDuration] = useState('120');

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_care_requests', { p_status: filter });
    if (error || !Array.isArray(data)) {
      console.error('admin requests failed', error);
      setFailed(true);
      return;
    }
    setFailed(false);
    setRows(data as AdminRequest[]);
  }, [filter]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAssign = async (r: AdminRequest) => {
    setTarget(r);
    setCandidates(null);
    setExceptionTarget(null);
    setExceptionReason('');

    if (!r.category_id) {
      setCandidates([]);
      return;
    }

    const { data, error } = await supabase.rpc(
      'admin_list_manual_offer_providers',
      { p_request: r.id }
    );

    if (error || !Array.isArray(data)) {
      console.error('manual provider list failed', error);
      toast.error('Anbieter konnten nicht geladen werden. Bitte Admin-MFA prüfen.');
      setTarget(null);
      return;
    }

    setCandidates(data as ManualProvider[]);
  };

  const assign = async (
    provider: ManualProvider,
    categoryException = false
  ) => {
    if (!target || !provider.can_offer) return;

    const reason = exceptionReason.trim();

    if (categoryException && reason.length < 10) {
      toast.error('Bitte eine Begründung mit mindestens 10 Zeichen eingeben.');
      return;
    }

    setSending(provider.organization_id);

    const { error } = await supabase.rpc(
      'admin_create_care_request_offer',
      {
        p_request: target.id,
        p_org: provider.organization_id,
        p_category_exception: categoryException,
        p_exception_reason: categoryException ? reason : null,
      }
    );

    setSending(null);

    if (error) {
      console.error('admin offer failed', error);
      toast.error(
        error.message?.includes('Not authorized')
          ? 'Nicht berechtigt. Bitte als Platform-Admin mit MFA anmelden.'
          : 'Die Anfrage konnte nicht weitergeleitet werden.'
      );
      return;
    }

    toast.success('Anfrage an den Anbieter weitergeleitet.');
    setTarget(null);
    setExceptionTarget(null);
    setExceptionReason('');
    await load();
  };

  const openScheduleEditor = async (r: AdminRequest) => {
    setScheduleTarget(r);
    setScheduleLoading(true);

    const { data, error } = await supabase
      .from('care_requests')
      .select('preferred_date,time_from,time_to,duration_minutes,booking_id,confirmation_status')
      .eq('id', r.id)
      .maybeSingle();

    setScheduleLoading(false);

    if (error || !data) {
      console.error('admin schedule load failed', error);
      toast.error('Termindaten konnten nicht geladen werden.');
      setScheduleTarget(null);
      return;
    }

    if (data.confirmation_status !== 'confirmed' || data.booking_id !== null) {
      toast.error('Diese Anfrage ist nicht mehr bearbeitbar oder bereits gebucht.');
      setScheduleTarget(null);
      await load();
      return;
    }

    setScheduleDate(data.preferred_date ?? '');
    setScheduleFrom(data.time_from?.slice(0, 5) ?? '');
    setScheduleTo(data.time_to?.slice(0, 5) ?? '');
    setScheduleDuration(String(data.duration_minutes ?? 120));
  };

  const saveSchedule = async () => {
    if (!scheduleTarget) return;

    const duration = Number(scheduleDuration);

    if (!scheduleDate || !scheduleFrom || !scheduleTo || scheduleTo <= scheduleFrom) {
      toast.error('Bitte ein gültiges Datum und Zeitfenster angeben.');
      return;
    }

    if (!Number.isInteger(duration) || duration < 30 || duration > 600) {
      toast.error('Die Dauer muss zwischen 30 und 600 Minuten liegen.');
      return;
    }

    setScheduleSaving(true);

    const { error } = await supabase.rpc('admin_update_care_request_schedule', {
      p_request: scheduleTarget.id,
      p_preferred_date: scheduleDate,
      p_time_from: scheduleFrom,
      p_time_to: scheduleTo,
      p_duration_minutes: duration,
    });

    setScheduleSaving(false);

    if (error) {
      console.error('admin schedule update failed', error);
      toast.error(
        error.message?.includes('Not authorized')
          ? 'Nicht berechtigt. Bitte als Platform-Admin mit MFA anmelden.'
          : error.message?.includes('cannot be edited')
            ? 'Die Anfrage ist inzwischen nicht mehr bearbeitbar oder bereits gebucht.'
            : 'Der Termin konnte nicht geändert werden.'
      );
      await load();
      return;
    }

    toast.success(
      scheduleTarget.offers_open > 0
        ? 'Termin geändert. Bisher offene Anbieterangebote wurden zurückgezogen.'
        : 'Termin erfolgreich geändert.'
    );

    setScheduleTarget(null);
    await load();
  };

  return (
    <div>
      <PageHeader title="Vermittlung" text="Anfragen ohne festen Anbieter. Namen und Adressen sind hier bewusst ausgeblendet; sie sieht nur der Anbieter, der zusagt." />

      <section className="mb-10">
        <AIRequestReview />
      </section>

      <div className="mb-6 flex flex-wrap gap-2" role="tablist">
        {FILTERS.map((f) => (
          <button
            key={f.label}
            role="tab"
            aria-selected={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={cn('rounded-full border-2 px-5 py-2.5 font-bold transition-all', filter === f.key ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-white hover:border-primary/40')}
          >
            {f.label}
          </button>
        ))}
      </div>

      {failed ? (
        <ErrorNotice text="Die Anfragen konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState icon={ClipboardList} title="Keine Anfragen" text="In dieser Ansicht gibt es gerade nichts zu tun." />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const s = MATCHING_STATUS[r.matching_status];
            return (
              <li key={r.id} className="flex flex-wrap items-center gap-4 rounded-2xl border bg-white p-5">
                <div className="min-w-0 flex-1">
                  <p className="text-lg font-bold">{r.category_name ?? 'Leistung'}</p>
                  <p className="flex items-center gap-1.5 text-muted-foreground"><MapPin className="h-4 w-4" />{r.postal_code} {r.city}{r.preferred_date && ` · ab ${formatDate(r.preferred_date, 'd. MMM yyyy')}`}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {formatDateTime(r.created_at)} · {SOURCE_LABELS[r.source]} · {r.offers_open} offen, {r.offers_declined} abgelehnt
                    {r.provider_name && ` · übernommen von ${r.provider_name}`}
                  </p>
                </div>
                <StatusBadge label={s.label} tone={s.tone} />
                {OPEN.includes(r.matching_status) && r.confirmation_status === 'confirmed' && (
                  <Button variant="outline" onClick={() => openScheduleEditor(r)}>
                    <Pencil className="h-4 w-4" /> Termin bearbeiten
                  </Button>
                )}
                {OPEN.includes(r.matching_status) && (
                  <Button variant="outline" onClick={() => openAssign(r)}><Send className="h-4 w-4" /> Anbieter anfragen</Button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Dialog open={!!target} onOpenChange={(v) => !v && setTarget(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Anbieter anfragen</DialogTitle>
            <DialogDescription>
              Verifizierte Anbieter für {target?.category_name}. Die Anfrage aus {target?.postal_code} {target?.city} erscheint danach in deren Eingang.
            </DialogDescription>
          </DialogHeader>
          {candidates === null ? (
            <LoadingBlock rows={2} />
          ) : !target?.category_id ? (
            <p className="rounded-2xl bg-secondary p-4">
              Dieser Anfrage ist noch keine Leistungskategorie zugeordnet.
              Bitte ergänze die Anfrage zuerst in der KI-Prüfung.
            </p>
          ) : candidates.length === 0 ? (
            <p className="rounded-2xl bg-secondary p-4">
              Es gibt derzeit keine aktiven und verifizierten Anbieter.
            </p>
          ) : (
            <ul className="space-y-3">
              {candidates.map((c) => (
                <li key={c.organization_id} className="rounded-2xl border p-4">
                  <div className="flex items-start gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{c.organization_name}</p>
                      <p className="text-sm text-muted-foreground">
                        {c.postal_code} {c.city}
                        {c.service_area ? ` · ${c.service_area}` : ''}
                        {c.price_per_hour !== null
                          ? ` · ${formatPrice(Number(c.price_per_hour))}/Std.`
                          : ''}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {c.active_service_count} aktive Leistungen
                        {c.active_categories.length > 0
                          ? ` · ${c.active_categories.join(', ')}`
                          : ' · Keine aktiven Leistungen'}
                      </p>
                    </div>
                    {c.matches_category ? (
                      <span className="shrink-0 rounded-full bg-green-50 px-2.5 py-1 text-xs font-bold text-green-800">
                        Kategorie passt
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-bold text-amber-800">
                        Ausnahme nötig
                      </span>
                    )}
                  </div>

                  {c.existing_offer_status && (
                    <p className="mt-2 text-sm text-muted-foreground">
                      Vorhandenes Angebot: {c.existing_offer_status}
                    </p>
                  )}

                  {!c.can_offer ? (
                    <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
                      <Check className="h-4 w-4" />
                      {c.existing_offer_status === 'offered'
                        ? 'Bereits angefragt'
                        : c.existing_offer_status === 'accepted'
                          ? 'Angebot angenommen'
                          : 'Keine weitere Anfrage möglich – möglicherweise besteht bereits eine Buchung.'}
                    </p>
                  ) : c.matches_category ? (
                    <div className="mt-3 flex justify-end">
                      <Button
                        size="sm"
                        onClick={() => assign(c)}
                        disabled={!!sending}
                      >
                        {sending === c.organization_id
                          ? <Loader2 className="h-4 w-4 animate-spin" />
                          : <><Send className="h-4 w-4" /> Anfragen</>}
                      </Button>
                    </div>
                  ) : (
                    <div className="mt-3 space-y-3">
                      <div className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <p>
                          Dieser Anbieter führt die angefragte Kategorie nicht
                          als aktive Leistung. Eine manuelle Anfrage ist nur
                          mit dokumentierter Begründung möglich. Der Anbieter
                          muss das Angebot weiterhin selbst annehmen.
                        </p>
                      </div>

                      {exceptionTarget === c.organization_id ? (
                        <div className="space-y-2">
                          <label
                            htmlFor={`exception-reason-${c.organization_id}`}
                            className="text-sm font-semibold"
                          >
                            Begründung der Kategorie-Ausnahme
                          </label>
                          <textarea
                            id={`exception-reason-${c.organization_id}`}
                            value={exceptionReason}
                            onChange={(event) => setExceptionReason(event.target.value)}
                            minLength={10}
                            maxLength={2000}
                            rows={3}
                            placeholder="Warum soll dieser Anbieter trotz abweichender Leistungskategorie angefragt werden?"
                            className="w-full rounded-xl border bg-background p-3 text-sm"
                          />
                          <p className="text-xs text-muted-foreground">
                            Mindestens 10, maximal 2000 Zeichen.
                          </p>
                          <div className="flex flex-wrap justify-end gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setExceptionTarget(null);
                                setExceptionReason('');
                              }}
                            >
                              Abbrechen
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              disabled={exceptionReason.trim().length < 10 || !!sending}
                              onClick={() => assign(c, true)}
                            >
                              {sending === c.organization_id
                                ? <Loader2 className="h-4 w-4 animate-spin" />
                                : 'Ausnahme bestätigen & anfragen'}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setExceptionTarget(c.organization_id);
                              setExceptionReason('');
                            }}
                          >
                            Ausnahme begründen
                          </Button>
                        </div>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!scheduleTarget}
        onOpenChange={(open) => {
          if (!open && !scheduleSaving) setScheduleTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Termin bearbeiten</DialogTitle>
            <DialogDescription>
              {scheduleTarget?.category_name ?? 'Anfrage'} · {scheduleTarget?.postal_code} {scheduleTarget?.city}
            </DialogDescription>
          </DialogHeader>

          {scheduleLoading ? (
            <LoadingBlock rows={2} />
          ) : (
            <div className="space-y-4">
              {scheduleTarget && scheduleTarget.offers_open > 0 && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <p>
                      Es gibt {scheduleTarget.offers_open} offene Anbieterangebote.
                      Beim Speichern werden diese automatisch zurückgezogen.
                      Die Anbieter müssen anschließend erneut angefragt werden.
                    </p>
                  </div>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="admin-schedule-date" className="text-sm font-semibold">Wunschtermin</label>
                <input
                  id="admin-schedule-date"
                  type="date"
                  value={scheduleDate}
                  onChange={(event) => setScheduleDate(event.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="admin-schedule-from" className="text-sm font-semibold">Beginn</label>
                  <input
                    id="admin-schedule-from"
                    type="time"
                    value={scheduleFrom}
                    onChange={(event) => setScheduleFrom(event.target.value)}
                    className="w-full rounded-xl border bg-background px-3 py-2"
                  />
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="admin-schedule-to" className="text-sm font-semibold">Ende</label>
                  <input
                    id="admin-schedule-to"
                    type="time"
                    value={scheduleTo}
                    onChange={(event) => setScheduleTo(event.target.value)}
                    className="w-full rounded-xl border bg-background px-3 py-2"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="admin-schedule-duration" className="text-sm font-semibold">Dauer in Minuten</label>
                <input
                  id="admin-schedule-duration"
                  type="number"
                  min={30}
                  max={600}
                  step={15}
                  value={scheduleDuration}
                  onChange={(event) => setScheduleDuration(event.target.value)}
                  className="w-full rounded-xl border bg-background px-3 py-2"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={scheduleSaving}
                  onClick={() => setScheduleTarget(null)}
                >
                  Abbrechen
                </Button>
                <Button
                  type="button"
                  disabled={scheduleSaving || scheduleLoading}
                  onClick={saveSchedule}
                >
                  {scheduleSaving
                    ? <Loader2 className="h-4 w-4 animate-spin" />
                    : 'Termin speichern'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
