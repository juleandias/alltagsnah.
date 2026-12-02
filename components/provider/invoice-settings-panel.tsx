'use client';

import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Check, LoaderCircle, Save, ShieldCheck } from 'lucide-react';
import Link from 'next/link';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import { useOrg } from '@/components/provider/org-context';
import { loadInvoiceSettings, saveInvoiceSettings, type InvoiceSettingsInput } from '@/lib/invoice-api';
import { toast } from 'sonner';

const inputStyle = 'mt-1.5 w-full rounded-xl border border-border bg-background px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/15';
const fields: Array<{ key: keyof InvoiceSettingsInput; label: string; hint?: string; type?: string; wide?: boolean }> = [
  { key: 'company_name', label: 'Name des Anbieters', wide: true },
  { key: 'street', label: 'Straße und Hausnummer' },
  { key: 'postal_code', label: 'Postleitzahl' },
  { key: 'city', label: 'Ort' },
  { key: 'email', label: 'E-Mail', type: 'email' },
  { key: 'phone', label: 'Telefon', type: 'tel' },
  { key: 'tax_number', label: 'Steuernummer', hint: 'Wird so angezeigt, wie von Ihnen eingetragen.' },
  { key: 'vat_id', label: 'Umsatzsteuer-ID', hint: 'Optional, falls vorhanden.' },
];

