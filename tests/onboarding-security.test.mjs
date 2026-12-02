import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { documentScanLabel } from '../lib/document-security.ts';
import { EMPTY_ONBOARDING_VALUES, persistableOnboardingData } from '../lib/onboarding.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const migration = read('supabase/migrations/20261201120000_role_specific_onboarding.sql');
const login = read('app/(auth)/anmelden/page.tsx');
const registration = read('app/(auth)/registrieren/page.tsx');
const onboardingPage = read('app/onboarding/page.tsx');
const wizard = read('components/onboarding/onboarding-wizard.tsx');
const supabaseClient = read('lib/supabase.ts');
const authProvider = read('components/auth-provider.tsx');

test('draft payloads contain only fields for the selected role and never the team code', () => {
  const values = {
    ...EMPTY_ONBOARDING_VALUES,
    fullName: ' Ada Example ',
    phone: ' 0151 123456 ',
    providerName: 'Sensitive extra field',
    joinCode: 'TEAM1234',
  };

  assert.deepEqual(persistableOnboardingData('helper', values), {
    fullName: 'Ada Example',
    phone: '0151 123456',
    professionalStatus: '',
    businessName: '',
    otherStatusExplanation: '',
    serviceCategoryIds: '',
    skills: '',
    qualifications: '',
    servicePostalCode: '',
    serviceCity: '',
    serviceRadiusKm: '',
    availabilityDays: '',
    availabilityNotes: '',
    hourlyRate: '',
    pricingNotes: '',
  });
  assert.deepEqual(persistableOnboardingData('senior', values), {
    fullName: 'Ada Example',
    phone: '0151 123456',
    street: '',
    postalCode: '',
    city: '',
  });
  assert.equal(Object.hasOwn(persistableOnboardingData('provider', values), 'joinCode'), false);
  assert.equal(Object.hasOwn(persistableOnboardingData('family', values), 'providerName'), false);
  assert.doesNotMatch(migration, /providerStreet/);
  assert.match(migration, /left\(btrim\(coalesce\(v_data->>'providerDescription', ''\)\), 1200\),\s*'',/);
  const helperMigration = read('supabase/migrations/20261202150000_self_employed_helper_onboarding.sql');
  assert.match(helperMigration, /'fullName','phone','professionalStatus','businessName'/);
  assert.doesNotMatch(helperMigration, /'taxId'|'taxNumber'|'vatId'|'personalTaxId'/i);
});

test('draft reads and writes are account-scoped and client table access stays revoked', () => {
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.onboarding_drafts[\s\S]*?user_id uuid PRIMARY KEY REFERENCES auth\.users\(id\) ON DELETE CASCADE/);
  assert.match(migration, /REVOKE ALL ON public\.onboarding_drafts FROM PUBLIC, anon, authenticated/);
  assert.match(migration, /CREATE POLICY "Users read only their onboarding draft"[\s\S]*?user_id = auth\.uid\(\)/);
  assert.match(migration, /WHERE user_id = auth\.uid\(\)/);
  assert.match(migration, /WHERE user_id = v_uid\s+FOR UPDATE/);
  assert.match(migration, /current_account_type\(\)/);
  assert.match(migration, /onboarding_clean_data\(p_data, v_role\)/);
});

test('draft allowlists reject unknown role fields and preserve only server-owned onboarding state', () => {
  assert.match(migration, /WHEN 'helper' THEN ARRAY\['fullName','phone'\]/);
  assert.match(migration, /WHEN 'family' THEN ARRAY\['fullName','phone','recipientName','recipientCity'\]/);
  assert.match(migration, /Field not allowed for this account type/);
  assert.match(migration, /IF NOT \(v_key = ANY\(v_allowed\)\)/);
  assert.match(migration, /status = 'completed'[\s\S]*?draft_data = '\{\}'::jsonb/);
  assert.doesNotMatch(migration, /'taxId'|'dateOfBirth'|'medicalHistory'/i);
});

test('completion reuses existing role gates and keeps provider approval pending', () => {
  assert.match(migration, /public\.senior_setup_self\(/);
  assert.match(migration, /public\.join_organization\(v_join_code\)/);
  assert.match(migration, /public\.create_organization\(/);
  assert.match(migration, /public\.log_audit\([\s\S]*?'onboarding\.completed'/);
  assert.match(migration, /CREATE TRIGGER on_auth_user_create_onboarding_draft[\s\S]*?AFTER INSERT ON auth\.users/);
  assert.match(login, /my_onboarding_draft/);
  assert.match(login, /my_admin_status/);
  assert.match(registration, /router\.replace\('\/onboarding'\)/);
  assert.match(onboardingPage, /save_my_onboarding_draft/);
  assert.match(onboardingPage, /complete_my_onboarding/);
  assert.match(onboardingPage, /persistableOnboardingData\(role, values\)/);
  assert.match(onboardingPage, /joinCode: ''/);
  assert.match(wizard, /const skipJoinCode = async \(\) =>/);
  assert.match(wizard, /onSave\(\{ \.\.\.values, joinCode: '' \}, 2\)/);
});

test('document UI reports unconfigured scans without describing files as malware-free', () => {
  assert.equal(documentScanLabel('available', 'not_configured'), 'Keine Virenprüfung durchgeführt');
  assert.equal(documentScanLabel('available', 'clean'), 'Virenprüfung erfolgreich');
  assert.equal(documentScanLabel('quarantined', 'pending'), 'Noch nicht freigegeben');
  assert.equal(documentScanLabel('rejected', 'infected'), 'Virenprüfung hat Schadsoftware erkannt');
  const vault = read('components/family/document-vault.tsx');
  assert.match(vault, /malware_scan_status/);
  assert.match(vault, /Virenprüfung war nicht konfiguriert und wurde nicht durchgeführt/);
  assert.doesNotMatch(vault, /virenfrei|malware-free/i);
});

test('missing Supabase config keeps pages renderable and account actions disabled', () => {
  assert.match(supabaseClient, /export const supabaseConfigured = Boolean/);
  assert.match(supabaseClient, /SUPABASE_NOT_CONFIGURED/);
  assert.match(authProvider, /useState\(hasSupabaseConfig\)/);
  assert.match(authProvider, /if \(!hasSupabaseConfig\) \{\s*return \(\) => \{\s*active = false/s);
  assert.match(login, /disabled=\{busy \|\| !supabaseConfigured\}/);
  assert.match(registration, /disabled=\{busy \|\| !supabaseConfigured\}/);
});
