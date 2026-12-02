import { format, parseISO } from 'date-fns';
import { de } from 'date-fns/locale';
import type { AppointmentStatus, BookingStatus, Frequency, MatchingStatus, OfferStatus, OrgStatus, RecordStatus, RequestSource } from './types';

export function formatDate(value: string, pattern = 'EEEE, d. MMMM yyyy') {
  return format(parseISO(value), pattern, { locale: de });
}

export function formatDateTime(value: string) {
  return format(parseISO(value), "EEE, d. MMM yyyy 'um' HH:mm 'Uhr'", { locale: de });
}

export function formatTime(value: string) {
  return format(parseISO(value), 'HH:mm', { locale: de });
}

export function shortTime(value: string) {
  return value.slice(0, 5);
}

export function formatPrice(value: number) {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(value);
}

export function minutesBetween(start: string, end: string) {
  return Math.round((parseISO(end).getTime() - parseISO(start).getTime()) / 60000);
}

export function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${m} Min.`;
  return m === 0 ? `${h} Std.` : `${h} Std. ${m} Min.`;
}

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  once: 'Einmalig',
  weekly: 'Jede Woche',
  biweekly: 'Alle zwei Wochen',
  monthly: 'Einmal im Monat',
};

export const BOOKING_STATUS: Record<BookingStatus, { label: string; tone: Tone }> = {
  requested: { label: 'Angefragt', tone: 'warning' },
  confirmed: { label: 'Bestätigt', tone: 'primary' },
  rejected: { label: 'Abgelehnt', tone: 'error' },
  completed: { label: 'Abgeschlossen', tone: 'success' },
  cancelled: { label: 'Storniert', tone: 'neutral' },
};

export const APPOINTMENT_STATUS: Record<AppointmentStatus, { label: string; tone: Tone }> = {
  scheduled: { label: 'Helfer offen', tone: 'warning' },
  assigned: { label: 'Helfer zugeteilt', tone: 'primary' },
  done: { label: 'Durchgeführt', tone: 'success' },
  cancelled: { label: 'Abgesagt', tone: 'neutral' },
};

export const RECORD_STATUS: Record<RecordStatus, { label: string; tone: Tone }> = {
  submitted: { label: 'Zur Prüfung', tone: 'warning' },
  returned: { label: 'Zurückgegeben', tone: 'error' },
  released: { label: 'Freigegeben', tone: 'success' },
};

export const MATCHING_STATUS: Record<MatchingStatus, { label: string; tone: Tone }> = {
  unmatched: { label: 'Wird vermittelt', tone: 'warning' },
  offered: { label: 'Bei Anbietern angefragt', tone: 'warning' },
  accepted: { label: 'Anbieter gefunden', tone: 'success' },
  no_match: { label: 'Noch kein Anbieter', tone: 'error' },
  cancelled: { label: 'Zurückgezogen', tone: 'neutral' },
};

export const OFFER_STATUS: Record<OfferStatus, { label: string; tone: Tone }> = {
  offered: { label: 'Neu', tone: 'warning' },
  accepted: { label: 'Übernommen', tone: 'success' },
  declined: { label: 'Abgelehnt', tone: 'neutral' },
  withdrawn: { label: 'Vergeben / zurückgezogen', tone: 'neutral' },
};

export const ORG_STATUS: Record<OrgStatus, { label: string; tone: Tone }> = {
  pending: { label: 'In Prüfung', tone: 'warning' },
  active: { label: 'Verifiziert', tone: 'success' },
  suspended: { label: 'Gesperrt', tone: 'error' },
};

export const SOURCE_LABELS: Record<RequestSource, string> = {
  web: 'Website',
  family_portal: 'Familienportal',
  senior_portal: 'Seniorenportal',
  voice: 'Telefon',
  api: 'Schnittstelle',
};

export const EVENT_LABELS: Record<string, string> = {
  requested: 'Anfrage gesendet',
  confirmed: 'Vom Anbieter bestätigt',
  rejected: 'Vom Anbieter abgelehnt',
  cancelled: 'Storniert',
  appointment_scheduled: 'Termin geplant',
  appointment_rescheduled: 'Termin verschoben',
  appointment_cancelled: 'Termin abgesagt',
  helper_assigned: 'Helfer zugeteilt',
  record_submitted: 'Leistungsnachweis eingereicht',
  record_returned: 'Nachweis zur Korrektur zurückgegeben',
  record_released: 'Leistungsnachweis freigegeben',
  completed: 'Auftrag abgeschlossen',
};

export const CARE_LEVELS: Record<string, string> = {
  none: 'Kein Pflegegrad',
  '1': 'Pflegegrad 1',
  '2': 'Pflegegrad 2',
  '3': 'Pflegegrad 3',
  '4': 'Pflegegrad 4',
  '5': 'Pflegegrad 5',
};

export const SERVICE_TASKS = [
  'Wohnung gereinigt',
  'Wäsche erledigt',
  'Einkauf erledigt',
  'Begleitung zum Termin',
  'Gespräch / Gesellschaft',
  'Spaziergang',
  'Mahlzeit vorbereitet',
  'Gartenarbeit',
  'Kleinreparatur',
];

export type Tone = 'primary' | 'success' | 'warning' | 'error' | 'neutral';

export function initials(name: string) {
  return (
    name
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase())
      .join('') || '?'
  );
}
