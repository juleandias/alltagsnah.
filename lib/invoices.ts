export type InvoiceStatus = 'draft' | 'issued' | 'paid';
export type InvoiceLineKind = 'hourly' | 'fixed' | 'additional' | 'discount';

export type InvoiceSettings = {
  organization_id: string;
  company_name: string;
  street: string;
  postal_code: string;
  city: string;
  email: string;
  phone: string;
  tax_number: string;
  vat_id: string;
  tax_rate_basis_points: number;
  tax_note: string;
  payment_details: string;
  payment_terms_days: number;
  invoice_prefix: string;
  next_invoice_sequence: number;
};

export type Invoice = {
  id: string;
  organization_id: string;
  recipient_id: string;
  invoice_number: string | null;
  status: InvoiceStatus;
  invoice_date: string | null;
  due_date: string | null;
  currency: 'EUR';
  recipient_name: string;
  recipient_street: string;
  recipient_postal_code: string;
  recipient_city: string;
  provider_name: string;
  provider_street: string;
  provider_postal_code: string;
  provider_city: string;
  provider_email: string;
  provider_phone: string;
  provider_tax_number: string;
  provider_vat_id: string;
  provider_payment_details: string;
  provider_tax_note: string;
  tax_rate_basis_points: number;
  net_total_cents: number;
  tax_total_cents: number;
  gross_total_cents: number;
  created_at: string;
  draft_reviewed_at: string | null;
  issued_at: string | null;
  paid_at: string | null;
};

export type InvoiceLine = {
  id: string;
  invoice_id: string;
  service_record_id: string | null;
  kind: InvoiceLineKind;
  description: string;
  quantity: number | string;
  unit: string;
  unit_price_cents: number | string;
  line_total_cents: number | string;
  recorded_duration_minutes: number | null;
  position: number;
};

export type InvoiceWithLines = Invoice & { invoice_lines: InvoiceLine[] };

export function formatEuro(cents: number | string | null | undefined) {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(cents ?? 0) / 100);
}

export function formatInvoiceDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('de-DE');
}

export function getInvoiceState(invoice: Pick<Invoice, 'status' | 'due_date'>, today = berlinToday()) {
  if (invoice.status === 'draft') return 'draft' as const;
  if (invoice.status === 'paid') return 'paid' as const;
  return invoice.due_date && invoice.due_date < today ? 'overdue' as const : 'outstanding' as const;
}

export function getInvoiceMonth() {
  return berlinToday().slice(0, 7);
}

export function invoiceStateLabel(state: ReturnType<typeof getInvoiceState>) {
  return {
    draft: 'Entwurf',
    issued: 'Ausgestellt',
    paid: 'Bezahlt',
    outstanding: 'Offen',
    overdue: 'Überfällig',
  }[state];
}

function berlinToday() {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date());
}
