import { supabase } from '@/lib/supabase';
import type {
  HelperQualification,
  NotificationChannel,
  NotificationConnection,
  NotificationHelper,
  NotificationPreferences,
  NotificationRow,
  ProviderNotificationRule,
} from '@/lib/notifications';

function requireData<T>(data: T | null, error: { message: string } | null, fallback: string): T {
  if (error || data === null) throw new Error(fallback);
  return data;
}

function announceNotificationChange() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('alltagsnah:notifications-changed'));
}

export async function loadNotificationPreferences() {
  const { data, error } = await supabase.rpc('get_my_notification_preferences');
  const rows = requireData(data as NotificationPreferences[] | null, error, 'Einstellungen konnten nicht geladen werden.');
  return rows[0] ?? { in_app_enabled: true, email_enabled: false };
}

export async function saveNotificationPreferences(value: NotificationPreferences) {
  const { error } = await supabase.rpc('save_my_notification_preferences', { p_settings: value });
  if (error) throw new Error('Einstellungen konnten nicht gespeichert werden.');
}

export async function loadNotificationChannels() {
  const { data, error } = await supabase.rpc('get_notification_channel_status');
  return requireData(data as NotificationChannel[] | null, error, 'Kanalstatus konnte nicht geladen werden.');
}

export async function loadNotifications(offset = 0) {
  const { data, error } = await supabase.rpc('get_my_notifications', {
    p_limit: 100,
    p_unread_only: false,
    p_offset: offset,
  });
  return requireData(data as NotificationRow[] | null, error, 'Mitteilungen konnten nicht geladen werden.');
}

export async function loadRecentNotifications(limit = 5) {
  const { data, error } = await supabase.rpc('get_my_notifications', { p_limit: limit, p_unread_only: false, p_offset: 0 });
  return requireData(data as NotificationRow[] | null, error, 'Mitteilungen konnten nicht geladen werden.');
}

export async function loadUnreadNotificationCount() {
  const { data, error } = await supabase.rpc('get_my_unread_notification_count');
  return requireData(data as number | null, error, 'Ungelesene Mitteilungen konnten nicht geladen werden.');
}

export async function markNotificationRead(id: string) {
  const { data, error } = await supabase.rpc('mark_my_notification_read', { p_notification_id: id });
  if (error || data !== true) throw new Error('Mitteilung konnte nicht als gelesen markiert werden.');
  announceNotificationChange();
}

export async function markAllNotificationsRead() {
  const { data, error } = await supabase.rpc('mark_all_my_notifications_read');
  if (error) throw new Error('Mitteilungen konnten nicht als gelesen markiert werden.');
  announceNotificationChange();
  return data as number;
}

export async function retryNotificationEmail(id: string) {
  const { data, error } = await supabase.rpc('retry_my_notification_delivery', { p_delivery_id: id });
  if (error || data !== true) throw new Error('Mitteilung kann derzeit nicht erneut gesendet werden.');
}

export async function loadNotificationConnections() {
  const { data, error } = await supabase.rpc('get_my_channel_connections');
  return requireData(data as NotificationConnection[] | null, error, 'Verbundene Kanäle konnten nicht geladen werden.');
}

export async function createTelegramLink() {
  const { data, error } = await supabase.rpc('create_telegram_link_token');
  const rows = requireData(data as { token: string; expires_at: string; bot_username: string }[] | null, error, 'Telegram-Verknüpfung konnte nicht gestartet werden.');
  if (!rows[0]) throw new Error('Telegram-Verknüpfung konnte nicht gestartet werden.');
  return rows[0];
}

export async function requestWhatsAppVerification(phone: string, consent: boolean) {
  const { error } = await supabase.rpc('request_whatsapp_verification', { p_phone: phone, p_consent: consent });
  if (error) throw new Error('WhatsApp-Verifizierung konnte nicht angefordert werden.');
}

export async function confirmWhatsAppVerification(code: string) {
  const { data, error } = await supabase.rpc('confirm_whatsapp_verification', { p_code: code });
  if (error || data !== true) throw new Error('Der Code ist ungültig oder abgelaufen.');
}

export async function disconnectNotificationChannel(channel: 'whatsapp_business' | 'telegram') {
  const { data, error } = await supabase.rpc('disconnect_my_channel', { p_channel: channel });
  if (error || data !== true) throw new Error('Kanal konnte nicht getrennt werden.');
}

export async function loadProviderNotificationRules(organizationId: string) {
  const { data, error } = await supabase.rpc('get_provider_notification_rules', {
    p_organization_id: organizationId,
  });
  return requireData(data as ProviderNotificationRule[] | null, error, 'Teamregeln konnten nicht geladen werden.');
}

export async function saveProviderNotificationRules(organizationId: string, rules: ProviderNotificationRule[]) {
  const { error } = await supabase.rpc('save_provider_notification_rules', {
    p_organization_id: organizationId,
    p_rules: rules,
  });
  if (error) throw new Error('Teamregeln konnten nicht gespeichert werden.');
}

export async function loadNotificationHelpers(organizationId: string) {
  const { data, error } = await supabase
    .from('organization_members')
    .select('user_id, profiles(full_name)')
    .eq('organization_id', organizationId)
    .eq('role', 'helper')
    .order('created_at');
  return requireData(data as unknown as NotificationHelper[] | null, error, 'Das Helferteam konnte nicht geladen werden.');
}

export async function loadHelperQualifications(organizationId: string) {
  const { data, error } = await supabase.rpc('get_helper_qualifications', {
    p_organization_id: organizationId,
  });
  return requireData(data as HelperQualification[] | null, error, 'Das Qualifikationsregister konnte nicht geladen werden.');
}

export async function saveHelperQualification(value: {
  id?: string;
  organizationId: string;
  helperId: string;
  qualificationName: string;
  expiresOn: string;
}) {
  const { error } = await supabase.rpc('save_helper_qualification', {
    p_id: value.id ?? null,
    p_organization_id: value.organizationId,
    p_helper_id: value.helperId,
    p_qualification_name: value.qualificationName,
    p_expires_on: value.expiresOn,
  });
  if (error) throw new Error('Qualifikation konnte nicht gespeichert werden.');
}

export async function deleteHelperQualification(id: string, organizationId: string) {
  const { data, error } = await supabase.rpc('delete_helper_qualification', {
    p_id: id,
    p_organization_id: organizationId,
  });
  if (error || data !== true) throw new Error('Qualifikation konnte nicht gelöscht werden.');
}
