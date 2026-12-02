export type NotificationArea = 'family' | 'senior' | 'helper' | 'provider';

export type NotificationCategory =
  | 'appointments'
  | 'reminders'
  | 'helper_requests'
  | 'service_records'
  | 'qualifications'
  | 'requests';

export type NotificationPreferences = {
  in_app_enabled: boolean;
  email_enabled: boolean;
  whatsapp_enabled: boolean;
  telegram_enabled: boolean;
  topic_appointment_reminders: boolean;
  topic_new_requests: boolean;
  topic_document_expiry: boolean;
  topic_booking_changes: boolean;
  topic_billing: boolean;
};

export type NotificationChannel = {
  channel: 'email' | 'whatsapp_business' | 'telegram';
  active: boolean;
  has_error?: boolean;
  public_handle?: string | null;
};

export type NotificationConnection = {
  channel: 'whatsapp_business' | 'telegram';
  status: 'not_connected' | 'pending' | 'connected' | 'disconnected' | 'error';
  destination_hint: string | null;
  verified_at: string | null;
  error_code: string | null;
  verification_pending: boolean;
};

export type NotificationDelivery = {
  id: string;
  channel: 'email' | 'whatsapp_business' | 'telegram';
  status: 'pending' | 'sending' | 'sent' | 'delivered' | 'failed' | 'disabled' | 'not_configured';
  error_code: string | null;
  retryable: boolean;
};

export type NotificationRow = {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  secure_path: string;
  created_at: string;
  read_at: string | null;
  deliveries: NotificationDelivery[];
};

export type ProviderNotificationRule = {
  category: NotificationCategory;
  in_app_enabled: boolean;
  email_enabled: boolean;
};

export type HelperQualification = {
  id: string;
  helper_id: string;
  qualification_name: string;
  expires_on: string;
  created_at: string;
  updated_at: string;
};

export type NotificationHelper = {
  user_id: string;
  profiles: { full_name: string } | null;
};

export const NOTIFICATION_CATEGORIES: { key: NotificationCategory; label: string; description: string }[] = [
  { key: 'appointments', label: 'Termine', description: 'Geplant, geändert, abgesagt oder neu zugeteilt' },
  { key: 'reminders', label: 'Erinnerungen', description: 'Fällige Erinnerungen' },
  { key: 'helper_requests', label: 'Vertretungsbitten', description: 'Bitten um Vertretung aus dem Helferteam' },
  { key: 'service_records', label: 'Leistungsnachweise', description: 'Fehlende Nachweise nach einem Einsatz' },
  { key: 'qualifications', label: 'Qualifikationen', description: 'Einträge mit bald ablaufendem Datum' },
  { key: 'requests', label: 'Neue Anfragen', description: 'Neue Betreuungsanfragen an Ihr Team' },
];

export const NOTIFICATION_PATHS: Record<NotificationArea, string> = {
  family: '/app/notifications',
  senior: '/senior/notifications',
  helper: '/helper/notifications',
  provider: '/provider/notifications',
};

export const SETTINGS_PATHS: Record<NotificationArea, string> = {
  family: '/app/settings',
  senior: '/senior/ich',
  helper: '/helper/settings',
  provider: '/provider/settings',
};
