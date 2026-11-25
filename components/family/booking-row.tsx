import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ServiceIcon } from '@/components/service-icon';
import { StatusBadge } from '@/components/status-badge';
import { BOOKING_STATUS, FREQUENCY_LABELS, formatDate, shortTime } from '@/lib/format';
import type { Booking } from '@/lib/types';

export type BookingWithRefs = Booking & {
  care_recipients: { full_name: string } | null;
  service_categories: { name: string; icon: string } | null;
  organizations: { name: string; slug: string } | null;
};

export const BOOKING_SELECT =
  '*, care_recipients(full_name), service_categories(name, icon), organizations(name, slug)';

export function BookingRow({ booking, href }: { booking: BookingWithRefs; href: string }) {
  const status = BOOKING_STATUS[booking.status];
  return (
    <Link
      href={href}
      className="group flex items-center gap-4 rounded-2xl border bg-white p-4 transition-all duration-200 hover:border-primary/30 hover:shadow-md sm:p-5"
    >
      <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-accent text-primary sm:flex">
        <ServiceIcon name={booking.service_categories?.icon ?? ''} className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-lg font-bold">{booking.service_categories?.name}</p>
        <p className="truncate text-muted-foreground">
          für {booking.care_recipients?.full_name} · {booking.organizations?.name}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {FREQUENCY_LABELS[booking.frequency]} ab {formatDate(booking.preferred_date, 'd. MMM yyyy')}, {shortTime(booking.time_from)}–{shortTime(booking.time_to)} Uhr
        </p>
      </div>
      <StatusBadge label={status.label} tone={status.tone} />
      <ChevronRight className="hidden h-5 w-5 text-muted-foreground transition-transform group-hover:translate-x-1 sm:block" />
    </Link>
  );
}
