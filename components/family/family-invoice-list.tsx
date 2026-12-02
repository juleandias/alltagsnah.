'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, FileCheck2, ReceiptText } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { loadFamilyInvoices } from '@/lib/invoice-api';
import { formatEuro, formatInvoiceDate, getInvoiceState, invoiceStateLabel, type InvoiceWithLines } from '@/lib/invoices';

export function FamilyInvoiceList() {
  const [invoices, setInvoices] = useState<InvoiceWithLines[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const load = useCallback(async () => {
    setFailed(false);
    try { setInvoices(await loadFamilyInvoices()); }
    catch (error) { console.error('family invoices load failed', error); setFailed(true); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const exportPdf = async (invoice: InvoiceWithLines) => {
    setDownloading(invoice.id);
    try {
      const { downloadInvoicePdf } = await import('@/lib/invoice-pdf');
      downloadInvoicePdf(invoice, invoice.invoice_lines);
    } catch (error) {
      console.error('invoice PDF export failed', error);
      toast.error(error instanceof Error ? error.message : 'PDF konnte nicht erstellt werden.');
    } finally { setDownloading(null); }
  };

  return <section className="mt-12">
    <div className="mb-4">
      <p className="text-xs font-extrabold uppercase tracking-[.14em] text-primary">Abrechnung</p>
      <h2 className="mt-1 font-display text-2xl">Rechnungen Ihres Anbieters</h2>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Hier sehen Sie ausgestellte Rechnungen Ihres Leistungserbringers. Entwürfe sind nicht sichtbar.</p>
    </div>
    {failed ? <ErrorNotice text="Rechnungen konnten nicht geladen werden. Bitte prüfen Sie Ihre Verbindung." onRetry={() => void load()} /> : invoices === null ? <LoadingBlock rows={2} /> : invoices.length === 0 ? (
      <EmptyState icon={ReceiptText} title="Noch keine Rechnungen" text="Sobald Ihr Anbieter eine Rechnung ausstellt, finden Sie diese hier. Nur ausgestellte und bezahlte Rechnungen sind für Sie zugänglich." />
    ) : <div className="space-y-3">
      {invoices.map((invoice) => <article data-testid={`family-invoice-${invoice.id}`} key={invoice.id} className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-[0_8px_30px_-24px_hsl(var(--foreground)/.35)] sm:flex-row sm:items-center">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-secondary text-primary"><FileCheck2 className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <h3 data-testid={`text-family-invoice-number-${invoice.id}`} className="truncate font-bold">{invoice.invoice_number}</h3>
          <p className="text-sm text-muted-foreground">{invoice.provider_name} · {invoice.recipient_name} · {formatInvoiceDate(invoice.invoice_date)} · {invoiceStateLabel(getInvoiceState(invoice))}</p>
        </div>
        <strong data-testid={`value-family-invoice-${invoice.id}`} className="font-display text-xl">{formatEuro(invoice.gross_total_cents)}</strong>
        <button data-testid={`button-download-invoice-${invoice.id}`} onClick={() => void exportPdf(invoice)} disabled={downloading === invoice.id || invoice.status === 'draft'} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 text-sm font-bold text-primary transition hover:bg-primary/10 disabled:opacity-50">
          <Download className="h-4 w-4" /> {downloading === invoice.id ? 'PDF wird erstellt …' : 'PDF herunterladen'}
        </button>
      </article>)}
    </div>}
  </section>;
}
