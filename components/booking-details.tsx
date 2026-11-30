import { CircleCheck as CheckCircle2, Clock, FileText, User } from 'lucide-react';
import { StatusBadge } from '@/components/status-badge';
import { EVENT_LABELS, RECORD_STATUS, formatDate, formatDateTime, formatDuration, formatTime, minutesBetween } from '@/lib/format';
import type { BookingEvent, ServiceRecord } from '@/lib/types';

export function BookingTimeline({ events }: { events: BookingEvent[] }) {
  return (
    <ol className="relative space-y-5 border-l-2 border-border pl-6">
      {events.map((e, i) => (
        <li key={e.id} className="relative">
          <span className={`absolute -left-[33px] top-1 h-4 w-4 rounded-full border-4 border-background ${i === events.length - 1 ? 'bg-primary' : 'bg-muted-foreground/40'}`} />
          <p className="font-bold">{EVENT_LABELS[e.event] ?? e.event}</p>
          <p className="text-sm text-muted-foreground">{formatDateTime(e.created_at)}</p>
          {e.detail && <p className="mt-1 rounded-xl bg-muted px-3 py-2 text-sm">{e.detail}</p>}
        </li>
      ))}
    </ol>
  );
}

export type RecordWithHelper = ServiceRecord & { profiles: { full_name: string } | null };

export const RECORD_SELECT = '*, profiles!service_records_helper_id_fkey(full_name)';
export const FAMILY_RECORD_SELECT =
  'id, appointment_id, helper_id, started_at, ended_at, tasks, status, released_at, profiles!service_records_helper_id_fkey(full_name)';

export function ServiceRecordCard({ record, title, showStatus = false }: { record: RecordWithHelper; title?: string; showStatus?: boolean }) {
  const status = RECORD_STATUS[record.status];
  return (
    <article className="rounded-3xl border bg-white p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent text-primary"><FileText className="h-5 w-5" /></span>
          <div>
            <p className="text-lg font-bold">{title ?? 'Leistungsnachweis'}</p>
            <p className="text-muted-foreground">{formatDate(record.started_at)}</p>
          </div>
        </div>
        {showStatus && <StatusBadge label={status.label} tone={status.tone} />}
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        <p className="flex items-center gap-2"><Clock className="h-4 w-4 text-primary" /> {formatTime(record.started_at)}–{formatTime(record.ended_at)} Uhr · {formatDuration(minutesBetween(record.started_at, record.ended_at))}</p>
        <p className="flex items-center gap-2"><User className="h-4 w-4 text-primary" /> {record.profiles?.full_name || 'Helfer/in'}</p>
      </div>
      {record.tasks.length > 0 && (
        <ul className="mt-5 flex flex-wrap gap-2">
          {record.tasks.map((t) => (
            <li key={t} className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-bold text-emerald-800">
              <CheckCircle2 className="h-4 w-4" /> {t}
            </li>
          ))}
        </ul>
      )}
      {record.notes && <p className="mt-4 whitespace-pre-line rounded-2xl bg-secondary p-4">{record.notes}</p>}
      {record.provider_comment && record.status === 'returned' && (
        <p className="mt-4 rounded-2xl bg-red-50 p-4 text-red-800"><span className="font-bold">Hinweis vom Anbieter:</span> {record.provider_comment}</p>
      )}
      {record.released_at && <p className="mt-4 text-sm text-muted-foreground">Freigegeben am {formatDateTime(record.released_at)}</p>}
    </article>
  );
}
