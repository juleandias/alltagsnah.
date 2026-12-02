'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowUpRight, Check, ChevronDown, CirclePlus, Download, FileText, History, LoaderCircle, ReceiptText, Settings2, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useOrg } from '@/components/provider/org-context';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import {
  createInvoiceDraft, deleteInvoiceDraft, issueInvoice, loadInvoiceReadyRecords, loadProviderInvoices,
  markInvoicePaid, saveInvoiceDraft, type InvoiceDraftLineInput, type InvoiceServiceRecord, type ProviderInvoiceRow,
} from '@/lib/invoice-api';
import { formatEuro, formatInvoiceDate, getInvoiceMonth, getInvoiceState, invoiceStateLabel, type InvoiceLine } from '@/lib/invoices';
import { toast } from 'sonner';

type DraftForm = {
  recipient_name: string;
  recipient_street: string;
  recipient_postal_code: string;
  recipient_city: string;
  tax_rate_basis_points: number;
  invoice_lines: Array<Pick<InvoiceLine, 'kind' | 'description' | 'quantity' | 'unit' | 'unit_price_cents' | 'service_record_id' | 'recorded_duration_minutes'>>;
};

const fieldClass = 'w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';
const panelClass = 'rounded-2xl border border-border/80 bg-card shadow-[0_8px_30px_-24px_hsl(var(--foreground)/.35)]';
const buttonClass = 'inline-flex min-h-10 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition hover:-translate-y-0.5 disabled:pointer-events-none disabled:opacity-50';

function recordDate(record: InvoiceServiceRecord) {
  const date = record.appointments?.starts_at || record.appointments?.bookings?.preferred_date || record.started_at;
  return formatInvoiceDate(date);
}

function recordCustomer(record: InvoiceServiceRecord) {
  return record.appointments?.bookings?.care_recipients?.full_name || 'Familie';
}

function recordCategory(record: InvoiceServiceRecord) {
  return record.appointments?.bookings?.service_categories?.name || 'Alltagshilfe';
}

type DraftLine = DraftForm['invoice_lines'][number];
type DraftLineEditableKey = 'description' | 'quantity' | 'unit' | 'unit_price_cents';

function lineToInput(line: InvoiceLine): DraftLine {
  return {
    kind: line.kind,
    description: line.description,
    quantity: line.quantity,
    unit: line.unit,
    unit_price_cents: line.unit_price_cents,
    service_record_id: line.service_record_id,
    recorded_duration_minutes: line.recorded_duration_minutes,
  };
}

function recordDuration(record: InvoiceServiceRecord) {
  const minutes = Math.max(1, Math.round((new Date(record.ended_at).getTime() - new Date(record.started_at).getTime()) / 60000));
  return `${Math.floor(minutes / 60)} Std. ${minutes % 60} Min.`;
}

