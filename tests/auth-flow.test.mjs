import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const authProvider = read('components/auth-provider.tsx');
const signUp = read('app/(auth)/registrieren/page.tsx');
const signIn = read('app/(auth)/anmelden/page.tsx');
const coreMigration = read('supabase/migrations/20261121101308_create_core_platform_schema.sql');
const onboardingMigration = read('supabase/migrations/20261201120000_role_specific_onboarding.sql');
const backfillMigration = read('supabase/migrations/20261201140000_backfill_pre_schema_auth_accounts.sql');

test('auth state notifications defer Supabase data requests until after the auth callback returns', () => {
  const callbackStart = authProvider.indexOf('supabase.auth.onAuthStateChange');
  const callbackEnd = authProvider.indexOf('unsubscribe = () => sub.subscription.unsubscribe()', callbackStart);
  assert.notEqual(callbackStart, -1);
  assert.notEqual(callbackEnd, -1);
  const callback = authProvider.slice(callbackStart, callbackEnd);
  assert.match(callback, /window\.setTimeout\(\(\) => \{[\s\S]*?loadUserData\(next\)/);
  assert.doesNotMatch(callback, /await\s+loadUserData\(next\)/);
});

test('registration metadata creates profiles and onboarding drafts, including safe recovery of earlier accounts', () => {
  assert.match(signUp, /options: \{ data: \{ full_name: fullName\.trim\(\), account_type: type \}/);
  assert.match(coreMigration, /CREATE TRIGGER on_auth_user_created AFTER INSERT ON auth\.users/);
  assert.match(onboardingMigration, /CREATE TRIGGER on_auth_user_create_onboarding_draft/);
  assert.match(backfillMigration, /WHERE NOT EXISTS \([\s\S]*?public\.profiles p[\s\S]*?p\.id = u\.id/);
  assert.match(backfillMigration, /ON CONFLICT \(id\) DO NOTHING/);
  assert.match(backfillMigration, /ON CONFLICT \(user_id\) DO NOTHING/);
  assert.match(backfillMigration, /'family', 'provider', 'helper', 'senior'/);
});

test('registration and login explain when Supabase email authentication is disabled', () => {
  assert.match(signUp, /err\.code === 'email_provider_disabled' \|\| err\.code === 'signup_disabled'/);
  assert.match(signUp, /E-Mail-Registrierung ist für dieses Projekt derzeit nicht aktiviert/);
  assert.match(signIn, /err\.code === 'email_provider_disabled' \|\| err\.code === 'signup_disabled'/);
  assert.match(signIn, /E-Mail-Anmeldung ist für dieses Projekt derzeit nicht aktiviert/);
});
