import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { format } from 'date-fns';
import {
  filterProviderCalendarEntries,
  moveProviderCalendarDate,
  providerCalendarRange,
} from '../lib/provider-calendar.ts';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const conflictMigration = read('supabase/migrations/20261201130000_provider_appointment_conflicts.sql');
const unavailabilityMigration = read('supabase/migrations/20261202130000_helper_unavailability_periods.sql');
const calendarPage = read('app/provider/calendar/page.tsx');
const calendarUi = read('components/provider/calendar-view.tsx');
const scheduleDialog = read('components/provider/schedule-dialog.tsx');
const appointmentActions = read('components/provider/appointment-actions.tsx');

const entry = (id, values = {}) => ({
  id,
  booking_id: `booking-${id}`,
  starts_at: '2026-12-02T09:00:00.000Z',
  ends_at: '2026-12-02T10:00:00.000Z',
  status: 'assigned',
  helper_id: 'helper-1',
  helper_name: 'Anna',
  customer_id: 'customer-1',
  customer_name: 'Person A',
  customer_city: 'Rheine',
  service_id: 'service-1',
  service_name: 'Einkauf',
  ...values,
});

test('calendar ranges and navigation cover day, Monday-first week, and complete month grid', () => {
  const date = new Date(2026, 11, 2, 13, 30);
  const day = providerCalendarRange(date, 'day');
  const week = providerCalendarRange(date, 'week');
  const month = providerCalendarRange(date, 'month');

  assert.equal(format(day.start, 'yyyy-MM-dd'), '2026-12-02');
  assert.equal(format(day.end, 'yyyy-MM-dd'), '2026-12-03');
  assert.equal(format(week.start, 'yyyy-MM-dd'), '2026-11-30');
  assert.equal(format(week.end, 'yyyy-MM-dd'), '2026-12-07');
  assert.equal(format(month.start, 'yyyy-MM-dd'), '2026-11-30');
  assert.equal(format(month.end, 'yyyy-MM-dd'), '2027-01-04');
  assert.equal(format(moveProviderCalendarDate(date, 'day', 1), 'yyyy-MM-dd'), '2026-12-03');
  assert.equal(format(moveProviderCalendarDate(date, 'week', -1), 'yyyy-MM-dd'), '2026-11-25');
  assert.equal(format(moveProviderCalendarDate(date, 'month', 1), 'yyyy-MM-dd'), '2027-01-02');
});

test('calendar filters combine helper, customer, service, and appointment status', () => {
  const entries = [
    entry('1'),
    entry('2', { helper_id: 'helper-2', customer_id: 'customer-2', service_id: 'service-2', status: 'done' }),
    entry('3', { status: 'cancelled' }),
  ];
  assert.deepEqual(filterProviderCalendarEntries(entries, {
    helperId: '', customerId: '', serviceId: '', status: '',
  }).map((item) => item.id), ['1', '2', '3']);
  assert.deepEqual(filterProviderCalendarEntries(entries, {
    helperId: 'helper-1', customerId: 'customer-1', serviceId: 'service-1', status: 'assigned',
  }).map((item) => item.id), ['1']);
  assert.deepEqual(filterProviderCalendarEntries(entries, {
    helperId: '', customerId: '', serviceId: '', status: 'cancelled',
  }).map((item) => item.id), ['3']);
});

test('calendar queries and displays only the selected organization schedule and preserves actions', () => {
  assert.match(calendarPage, /\.from\('appointments'\)[\s\S]*?\.eq\('organization_id', orgId\)/);
  assert.match(calendarPage, /\.lt\('starts_at', range\.end\.toISOString\(\)\)/);
  assert.match(calendarPage, /\.gt\('ends_at', range\.start\.toISOString\(\)\)/);
  assert.match(calendarPage, /filterProviderCalendarEntries\(entries, filters\)/);
  assert.match(calendarUi, /day: 'Tag'/);
  assert.match(calendarUi, /week: 'Woche'/);
  assert.match(calendarUi, /month: 'Monat'/);
  assert.match(calendarUi, /helperId/);
  assert.match(calendarUi, /customerId/);
  assert.match(calendarUi, /serviceId/);
  assert.match(calendarUi, /status/);
  assert.match(calendarUi, /<HelperSelect/);
  assert.match(calendarUi, /<CancelAppointmentButton/);
  assert.match(calendarUi, /keine geprüften Routenregeln eingerichtet sind/);
  assert.doesNotMatch(calendarUi, /recipient_street|street_address|routing.?estimate/i);
});

test('database serializes scheduling and assignment checks before inserting or reassigning', () => {
  assert.equal((conflictMigration.match(/pg_advisory_xact_lock\(hashtextextended\(p_helper::text, 0\)\)/g) ?? []).length, 2);
  assert.equal((conflictMigration.match(/a\.starts_at < (?:p_ends|v_ends)[\s\S]*?a\.ends_at > (?:p_starts|v_starts)/g) ?? []).length, 2);
  assert.match(conflictMigration, /FROM public\.bookings[\s\S]*?FOR UPDATE/);
  assert.match(conflictMigration, /FROM public\.appointments[\s\S]*?FOR UPDATE/);
  assert.match(conflictMigration, /a\.id <> p_appointment/);
  assert.equal((conflictMigration.match(/public\.is_org_admin\(v_org\)/g) ?? []).length, 2);
  assert.equal((conflictMigration.match(/Helper already has an overlapping appointment/g) ?? []).length, 2);
  assert.equal((conflictMigration.match(/ERRCODE = '23P01'/g) ?? []).length, 2);
  assert.match(conflictMigration, /organization_id = v_org AND user_id = p_helper/);
  assert.match(conflictMigration, /GRANT EXECUTE ON FUNCTION public\.schedule_appointment[\s\S]*?TO authenticated/);
  assert.match(conflictMigration, /GRANT EXECUTE ON FUNCTION public\.assign_helper[\s\S]*?TO authenticated/);
});

