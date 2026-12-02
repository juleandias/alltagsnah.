import { supabase } from '@/lib/supabase';
import type { Invoice, InvoiceLine, InvoiceSettings, InvoiceWithLines } from '@/lib/invoices';

export type InvoiceSettingsInput = Omit<InvoiceSettings, 'organization_id'>;

export type InvoiceDraftLineInput = Pick<
  InvoiceLine,
  'kind' | 'description' | 'quantity' | 'unit' | 'unit_price_cents' | 'service_record_id'
>;

export type InvoiceCustomerAddress = {
  name: string;
  street: string;
  postalCode: string;
  city: string;
};

export type InvoiceServiceRecord = {
  id: string;
  started_at: string;
  ended_at: string;
  tasks: string[];
  notes: string;
  appointments: {
    starts_at: string;
    bookings: {
      preferred_date: string;
      care_recipients: { id: string; full_name: string } | null;
      service_categories: { name: string } | null;
    } | null;
  } | null;
};

export type ProviderInvoiceRow = InvoiceWithLines & {
  care_recipients: { full_name: string } | null;
};

function throwIfError(error: { message: string } | null) {
  if (!error) return;
  const translations: Array<[RegExp, string]> = [
    [/No configured hourly rate exists/i, 'Für diese Leistung ist noch kein Stundensatz hinterlegt. Prüfen Sie die Leistungseinstellungen.'],
    [/Select between 1 and 20 released service records/i, 'Wählen Sie zwischen einem und zwanzig freigegebenen Leistungsnachweisen aus.'],
    [/Duplicate service record/i, 'Ein Leistungsnachweis wurde mehrfach ausgewählt.'],
    [/same customer and provider/i, 'Eine Rechnung kann nur Nachweise derselben Familie und desselben Anbieters enthalten.'],
    [/already reserved by an invoice/i, 'Mindestens ein Nachweis ist bereits einem Rechnungsentwurf zugeordnet.'],
    [/Complete provider invoice details/i, 'Ergänzen Sie zuerst die vollständigen Rechnungsangaben Ihres Anbieters.'],
    [/Complete the customer billing address/i, 'Ergänzen Sie zuerst die Rechnungsanschrift der Familie.'],
    [/Review and save the invoice draft/i, 'Prüfen und speichern Sie den Rechnungsentwurf, bevor Sie ihn ausstellen.'],
    [/Discounts cannot exceed/i, 'Der Nachlass darf die Zwischensumme nicht überschreiten.'],
    [/Invoice sequence must be greater/i, 'Die nächste Rechnungsnummer muss nach der zuletzt ausgestellten Nummer liegen.'],
    [/Invoice sequence exhausted/i, 'Der Nummernkreis ist ausgeschöpft. Legen Sie in den Rechnungseinstellungen eine neue Nummer fest.'],
    [/Invalid invoice settings/i, 'Bitte prüfen Sie die Rechnungseinstellungen und ihre zulässigen Werte.'],
    [/Invalid invoice line|Invalid invoice draft/i, 'Bitte prüfen Sie die Rechnungspositionen und die Rechnungsanschrift.'],
    [/Draft invoice not found|Issued invoice not found/i, 'Der Rechnungsstatus hat sich geändert. Laden Sie die Übersicht neu.'],
    [/Invoice needs at least one valid line/i, 'Zum Ausstellen benötigt die Rechnung mindestens eine gültige Position.'],
  ];
  const localized = translations.find(([pattern]) => pattern.test(error.message))?.[1];
  throw new Error(localized ?? 'Der Rechnungsvorgang konnte nicht abgeschlossen werden. Prüfen Sie die Verbindung und versuchen Sie es erneut.');
}

export async function loadInvoiceSettings(organizationId: string): Promise<InvoiceSettingsInput> {
  const { data, error } = await supabase
    .from('invoice_settings')
    .select('*')
    .eq('organization_id', organizationId)
    .maybeSingle();
  throwIfError(error);
  if (data) return data as InvoiceSettingsInput;

  const organization = await supabase
    .from('organizations')
    .select('name, street, postal_code, city, email, phone')
    .eq('id', organizationId)
    .maybeSingle();
  throwIfError(organization.error);
  if (!organization.data) throw new Error('Anbieterprofil konnte nicht geladen werden.');
  return {
    company_name: organization.data.name,
    street: organization.data.street,
    postal_code: organization.data.postal_code,
    city: organization.data.city,
    email: organization.data.email,
    phone: organization.data.phone,
    tax_number: '',
    vat_id: '',
    tax_rate_basis_points: 0,
    tax_note: '',
    payment_details: '',
    payment_terms_days: 14,
    invoice_prefix: 'INV',
    next_invoice_sequence: 1,
  };
}

