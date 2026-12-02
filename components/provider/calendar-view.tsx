'use client';

import { useMemo, useState } from 'react';
import { differenceInMinutes, endOfWeek, format, isSameDay, startOfWeek, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import { ArrowLeft, ArrowRight, CalendarDays, CalendarOff, Clock3, MapPin, RefreshCw, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { StatusBadge } from '@/components/status-badge';
import { CancelAppointmentButton, HelperSelect, RescheduleAppointmentButton } from '@/components/provider/appointment-actions';
import type { TeamMember } from '@/components/provider/data';
import type {
  CalendarFilterOption,
  ProviderCalendarEntry,
  ProviderCalendarFilter,
  ProviderCalendarView,
  ProviderUnavailabilityPeriod,
} from '@/lib/provider-calendar';
import { APPOINTMENT_STATUS, formatDuration } from '@/lib/format';

type CalendarFilters = {
  helperId: string;
  customerId: string;
  serviceId: string;
  status: string;
};

type CalendarViewProps = {
  view: ProviderCalendarView;
  date: Date;
  entries: ProviderCalendarEntry[];
  unavailability: ProviderUnavailabilityPeriod[];
  team: TeamMember[] | null;
  customers: CalendarFilterOption[];
  services: CalendarFilterOption[];
  filters: CalendarFilters;
  loading: boolean;
  failed: boolean;
  unavailabilityReady: boolean;
  onViewChange: (view: ProviderCalendarView) => void;
  onNavigate: (direction: -1 | 1) => void;
  onToday: () => void;
  onFilterChange: (filter: ProviderCalendarFilter, value: string) => void;
  onAddUnavailability: (period: { helperId: string; startsAt: string; endsAt: string }) => Promise<{ code?: string; message?: string } | null>;
  onRemoveUnavailability: (periodId: string) => Promise<{ code?: string; message?: string } | null>;
  onChanged: () => void;
  onRetry: () => void;
};

type CalendarTimelineItem =
  | { kind: 'appointment'; sortAt: string; entry: ProviderCalendarEntry }
  | { kind: 'unavailability'; sortAt: string; period: ProviderUnavailabilityPeriod };

const viewLabels: Record<ProviderCalendarView, string> = {
  day: 'Tag',
  week: 'Woche',
  month: 'Monat',
};

function rangeLabel(date: Date, view: ProviderCalendarView) {
  if (view === 'day') return format(date, 'EEEE, d. MMMM yyyy', { locale: de });
  if (view === 'month') return format(date, 'MMMM yyyy', { locale: de });
  const start = startOfWeek(date, { weekStartsOn: 1 });
  const end = endOfWeek(date, { weekStartsOn: 1 });
  if (start.getMonth() === end.getMonth()) {
    return `${format(start, 'd.', { locale: de })}–${format(end, 'd. MMMM yyyy', { locale: de })}`;
  }
  return `${format(start, 'd. MMM', { locale: de })}–${format(end, 'd. MMM yyyy', { locale: de })}`;
}

function statusInfo(status: ProviderCalendarEntry['status']) {
  return APPOINTMENT_STATUS[status] ?? { label: status, tone: 'neutral' as const };
}

export function CalendarView({
  view,
  date,
  entries,
  unavailability,
  team,
  customers,
  services,
  filters,
  loading,
  failed,
  unavailabilityReady,
  onViewChange,
  onNavigate,
  onToday,
  onFilterChange,
  onAddUnavailability,
  onRemoveUnavailability,
  onChanged,
  onRetry,
}: CalendarViewProps) {
  const [helperId, setHelperId] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [savingUnavailability, setSavingUnavailability] = useState(false);
  const [deletingPeriodId, setDeletingPeriodId] = useState<string | null>(null);
  const teamMembers = useMemo(() => team ?? [], [team]);
  const timeline = useMemo<CalendarTimelineItem[]>(() => [
    ...entries.map((entry) => ({ kind: 'appointment' as const, sortAt: entry.starts_at, entry })),
    ...unavailability.map((period) => ({
      kind: 'unavailability' as const,
      sortAt: period.display_starts_at ?? period.starts_at,
      period,
    })),
  ].sort((a, b) => Date.parse(a.sortAt) - Date.parse(b.sortAt)), [entries, unavailability]);
  const groupedTimeline = useMemo(() => {
    const groups = new Map<string, CalendarTimelineItem[]>();
    for (const item of timeline) {
      const key = format(parseISO(item.sortAt), 'yyyy-MM-dd');
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups.entries()];
  }, [timeline]);

  const createUnavailability = async (event: React.FormEvent) => {
    event.preventDefault();
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (!helperId || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) return;
    setSavingUnavailability(true);
    const error = await onAddUnavailability({
      helperId,
      startsAt: start.toISOString(),
      endsAt: end.toISOString(),
    });
    setSavingUnavailability(false);
    if (error) {
      toast.error(error.code === '23P01'
        ? 'Der Zeitraum überschneidet sich mit einem Termin oder einer bestehenden Abwesenheit.'
        : 'Die Abwesenheit konnte nicht gespeichert werden.');
      return;
    }
    setStartsAt('');
    setEndsAt('');
    toast.success('Abwesenheit eingetragen.');
  };

  const deleteUnavailability = async (periodId: string) => {
    setDeletingPeriodId(periodId);
    const error = await onRemoveUnavailability(periodId);
    setDeletingPeriodId(null);
    if (error) {
      toast.error('Die Abwesenheit konnte nicht entfernt werden.');
      return;
    }
    toast.success('Abwesenheit entfernt.');
  };

  const navigate = (direction: -1 | 1) => {
    onNavigate(direction);
  };

  return (
    <section className="space-y-5" aria-label="Terminplan">
      <header className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm sm:p-6">
        <div className="flex flex-col gap-5 xl:flex-row xl:items-center xl:justify-between">
          <div className="min-w-0">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              Teamplanung
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Termine</h1>
              <p className="text-base font-medium capitalize text-muted-foreground">{rangeLabel(date, view)}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-border bg-background p-1" aria-label="Kalenderansicht">
              {(['day', 'week', 'month'] as const).map((item) => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={view === item}
                  onClick={() => onViewChange(item)}
                  className={`min-h-9 rounded-lg px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    view === item ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                  }`}
                >
                  {viewLabels[item]}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="icon" aria-label="Vorheriger Zeitraum" onClick={() => navigate(-1)}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button type="button" variant="outline" onClick={onToday} className="px-4">
                Heute
              </Button>
              <Button type="button" variant="outline" size="icon" aria-label="Nächster Zeitraum" onClick={() => navigate(1)}>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <FilterSelect
            label="Helfer/in"
            value={filters.helperId}
            options={(team ?? []).map((member) => ({
              id: member.user_id,
              label: member.profiles?.full_name || 'Ohne Namen',
            }))}
            allLabel="Alle Helfer/innen"
            onChange={(value) => onFilterChange('helperId', value)}
          />
          <FilterSelect
            label="Familie"
            value={filters.customerId}
            options={customers}
            allLabel="Alle Familien"
            onChange={(value) => onFilterChange('customerId', value)}
          />
          <FilterSelect
            label="Angebot"
            value={filters.serviceId}
            options={services}
            allLabel="Alle Angebote"
            onChange={(value) => onFilterChange('serviceId', value)}
          />
          <div className="space-y-1.5">
            <label htmlFor="calendar-status-filter" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Terminstatus
            </label>
            <Select value={filters.status || 'all'} onValueChange={(value) => onFilterChange('status', value === 'all' ? '' : value)}>
              <SelectTrigger id="calendar-status-filter" className="h-11 bg-background text-sm" aria-label="Nach Terminstatus filtern">
                <SelectValue placeholder="Alle Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Alle Status</SelectItem>
                {Object.entries(APPOINTMENT_STATUS).map(([value, status]) => (
                  <SelectItem key={value} value={value}>{status.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </header>

      {unavailabilityReady ? (
        <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5" aria-labelledby="unavailability-title">
          <div className="flex items-start gap-3">
            <CalendarOff className="mt-0.5 h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
            <div>
              <h2 id="unavailability-title" className="font-bold text-amber-950">Team-Abwesenheit eintragen</h2>
              <p className="mt-1 text-sm text-amber-900/80">Während dieses Zeitraums wird die Person nicht für neue Termine eingeplant.</p>
            </div>
          </div>
          {!team ? (
            <p className="mt-4 text-sm text-amber-950">Teammitglieder werden geladen.</p>
          ) : teamMembers.length === 0 ? (
            <p className="mt-4 text-sm text-amber-950">In diesem Team sind noch keine Personen eingetragen.</p>
          ) : (
            <form onSubmit={(event) => void createUnavailability(event)} className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-[1.2fr_1fr_1fr_auto] xl:items-end">
              <div className="space-y-1.5">
                <Label htmlFor="unavailability-helper">Person im Team</Label>
                <Select value={helperId || 'none'} onValueChange={(value) => setHelperId(value === 'none' ? '' : value)}>
                  <SelectTrigger id="unavailability-helper" className="bg-background">
                    <SelectValue placeholder="Person auswählen" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Person auswählen</SelectItem>
                    {teamMembers.map((member) => (
                      <SelectItem key={member.user_id} value={member.user_id}>
                        {member.profiles?.full_name || 'Ohne Namen'}{member.role !== 'helper' ? ' (Team)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="unavailability-start">Von</Label>
                <Input
                  id="unavailability-start"
                  type="datetime-local"
                  value={startsAt}
                  onChange={(event) => setStartsAt(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="unavailability-end">Bis</Label>
                <Input
                  id="unavailability-end"
                  type="datetime-local"
                  value={endsAt}
                  onChange={(event) => setEndsAt(event.target.value)}
                  required
                />
              </div>
              <Button
                type="submit"
                disabled={savingUnavailability || !helperId || !startsAt || !endsAt || new Date(endsAt) <= new Date(startsAt)}
                className="sm:col-span-2 xl:col-span-1"
              >
                {savingUnavailability ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" /> : <CalendarOff className="h-4 w-4" aria-hidden="true" />}
                Abwesenheit speichern
              </Button>
            </form>
          )}
        </section>
      ) : !loading ? (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
          Abwesenheiten sind noch nicht verfügbar. Der übrige Kalender funktioniert weiterhin.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-sm font-medium text-muted-foreground" aria-live="polite">
          {loading
            ? 'Termine werden geladen …'
            : unavailabilityReady
              ? `${entries.length} ${entries.length === 1 ? 'Termin' : 'Termine'} und ${unavailability.length} ${unavailability.length === 1 ? 'Abwesenheit' : 'Abwesenheiten'} im Zeitraum`
              : `${entries.length} ${entries.length === 1 ? 'Termin' : 'Termine'} im Zeitraum`}
        </p>
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          Fahr- und Wegezeiten sind nicht eingerechnet, da keine geprüften Routenregeln eingerichtet sind.
        </p>
      </div>

      {failed ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/5 px-5 py-8 text-center">
          <p className="font-semibold text-foreground">Der Terminplan konnte nicht geladen werden.</p>
          <p className="mt-1 text-sm text-muted-foreground">Bitte versuchen Sie es erneut.</p>
          <Button type="button" variant="outline" onClick={onRetry} className="mt-4">
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Erneut laden
          </Button>
        </div>
      ) : loading ? (
        <div className="space-y-3" aria-label="Termine werden geladen" aria-busy="true">
          {[0, 1, 2].map((item) => (
            <div key={item} className="h-28 animate-pulse rounded-2xl border border-border/60 bg-muted/50" />
          ))}
        </div>
      ) : groupedTimeline.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-6 py-14 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </div>
          <h2 className="mt-4 text-lg font-bold text-foreground">Keine Termine oder Abwesenheiten in dieser Auswahl</h2>
          <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-muted-foreground">
            Für diesen Zeitraum und die gewählten Filter sind keine Einträge vorhanden. Ändern Sie die Filter oder wechseln Sie den Zeitraum.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedTimeline.map(([dayKey, dayItems]) => {
            const dayDate = parseISO(dayItems[0].sortAt);
            const dayAppointments = dayItems.filter((item) => item.kind === 'appointment').length;
            const dayUnavailability = dayItems.length - dayAppointments;
            return (
              <section key={dayKey} aria-label={format(dayDate, 'EEEE, d. MMMM', { locale: de })}>
                <div className="mb-2 flex items-center gap-3">
                  <h2 className={`text-sm font-bold capitalize ${isSameDay(dayDate, new Date()) ? 'text-primary' : 'text-foreground'}`}>
                    {view === 'day' ? 'Tagesplan' : format(dayDate, 'EEEE, d. MMMM', { locale: de })}
                  </h2>
                  <span className="h-px flex-1 bg-border/70" />
                  <span className="text-xs font-medium text-muted-foreground">
                    {dayAppointments} {dayAppointments === 1 ? 'Termin' : 'Termine'} · {dayUnavailability} {dayUnavailability === 1 ? 'Abwesenheit' : 'Abwesenheiten'}
                  </span>
                </div>
                <div className="space-y-2">
                  {dayItems.map((item) => {
                    if (item.kind === 'unavailability') {
                      const period = item.period;
                      return (
                        <article key={`unavailability-${period.id}`} className="rounded-2xl border border-amber-300 bg-amber-50 p-4 shadow-sm sm:p-5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-3">
                              <CalendarOff className="mt-1 h-5 w-5 shrink-0 text-amber-800" aria-hidden="true" />
                              <div>
                                <h3 className="font-bold text-amber-950">Nicht verfügbar · {period.helper_name}</h3>
                                <p className="mt-1 text-sm text-amber-900">
                                  {format(parseISO(period.starts_at), 'd. MMM yyyy, HH:mm', { locale: de })}
                                  {' – '}
                                  {format(parseISO(period.ends_at), 'd. MMM yyyy, HH:mm', { locale: de })}
                                </p>
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={deletingPeriodId === period.id}
                              onClick={() => void deleteUnavailability(period.id)}
                            >
                              {deletingPeriodId === period.id
                                ? <RefreshCw className="h-4 w-4 animate-spin" aria-hidden="true" />
                                : <Trash2 className="h-4 w-4" aria-hidden="true" />}
                              Entfernen
                            </Button>
                          </div>
                        </article>
                      );
                    }
                    const entry = item.entry;
                    const status = statusInfo(entry.status);
                    const start = parseISO(entry.starts_at);
                    const end = parseISO(entry.ends_at);
                    const duration = Math.max(0, differenceInMinutes(end, start));
                    const isCancelled = entry.status === 'cancelled' || entry.status === 'done';
                    return (
                      <article key={entry.id} className="rounded-2xl border border-border/70 bg-card p-4 shadow-sm transition-shadow hover:shadow-md sm:p-5">
                        <div className="grid gap-4 lg:grid-cols-[7.25rem_minmax(0,1fr)_auto] lg:items-start">
                          <div className="flex items-baseline gap-2 lg:block">
                            <p className="font-mono text-lg font-bold tabular-nums text-foreground">{format(start, 'HH:mm', { locale: de })}</p>
                            <p className="text-sm tabular-nums text-muted-foreground">bis {format(end, 'HH:mm', { locale: de })}</p>
                            <p className="mt-1 hidden text-xs text-muted-foreground lg:block">{formatDuration(duration)}</p>
                          </div>

                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <h3 className="truncate text-base font-bold text-foreground">{entry.customer_name}</h3>
                              <span className="text-sm text-muted-foreground">{entry.customer_city}</span>
                            </div>
                            <p className="mt-1 text-sm font-medium text-foreground/85">{entry.service_name}</p>
                            <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                              <div className="flex items-center gap-2 text-muted-foreground">
                                <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span className="font-medium text-foreground">{entry.helper_name || 'Noch nicht zugeteilt'}</span>
                              </div>
                              <div className="flex items-center gap-1.5 text-muted-foreground lg:hidden">
                                <Clock3 className="h-4 w-4" aria-hidden="true" />
                                {formatDuration(duration)}
                              </div>
                              <StatusBadge label={status.label} tone={status.tone} className="px-2.5 py-0.5 text-xs" />
                            </div>
                          </div>

                          <div className="flex flex-col-reverse gap-2 border-t border-border/60 pt-3 sm:flex-row sm:items-center lg:flex-col lg:items-end lg:border-0 lg:pt-0">
                            {team && team.length > 0 && !isCancelled ? (
                              <HelperSelect
                                appointmentId={entry.id}
                                helperId={entry.helper_id}
                                team={team}
                                onChanged={onChanged}
                              />
                            ) : entry.helper_id ? (
                              <span className="text-xs text-muted-foreground">{entry.helper_name}</span>
                            ) : null}
                            {!isCancelled && (
                              <>
                                <RescheduleAppointmentButton
                                  appointmentId={entry.id}
                                  startsAt={entry.starts_at}
                                  endsAt={entry.ends_at}
                                  onChanged={onChanged}
                                />
                                <CancelAppointmentButton appointmentId={entry.id} onChanged={onChanged} />
                              </>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

function FilterSelect({
  label,
  value,
  options,
  allLabel,
  onChange,
}: {
  label: string;
  value: string;
  options: CalendarFilterOption[];
  allLabel: string;
  onChange: (value: string) => void;
}) {
  const id = `calendar-filter-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</label>
      <Select value={value || 'all'} onValueChange={(next) => onChange(next === 'all' ? '' : next)}>
        <SelectTrigger id={id} className="h-11 bg-background text-sm">
          <SelectValue placeholder={allLabel} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{allLabel}</SelectItem>
          {options.map((option) => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  );
}

export default CalendarView;
