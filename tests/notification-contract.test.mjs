import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const migration = read('supabase/migrations/20261130200000_privacy_safe_notifications.sql');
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
  assert.match(preferences, /derzeit nicht verfügbar/i);
});

test('email delivery checks confirmed recipients and has retry/idempotency guards', () => {
  assert.match(migration, /email_confirmed_at IS NOT NULL/);
  assert.match(migration, /lower\(u\.email\) = lower\(p_recipient_email\)/);
  assert.match(migration, /d\.updated_at > now\(\) - interval '24 hours'/);
  assert.match(migration, /c\.id::text/);
  assert.match(dispatcher, /Idempotency-Key/);
  assert.match(dispatcher, /notification_email_delivery_authorized/);
  assert.match(dispatcher, /notification_skip_email_delivery/);
  assert.match(dispatcher, /api\.resend\.com\/emails/);
  assert.doesNotMatch(dispatcher, /console\.(log|info|error)\(/);
});

test('provider rules and qualification register use server RPCs and state their limits', () => {
  assert.match(notificationApi, /get_provider_notification_rules/);
  assert.match(notificationApi, /save_provider_notification_rules/);
  assert.match(notificationApi, /get_helper_qualifications/);
  assert.match(notificationApi, /save_helper_qualification/);
  assert.match(provider, /keine Qualifikation/);
  assert.match(provider, /WhatsApp Business: nicht verfügbar/);
  assert.match(provider, /Telegram: nicht verfügbar/);
});

test('inbox routes only within the active role and limits retries to retryable failures', () => {
  assert.match(inbox, /path\.startsWith\(AREA_PREFIX\[area\]\)/);
  assert.match(inbox, /row\.email_status === 'failed' && row\.email_retryable && emailActive/);
  assert.match(inbox, /markNotificationRead\(row\.id\)/);
});
