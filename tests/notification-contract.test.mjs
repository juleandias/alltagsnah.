import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const migration = read('supabase/migrations/20261130200000_privacy_safe_notifications.sql');
const channelsMigration = read('supabase/migrations/20261202100000_notification_channels.sql');
const dispatcher = read('supabase/functions/notifications-dispatch/index.ts');
const inbox = read('components/notifications/notification-center.tsx');
const preferences = read('components/notifications/notification-preferences.tsx');
const provider = read('components/notifications/provider-notification-settings.tsx');
const notificationApi = read('lib/notification-api.ts');

test('notification records are user-scoped, read-only to clients, and deduplicated', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.notifications/);
  assert.match(migration, /UNIQUE \(event_id, user_id\)/);
  assert.match(migration, /CREATE POLICY "Users read their own notifications"[\s\S]*?user_id = auth\.uid\(\)/);
  assert.match(migration, /REVOKE ALL ON public\.notifications FROM anon, authenticated/);
  assert.match(migration, /CREATE POLICY "Users read their own notification delivery status"[\s\S]*?user_id = auth\.uid\(\)/);
});

test('only approved event types create generic notices without care details', () => {
  for (const event of [
    'appointment.scheduled',
    'appointment.changed',
    'helper.assigned',
    'reminder.due',
    'helper.substitution_requested',
    'service_record.missing',
    'qualification.expiring',
  ]) {
    assert.ok(migration.includes(`'${event}'`), `missing event ${event}`);
  }
  assert.match(migration, /v_title := 'Ein Termin wurde geplant'/);
  assert.match(migration, /v_body := 'Ein neuer Termin ist in Ihrem geschützten Bereich verfügbar\.'/);
  assert.match(migration, /notification_role_path\(v_target\.account_type, v_category\)/);
  assert.match(migration, /WHEN p_role = 'family' THEN '\/app\/appointments'/);
  assert.match(migration, /WHEN p_role = 'senior' THEN '\/senior\/termine'/);
  assert.match(migration, /jsonb_build_object\('helper_id', auth\.uid\(\)\)/);
  const fanout = migration.slice(
    migration.indexOf('CREATE OR REPLACE FUNCTION public.notifications_from_platform_event'),
    migration.indexOf('CREATE OR REPLACE FUNCTION public.request_helper_substitution'),
  );
  assert.doesNotMatch(fanout, /jsonb_build_object\([^)]*(full_name|street|phone|notes|care_level)/i);
});

test('email defaults off, records opt-in changes, and stays disabled without setup', () => {
  assert.match(migration, /email_enabled boolean NOT NULL DEFAULT false/);
  assert.match(migration, /operational_notifications/);
  assert.match(migration, /IF v_old_email IS DISTINCT FROM v_email THEN[\s\S]*?INSERT INTO public\.consents/);
  assert.match(migration, /'email', false\).*'whatsapp_business', false\).*'telegram', false/);
  assert.match(preferences, /disabled=\{!emailActive && !value\.email_enabled\}/);
  assert.match(preferences, /Kanal nicht konfiguriert – derzeit inaktiv/);
});

