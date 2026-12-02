import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const authProvider = read('components/auth-provider.tsx');
const areaGuard = read('components/area-guard.tsx');
const access = read('lib/access.ts');
const confirmPage = read('app/(auth)/anmelden/bestaetigen/page.tsx');
const settings = read('components/account/mfa-settings.tsx');
const challenge = read('components/account/mfa-challenge.tsx');
const recoveryPanel = read('components/account/recovery-codes-panel.tsx');
const recoveryFunction = read('supabase/functions/mfa-recovery/index.ts');
const recoveryMigration = read('supabase/migrations/20261121215140_mfa_recovery_codes_and_profile_photos.sql');
const enforcementMigration = read('supabase/migrations/20261121222049_enforce_mfa_on_every_api_request.sql');
const replayMigration = read('supabase/migrations/20261121225122_mfa_replay_and_bruteforce_protection.sql');

test('accounts with a verified factor do not load role data before the second factor', () => {
  assert.match(authProvider, /getAuthenticatorAssuranceLevel\(\)/);
  assert.match(authProvider, /aal\.nextLevel === 'aal2' && aal\.currentLevel !== 'aal2'/);
  const pendingBranch = authProvider.match(/if \(pending\) \{([\s\S]*?)\n    \}/)?.[1] ?? '';
  assert.match(pendingBranch, /setProfile\(null\)/);
  assert.match(pendingBranch, /setMemberships\(\[\]\)/);
  assert.match(areaGuard, /else if \(mfaPending\)[\s\S]*?\/anmelden\/bestaetigen\?next=/);
});

test('successful login returns to a safe requested route for the correct account area', () => {
  assert.match(access, /value\.startsWith\('\/'\) && !value\.startsWith\('\/\/'\) && !value\.startsWith\('\/\\\\'\)/);
  assert.match(access, /area === null \|\| area === 'admin' \|\| accountMayEnter\(area, type\)/);
  assert.match(confirmPage, /mfaPending && <MfaChallenge/);
  assert.match(confirmPage, /landingPathFor\(profile\.account_type, next\)/);
  assert.match(confirmPage, /\$\{settingsPathFor\(profile\.account_type\)\}#sicherheit/);
});

test('first-time authenticator enrollment verifies TOTP before enabling MFA', () => {
  assert.match(settings, /mfa\.enroll\(\{ factorType: 'totp'/);
  assert.match(settings, /mfa\.challengeAndVerify\(\{ factorId: enrollment\.factorId, code \}\)/);
  assert.match(settings, /await refresh\(\);[\s\S]*?generateCodes\(false\)/);
  assert.match(settings, /if \(!codesGenerated\)[\s\S]*?setStep\('idle'\)[\s\S]*?await load\(\)/);
  assert.match(settings, /toast\.warning\('Die Zwei-Faktor-Anmeldung ist eingeschaltet, aber Wiederherstellungscodes konnten nicht erstellt werden/);
});

test('recovery codes are generated once, shown for saving, hashed, and rate limited', () => {
  assert.match(settings, /rpc\('generate_mfa_recovery_codes'\)/);
  assert.match(recoveryPanel, /codes\.join\('\\n'\)/);
  assert.match(recoveryPanel, /nur jetzt sichtbar/i);
  assert.match(recoveryMigration, /extensions\.crypt\(v_raw, extensions\.gen_salt\('bf'/);
  assert.match(recoveryMigration, /used_at IS NULL/);
  assert.match(recoveryMigration, /Too many attempts/);
  assert.match(recoveryMigration, /GRANT EXECUTE ON FUNCTION public\.consume_mfa_recovery_code\(uuid, text\) TO service_role/);
});

test('recovery authenticates the caller before consuming a code and removes only their factors', () => {
  assert.match(challenge, /functions\.invoke\('mfa-recovery', \{ body: \{ code \} \}\)/);
  assert.match(challenge, /refreshSession\(\)/);
  assert.match(recoveryFunction, /userClient\.auth\.getUser\(\)/);
  assert.match(recoveryFunction, /admin\.rpc\(\"consume_mfa_recovery_code\"/);
  assert.match(recoveryFunction, /deleteFactor\(\{ id: factor\.id, userId \}\)/);
  assert.match(recoveryFunction, /limited \? 429 : 500/);
});

test('the Data API enforces MFA and rejects replayed or repeatedly guessed codes', () => {
  assert.match(enforcementMigration, /ALTER ROLE authenticator SET pgrst\.db_pre_request = 'public\.enforce_mfa_on_request'/);
  assert.match(enforcementMigration, /IF NOT public\.mfa_satisfied\(\)[\s\S]*?ERRCODE = '42501'/);
  assert.match(replayMigration, /RETURN 'reused_code'/);
  assert.match(replayMigration, /RETURN 'too_many_attempts'/);
  assert.match(replayMigration, /mfa_session_block_reason\(\) IS NULL/);
});
