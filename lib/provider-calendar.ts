import { addDays, addMonths, addWeeks, endOfMonth, startOfDay, startOfMonth, startOfWeek } from 'date-fns';
import type { AppointmentStatus } from '@/lib/types';

export type ProviderCalendarView = 'day' | 'week' | 'month';
export type ProviderCalendarFilter = 'helperId' | 'customerId' | 'serviceId' | 'status';

export type ProviderCalendarEntry = {
  id: string;
  booking_id: string;
  starts_at: string;
  ends_at: string;
  status: AppointmentStatus;
  helper_id: string | null;
  helper_name: string | null;
  customer_id: string;
  customer_name: string;
  customer_city: string;
  service_id: string;
  service_name: string;
};

export type ProviderUnavailabilityPeriod = {
  id: string;
  helper_id: string;
  helper_name: string;
  starts_at: string;
  ends_at: string;
  display_starts_at?: string;
};

export type CalendarFilterOption = {
  id: string;
  label: string;
};

export type ProviderCalendarFilters = {
  helperId: string;
  customerId: string;
  serviceId: string;
  status: string;
};

export function providerCalendarRange(date: Date, view: ProviderCalendarView) {
  if (view === 'day') {
    const start = startOfDay(date);
    return { start, end: addDays(start, 1) };
  }
  if (view === 'week') {
    const start = startOfWeek(date, { weekStartsOn: 1 });
    return { start, end: addDays(start, 7) };
  }
  const start = startOfWeek(startOfMonth(date), { weekStartsOn: 1 });
  const lastWeek = startOfWeek(endOfMonth(date), { weekStartsOn: 1 });
  return { start, end: addDays(lastWeek, 7) };
}

export function moveProviderCalendarDate(date: Date, view: ProviderCalendarView, direction: -1 | 1) {
  if (view === 'day') return addDays(date, direction);
  if (view === 'week') return addWeeks(date, direction);
  return addMonths(date, direction);
}

export function filterProviderCalendarEntries(
  entries: ProviderCalendarEntry[],
  filters: ProviderCalendarFilters,
) {
  return entries.filter((entry) =>
    (!filters.helperId || entry.helper_id === filters.helperId)
    && (!filters.customerId || entry.customer_id === filters.customerId)
    && (!filters.serviceId || entry.service_id === filters.serviceId)
    && (!filters.status || entry.status === filters.status)
  );
}