test('email delivery checks confirmed recipients and has retry/idempotency guards', () => {
  assert.match(migration, /email_confirmed_at IS NOT NULL/);
  assert.match(migration, /lower\(u\.email\) = lower\(p_recipient_email\)/);
  assert.match(migration, /d\.updated_at > now\(\) - interval '24 hours'/);
  assert.match(migration, /c\.id::text/);
  assert.match(dispatcher, /Idempotency-Key/);
  assert.match(dispatcher, /notification_delivery_authorized/);
  assert.match(dispatcher, /notification_skip_delivery/);
  assert.match(dispatcher, /api\.resend\.com\/emails/);
  assert.doesNotMatch(dispatcher, /console\.(log|info|error)\(/);
});

test('provider rules and qualification register use server RPCs and state their limits', () => {
  assert.match(notificationApi, /get_provider_notification_rules/);
  assert.match(notificationApi, /save_provider_notification_rules/);
  assert.match(notificationApi, /get_helper_qualifications/);
  assert.match(notificationApi, /save_helper_qualification/);
  assert.match(provider, /keine Qualifikation/);
  assert.match(provider, /WhatsApp Business:/);
  assert.match(provider, /Telegram:/);
});

test('inbox routes only within the active role and limits retries to retryable failures', () => {
  assert.match(inbox, /path\.startsWith\(AREA_PREFIX\[area\]\)/);
  assert.match(inbox, /delivery\.status === 'failed' && delivery\.retryable/);
  assert.match(inbox, /markNotificationRead\(row\.id\)/);
});

test('all requested channels and notification topics are stored on the existing preferences', () => {
  for (const column of [
    'whatsapp_enabled', 'telegram_enabled', 'topic_appointment_reminders', 'topic_new_requests',
    'topic_document_expiry', 'topic_booking_changes', 'topic_billing',
  ]) assert.match(channelsMigration, new RegExp(`ADD COLUMN IF NOT EXISTS ${column} boolean`));
  assert.match(channelsMigration, /CREATE OR REPLACE FUNCTION public\.save_my_notification_preferences\(p_settings jsonb\)/);
  assert.match(channelsMigration, /INSERT INTO public\.consents[\s\S]*?'whatsapp_notifications'/);
  assert.match(channelsMigration, /INSERT INTO public\.consents[\s\S]*?'telegram_notifications'/);
  assert.match(channelsMigration, /public\.notification_topic_enabled\(p_user_id, p_category\)/);
  assert.match(channelsMigration, /UPDATE public\.notification_deliveries[\s\S]*?status = 'disabled'[\s\S]*?whatsapp_enabled/);
});

test('external sends require consent, channel connection, user preference, topic preference and provider team membership', () => {
  const authorization = channelsMigration.slice(
    channelsMigration.lastIndexOf('CREATE OR REPLACE FUNCTION public.notification_delivery_allowed'),
    channelsMigration.lastIndexOf('REVOKE EXECUTE ON FUNCTION public.notification_delivery_allowed'),
  );
  assert.match(authorization, /c\.user_id = d\.user_id/);
  assert.match(authorization, /c\.status = 'connected'/);
  assert.match(authorization, /pref\.whatsapp_enabled/);
  assert.match(authorization, /pref\.telegram_enabled/);
  assert.match(authorization, /c\.consent_type = 'whatsapp_notifications'[\s\S]*?LIMIT 1\) IS TRUE/);
  assert.match(authorization, /c\.consent_type = 'telegram_notifications'[\s\S]*?LIMIT 1\) IS TRUE/);
  assert.match(authorization, /public\.notification_topic_enabled\(d\.user_id, n\.category\)/);
  assert.match(authorization, /m\.organization_id = e\.organization_id AND m\.user_id = d\.user_id/);
});

test('Telegram linking is hashed, expiring, single-use, server-only, and supports unlink', () => {
  assert.match(channelsMigration, /encode\(extensions\.digest\(v_token, 'sha256'\), 'hex'\)/);
  assert.match(channelsMigration, /v_expires timestamptz := now\(\) \+ interval '10 minutes'/);
  assert.match(channelsMigration, /t\.used_at IS NULL AND t\.expires_at > now\(\)/);
  assert.match(channelsMigration, /IF v_user IS NULL THEN\s+RETURN false/);
  assert.match(channelsMigration, /FUNCTION public\.telegram_consume_link_token[\s\S]*?auth\.role\(\) IS DISTINCT FROM 'service_role'/);
  assert.match(channelsMigration, /FUNCTION public\.disconnect_my_channel/);
  assert.match(read('supabase/functions/telegram-webhook/index.ts'), /X-Telegram-Bot-Api-Secret-Token/);
  assert.match(read('supabase/functions/telegram-webhook/index.ts'), /telegram_claim_webhook_update/);
  assert.match(read('supabase/functions/telegram-webhook/index.ts'), /telegram_disconnect_chat/);
});

test('WhatsApp is inactive without every sender and webhook credential; accepted is not delivered', () => {
  assert.match(dispatcher, /const waReady = Boolean\(waToken && waPhoneId && \/\^v\\d\+\\\.\\d\+\$\/\.test\(waGraphVersion\)/);
  assert.match(dispatcher, /setReady\(admin, "whatsapp_business", waReady/);
  assert.match(dispatcher, /p_accepted: accepted/);
  assert.match(channelsMigration, /status = CASE WHEN coalesce\(p_accepted, false\) AND d\.channel = 'whatsapp_business' THEN 'sent'/);
  assert.match(read('supabase/functions/whatsapp-status-webhook/index.ts'), /X-Hub-Signature-256/);
  assert.match(read('supabase/functions/whatsapp-status-webhook/index.ts'), /whatsapp_update_delivery_status/);
  assert.match(read('components/notifications/notification-preferences.tsx'), /nichts als zugestellt gemeldet/);
});

test('all role shells have a bell with unread count, mark-all action and full history link', () => {
  assert.match(read('components/app-shell.tsx'), /<NotificationBell area=\{area\}/);
  const bell = read('components/notifications/notification-bell.tsx');
  assert.match(bell, /loadUnreadNotificationCount/);
  assert.match(bell, /markAllNotificationsRead/);
  assert.match(bell, /NOTIFICATION_PATHS\[area\]/);
  assert.match(inbox, /Ältere Mitteilungen laden/);
  assert.match(inbox, /markAllNotificationsRead/);
});
