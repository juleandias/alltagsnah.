import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  HELPER_DOCUMENT_STATUS_LABELS,
  HELPER_ONBOARDING_STEPS,
  HELPER_STATUS_OPTIONS,
  helperMissingFields,
  helperStepErrors,
  selectedHelperCategories,
  selectedHelperDays,
} from '../lib/helper-onboarding.ts';
import { EMPTY_ONBOARDING_VALUES, persistableOnboardingData } from '../lib/onboarding.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const migration = read('supabase/migrations/20261202150000_self_employed_helper_onboarding.sql');
const wizard = read('components/onboarding/helper-onboarding-wizard.tsx');

function completeValues(overrides = {}) {
  return {
    ...EMPTY_ONBOARDING_VALUES,
    fullName: 'Ada Example',
    phone: '0151 123456',
    professionalStatus: 'self_employed',
    serviceCategoryIds: '0afeb28d-1212-4c66-a102-e773258d2e27',
    servicePostalCode: '48431',
    serviceCity: 'Rheine',
    serviceRadiusKm: '15',
    availabilityDays: 'mon,wed,fri',
    hourlyRate: '25.50',
    ...overrides,
  };
}

test('helper onboarding has the requested eleven distinct steps and status options', () => {
  assert.equal(HELPER_ONBOARDING_STEPS.length, 11);
  assert.deepEqual(
    HELPER_STATUS_OPTIONS.map((item) => item.value),
    ['self_employed', 'sole_trader', 'freelancer', 'provider_employee', 'volunteer', 'other'],
  );
  assert.match(wizard, /HELPER_DOCUMENT_STATUS_LABELS|HelperDocumentChecklist/);
  assert.match(wizard, /Zwischenstand speichern/);
  assert.match(wizard, /Absenden & prüfen lassen/);
});

test('conditional business and team fields validate only for the selected status', () => {
  const soleTrader = completeValues({ professionalStatus: 'sole_trader', businessName: '' });
  assert.ok(helperStepErrors(soleTrader, 2).businessName);
  assert.deepEqual(helperStepErrors({ ...soleTrader, businessName: 'Beispielbetrieb' }, 2), {});

  const other = completeValues({ professionalStatus: 'other', otherStatusExplanation: '' });
  assert.ok(helperStepErrors(other, 2).otherStatusExplanation);

  const employee = completeValues({ professionalStatus: 'provider_employee', joinCode: 'BAD CODE' });
  assert.ok(helperStepErrors(employee, 2).joinCode);

  const volunteer = completeValues({ professionalStatus: 'volunteer', hourlyRate: '' });
  assert.deepEqual(helperStepErrors(volunteer, 8), {});
});

test('required service, location, availability, and pricing fields have clear client validation', () => {
  const incomplete = completeValues({
    serviceCategoryIds: '',
    servicePostalCode: '123',
    serviceCity: '',
    serviceRadiusKm: '0',
    availabilityDays: '',
    hourlyRate: '',
  });
  assert.ok(helperStepErrors(incomplete, 3).serviceCategoryIds);
  assert.ok(helperStepErrors(incomplete, 6).servicePostalCode);
  assert.ok(helperStepErrors(incomplete, 6).serviceCity);
  assert.ok(helperStepErrors(incomplete, 6).serviceRadiusKm);
  assert.ok(helperStepErrors(incomplete, 7).availabilityDays);
  assert.ok(helperStepErrors(incomplete, 8).hourlyRate);
  assert.equal(helperMissingFields(incomplete).length, 6);
  assert.deepEqual(selectedHelperCategories('a,b'), ['a', 'b']);
  assert.deepEqual(selectedHelperDays('mon,fri'), ['mon', 'fri']);
});

test('draft data is role-allowlisted and never includes tax identifiers or team codes', () => {
  const values = {
    ...completeValues(),
    joinCode: 'TEAM1234',
    taxId: 'should never persist',
    taxNumber: 'should never persist',
    vatId: 'should never persist',
  };
  const persisted = persistableOnboardingData('helper', values);
  assert.equal(Object.hasOwn(persisted, 'joinCode'), false);
  assert.equal(Object.hasOwn(persisted, 'taxId'), false);
  assert.equal(Object.hasOwn(persisted, 'taxNumber'), false);
  assert.equal(Object.hasOwn(persisted, 'vatId'), false);
  assert.equal(persisted.serviceCategoryIds, completeValues().serviceCategoryIds);
  assert.match(wizard, /persönlichen Steuer-ID, Ihrer Steuernummer oder Ihrer Umsatzsteuer-Identifikationsnummer/);
  assert.doesNotMatch(migration, /'taxId'|'taxNumber'|'vatId'|'personalTaxId'/i);
});

test('private document storage is helper-scoped and admin review is audited', () => {
  assert.match(migration, /helper_id uuid REFERENCES public\.profiles\(id\)/);
  assert.match(migration, /CHECK \(\(recipient_id IS NOT NULL\) <> \(helper_id IS NOT NULL\)\)/);
  assert.match(migration, /public\.can_manage_helper_document_path\(name\)/);
  assert.match(migration, /d\.status = 'available'/);
  assert.match(migration, /IF NOT public\.is_platform_admin\(\) THEN RAISE EXCEPTION 'Not authorized'; END IF;/);
  assert.match(migration, /helper\.document_reviewed/);
  assert.match(migration, /helper\.profile_reviewed/);
  assert.match(migration, /review_status IN \('uploaded', 'under_review', 'verified', 'rejected', 'replacement_required'\)/);
  assert.deepEqual(
    Object.keys(HELPER_DOCUMENT_STATUS_LABELS).sort(),
    ['expired', 'missing', 'rejected', 'replacement_required', 'required', 'under_review', 'uploaded', 'verified'].sort(),
  );
});

test('public helper records are approved-only and exclude private free text and contact details', () => {
  const publicStart = migration.indexOf('CREATE OR REPLACE FUNCTION public.get_public_helper_profiles()');
  const publicEnd = migration.indexOf('REVOKE EXECUTE ON FUNCTION public.get_public_helper_profiles()', publicStart);
  const publicFunction = migration.slice(publicStart, publicEnd);
  assert.match(publicFunction, /h\.profile_status = 'approved'/);
  assert.match(publicFunction, /public\.helper_profile_is_complete\(h\.user_id\)/);
  assert.match(publicFunction, /qualification_verified/);
  assert.match(publicFunction, /insurance_reviewed/);
  assert.match(publicFunction, /platform_approved/);
  assert.doesNotMatch(publicFunction, /p\.phone|h\.skills|h\.qualifications|h\.business_name|service_postal_code/);
});

test('existing helpers can reopen only an absent, rejected, or change-requested professional profile', () => {
  assert.match(migration, /public\.restart_my_helper_professional_onboarding\(\)/);
  assert.match(migration, /profile_status NOT IN \('changes_requested','rejected'\)/);
  assert.match(migration, /'professionalStatus', v_profile\.professional_status/);
  assert.match(migration, /'serviceCategoryIds', coalesce\(array_to_string\(v_profile\.service_category_ids, ','\), ''\)/);
  assert.match(migration, /helper\.professional_onboarding_reopened/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.restart_my_helper_professional_onboarding\(\) TO authenticated/);
});
