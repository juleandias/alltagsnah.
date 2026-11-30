import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  FUTURE_CARE_CATEGORIES,
  validateFutureCareInterest,
} from '../lib/future-care-interest.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const migration = read('supabase/migrations/20261130220000_future_care_interest.sql');
const featureFlagsMigration = read('supabase/migrations/20261121121649_feature_flags_and_platform_events.sql');
const form = read('components/site/future-care-interest-form.tsx');
const view = read('components/site/future-care-interest-view.tsx');
const prerequisites = read('docs/future-care-interest-prerequisites.md');

const validValues = {
  postalCode: '48429',
  category: 'tagespflege',
  desiredStartDate: '2027-01-15',
  contactPreference: 'email',
  contactDetail: 'familie@example.de',
  careLevel: '',
  callbackRequested: false,
  privacyConsent: true,
  careLevelConsent: false,
  honeypot: '',
};

test('form validation accepts a valid email interest and rejects invalid location/date', () => {
  assert.deepEqual(validateFutureCareInterest(validValues, '2026-12-01'), {});
  const errors = validateFutureCareInterest({
    ...validValues,
    postalCode: '1234',
    desiredStartDate: '2026-11-30',
  }, '2026-12-01');
  assert.ok(errors.postalCode);
  assert.ok(errors.desiredStartDate);
});

test('callback requires phone, and care level requires separate consent', () => {
  const errors = validateFutureCareInterest({
    ...validValues,
    callbackRequested: true,
    careLevel: '2',
  }, '2026-12-01');
  assert.ok(errors.callbackRequested);
  assert.ok(errors.careLevelConsent);

  const validPhoneCallback = validateFutureCareInterest({
    ...validValues,
    contactPreference: 'phone',
    contactDetail: '+49 5971 123456',
    callbackRequested: true,
    careLevel: '2',
    careLevelConsent: true,
  }, '2026-12-01');
  assert.deepEqual(validPhoneCallback, {});
});

test('categories are explicitly future-interest topics, not current listings', () => {
  assert.equal(FUTURE_CARE_CATEGORIES.length, 5);
  assert.match(view, /keine geprüften\s+Dienstleistungen oder Anbieter-Einträge/);
  assert.match(view, /keine bestätigten Treffer,\s+Vermittlung, Buchung oder Aussage zur Verfügbarkeit/);
  assert.match(view, /Inputs|disabled=\{unavailable\}/);
});

test('feature is default-off and planned flags cannot be activated through the admin RPC', () => {
  assert.match(migration, /'future_care_interest',\s*false,\s*'planned'/);
  assert.match(featureFlagsMigration, /IF p_enabled AND f\.maturity = 'planned' THEN RAISE EXCEPTION 'Not available'/);
  assert.match(form, /data\?\.enabled === true && data\.maturity !== 'planned'/);
});

test('public submissions use a gated RPC while direct table access stays private', () => {
  assert.match(migration, /IF NOT coalesce\(public\.feature_enabled\('future_care_interest'\), false\)/);
  assert.match(migration, /ALTER TABLE public\.future_care_interest_submissions ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON TABLE public\.future_care_interest_submissions FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /GRANT ALL ON TABLE public\.future_care_interest_submissions TO service_role/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.submit_future_care_interest[\s\S]*?TO anon, authenticated/);
  assert.match(migration, /privacy_consent_at timestamptz NOT NULL/);
  assert.match(migration, /care_level_consent_at timestamptz/);
  assert.match(migration, /pg_advisory_xact_lock/);
  assert.match(migration, /duplicate_submission/);
  assert.match(form, /p_care_level_consent/);
  assert.match(form, /p_honeypot/);
});

test('table contract contains no placement or availability records and prerequisites are documented', () => {
  const tableDefinition = migration.slice(
    migration.indexOf('CREATE TABLE IF NOT EXISTS public.future_care_interest_submissions'),
    migration.indexOf('CREATE INDEX IF NOT EXISTS future_care_interest_created_idx'),
  );
  assert.doesNotMatch(tableDefinition, /facility_id|organization_id|booking_id|match_status|availability/i);
  assert.match(prerequisites, /provider partnerships/i);
  assert.match(prerequisites, /operating process/i);
  assert.match(prerequisites, /rate limits/i);
  assert.match(view, /keine Buchung und begründet keinen Anspruch auf eine Leistung/);
});
