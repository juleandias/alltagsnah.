import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');

const migration = read('supabase/migrations/20261130230000_neighborhood_assistance.sql');
const page = read('app/app/neighborhood-help/page.tsx');
const adminPage = read('app/admin/neighborhood-assistance/page.tsx');
const verifier = read('supabase/functions/neighborhood-document-verify/index.ts');
const types = read('lib/types.ts');

test('state configuration defaults every state to unconfigured and seeds only NRW rules', () => {
  assert.match(migration, /configuration_status text NOT NULL DEFAULT 'not_configured'/);
  assert.match(migration, /supported_person_count_limit": null/);
  assert.match(migration, /'DE-NW','Nordrhein-Westfalen','configured'/);
  assert.match(migration, /'DE-BY','Bayern','not_configured'/);
  assert.match(migration, /'DE-BW','Baden-Württemberg','not_configured'/);
  assert.match(migration, /'DE-TH','Thüringen','not_configured'/);
  assert.match(migration, /19022026-anerkennungs-und-foerderungsverordnung-anfoevo/);
  assert.match(migration, /mags\.nrw\/startseite\/pflege-und-alter/);
  assert.match(page, /Regeln nicht hinterlegt/);
  assert.match(page, /wird nicht das NRW-Regelwerk angewendet/);
});

test('application fields stay limited to declarations, training, count, and evidence metadata', () => {
  const application = migration.slice(
    migration.indexOf('CREATE TABLE IF NOT EXISTS public.neighborhood_volunteer_applications'),
    migration.indexOf('CREATE INDEX IF NOT EXISTS neighborhood_applications_recipient_idx'),
  );
  for (const field of [
    'volunteer_declared', 'related_within_second_degree', 'same_household',
    'is_registered_caregiver', 'training_path', 'training_confirmed',
    'insurer_data_match_consent', 'supported_person_count',
  ]) assert.ok(application.includes(field), `missing eligibility field: ${field}`);
  assert.doesNotMatch(application, /birthdate|insurance_number|diagnosis|medical_notes/i);
  assert.match(migration, /mime_type text NOT NULL CHECK \(mime_type IN \('application\/pdf','image\/jpeg','image\/png'\)\)/);
});

test('private access is limited to volunteers, recipient parties, or platform admins', () => {
  assert.match(migration, /CREATE POLICY "Volunteer and recipient parties read neighborhood applications"[\s\S]*?volunteer_id = auth\.uid\(\) OR public\.can_access_recipient\(recipient_id\) OR public\.is_platform_admin\(\)/);
  assert.match(migration, /CREATE POLICY "Parties read neighborhood assistance records"[\s\S]*?public\.is_neighborhood_application_party\(application_id\)/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.is_neighborhood_document_party[\s\S]*?d\.uploaded_by = auth\.uid\(\)[\s\S]*?d\.record_id IS NOT NULL AND public\.can_access_recipient/);
  assert.match(migration, /CREATE POLICY "Parties read neighborhood assistance documents"[\s\S]*?public\.is_neighborhood_document_party\(id\)/);
  assert.match(migration, /CREATE POLICY "neighborhood_assistance_upload_own"[\s\S]*?public\.can_upload_neighborhood_assistance_path\(name\)/);
  assert.match(migration, /CREATE POLICY "neighborhood_assistance_read_registered"[\s\S]*?public\.is_neighborhood_document_party\(d\.id\)/);
  assert.match(migration, /status text NOT NULL DEFAULT 'quarantined'/);
  assert.match(migration, /AND d\.status = 'available'/);
  assert.match(verifier, /doc\.uploaded_by !== userData\.user\.id/);
  assert.match(verifier, /checkContent\(bytes, doc\.mime_type\)/);
  assert.match(page, /neighborhood-document-verify/);
  assert.match(migration, /REVOKE ALL ON public\.neighborhood_volunteer_applications FROM anon, authenticated/);
  assert.match(migration, /REVOKE ALL ON public\.neighborhood_assistance_records FROM anon, authenticated/);
});

test('platform review is privileged and separate from insurer confirmation', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.admin_review_neighborhood_application/);
  assert.match(migration, /IF NOT public\.is_platform_admin\(\) THEN RAISE EXCEPTION 'Not authorized'/);
  assert.match(migration, /review_status text NOT NULL DEFAULT 'pending'/);
  assert.match(migration, /insurer_confirmation_status text NOT NULL DEFAULT 'pending'/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.report_neighborhood_insurer_status/);
  assert.match(migration, /Declarations cannot change after help is recorded/);
  assert.match(adminPage, /Prüfung dokumentieren/);
  assert.match(page, /stammt von Ihnen und wurde nicht durch die Plattform bei der Pflegekasse geprüft/);
  assert.match(adminPage, /ersetzt weder eine Anerkennung noch die Entscheidung der Pflegekasse/);
});

test('completed-help export includes supporting files and no reimbursement guarantee', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.record_neighborhood_assistance/);
  assert.match(page, /Erfasste Auslagen/);
  assert.match(page, /keine Zusage zur Erstattung/);
  assert.match(page, /zip\.file\(archiveFile, data\)/);
  assert.match(page, /nachbarschaftshilfe-\$\{record\.activity_date\}\.zip/);
  assert.match(page, /Keine Anbieterbuchung, keine Rechnung/);
  assert.match(page, /Die Plattform übermittelt diese Angaben nicht/);
  assert.match(page, /disabled=\{currentRecords\.length > 0\}/);
  assert.match(types, /export type NeighborhoodAssistanceRecord/);
  assert.match(types, /export type NeighborhoodAssistanceRule/);
});
