import Link from 'next/link';
import {
  ArrowUpRight,
  CalendarDays,
  Check,
  Clock3,
  HeartHandshake,
  Mail,
  Phone,
  Repeat2,
  Sparkles,
  UsersRound,
} from 'lucide-react';

export type UpcomingAppointment = {
  id: string;
  bookingId: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'assigned' | 'done' | 'cancelled';
  helperName: string | null;
  serviceName: string;
  recipientName: string;
  providerName: string;
  providerPhone: string | null;
  providerEmail: string | null;
  frequencyLabel: string;
  isRecurring: boolean;
  canManage: boolean;
};

export type CompletedService = {
  id: string;
  bookingId: string;
  completedAt: string;
  startedAt: string;
  endedAt: string;
  durationMinutes: number;
  serviceName: string;
  recipientName: string;
  helperName: string | null;
  tasks: string[];
};

type CareActivityOverviewProps = {
  upcoming: UpcomingAppointment[];
  completed: CompletedService[];
  monthLabel: string;
  monthlySummary: {
    completedCount: number;
    totalMinutes: number;
  };
};

const publicStatus: Record<UpcomingAppointment['status'], { label: string; style: string }> = {
  scheduled: { label: 'Termin geplant', style: 'bg-[#f5eedb] text-[#765b24]' },
  assigned: { label: 'Helfer zugeteilt', style: 'bg-[#e0eee8] text-[#285a49]' },
  done: { label: 'Durchgeführt', style: 'bg-[#e0eee8] text-[#285a49]' },
  cancelled: { label: 'Abgesagt', style: 'bg-[#f0e9e5] text-[#775b50]' },
};

function formatDate(value: string, options: Intl.DateTimeFormatOptions = {}) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('de-DE', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    ...options,
  }).format(date);
}

function formatTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' }).format(date);
}

function formatDuration(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const remaining = minutes % 60;
  if (hours === 0) return `${remaining} Min.`;
  if (remaining === 0) return `${hours} Std.`;
  return `${hours} Std. ${remaining} Min.`;
}

