'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarView } from '@/components/provider/calendar-view';
import { useTeam } from '@/components/provider/data';
import { useOrg } from '@/components/provider/org-context';
import { filterProviderCalendarEntries, moveProviderCalendarDate, providerCalendarRange } from '@/lib/provider-calendar';
import type {
  CalendarFilterOption,
  ProviderCalendarEntry,
  ProviderCalendarFilter,
  ProviderCalendarFilters,
  ProviderCalendarView,
  ProviderUnavailabilityPeriod,
} from '@/lib/provider-calendar';
import { supabase } from '@/lib/supabase';
import type { Appointment } from '@/lib/types';

type AppointmentRow = Appointment & {
  bookings: {
    recipient_id: string;
    category_id: string;
    care_recipients: { id: string; full_name: string; city: string } | null;
    service_categories: { id: string; name: string } | null;
  } | null;
};

type BookingOptionRow = {
  recipient_id: string;
  care_recipients: { id: string; full_name: string } | null;
};

type ServiceOptionRow = {
  category_id: string;
  service_categories: { id: string; name: string } | null;
};

type UnavailabilityRow = {
  id: string;
  helper_id: string;
  starts_at: string;
  ends_at: string;
};

const EMPTY_FILTERS: ProviderCalendarFilters = {
  helperId: '',
  customerId: '',
  serviceId: '',
  status: '',
};

function uniqueOptions(rows: { id: string; label: string }[]): CalendarFilterOption[] {
  const options = new Map<string, string>();
  for (const row of rows) {
    if (row.id && row.label) options.set(row.id, row.label);
  }
  return [...options.entries()]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'de'));
}

