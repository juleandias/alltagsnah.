import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (path) => readFileSync(path, 'utf8');
const migration = read('supabase/migrations/20261202170000_provider_invoicing.sql');
const api = read('lib/invoice-api.ts');
const providerWorkspace = read('components/provider/invoices-workspace.tsx');
const familyInvoices = read('components/family/family-invoice-list.tsx');
const documentsPage = read('app/app/documents/page.tsx');
const pdf = read('lib/invoice-pdf.ts');

test('invoice reads are restricted to provider admins and authorized recipient families', () => {
  assert.match(migration, /ALTER TABLE public\.invoice_settings ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /ALTER TABLE public\.invoices ENABLE ROW LEVEL SECURITY/);
  assert.match(migration, /public\.is_org_admin\(organization_id\)/);
  assert.match(migration, /status <> 'draft' AND public\.can_access_recipient\(recipient_id\)/);
  assert.match(migration, /public\.can_access_recipient\(i\.recipient_id\)/);
  assert.match(migration, /REVOKE ALL ON public\.invoice_settings, public\.invoices, public\.invoice_lines/);
  assert.match(migration, /GRANT SELECT ON public\.invoice_settings, public\.invoices, public\.invoice_lines/);
  assert.doesNotMatch(migration, /GRANT (?:INSERT|UPDATE|DELETE) ON public\.(?:invoice_settings|invoices|invoice_lines)/);
});

test('invoice changes go through guarded RPCs using released records', () => {
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.create_invoice_draft\(p_service_record_ids uuid\[\]\)/);
  assert.match(migration, /sr\.status = 'released'/);
  assert.match(migration, /All records must belong to the same customer and provider/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS invoice_lines_service_record_unique/);
  assert.match(migration, /public\.is_org_admin\(v_invoice\.organization_id\)/);
  assert.match(migration, /IF v_invoice\.draft_reviewed_at IS NULL/);
  assert.match(migration, /CREATE OR REPLACE FUNCTION public\.mark_invoice_paid/);
  assert.doesNotMatch(api, /\.from\('invoices'\)\s*\.(?:insert|update|delete)/);
  assert.doesNotMatch(api, /\.from\('invoice_lines'\)\s*\.(?:insert|update|delete)/);
});

test('invoice totals are calculated on the server and issued PDFs use saved snapshots', () => {
  assert.match(migration, /WHEN 'hourly' THEN round/);
  assert.match(migration, /WHEN 'discount' THEN -round/);
  assert.match(migration, /Discounts cannot exceed the invoice subtotal/);
  assert.match(migration, /round\(v_net::numeric \* p_tax_rate_basis_points \/ 10000\)/);
  assert.match(migration, /next_invoice_sequence = next_invoice_sequence \+ 1/);
  assert.match(providerWorkspace, /Vorschau; die endgültigen Beträge berechnet der Server/);
  assert.match(pdf, /invoice\.status === 'draft'/);
  assert.match(pdf, /invoice\.provider_payment_details/);
  assert.match(pdf, /invoice\.recipient_name/);
  assert.match(pdf, /doc\.save\(/);
});

test('families can download invoices from their existing documents page', () => {
  assert.match(documentsPage, /<FamilyInvoiceList/);
  assert.match(familyInvoices, /loadFamilyInvoices/);
  assert.match(familyInvoices, /downloadInvoicePdf/);
  assert.match(api, /\.from\('invoices'\)[\s\S]*?\.neq\('status', 'draft'\)/);
});