export function CareActivityOverview({
  upcoming,
  completed,
  monthLabel,
  monthlySummary,
}: CareActivityOverviewProps) {
  return (
    <section className="space-y-10" aria-label="Pflege und Unterstützung im Überblick">
      <header className="relative isolate overflow-hidden rounded-[2rem] border border-[#dce6de] bg-[#edf3ed] px-6 py-7 sm:px-9 sm:py-9">
        <div className="pointer-events-none absolute -right-8 -top-12 -z-10 h-56 w-56 rounded-full bg-[#dce9df] opacity-80" />
        <div className="pointer-events-none absolute right-28 top-24 -z-10 h-20 w-20 rounded-full border border-[#c6d9cb]" />
        <div className="flex flex-col gap-7 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-xl">
            <p className="mb-3 flex items-center gap-2 text-sm font-semibold tracking-wide text-[#527263]">
              <HeartHandshake className="h-4 w-4" aria-hidden="true" />
              FAMILIENÜBERBLICK
            </p>
            <h2 className="font-display text-3xl leading-tight text-[#213d32] sm:text-4xl">
              Gut zu wissen,<br className="hidden sm:block" /> wer für euch da ist.
            </h2>
            <p className="mt-3 max-w-lg text-base leading-relaxed text-[#52685e]">
              Die nächsten Besuche und die Hilfe, die bereits angekommen ist — alles an einem Ort.
            </p>
          </div>
          <div className="grid min-w-[240px] grid-cols-2 gap-3 rounded-2xl border border-[#d3e0d5] bg-[#f8faf6]/80 p-4">
            <div className="col-span-2 flex items-center gap-2 text-sm font-semibold text-[#527263]">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              {monthLabel}
            </div>
            <div>
              <p className="font-display text-3xl leading-none text-[#234a3b]">
                {monthlySummary.completedCount}
              </p>
              <p className="mt-1 text-xs text-[#62776b]">Besuche abgeschlossen</p>
            </div>
            <div className="border-l border-[#dce6de] pl-4">
              <p className="font-display text-3xl leading-none text-[#234a3b]">
                {formatDuration(monthlySummary.totalMinutes)}
              </p>
              <p className="mt-1 text-xs text-[#62776b]">Zeit für Unterstützung</p>
            </div>
          </div>
        </div>
      </header>

      <section aria-labelledby="upcoming-heading">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.14em] text-[#718277]">Als Nächstes</p>
            <h3 id="upcoming-heading" className="font-display text-2xl text-[#263d33]">Kommende Besuche</h3>
          </div>
          <span className="rounded-full bg-[#e6eee7] px-3 py-1 text-sm font-semibold text-[#416352]">
            {upcoming.length} {upcoming.length === 1 ? 'Termin' : 'Termine'}
          </span>
        </div>

        {upcoming.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#cfdcd1] bg-[#f8faf7] px-6 py-9 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e8f0e9] text-[#50715f]">
              <CalendarDays className="h-6 w-6" aria-hidden="true" />
            </span>
            <h4 className="mt-4 font-display text-xl text-[#304a3c]">Noch nichts im Kalender</h4>
            <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-[#687a6e]">
              Sobald ein Besuch geplant ist, erscheint er hier mit Zeit und den wichtigsten Kontaktdaten.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {upcoming.map((appointment) => {
              const status = publicStatus[appointment.status];
              const timeRange = [formatTime(appointment.startsAt), formatTime(appointment.endsAt)]
                .filter(Boolean)
                .join('–');
              return (
                <li key={appointment.id}>
                  <article className="rounded-3xl border border-[#e2e6de] bg-[#fffefa] p-5 shadow-[0_2px_10px_rgba(47,67,52,0.035)] sm:p-6">
                    <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                      <div className="flex shrink-0 items-center gap-3 sm:w-44 sm:flex-col sm:items-start sm:gap-1 sm:rounded-2xl sm:bg-[#f2f5ef] sm:px-4 sm:py-3">
                        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#e4eee5] text-[#3f6650] sm:hidden">
                          <CalendarDays className="h-5 w-5" aria-hidden="true" />
                        </span>
                        <div>
                          <p className="font-semibold capitalize text-[#30483b]">{formatDate(appointment.startsAt)}</p>
                          <p className="mt-0.5 flex items-center gap-1.5 text-sm text-[#748177]">
                            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
                            {timeRange ? `${timeRange} Uhr` : 'Uhrzeit folgt'}
                          </p>
                        </div>
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="font-display text-xl text-[#263d33]">{appointment.serviceName}</h4>
                          <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${status.style}`}>
                            {status.label}
                          </span>
                          {appointment.isRecurring && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#f2eee5] px-2.5 py-1 text-xs font-medium text-[#76654b]">
                              <Repeat2 className="h-3.5 w-3.5" aria-hidden="true" />
                              {appointment.frequencyLabel}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 text-sm text-[#6b796e]">Für {appointment.recipientName}</p>
                        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
                          <span className="inline-flex items-center gap-2 text-[#40594a]">
                            <UsersRound className="h-4 w-4 text-[#789080]" aria-hidden="true" />
                            {appointment.helperName ? (
                              <><span className="text-[#718076]">Helfende Person</span><strong className="font-semibold">{appointment.helperName}</strong></>
                            ) : (
                              <span className="text-[#718076]">Eine helfende Person wird noch zugeteilt</span>
                            )}
                          </span>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#edf0e9] pt-3 text-sm">
                          <span className="font-medium text-[#6c796f]">{appointment.providerName}</span>
                          {appointment.providerPhone && (
                            <a
                              href={`tel:${appointment.providerPhone}`}
                              aria-label={`Anbieter ${appointment.providerName} anrufen`}
                              className="inline-flex items-center gap-1.5 font-semibold text-[#35634e] underline decoration-[#b5cbbc] underline-offset-4 transition-colors hover:text-[#234b38]"
                            >
                              <Phone className="h-3.5 w-3.5" aria-hidden="true" />
                              Anrufen
                            </a>
                          )}
                          {appointment.providerEmail && (
                            <a
                              href={`mailto:${appointment.providerEmail}`}
                              aria-label={`E-Mail an Anbieter ${appointment.providerName} senden`}
                              className="inline-flex items-center gap-1.5 font-semibold text-[#35634e] underline decoration-[#b5cbbc] underline-offset-4 transition-colors hover:text-[#234b38]"
                            >
                              <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                              E-Mail
                            </a>
                          )}
                        </div>
                      </div>

                      {appointment.canManage && (
                        <Link
                          href={`/app/bookings/${appointment.bookingId}`}
                          aria-label={`Änderung für ${appointment.serviceName} anfragen`}
                          className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-[#cad9cd] bg-[#f4f8f3] px-4 py-2.5 text-sm font-semibold text-[#315b45] transition-colors hover:bg-[#e8f1e8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#527f63] focus-visible:ring-offset-2"
                        >
                          Änderung anfragen
                          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="completed-heading">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <p className="mb-1 text-xs font-bold uppercase tracking-[0.14em] text-[#718277]">Was schon geholfen hat</p>
            <h3 id="completed-heading" className="font-display text-2xl text-[#263d33]">Abgeschlossene Besuche</h3>
          </div>
          <span className="hidden items-center gap-1.5 text-sm text-[#738076] sm:inline-flex">
            <Check className="h-4 w-4 text-[#558067]" aria-hidden="true" />
            Freigegebene Einsätze
          </span>
        </div>

        {completed.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-[#cfdcd1] bg-[#f8faf7] px-6 py-9 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#e8f0e9] text-[#50715f]">
              <HeartHandshake className="h-6 w-6" aria-hidden="true" />
            </span>
            <h4 className="mt-4 font-display text-xl text-[#304a3c]">Die ersten Besuche kommen noch</h4>
            <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-[#687a6e]">
              Erledigte Unterstützung und die dabei übernommenen Aufgaben werden hier festgehalten.
            </p>
          </div>
        ) : (
          <ul className="space-y-3">
            {completed.map((service) => (
              <li key={service.id}>
                <article className="rounded-3xl border border-[#e2e6de] bg-[#fffefa] p-5 sm:p-6">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#e5efe6] text-[#4c7358]">
                      <Check className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                        <h4 className="font-display text-xl text-[#263d33]">{service.serviceName}</h4>
                        <span className="text-sm text-[#748177]">{formatDate(service.completedAt, { year: undefined })}</span>
                      </div>
                      <p className="mt-1 text-sm text-[#6b796e]">
                        Für {service.recipientName}
                        {service.helperName ? <span> · Mit {service.helperName}</span> : null}
                        <span> · {formatTime(service.startedAt)}–{formatTime(service.endedAt)} Uhr</span>
                        <span> · {formatDuration(service.durationMinutes)}</span>
                      </p>
                      {service.tasks.length > 0 ? (
                        <ul className="mt-4 flex flex-wrap gap-2" aria-label="Erledigte Aufgaben">
                          {service.tasks.map((task, index) => (
                            <li key={`${task}-${index}`} className="inline-flex items-center gap-1.5 rounded-full bg-[#eff4ed] px-3 py-1.5 text-xs font-medium text-[#4d6955]">
                              <Check className="h-3 w-3" aria-hidden="true" />
                              {task}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-3 text-sm text-[#78857a]">Für diesen Besuch sind keine einzelnen Aufgaben aufgeführt.</p>
                      )}
                    </div>
                  </div>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