export default function ProviderCalendarPage() {
  const { orgId } = useOrg();
  const { team } = useTeam(orgId);
  const [date, setDate] = useState(() => new Date());
  const [view, setView] = useState<ProviderCalendarView>('week');
  const [rows, setRows] = useState<AppointmentRow[]>([]);
  const [unavailabilityRows, setUnavailabilityRows] = useState<UnavailabilityRow[]>([]);
  const [customers, setCustomers] = useState<CalendarFilterOption[]>([]);
  const [services, setServices] = useState<CalendarFilterOption[]>([]);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [unavailabilityReady, setUnavailabilityReady] = useState(false);
  const range = useMemo(() => providerCalendarRange(date, view), [date, view]);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      const [appointmentsResult, bookingsResult, servicesResult, unavailabilityResult] = await Promise.all([
        supabase
          .from('appointments')
          .select('id, booking_id, organization_id, helper_id, starts_at, ends_at, status, bookings(recipient_id, category_id, care_recipients(id, full_name, city), service_categories(id, name))')
          .eq('organization_id', orgId)
          .lt('starts_at', range.end.toISOString())
          .gt('ends_at', range.start.toISOString())
          .order('starts_at')
          .limit(1000),
        supabase
          .from('bookings')
          .select('recipient_id, care_recipients(id, full_name)')
          .eq('organization_id', orgId)
          .limit(1000),
        supabase
          .from('provider_services')
          .select('category_id, service_categories(id, name)')
          .eq('organization_id', orgId)
          .limit(200),
        supabase
          .from('helper_unavailability_periods')
          .select('id, helper_id, starts_at, ends_at')
          .eq('organization_id', orgId)
          .lt('starts_at', range.end.toISOString())
          .gt('ends_at', range.start.toISOString())
          .order('starts_at')
          .limit(1000),
      ]);

      const error = appointmentsResult.error ?? bookingsResult.error ?? servicesResult.error;
      if (error) throw error;
      if (unavailabilityResult.error) {
        console.warn('helper unavailability is not available yet', unavailabilityResult.error.code);
        setUnavailabilityReady(false);
        setUnavailabilityRows([]);
      } else {
        setUnavailabilityReady(true);
        setUnavailabilityRows((unavailabilityResult.data ?? []) as UnavailabilityRow[]);
      }
      setRows((appointmentsResult.data ?? []) as unknown as AppointmentRow[]);
      const bookingRows = (bookingsResult.data ?? []) as unknown as BookingOptionRow[];
      const serviceRows = (servicesResult.data ?? []) as unknown as ServiceOptionRow[];
      setCustomers(uniqueOptions(bookingRows.map((row) => ({
        id: row.care_recipients?.id ?? row.recipient_id,
        label: row.care_recipients?.full_name ?? 'Kunde',
      }))));
      setServices(uniqueOptions(serviceRows.map((row) => ({
        id: row.service_categories?.id ?? row.category_id,
        label: row.service_categories?.name ?? 'Leistung',
      }))));
    } catch (error) {
      console.error('provider calendar load failed', error);
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [orgId, range]);

  // This effect fetches the selected organization's schedule; results update after the requests resolve.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const entries = useMemo<ProviderCalendarEntry[]>(() => rows.map((row) => ({
    id: row.id,
    booking_id: row.booking_id,
    starts_at: row.starts_at,
    ends_at: row.ends_at,
    status: row.status,
    helper_id: row.helper_id,
    helper_name: team?.find((member) => member.user_id === row.helper_id)?.profiles?.full_name ?? null,
    customer_id: row.bookings?.care_recipients?.id ?? row.bookings?.recipient_id ?? '',
    customer_name: row.bookings?.care_recipients?.full_name ?? 'Kunde',
    customer_city: row.bookings?.care_recipients?.city ?? '',
    service_id: row.bookings?.service_categories?.id ?? row.bookings?.category_id ?? '',
    service_name: row.bookings?.service_categories?.name ?? 'Leistung',
  })), [rows, team]);

  const filteredEntries = useMemo(
    () => filterProviderCalendarEntries(entries, filters),
    [entries, filters],
  );
  const unavailability = useMemo<ProviderUnavailabilityPeriod[]>(() => (
    unavailabilityRows
      .filter((period) => !filters.helperId || period.helper_id === filters.helperId)
      .map((period) => {
        const helper = team?.find((member) => member.user_id === period.helper_id);
        return {
          ...period,
          helper_name: helper?.profiles?.full_name ?? 'Helfer/in',
          display_starts_at: Date.parse(period.starts_at) < range.start.getTime()
            ? range.start.toISOString()
            : period.starts_at,
        };
      })
  ), [filters.helperId, range, team, unavailabilityRows]);

  const addUnavailability = async (period: { helperId: string; startsAt: string; endsAt: string }) => {
    const { error } = await supabase.rpc('create_helper_unavailability', {
      p_organization: orgId,
      p_helper: period.helperId,
      p_starts: period.startsAt,
      p_ends: period.endsAt,
    });
    if (error) {
      console.error('helper unavailability create failed', error);
      return error;
    }
    await load();
    return null;
  };

  const removeUnavailability = async (periodId: string) => {
    const { error } = await supabase.rpc('delete_helper_unavailability', { p_period: periodId });
    if (error) {
      console.error('helper unavailability delete failed', error);
      return error;
    }
    await load();
    return null;
  };

  const changeFilter = (filter: ProviderCalendarFilter, value: string) => {
    setFilters((current) => ({ ...current, [filter]: value }));
  };

  const navigate = (direction: -1 | 1) => {
    setDate((current) => moveProviderCalendarDate(current, view, direction));
  };

  return (
    <CalendarView
      view={view}
      date={date}
      entries={filteredEntries}
      unavailability={unavailability}
      team={team}
      customers={customers}
      services={services}
      filters={filters}
      loading={loading}
      failed={failed}
      unavailabilityReady={unavailabilityReady}
      onViewChange={setView}
      onNavigate={navigate}
      onToday={() => setDate(new Date())}
      onFilterChange={changeFilter}
      onAddUnavailability={addUnavailability}
      onRemoveUnavailability={removeUnavailability}
      onChanged={() => void load()}
      onRetry={() => void load()}
    />
  );
}
