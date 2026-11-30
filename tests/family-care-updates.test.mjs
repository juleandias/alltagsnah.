import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(path, 'utf8');

const migration = read('supabase/migrations/20261201100000_family_booking_change_requests.sql');
const appointments = read('app/app/appointments/page.tsx');
const familyBooking = read('app/app/bookings/[id]/page.tsx');
const familyChangeRequests = read('components/family/booking-change-requests.tsx');
const providerChangeRequest = read('components/provider/booking-change-request-card.tsx');
const documents = read('components/family/document-vault.tsx');
const familyReceipts = read('components/family/neighborhood-receipts.tsx');
const familyRecordSelect = read('components/booking-details.tsx');

test('change requests are persisted with recipient and provider RLS, but no direct writes', () => {
  assert.match(migration, /ALTER TABLE public\.booking_change_requests ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /REVOKE ALL ON public\.booking_change_requests FROM anon, authenticated/);
  assert.match(migration, /GRANT SELECT ON public\.booking_change_requests TO authenticated/);
  assert.match(migration, /public\.can_access_recipient\(recipient_id\)\s+OR public\.is_org_admin\(organization_id\)/);

  const create = migration.match(/CREATE OR REPLACE FUNCTION public\.create_booking_change_request[\s\S]*?\n\$\$;/)?.[0] ?? '';
  assert.match(create, /public\.can_manage_recipient\(v_booking\.recipient_id\)/);
  assert.match(create, /v_booking\.status NOT IN \('requested','confirmed'\)/);
  assert.match(create, /v_booking\.frequency = 'once'/);

  const respond = migration.match(/CREATE OR REPLACE FUNCTION public\.respond_to_booking_change_request[\s\S]*?\n\$\$;/)?.[0] ?? '';
  assert.match(respond, /public\.is_org_admin\(v_request\.organization_id\)/);
  assert.match(respond, /v_request\.status <> 'open'/);
  assert.match(respond, /SET status = 'responded'/);
});

test('families submit change requests through the checked RPC and providers answer through a checked RPC', () => {
  assert.match(familyBooking, /can_manage_recipient/);
  assert.match(familyBooking, /<BookingChangeRequests/);
  assert.match(familyChangeRequests, /supabase\.rpc\('create_booking_change_request'/);
  assert.doesNotMatch(familyChangeRequests, /from\('booking_change_requests'\)\.(insert|update|delete)/);
  assert.match(providerChangeRequest, /supabase\.rpc\('respond_to_booking_change_request'/);
  assert.doesNotMatch(providerChangeRequest, /from\('booking_change_requests'\)\.(insert|update|delete)/);
});

test('family appointment views use released services and omit provider-only record fields', () => {
  assert.match(appointments, /from\('service_records'\)[\s\S]*?\.eq\('status', 'released'\)/);
  assert.match(appointments, /fetchRecipientRefs\(userId\)/);
  assert.match(familyRecordSelect, /FAMILY_RECORD_SELECT/);
  assert.match(familyRecordSelect, /id, appointment_id, helper_id, started_at, ended_at, tasks, status, released_at/);
  assert.doesNotMatch(familyRecordSelect.match(/export const FAMILY_RECORD_SELECT =([\s\S]*?);/)?.[1] ?? '', /provider_comment|notes/);
});

test('family invoices and neighborhood receipts use existing private access paths', () => {
  assert.match(documents, /invoice: 'Rechnung'/);
  assert.match(documents, /from\('documents'\)\.select/);
  assert.match(familyReceipts, /from\('neighborhood_assistance_records'\)/);
  assert.match(familyReceipts, /from\('neighborhood_assistance_documents'\)/);
  assert.match(familyReceipts, /createSignedUrl\(document\.storage_path, 60/);
  assert.match(familyReceipts, /keine Erstattungszusage/i);
});
