'use client';

import { useCallback, useEffect, useState } from 'react';
import { isSameDay, isAfter, parseISO, startOfDay, addDays } from 'date-fns';
import { supabase } from '@/lib/supabase';
import type { AppointmentStatus, RecordStatus } from '@/lib/types';

export type Assignment = {
  appointment_id: string;
  starts_at: string;
  ends_at: string;
  appointment_status: AppointmentStatus;
  service_name: string;
  organization_name: string;
  recipient_name: string;
  recipient_street: string | null;
  recipient_postal_code: string | null;
  recipient_city: string;
  recipient_phone: string | null;
  booking_notes: string | null;
  record_status: RecordStatus | null;
  record_comment: string | null;
  details_hidden: boolean;
};

export function useAssignments() {
  const [assignments, setAssignments] = useState<Assignment[] | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.rpc('get_my_assignments');
    if (error || !Array.isArray(data)) {
      console.error('assignments load failed', error);
      setFailed(true);
      return;
    }
    setAssignments(data as Assignment[]);
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  return { assignments, failed, reload };
}

export function needsDocumentation(a: Assignment, now = new Date()) {
  if (a.record_status === 'returned') return true;
  return a.appointment_status === 'assigned' && !a.record_status && !isAfter(parseISO(a.starts_at), now);
}

export function groupAssignments(list: Assignment[], now = new Date()) {
  const tomorrow = addDays(startOfDay(now), 1);
  const todo = list.filter((a) => needsDocumentation(a, now));
  const today = list.filter((a) => !needsDocumentation(a, now) && a.appointment_status === 'assigned' && isSameDay(parseISO(a.starts_at), now));
  const upcoming = list.filter((a) => a.appointment_status === 'assigned' && !isAfter(tomorrow, parseISO(a.starts_at)));
  const done = list.filter((a) => a.appointment_status === 'done' && a.record_status !== 'returned').reverse();
  return { todo, today, upcoming, done };
}

export function addressLine(a: Assignment) {
  return [a.recipient_street, [a.recipient_postal_code, a.recipient_city].filter(Boolean).join(' ')].filter(Boolean).join(', ');
}

export function mapsUrl(a: Assignment) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressLine(a))}`;
}
