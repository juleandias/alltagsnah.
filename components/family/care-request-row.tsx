import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { FREQUENCY_LABELS, MATCHING_STATUS, formatDate, shortTime } from '@/lib/format';
import type { CareRequest } from '@/lib/types';

export type CareRequestWithRefs = CareRequest & {
  care_recipients: { full_name: string } | null;
  service_categories: { name: string; icon: string } | null;
};

export const CARE_REQUEST_SELECT = '*, care_recipients(full_name), service_categories(name, icon)';

export function CareRequestRow({ request }: { request: CareRequestWithRefs }) {
  const status = MATCHING_STATUS[request.matching_status];
  return (
    <Link
      href={`/app/requests/${request.id}`}
      className="group flex items-center gap-4 rounded-2xl border border-dashed border-primary/30 bg-accent/40 p-4 transition-all duration-200 hover:border-primary/50 hover:shadow-md sm:p-5"
    >
      <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white text-primary sm:flex">
        <ServiceIcon name={request.service_categories?.icon ?? ''} className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-lg font-bold">{request.service_categories?.name}</p>
        <p className="truncate text-muted-foreground">
          für {request.care_recipients?.full_name ?? 'Angehörige/n'} · Anbieter wird gesucht
        </p>
        {request.preferred_date && (
          <p className="mt-1 text-sm text-muted-foreground">
            {FREQUENCY_LABELS[request.frequency]} ab {formatDate(request.preferred_date, 'd. MMM yyyy')}
            {request.time_from && request.time_to && `, ${shortTime(request.time_from)}–${shortTime(request.time_to)} Uhr`}
          </p>
        )}
      </div>
      <StatusBadge label={status.label} tone={status.tone} />
      <ChevronRight className="hidden h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-1 sm:block" />
    </Link>
  );
}