export async function saveInvoiceSettings(organizationId: string, settings: InvoiceSettingsInput) {
  const { data, error } = await supabase.rpc('save_invoice_settings', {
    p_organization_id: organizationId,
    p_settings: settings,
  });
  throwIfError(error);
  if (!data) throw new Error('Rechnungseinstellungen wurden nicht gespeichert.');
  return data as InvoiceSettings;
}

export async function loadProviderInvoices(organizationId: string): Promise<ProviderInvoiceRow[]> {
  const { data, error } = await supabase
    .from('invoices')
    .select('*, care_recipients(full_name), invoice_lines(*)')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });
  throwIfError(error);
  return (data ?? []) as unknown as ProviderInvoiceRow[];
}

export async function loadInvoiceReadyRecords(organizationId: string): Promise<InvoiceServiceRecord[]> {
  const [records, reserved] = await Promise.all([
    supabase
      .from('service_records')
      .select('id, started_at, ended_at, tasks, notes, appointments(starts_at, bookings(preferred_date, care_recipients(id, full_name), service_categories(name)))')
      .eq('organization_id', organizationId)
      .eq('status', 'released')
      .order('started_at', { ascending: false }),
    supabase
      .from('invoice_lines')
      .select('service_record_id')
      .not('service_record_id', 'is', null),
  ]);
  throwIfError(records.error);
  throwIfError(reserved.error);
  const reservedIds = new Set((reserved.data ?? []).map((row) => row.service_record_id).filter(Boolean));
  return ((records.data ?? []) as unknown as InvoiceServiceRecord[]).filter((record) => !reservedIds.has(record.id));
}

export async function loadFamilyInvoices(): Promise<InvoiceWithLines[]> {
  const { data, error } = await supabase
    .from('invoices')
    .select('*, invoice_lines(*)')
    .neq('status', 'draft')
    .order('invoice_date', { ascending: false });
  throwIfError(error);
  return (data ?? []) as unknown as InvoiceWithLines[];
}

export async function createInvoiceDraft(serviceRecordIds: string[]): Promise<string> {
  const { data, error } = await supabase.rpc('create_invoice_draft', {
    p_service_record_ids: serviceRecordIds,
  });
  throwIfError(error);
  if (typeof data !== 'string') throw new Error('Rechnungsentwurf konnte nicht erstellt werden.');
  return data;
}

export async function saveInvoiceDraft(
  invoiceId: string,
  lines: InvoiceDraftLineInput[],
  customer: InvoiceCustomerAddress,
  taxRateBasisPoints: number,
): Promise<Invoice> {
  const { data, error } = await supabase.rpc('save_invoice_draft', {
    p_invoice_id: invoiceId,
    p_lines: lines,
    p_recipient_name: customer.name,
    p_recipient_street: customer.street,
    p_recipient_postal_code: customer.postalCode,
    p_recipient_city: customer.city,
    p_tax_rate_basis_points: taxRateBasisPoints,
  });
  throwIfError(error);
  if (!data) throw new Error('Rechnungsentwurf konnte nicht gespeichert werden.');
  return data as Invoice;
}

export async function deleteInvoiceDraft(invoiceId: string) {
  const { error } = await supabase.rpc('delete_invoice_draft', { p_invoice_id: invoiceId });
  throwIfError(error);
}

export async function issueInvoice(invoiceId: string): Promise<Invoice> {
  const { data, error } = await supabase.rpc('issue_invoice', { p_invoice_id: invoiceId });
  throwIfError(error);
  if (!data) throw new Error('Rechnung konnte nicht ausgestellt werden.');
  return data as Invoice;
}

export async function markInvoicePaid(invoiceId: string): Promise<Invoice> {
  const { data, error } = await supabase.rpc('mark_invoice_paid', { p_invoice_id: invoiceId });
  throwIfError(error);
  if (!data) throw new Error('Rechnung konnte nicht als bezahlt markiert werden.');
  return data as Invoice;
}
