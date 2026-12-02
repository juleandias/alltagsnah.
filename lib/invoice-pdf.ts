import { jsPDF } from 'jspdf';
import { formatEuro, formatInvoiceDate, type Invoice, type InvoiceLine } from '@/lib/invoices';

function writeWrapped(
  doc: jsPDF,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  options?: { fontSize?: number; lineHeight?: number; bold?: boolean },
) {
  const fontSize = options?.fontSize ?? 10;
  const lineHeight = options?.lineHeight ?? 5;
  doc.setFont('helvetica', options?.bold ? 'bold' : 'normal');
  doc.setFontSize(fontSize);
  const lines = doc.splitTextToSize(text || ' ', maxWidth) as string[];
  for (const line of lines) {
    if (y > 276) {
      doc.addPage();
      y = 20;
    }
    doc.text(line, x, y);
    y += lineHeight;
  }
  return y;
}

export function downloadInvoicePdf(invoice: Invoice, lines: InvoiceLine[]) {
  if (!invoice.invoice_number || invoice.status === 'draft' || !invoice.invoice_date) {
    throw new Error('Nur ausgestellte Rechnungen können als PDF exportiert werden.');
  }

  const doc = new jsPDF({ format: 'a4', unit: 'mm' });
  const left = 18;
  const right = 192;
  let y = 20;
  doc.setTextColor(24, 44, 49);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('Rechnung', left, y);
  doc.setFontSize(11);
  doc.text(invoice.invoice_number, right, y, { align: 'right' });
  y += 12;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Leistungserbringer und Rechnungssteller', left, y);
  doc.text('Rechnung an', 112, y);
  y += 6;
  let providerY = writeWrapped(doc, invoice.provider_name, left, y, 82, { bold: true });
  providerY = writeWrapped(doc, invoice.provider_street, left, providerY, 82);
  providerY = writeWrapped(doc, `${invoice.provider_postal_code} ${invoice.provider_city}`, left, providerY, 82);
  if (invoice.provider_phone) providerY = writeWrapped(doc, `Tel. ${invoice.provider_phone}`, left, providerY, 82);
  if (invoice.provider_email) providerY = writeWrapped(doc, invoice.provider_email, left, providerY, 82);
  if (invoice.provider_tax_number) providerY = writeWrapped(doc, `Steuernummer: ${invoice.provider_tax_number}`, left, providerY, 82);
  if (invoice.provider_vat_id) providerY = writeWrapped(doc, `USt-IdNr.: ${invoice.provider_vat_id}`, left, providerY, 82);

  let recipientY = writeWrapped(doc, invoice.recipient_name, 112, y, 80, { bold: true });
  recipientY = writeWrapped(doc, invoice.recipient_street, 112, recipientY, 80);
  recipientY = writeWrapped(doc, `${invoice.recipient_postal_code} ${invoice.recipient_city}`, 112, recipientY, 80);
  y = Math.max(providerY, recipientY) + 8;
  y = writeWrapped(doc, `Rechnungsdatum: ${formatInvoiceDate(invoice.invoice_date)}     Fällig am: ${formatInvoiceDate(invoice.due_date)}`, left, y, 174, { bold: true });
  y += 4;

  doc.setFillColor(234, 241, 237);
  doc.rect(left, y - 4, 174, 9, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.text('Leistung', left + 2, y + 1);
  doc.text('Menge / Satz', 124, y + 1);
  doc.text('Betrag', right - 2, y + 1, { align: 'right' });
  y += 10;

  for (const line of [...lines].sort((a, b) => a.position - b.position)) {
    const quantity = Number(line.quantity);
    const rate = Number(line.unit_price_cents);
    const amount = Number(line.line_total_cents);
    const description = `${line.kind === 'discount' ? 'Nachlass · ' : ''}${line.description}`;
    const descriptionLines = doc.splitTextToSize(description, 101) as string[];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const rateText = line.kind === 'hourly'
      ? `${(quantity / 60).toLocaleString('de-DE', { maximumFractionDigits: 2 })} Std. · ${formatEuro(rate)}/Std.`
      : `${quantity.toLocaleString('de-DE', { maximumFractionDigits: 3 })} ${line.unit} · ${formatEuro(rate)}${line.recorded_duration_minutes ? ` · Einsatzdauer ${Math.floor(line.recorded_duration_minutes / 60)}:${String(line.recorded_duration_minutes % 60).padStart(2, '0')} Std.` : ''}`;
    const rateLines = doc.splitTextToSize(rateText, 54) as string[];
    const height = Math.max(descriptionLines.length, rateLines.length, 1) * 5 + 3;
    let rowY = y;
    if (rowY + height > 276) {
      doc.addPage();
      rowY = 20;
    }
    doc.text(descriptionLines, left + 2, rowY);
    doc.text(rateLines, 124, rowY);
    doc.text(formatEuro(amount), right - 2, rowY, { align: 'right' });
    y = rowY + height;
    doc.setDrawColor(220, 228, 224);
    doc.line(left, y - 1, right, y - 1);
  }

  y += 5;
  if (y + 35 > 276) {
    doc.addPage();
    y = 20;
  }
  const totals = [
    ['Zwischensumme', invoice.net_total_cents],
    [`Steuer laut Anbieterangabe (${(invoice.tax_rate_basis_points / 100).toLocaleString('de-DE')} %)`, invoice.tax_total_cents],
    ['Gesamtbetrag', invoice.gross_total_cents],
  ] as const;
  totals.forEach(([label, value], index) => {
    doc.setFont('helvetica', index === totals.length - 1 ? 'bold' : 'normal');
    doc.setFontSize(index === totals.length - 1 ? 12 : 10);
    doc.text(label, 112, y);
    doc.text(formatEuro(value), right - 2, y, { align: 'right' });
    y += index === totals.length - 1 ? 8 : 6;
  });

  y += 4;
  if (invoice.provider_payment_details) {
    y = writeWrapped(doc, `Zahlungsangaben: ${invoice.provider_payment_details}`, left, y, 174, { bold: true });
    y += 2;
  }
  if (invoice.provider_tax_note) {
    y = writeWrapped(doc, invoice.provider_tax_note, left, y, 174);
    y += 2;
  }
  writeWrapped(
    doc,
    'Leistungserbringer und Rechnungssteller ist der oben genannte Anbieter. Alltagsnah ist nicht der Leistungserbringer.',
    left,
    y,
    174,
    { fontSize: 8, lineHeight: 4 },
  );

  const pageCount = doc.getNumberOfPages();
  for (let page = 1; page <= pageCount; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(105, 119, 116);
    doc.text(`Seite ${page} von ${pageCount}`, right, 288, { align: 'right' });
  }
  const safeNumber = invoice.invoice_number.replace(/[^A-Z0-9_-]/gi, '_');
  doc.save(`${safeNumber}.pdf`);
}
