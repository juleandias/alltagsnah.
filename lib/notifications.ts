export type NotificationArea = 'family' | 'senior' | 'helper' | 'provider';

export type NotificationCategory =
  | 'appointments'
  | 'reminders'
  | 'helper_requests'
  | 'service_records'
  | 'qualifications';

export type NotificationPreferences = {
  in_app_enabled: boolean;
  email_enabled: boolean;
};

export type NotificationChannel = {
  channel: 'email' | 'whatsapp_business' | 'telegram';
  active: boolean;
};

export type NotificationRow = {
  id: string;
  category: NotificationCategory;
  title: string;
  body: string;
  secure_path: string;
  created_at: string;
  read_at: string | null;
  email_delivery_id: string | null;
  email_status: 'pending' | 'sending' | 'delivered' | 'failed' | 'disabled' | 'not_configured' | null;
  email_error_code: string | null;
  email_retryable: boolean;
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