test('manager-only unavailability is organization-scoped and blocks overlapping schedule or reassignment', () => {
  assert.match(unavailabilityMigration, /CREATE TABLE IF NOT EXISTS public\.helper_unavailability_periods/);
  assert.match(unavailabilityMigration, /organization_id uuid NOT NULL/);
  assert.match(unavailabilityMigration, /helper_id uuid NOT NULL/);
  assert.match(unavailabilityMigration, /ALTER TABLE public\.helper_unavailability_periods ENABLE ROW LEVEL SECURITY/);
  assert.match(unavailabilityMigration, /REVOKE ALL ON public\.helper_unavailability_periods FROM PUBLIC, anon, authenticated/);
  assert.match(unavailabilityMigration, /USING \(public\.is_org_admin\(organization_id\)\)/);
  assert.match(unavailabilityMigration, /organization_id = p_organization AND user_id = p_helper/);
  assert.match(unavailabilityMigration, /public\.is_org_admin\(p_organization\)/);
  assert.match(unavailabilityMigration, /CREATE OR REPLACE FUNCTION public\.delete_helper_unavailability/);
  assert.match(unavailabilityMigration, /REVOKE ALL ON FUNCTION public\.create_helper_unavailability[\s\S]*?FROM PUBLIC, anon, authenticated/);
  assert.match(unavailabilityMigration, /REVOKE ALL ON FUNCTION public\.delete_helper_unavailability[\s\S]*?FROM PUBLIC, anon, authenticated/);

  const create = unavailabilityMigration.match(/CREATE OR REPLACE FUNCTION public\.create_helper_unavailability[\s\S]*?\n\$\$;/)?.[0] ?? '';
  assert.match(create, /u\.organization_id = p_organization/);
  assert.match(create, /u\.helper_id = p_helper/);
  assert.match(create, /a\.organization_id = p_organization/);
  assert.match(create, /a\.starts_at < p_ends/);
  assert.match(create, /a\.ends_at > p_starts/);

  const schedule = unavailabilityMigration.match(/CREATE OR REPLACE FUNCTION public\.schedule_appointment[\s\S]*?\n\$\$;/)?.[0] ?? '';
  const assign = unavailabilityMigration.match(/CREATE OR REPLACE FUNCTION public\.assign_helper[\s\S]*?\n\$\$;/)?.[0] ?? '';
  for (const routine of [schedule, assign]) {
    assert.match(routine, /pg_advisory_xact_lock\(hashtextextended\(p_helper::text, 0\)\)/);
    assert.match(routine, /u\.organization_id = v_org/);
    assert.match(routine, /u\.helper_id = p_helper/);
    assert.match(routine, /u\.starts_at < (?:p_ends|v_ends)/);
    assert.match(routine, /u\.ends_at > (?:p_starts|v_starts)/);
    assert.match(routine, /ERRCODE = '23P01'/);
  }
  assert.match(unavailabilityMigration, /ERRCODE = '23P01'[\s\S]*?overlapping appointment/);
});

test('provider calendar loads, shows, adds and removes organization helper unavailability', () => {
  const query = calendarPage.match(/\.from\('helper_unavailability_periods'\)[\s\S]*?\.limit\(1000\)/)?.[0] ?? '';
  assert.match(query, /\.eq\('organization_id', orgId\)/);
  assert.match(query, /\.lt\('starts_at', range\.end\.toISOString\(\)\)/);
  assert.match(query, /\.gt\('ends_at', range\.start\.toISOString\(\)\)/);
  assert.match(calendarPage, /supabase\.rpc\('create_helper_unavailability'/);
  assert.match(calendarPage, /supabase\.rpc\('delete_helper_unavailability'/);
  assert.match(calendarPage, /unavailabilityReady/);
  assert.match(calendarUi, /Team-Abwesenheit eintragen/);
  assert.match(calendarUi, /Nicht verfügbar/);
  assert.match(calendarUi, /dayItems\.map/);
  assert.match(calendarUi, /onRemoveUnavailability/);
  assert.match(scheduleDialog, /bereits eingeplant oder abwesend/);
  assert.match(appointmentActions, /bereits eingeplant oder abwesend/);
});

test('collision responses are explained while recurring scheduling still reports partial success', () => {
  assert.match(scheduleDialog, /error\.code === '23P01'/);
  assert.match(scheduleDialog, /Ein weiterer Zeitraum ist bereits belegt oder als Abwesenheit eingetragen/);
  assert.match(appointmentActions, /error\.code === '23P01'/);
  assert.match(appointmentActions, /bereits eingeplant oder abwesend/);
  assert.match(scheduleDialog, /seriesDates\(date, booking\.frequency/);
});