export function InvoiceSettingsPanel() {
  const { orgId } = useOrg();
  const [values, setValues] = useState<InvoiceSettingsInput | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try { setValues(await loadInvoiceSettings(orgId)); }
    catch (error) { console.error('invoice settings load failed', error); setFailed(true); }
  }, [orgId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const set = (key: keyof InvoiceSettingsInput, value: string | number) => {
    setValues((current) => current ? { ...current, [key]: value } : current);
    setSaved(false);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!values) return;
    setSaving(true);
    try {
      await saveInvoiceSettings(orgId, {
        ...values,
        tax_rate_basis_points: Math.min(10000, Math.max(0, Math.round(Number(values.tax_rate_basis_points) || 0))),
        payment_terms_days: Math.min(90, Math.max(1, Math.round(Number(values.payment_terms_days) || 1))),
        next_invoice_sequence: Math.max(1, Math.round(Number(values.next_invoice_sequence) || 1)),
      });
      setSaved(true);
      toast.success('Rechnungseinstellungen gespeichert.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Einstellungen konnten nicht gespeichert werden.');
    } finally { setSaving(false); }
  };

  return <main className="mx-auto max-w-5xl space-y-7 pb-16">
    <header className="rounded-[1.75rem] border border-primary/15 bg-[linear-gradient(118deg,hsl(var(--primary)/.10),hsl(var(--accent)/.48)_65%,hsl(var(--background)))] px-6 py-7 sm:px-9 sm:py-9">
      <Link href="/provider/invoices" data-testid="link-back-invoices" className="mb-6 inline-flex items-center gap-2 text-sm font-bold text-primary hover:underline"><ArrowLeft className="h-4 w-4" /> Zur Rechnungsübersicht</Link>
      <p className="text-xs font-extrabold uppercase tracking-[.15em] text-primary">Anbieterprofil</p>
      <h1 className="mt-2 font-display text-4xl tracking-tight sm:text-5xl">Rechnungseinstellungen</h1>
      <p className="mt-3 max-w-2xl leading-relaxed text-muted-foreground">Hinterlegen Sie die Angaben, die auf Ihren Rechnungen erscheinen sollen. Sie bleiben der Leistungserbringer und Rechnungssteller.</p>
    </header>
    {failed ? <ErrorNotice text="Die Rechnungseinstellungen konnten nicht geladen werden. Bitte versuchen Sie es erneut." onRetry={() => void load()} /> : values === null ? <LoadingBlock rows={4} /> : <form onSubmit={submit} className="space-y-6">
      <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-[0_8px_30px_-24px_hsl(var(--foreground)/.35)] sm:p-7">
        <div className="mb-5"><h2 className="font-display text-2xl">Absender und Kontakt</h2><p className="mt-1 text-sm text-muted-foreground">Diese Angaben werden als Rechnungssteller angezeigt.</p></div>
        <div className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
          {fields.map(({ key, label, hint, type, wide }) => <label key={key} className={`text-sm font-bold ${wide ? 'sm:col-span-2' : ''}`}>{label}
            <input data-testid={`input-invoice-setting-${key}`} className={inputStyle} type={type || 'text'} required={['company_name', 'street', 'postal_code', 'city'].includes(key)} minLength={key === 'company_name' ? 2 : undefined} maxLength={key === 'company_name' ? 160 : key === 'street' ? 200 : key === 'postal_code' ? 20 : key === 'city' ? 100 : key === 'email' ? 200 : key === 'phone' ? 40 : key === 'tax_number' || key === 'vat_id' ? 80 : undefined} value={String(values[key] ?? '')} onChange={(event) => set(key, event.target.value)} />
            {hint && <span className="mt-1 block text-xs font-normal text-muted-foreground">{hint}</span>}
          </label>)}
        </div>
      </section>
      <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-[0_8px_30px_-24px_hsl(var(--foreground)/.35)] sm:p-7">
        <div className="mb-5"><h2 className="font-display text-2xl">Steuerangabe</h2><p className="mt-1 text-sm text-muted-foreground">Die Plattform bestimmt keinen Steuersatz. Tragen Sie Ihre Angaben selbst ein.</p></div>
        <div className="grid gap-5 sm:grid-cols-[220px_1fr]">
          <label className="text-sm font-bold">Prozentsatz (%)
            <input data-testid="input-invoice-setting-tax-rate" className={inputStyle} type="number" min="0" max="100" step="0.01" value={(Number(values.tax_rate_basis_points || 0) / 100).toLocaleString('en-US')} onChange={(event) => set('tax_rate_basis_points', Math.min(10000, Math.max(0, Math.round((Number(event.target.value) || 0) * 100))))} />
            <span className="mt-1 block text-xs font-normal text-muted-foreground">Provider-eingetragene Anzeigeangabe</span>
          </label>
          <label className="text-sm font-bold">Zusätzlicher Hinweis
            <textarea data-testid="input-invoice-setting-tax-note" className={`${inputStyle} min-h-24 resize-y`} maxLength={500} value={values.tax_note} onChange={(event) => set('tax_note', event.target.value)} placeholder="Optionaler Hinweis auf der Rechnung" />
          </label>
        </div>
      </section>
      <section className="rounded-2xl border border-border/80 bg-card p-5 shadow-[0_8px_30px_-24px_hsl(var(--foreground)/.35)] sm:p-7">
        <div className="mb-5"><h2 className="font-display text-2xl">Zahlung und Nummernkreis</h2><p className="mt-1 text-sm text-muted-foreground">Ihre Zahlungsinformationen und die nächste Rechnungsnummer.</p></div>
        <div className="grid gap-5 sm:grid-cols-2">
          <label className="text-sm font-bold sm:col-span-2">Zahlungsangaben
            <textarea data-testid="input-invoice-setting-payment-details" className={`${inputStyle} min-h-24 resize-y`} maxLength={1000} value={values.payment_details} onChange={(event) => set('payment_details', event.target.value)} placeholder="Zum Beispiel Überweisungsinformationen" />
          </label>
          <label className="text-sm font-bold">Zahlungsziel in Tagen
            <input data-testid="input-invoice-setting-terms" className={inputStyle} type="number" min="1" max="90" step="1" value={values.payment_terms_days} onChange={(event) => set('payment_terms_days', Math.min(90, Math.max(1, Number(event.target.value) || 1)))} />
          </label>
          <div />
          <label className="text-sm font-bold">Rechnungspräfix
            <input data-testid="input-invoice-setting-prefix" className={inputStyle} maxLength={8} minLength={1} required pattern="[A-Za-z0-9]{1,8}" value={values.invoice_prefix} onChange={(event) => set('invoice_prefix', event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8))} />
          </label>
          <label className="text-sm font-bold">Nächste Sequenznummer
            <input data-testid="input-invoice-setting-sequence" className={inputStyle} type="number" min="1" max="999999998" step="1" value={values.next_invoice_sequence} onChange={(event) => set('next_invoice_sequence', Math.min(999999998, Math.max(1, Number(event.target.value) || 1)))} />
          </label>
        </div>
      </section>
      <aside className="flex gap-3 rounded-2xl border border-primary/15 bg-primary/5 p-4 text-sm text-muted-foreground"><ShieldCheck className="h-5 w-5 shrink-0 text-primary" /><p>Rechnungen werden im Namen Ihres Anbieterdienstes erstellt. Alltagsnah stellt selbst keine Leistungen in Rechnung.</p></aside>
      <div className="sticky bottom-3 z-10 flex justify-end rounded-2xl border border-border/70 bg-background/90 p-3 backdrop-blur">
        <button data-testid="button-save-invoice-settings" disabled={saving} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-primary px-5 font-bold text-primary-foreground shadow-sm transition hover:-translate-y-0.5 disabled:opacity-50">
          {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : saved ? <Check className="h-4 w-4" /> : <Save className="h-4 w-4" />}
          {saving ? 'Speichern …' : saved ? 'Gespeichert' : 'Einstellungen speichern'}
        </button>
      </div>
    </form>}
  </main>;
}