export function ProviderInvoicesWorkspace() {
  const { orgId } = useOrg();
  const [invoices, setInvoices] = useState<ProviderInvoiceRow[] | null>(null);
  const [records, setRecords] = useState<InvoiceServiceRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<DraftForm | null>(null);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);
  const [month, setMonth] = useState(getInvoiceMonth);
  const [expandedCustomer, setExpandedCustomer] = useState<string | null>(null);
  const selectedCustomerKey = selected.length
    ? (() => {
        const chosen = records?.find((record) => record.id === selected[0]);
        return chosen ? chosen.appointments?.bookings?.care_recipients?.id || recordCustomer(chosen) : null;
      })()
    : null;

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [invoiceRows, ready] = await Promise.all([loadProviderInvoices(orgId), loadInvoiceReadyRecords(orgId)]);
      setInvoices(invoiceRows);
      setRecords(ready);
      return invoiceRows;
    } catch (error) {
      console.error('provider invoices load failed', error);
      setFailed(true);
      return null;
    }
  }, [orgId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const monthInvoices = useMemo(() => (invoices ?? []).filter((invoice) =>
    (invoice.invoice_date || invoice.created_at).slice(0, 7) === month), [invoices, month]);
  const monthTotal = monthInvoices.reduce((sum, invoice) => sum + Number(invoice.gross_total_cents || 0), 0);
  const outstanding = (invoices ?? []).filter((invoice) => ['outstanding', 'overdue'].includes(getInvoiceState(invoice)))
    .reduce((sum, invoice) => sum + Number(invoice.gross_total_cents || 0), 0);
  const draftPreview = useMemo(() => {
    if (!form) return null;
    const lineTotals = form.invoice_lines.map((line) => {
      const quantity = Number(line.quantity) || 0;
      const price = Number(line.unit_price_cents) || 0;
      if (line.kind === 'hourly') return Math.round(quantity * price / 60);
      const amount = Math.round(quantity * price);
      return line.kind === 'discount' ? -amount : amount;
    });
    const net = lineTotals.reduce((total, line) => total + line, 0);
    const tax = Math.round(Math.max(net, 0) * form.tax_rate_basis_points / 10000);
    return { lineTotals, net, tax, gross: net + tax };
  }, [form]);
  const customerGroups = useMemo(() => {
    const groups = new Map<string, ProviderInvoiceRow[]>();
    for (const invoice of invoices ?? []) {
      const key = invoice.recipient_id || invoice.recipient_name;
      groups.set(key, [...(groups.get(key) ?? []), invoice]);
    }
    return [...groups.entries()];
  }, [invoices]);

  const startEditing = (invoice: ProviderInvoiceRow) => {
    setEditing(invoice.id);
    setForm({
      recipient_name: invoice.recipient_name,
      recipient_street: invoice.recipient_street,
      recipient_postal_code: invoice.recipient_postal_code,
      recipient_city: invoice.recipient_city,
      tax_rate_basis_points: invoice.tax_rate_basis_points,
      invoice_lines: invoice.invoice_lines.map(lineToInput),
    });
  };

  const createDraft = async () => {
    if (!selected.length) return;
    setBusy('create');
    try {
      const id = await createInvoiceDraft(selected);
      setSelected([]);
      const refreshedInvoices = await load();
      const draft = refreshedInvoices?.find((invoice) => invoice.id === id);
      if (draft) startEditing(draft);
      toast.success('Entwurf wurde angelegt.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Entwurf konnte nicht angelegt werden.');
    } finally { setBusy(''); }
  };

  const updateLine = (index: number, key: DraftLineEditableKey, value: string) => {
    setForm((current) => current ? {
      ...current,
      invoice_lines: current.invoice_lines.map((line, i) => i !== index ? line : { ...line, [key]: value }),
    } : current);
  };

  const changeLineKind = (index: number, kind: DraftLine['kind']) => {
    setForm((current) => {
      if (!current) return current;
      return {
        ...current,
        invoice_lines: current.invoice_lines.map((line, lineIndex) => {
          if (lineIndex !== index) return line;
          if (kind === 'hourly') {
            return {
              ...line,
              kind,
              quantity: line.service_record_id ? line.recorded_duration_minutes ?? 0 : 60,
              unit: 'Minuten',
              unit_price_cents: 0,
            };
          }
          if (kind === 'fixed') {
            return { ...line, kind, quantity: 1, unit: line.service_record_id ? 'Einsatz' : line.unit, unit_price_cents: 0 };
          }
          return { ...line, kind, quantity: 1, unit: kind === 'discount' ? 'Pauschal' : 'Stück', unit_price_cents: 0, service_record_id: null, recorded_duration_minutes: null };
        }),
      };
    });
  };

  const saveDraft = async (invoice: ProviderInvoiceRow) => {
    if (!form) return;
    setBusy(invoice.id);
    try {
      const lines: InvoiceDraftLineInput[] = form.invoice_lines.map((line) => ({
        ...line,
        quantity: Number(line.quantity) || 0,
        unit_price_cents: Number(line.unit_price_cents) || 0,
      }));
      await saveInvoiceDraft(invoice.id, lines, {
        name: form.recipient_name.trim(),
        street: form.recipient_street.trim(),
        postalCode: form.recipient_postal_code.trim(),
        city: form.recipient_city.trim(),
      }, Number(form.tax_rate_basis_points) || 0);
      await load();
      setEditing(null);
      setForm(null);
      toast.success('Entwurf gespeichert.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Entwurf konnte nicht gespeichert werden.');
    } finally { setBusy(''); }
  };

  const removeDraft = async (invoice: ProviderInvoiceRow) => {
    if (!window.confirm(`Entwurf ${invoice.invoice_number || 'ohne Nummer'} wirklich löschen?`)) return;
    setBusy(invoice.id);
    try {
      await deleteInvoiceDraft(invoice.id);
      setEditing(null);
      setForm(null);
      await load();
      toast.success('Entwurf gelöscht.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Entwurf konnte nicht gelöscht werden.');
    } finally { setBusy(''); }
  };

  const issue = async (invoice: ProviderInvoiceRow) => {
    if (!window.confirm('Rechnung jetzt verbindlich ausstellen? Der Rechnungsstatus wird festgeschrieben.')) return;
    setBusy(invoice.id);
    try { await issueInvoice(invoice.id); await load(); toast.success('Rechnung wurde ausgestellt.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Rechnung konnte nicht ausgestellt werden.'); }
    finally { setBusy(''); }
  };

  const markPaid = async (invoice: ProviderInvoiceRow) => {
    if (!window.confirm('Zahlungseingang manuell als bezahlt markieren?')) return;
    setBusy(invoice.id);
    try { await markInvoicePaid(invoice.id); await load(); toast.success('Rechnung als bezahlt markiert.'); }
    catch (error) { toast.error(error instanceof Error ? error.message : 'Status konnte nicht aktualisiert werden.'); }
    finally { setBusy(''); }
  };

  const exportPdf = async (invoice: ProviderInvoiceRow) => {
    setPdfBusy(invoice.id);
    try {
      const { downloadInvoicePdf } = await import('@/lib/invoice-pdf');
      downloadInvoicePdf(invoice, invoice.invoice_lines);
    } catch (error) {
      console.error('provider invoice PDF export failed', error);
      toast.error(error instanceof Error ? error.message : 'PDF konnte nicht erstellt werden.');
    } finally { setPdfBusy(null); }
  };

  return (
    <main className="mx-auto max-w-7xl space-y-8 pb-16">
      <header className="relative overflow-hidden rounded-[1.75rem] border border-primary/15 bg-[linear-gradient(118deg,hsl(var(--primary)/.10),hsl(var(--accent)/.55)_62%,hsl(var(--background)))] px-6 py-7 sm:px-9 sm:py-9">
        <div className="absolute -right-10 -top-20 h-64 w-64 rounded-full border border-primary/10" />
        <div className="relative flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[.16em] text-primary"><ReceiptText className="h-4 w-4" /> Abrechnung</p>
            <h1 className="font-display text-4xl tracking-tight sm:text-5xl">Rechnungen, die<br className="hidden sm:block" /> alles auf den Punkt bringen.</h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-muted-foreground">Freigegebene Leistungen bündeln, Entwürfe prüfen und den Überblick über offene Beträge behalten.</p>
          </div>
          <Link href="/provider/invoice-settings" data-testid="link-invoice-settings" className={`${buttonClass} bg-primary text-primary-foreground shadow-sm`}>
            <Settings2 className="h-4 w-4" /> Rechnungseinstellungen <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className={`${panelClass} flex items-center justify-between p-5 sm:p-6`}>
          <div><p className="text-sm font-semibold text-muted-foreground">Rechnungsvolumen im Monat</p>
            <p data-testid="value-month-total" className="mt-1 font-display text-3xl">{formatEuro(monthTotal)}</p>
            <p className="mt-1 text-xs text-muted-foreground">{monthInvoices.length} {monthInvoices.length === 1 ? 'Rechnung' : 'Rechnungen'} · Entwürfe eingeschlossen</p></div>
          <div className="rounded-2xl bg-secondary p-3 text-primary"><ReceiptText className="h-6 w-6" /></div>
        </div>
        <div className={`${panelClass} flex items-center justify-between p-5 sm:p-6`}>
          <div><p className="text-sm font-semibold text-muted-foreground">Noch offen</p>
            <p data-testid="value-outstanding-total" className="mt-1 font-display text-3xl">{formatEuro(outstanding)}</p>
            <p className="mt-1 text-xs text-muted-foreground">Ausgestellte, noch nicht bezahlte Rechnungen</p></div>
          <div className="rounded-2xl bg-accent p-3 text-accent-foreground"><History className="h-6 w-6" /></div>
        </div>
      </section>

      {failed ? <ErrorNotice text="Rechnungsdaten konnten nicht geladen werden. Prüfen Sie die Verbindung und versuchen Sie es erneut." onRetry={() => void load()} /> : invoices === null || records === null ? <LoadingBlock rows={4} /> : (
        <>
          <section className={`${panelClass} overflow-hidden`}>
            <div className="flex flex-col gap-4 border-b border-border/70 px-5 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-7">
              <div><p className="text-xs font-extrabold uppercase tracking-[.13em] text-primary">Freigegebene Leistungen</p>
                <h2 className="mt-1 font-display text-2xl">Für eine Rechnung auswählen</h2>
                <p className="mt-1 text-sm text-muted-foreground">Nur noch nicht abgerechnete Nachweise. Pro Rechnung bitte eine Familie auswählen.</p></div>
              <button data-testid="button-create-invoice-draft" onClick={() => void createDraft()} disabled={!selected.length || !!busy} className={`${buttonClass} bg-primary text-primary-foreground`}>
                {busy === 'create' ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <CirclePlus className="h-4 w-4" />}
                Entwurf erstellen {selected.length ? `(${selected.length})` : ''}
              </button>
            </div>
            {records.length === 0 ? <EmptyState className="m-5 border-0 bg-secondary/35" icon={Check} title="Alles ist abgerechnet" text="Sobald neue Leistungsnachweise freigegeben werden, können Sie diese hier zu einer Rechnung zusammenstellen." /> : (
              <div className="divide-y divide-border/70">
                {records.map((record) => (
                  <label key={record.id} data-testid={`row-unbilled-record-${record.id}`} className="flex cursor-pointer items-start gap-4 px-5 py-4 transition hover:bg-secondary/35 sm:px-7">
                    <input data-testid={`checkbox-record-${record.id}`} type="checkbox" checked={selected.includes(record.id)} disabled={!!selectedCustomerKey && selectedCustomerKey !== (record.appointments?.bookings?.care_recipients?.id || recordCustomer(record))} onChange={(event) => setSelected((items) => event.target.checked ? [...items, record.id] : items.filter((id) => id !== record.id))} className="mt-1 h-5 w-5 shrink-0 accent-[hsl(var(--primary))] disabled:opacity-35" />
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><FileText className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1"><span data-testid={`text-record-customer-${record.id}`} className="block truncate font-bold">{recordCustomer(record)}</span><span className="block truncate text-sm text-muted-foreground">{recordCategory(record)} · {recordDate(record)} · {recordDuration(record)}</span>
                      {(record.tasks.length > 0 || record.notes) && <span className="mt-1 block text-sm text-muted-foreground">{[record.tasks.join(', '), record.notes].filter(Boolean).join(' · ')}</span>}
                    </span>
                    <span className="hidden text-right text-xs text-muted-foreground sm:block">Freigegeben</span>
                  </label>
                ))}
              </div>
            )}
          </section>

          <section className={`${panelClass} overflow-hidden`}>
            <div className="flex flex-col gap-3 border-b border-border/70 px-5 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-7">
              <div><p className="text-xs font-extrabold uppercase tracking-[.13em] text-primary">Rechnungsübersicht</p><h2 className="mt-1 font-display text-2xl">Ihre Rechnungen</h2></div>
              <label className="flex items-center gap-3 text-sm font-semibold">Monat
                <input data-testid="input-invoice-month" aria-label="Monat für Rechnungsübersicht" className={fieldClass + ' w-auto'} type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
              </label>
            </div>
            {invoices.length === 0 ? <EmptyState className="m-5 border-0 bg-secondary/35" icon={ReceiptText} title="Noch keine Rechnungen" text="Erstellen Sie aus freigegebenen Leistungen Ihren ersten Entwurf. Die bisherigen Rechnungen erscheinen anschließend hier." /> : (
              <div className="divide-y divide-border/70">
                {invoices.map((invoice) => {
                  const state = getInvoiceState(invoice);
                  const isEditing = editing === invoice.id && form !== null;
                  return <article key={invoice.id} data-testid={`card-invoice-${invoice.id}`} className="px-5 py-5 sm:px-7">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 data-testid={`text-invoice-number-${invoice.id}`} className="font-bold">{invoice.invoice_number || 'Entwurf ohne Nummer'}</h3>
                          <span data-testid={`status-invoice-${invoice.id}`} className={`rounded-full px-2.5 py-1 text-xs font-bold ${state === 'paid' ? 'bg-primary/10 text-primary' : state === 'overdue' ? 'bg-destructive/10 text-destructive' : state === 'draft' ? 'bg-muted text-muted-foreground' : 'bg-accent text-accent-foreground'}`}>{invoiceStateLabel(state)}</span>
                        </div>
                        <p className="mt-1 truncate text-sm text-muted-foreground">{invoice.recipient_name} · {invoice.invoice_date ? `vom ${formatInvoiceDate(invoice.invoice_date)}` : `Entwurf · ${formatInvoiceDate(invoice.created_at)}`}{invoice.due_date && state !== 'paid' ? ` · fällig ${formatInvoiceDate(invoice.due_date)}` : ''}</p>
                      </div>
                      <strong data-testid={`value-invoice-total-${invoice.id}`} className="font-display text-xl">{formatEuro(invoice.gross_total_cents)}</strong>
                      <div className="flex flex-wrap gap-2">
                        {invoice.status === 'draft' && <button data-testid={`button-edit-invoice-${invoice.id}`} onClick={() => isEditing ? (setEditing(null), setForm(null)) : startEditing(invoice)} className={`${buttonClass} border border-border bg-background`}>{isEditing ? 'Schließen' : 'Bearbeiten'}</button>}
                        {invoice.status === 'draft' && <button data-testid={`button-issue-invoice-${invoice.id}`} title={!invoice.draft_reviewed_at ? 'Speichern Sie den geprüften Entwurf vor dem Ausstellen.' : undefined} onClick={() => void issue(invoice)} disabled={!!busy || isEditing || !invoice.draft_reviewed_at} className={`${buttonClass} bg-primary text-primary-foreground`}>{busy === invoice.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <ArrowUpRight className="h-4 w-4" />} Ausstellen</button>}
                        {invoice.status === 'draft' && !invoice.draft_reviewed_at && <span data-testid={`text-review-required-${invoice.id}`} className="w-full text-xs text-muted-foreground">Prüfen und speichern Sie den Entwurf, bevor Sie ihn ausstellen.</span>}
                        {state === 'outstanding' || state === 'overdue' ? <button data-testid={`button-mark-paid-${invoice.id}`} onClick={() => void markPaid(invoice)} disabled={!!busy} className={`${buttonClass} border border-primary/30 bg-primary/5 text-primary`}>{busy === invoice.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Bezahlt markieren</button> : null}
                        {invoice.status === 'draft' && <button data-testid={`button-delete-invoice-${invoice.id}`} aria-label="Entwurf löschen" onClick={() => void removeDraft(invoice)} disabled={!!busy} className={`${buttonClass} border border-destructive/25 px-3 text-destructive`}><Trash2 className="h-4 w-4" /></button>}
                        {invoice.status !== 'draft' && <button data-testid={`button-download-invoice-${invoice.id}`} onClick={() => void exportPdf(invoice)} disabled={pdfBusy === invoice.id} className={`${buttonClass} border border-primary/25 bg-primary/5 text-primary`}><Download className="h-4 w-4" />{pdfBusy === invoice.id ? 'PDF wird erstellt …' : 'PDF herunterladen'}</button>}
                      </div>
                    </div>
                    {isEditing && form && <div className="mt-5 rounded-2xl bg-secondary/45 p-4 sm:p-5">
                      <div className="mb-4 flex items-start gap-3"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-primary" /><p className="text-sm text-muted-foreground">Prüfen Sie Rechnungsanschrift und Positionen vor dem Ausstellen. Steuerangaben werden von Ihnen als Anbieter festgelegt; die Plattform nimmt keine steuerliche Bewertung vor.</p></div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {([
                          ['recipient_name', 'Name'], ['recipient_street', 'Straße und Hausnummer'], ['recipient_postal_code', 'PLZ'], ['recipient_city', 'Ort'],
                        ] as const).map(([key, label]) => <label key={key} className="space-y-1.5 text-xs font-bold text-muted-foreground">{label}<input data-testid={`input-${key}-${invoice.id}`} className={fieldClass} value={form[key]} onChange={(event) => setForm((current) => current ? { ...current, [key]: event.target.value } : current)} /></label>)}
                        <label className="space-y-1.5 text-xs font-bold text-muted-foreground">Steuerangabe des Anbieters (%)<input data-testid={`input-tax-rate-${invoice.id}`} type="number" min="0" max="100" step="0.01" className={fieldClass} value={(form.tax_rate_basis_points / 100).toLocaleString('en-US')} onChange={(event) => setForm((current) => current ? { ...current, tax_rate_basis_points: Math.round((Number(event.target.value) || 0) * 100) } : current)} /></label>
                      </div>
                      <div className="mt-5 space-y-3">
                        <h4 className="text-sm font-extrabold">Rechnungspositionen</h4>
                        {form.invoice_lines.map((line, index) => <div key={`${line.service_record_id || index}-${index}`} className="grid gap-2 rounded-xl border border-border/70 bg-background p-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(145px,.8fr)_100px_140px_40px]">
                          <label className="space-y-1 text-xs font-bold text-muted-foreground">Beschreibung<input data-testid={`input-line-description-${invoice.id}-${index}`} maxLength={240} className={fieldClass} value={line.description} onChange={(event) => updateLine(index, 'description', event.target.value)} />
                            {line.recorded_duration_minutes && <span data-testid={`text-recorded-duration-${invoice.id}-${index}`} className="block text-xs font-normal">Erfasste Einsatzdauer: {Math.floor(line.recorded_duration_minutes / 60)} Std. {line.recorded_duration_minutes % 60} Min.</span>}
                            <span data-testid={`value-line-total-${invoice.id}-${index}`} className="block text-right text-xs font-extrabold text-foreground">{formatEuro(draftPreview?.lineTotals[index] ?? 0)}</span></label>
                          <label className="space-y-1 text-xs font-bold text-muted-foreground">Abrechnung<select data-testid={`select-line-kind-${invoice.id}-${index}`} className={fieldClass} value={line.kind} onChange={(event) => changeLineKind(index, event.target.value as DraftLine['kind'])}>
                            <option value="hourly">Stundenleistung</option><option value="fixed">Pauschale</option><option value="additional" disabled={!!line.service_record_id}>Zusatzkosten</option><option value="discount" disabled={!!line.service_record_id}>Nachlass</option>
                          </select></label>
                          <label className="space-y-1 text-xs font-bold text-muted-foreground">{line.kind === 'hourly' ? 'Dauer (Min.)' : 'Menge'}<input data-testid={`input-line-quantity-${invoice.id}-${index}`} type="number" min="0.001" step="0.001" className={fieldClass} value={line.quantity} onChange={(event) => updateLine(index, 'quantity', event.target.value)} disabled={line.kind === 'fixed' && !!line.service_record_id} /></label>
                          <label className="space-y-1 text-xs font-bold text-muted-foreground">{line.kind === 'hourly' ? 'Stundensatz (EUR)' : 'Einzelpreis (EUR)'}<input data-testid={`input-line-price-${invoice.id}-${index}`} type="number" min="0" step="0.01" className={fieldClass} value={(Number(line.unit_price_cents) / 100).toFixed(2)} onChange={(event) => updateLine(index, 'unit_price_cents', String(Math.round((Number(event.target.value) || 0) * 100)))} /></label>
                          <div className="flex items-end"><button type="button" data-testid={`button-remove-line-${invoice.id}-${index}`} aria-label="Position entfernen" disabled={form.invoice_lines.length <= 1} onClick={() => setForm((current) => current ? { ...current, invoice_lines: current.invoice_lines.filter((_, lineIndex) => lineIndex !== index) } : current)} className="mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-destructive/25 text-destructive hover:bg-destructive/5 disabled:opacity-40"><Trash2 className="h-4 w-4" /></button></div>
                        </div>)}
                        <button type="button" data-testid={`button-add-line-${invoice.id}`} onClick={() => setForm((current) => current ? { ...current, invoice_lines: [...current.invoice_lines, { kind: 'additional', description: '', quantity: 1, unit: 'Stück', unit_price_cents: 0, service_record_id: null, recorded_duration_minutes: null }] } : current)} className="inline-flex min-h-9 items-center gap-2 rounded-xl border border-primary/25 px-3 text-sm font-bold text-primary hover:bg-primary/5"><CirclePlus className="h-4 w-4" /> Zusatzkosten oder Nachlass ergänzen</button>
                        {draftPreview && <div className="ml-auto max-w-sm space-y-1 border-t border-border/70 pt-4 text-sm">
                          <div className="flex justify-between gap-6"><span>Nettosumme</span><span data-testid={`value-draft-net-${invoice.id}`}>{formatEuro(draftPreview.net)}</span></div>
                          <div className="flex justify-between gap-6"><span>Steuerangabe des Anbieters</span><span data-testid={`value-draft-tax-${invoice.id}`}>{formatEuro(draftPreview.tax)}</span></div>
                          <div className="flex justify-between gap-6 border-t border-border/70 pt-2 text-base font-extrabold"><span>Gesamtbetrag</span><span data-testid={`value-draft-gross-${invoice.id}`}>{formatEuro(draftPreview.gross)}</span></div>
                          <p className="pt-1 text-xs text-muted-foreground">Vorschau; die endgültigen Beträge berechnet der Server beim Speichern.</p>
                        </div>}
                      </div>
                      <div className="mt-5 flex flex-wrap justify-end gap-2">
                        <button data-testid={`button-cancel-edit-${invoice.id}`} onClick={() => { setEditing(null); setForm(null); }} className={`${buttonClass} border border-border bg-background`}>Abbrechen</button>
                        <button data-testid={`button-save-draft-${invoice.id}`} onClick={() => void saveDraft(invoice)} disabled={busy === invoice.id} className={`${buttonClass} bg-primary text-primary-foreground`}>{busy === invoice.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Änderungen speichern</button>
                      </div>
                    </div>}
                  </article>;
                })}
              </div>
            )}
          </section>

          <section className={`${panelClass} overflow-hidden`}>
            <div className="border-b border-border/70 px-5 py-5 sm:px-7"><p className="text-xs font-extrabold uppercase tracking-[.13em] text-primary">Kundenverlauf</p><h2 className="mt-1 font-display text-2xl">Rechnungen je Familie</h2></div>
            {customerGroups.length === 0 ? <p className="px-6 py-8 text-sm text-muted-foreground">Der Kundenverlauf wird nach der ersten Rechnung sichtbar.</p> : <div className="divide-y divide-border/70">
              {customerGroups.map(([key, group]) => <div key={key}>
                <button data-testid={`button-customer-history-${key}`} aria-expanded={expandedCustomer === key} onClick={() => setExpandedCustomer(expandedCustomer === key ? null : key)} className="flex w-full items-center gap-3 px-5 py-4 text-left hover:bg-secondary/35 sm:px-7">
                  <span className="grid h-9 w-9 place-items-center rounded-full bg-primary/10 text-sm font-extrabold text-primary">{group[0].recipient_name.slice(0, 1).toLocaleUpperCase()}</span>
                  <span className="flex-1"><span className="block font-bold">{group[0].recipient_name}</span><span className="text-xs text-muted-foreground">{group.length} {group.length === 1 ? 'Rechnung' : 'Rechnungen'}</span></span>
                  <span className="font-bold">{formatEuro(group.reduce((sum, item) => sum + Number(item.gross_total_cents), 0))}</span><ChevronDown className={`h-4 w-4 transition-transform ${expandedCustomer === key ? 'rotate-180' : ''}`} />
                </button>
                {expandedCustomer === key && <div className="space-y-2 bg-secondary/25 px-5 py-4 sm:px-7">{group.map((invoice) => <div data-testid={`history-invoice-${invoice.id}`} key={invoice.id} className="flex items-center gap-3 text-sm"><span className="min-w-0 flex-1 truncate font-semibold">{invoice.invoice_number || 'Entwurf'} · {invoiceStateLabel(getInvoiceState(invoice))}</span><span className="text-muted-foreground">{formatInvoiceDate(invoice.invoice_date || invoice.created_at)}</span><span className="font-bold">{formatEuro(invoice.gross_total_cents)}</span></div>)}</div>}
              </div>)}
            </div>}
          </section>
        </>
      )}
    </main>
  );
}
