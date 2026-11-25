import { supabase } from './supabase';
import type { MatchingStatus } from './types';

export type SeniorAppointment = {
  id: string;
  starts_at: string;
  ends_at: string;
  status: 'scheduled' | 'assigned' | 'done' | 'cancelled';
  profiles: { full_name: string } | null;
  bookings: {
    recipient_id: string;
    service_categories: { name: string } | null;
    organizations: { name: string; phone: string } | null;
  } | null;
};

export type SeniorRequest = {
  id: string;
  created_at: string;
  preferred_date: string | null;
  time_from: string | null;
  time_to: string | null;
  frequency: string;
  matching_status: MatchingStatus;
  description: string;
  service_categories: { name: string; icon: string } | null;
  organizations: { name: string } | null;
};

export type Reminder = {
  id: string;
  recipient_id: string | null;
  created_by: string;
  assigned_to: string | null;
  title: string;
  notes: string;
  due_at: string;
  recurrence: 'none' | 'daily' | 'weekly' | 'monthly';
  status: 'active' | 'completed' | 'cancelled';
  completed_count: number;
  last_completed_at: string | null;
};

export const REMINDER_SELECT =
  'id, recipient_id, created_by, assigned_to, title, notes, due_at, recurrence, status, completed_count, last_completed_at';

export const RECURRENCE_LABELS: Record<Reminder['recurrence'], string> = {
  none: 'Einmal',
  daily: 'Jeden Tag',
  weekly: 'Jede Woche',
  monthly: 'Jeden Monat',
};

export const SIMPLE_REQUEST_STATUS: Record<MatchingStatus, { label: string; text: string; tone: 'wait' | 'ok' | 'stop' }> = {
  unmatched: { label: 'Wird bearbeitet', text: 'Wir suchen eine passende Hilfe für Sie.', tone: 'wait' },
  offered: { label: 'Wird bearbeitet', text: 'Wir haben Helferdienste gefragt und warten auf eine Antwort.', tone: 'wait' },
  accepted: { label: 'Hilfe gefunden', text: 'Ein Helferdienst kommt. Er meldet sich wegen des Termins.', tone: 'ok' },
  no_match: { label: 'Wir suchen weiter', text: 'Bisher hat niemand Zeit. Unser Team kümmert sich darum.', tone: 'wait' },
  cancelled: { label: 'Zurückgenommen', text: 'Diese Anfrage ist beendet.', tone: 'stop' },
};

export async function fetchSeniorAppointments(recipientId: string, upcomingOnly = true): Promise<SeniorAppointment[]> {
  let q = supabase
    .from('appointments')
    .select('id, starts_at, ends_at, status, profiles(full_name), bookings!inner(recipient_id, service_categories(name), organizations(name, phone))')
    .eq('bookings.recipient_id', recipientId)
    .in('status', ['scheduled', 'assigned'])
    .order('starts_at')
    .limit(50);
  if (upcomingOnly) q = q.gte('ends_at', new Date().toISOString());
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as unknown as SeniorAppointment[];
}

export async function fetchSeniorRequests(recipientId: string): Promise<SeniorRequest[]> {
  const { data, error } = await supabase
    .from('care_requests')
    .select('id, created_at, preferred_date, time_from, time_to, frequency, matching_status, description, service_categories(name, icon), organizations(name)')
    .eq('recipient_id', recipientId)
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []) as unknown as SeniorRequest[];
}

export async function fetchActiveReminders(recipientId: string): Promise<Reminder[]> {
  const { data, error } = await supabase
    .from('reminders')
    .select(REMINDER_SELECT)
    .eq('recipient_id', recipientId)
    .eq('status', 'active')
    .order('due_at')
    .limit(100);
  if (error) throw error;
  return (data ?? []) as Reminder[];
}
