import Link from 'next/link';
import { ChevronRight, Clock, MapPin } from 'lucide-react';
import { StatusBadge } from '@/components/status-badge';
import { APPOINTMENT_STATUS, RECORD_STATUS, formatDate, formatTime } from '@/lib/format';
import { addressLine, needsDocumentation, type Assignment } from '@/components/helper/data';

export function AssignmentCard({ a, showDate = true }: { a: Assignment; showDate?: boolean }) {
  const todo = needsDocumentation(a);
  const badge = a.record_status
    ? RECORD_STATUS[a.record_status]
    : todo
      ? { label: 'Nachweis fehlt', tone: 'warning' as const }
      : APPOINTMENT_STATUS[a.appointment_status];

  return (
    <Link
      href={`/helper/assignments/${a.appointment_id}`}
      className="group flex items-center gap-4 rounded-2xl border bg-white p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md"
    >
      <div className="flex w-20 shrink-0 flex-col items-center rounded-xl bg-secondary py-3 text-primary">
        <span className="text-2xl font-bold leading-none">{formatTime(a.starts_at)}</span>
        <span className="mt-1 text-sm">bis {formatTime(a.ends_at)}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-xl font-bold">{a.recipient_name}</p>
          <StatusBadge label={badge.label} tone={badge.tone} />
        </div>
        <p className="mt-1 font-bold text-foreground/80">{a.service_name}</p>
        <div className="mt-1 flex flex-col gap-1 text-muted-foreground sm:flex-row sm:gap-4">
          {showDate && (
            <span className="flex items-center gap-1.5"><Clock className="h-4 w-4" /> {formatDate(a.starts_at, 'EEE, d. MMMM')}</span>
          )}
          {addressLine(a) && (
            <span className="flex min-w-0 items-center gap-1.5"><MapPin className="h-4 w-4 shrink-0" /><span className="truncate">{addressLine(a)}</span></span>
          )}
        </div>
      </div>
      <ChevronRight className="h-6 w-6 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-1" />
    </Link>
  );
}
