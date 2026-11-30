'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, LoadingBlock } from '@/components/feedback';
import { formatDate } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type AssistanceType = 'companionship' | 'shopping' | 'walk' | 'household' | 'other';
type ReceiptRow = {
  id: string;
  application_id: string;
  activity_date: string;
  activity_type: AssistanceType;
  duration_minutes: number;
  expense_amount: number | string;
  expense_note: string | null;
  insurer_confirmation_status: 'pending' | 'confirmed' | 'declined';
  neighborhood_volunteer_applications: {
    recipient_id: string;
    care_recipients: { full_name: string } | null;
  } | null;
};
type ReceiptDocument = {
  id: string;
  record_id: string | null;
  storage_path: string;
  title: string;
  status: 'quarantined' | 'available' | 'rejected';
};

const ACTIVITY_LABELS: Record<AssistanceType, string> = {
  companionship: 'Gesellschaft leisten',
  shopping: 'Einkauf',
  walk: 'Spaziergang',
  household: 'Alltag im Haushalt',
  other: 'Sonstige Nachbarschaftshilfe',
};
const INSURER_LABELS: Record<ReceiptRow['insurer_confirmation_status'], string> = {
  pending: 'Rückmeldung ausstehend',
  confirmed: 'Laut eigener Angabe bestätigt',
  declined: 'Laut eigener Angabe abgelehnt',
};

function euro(value: number | string) {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(Number(value) || 0);
}

export function FamilyNeighborhoodReceipts() {
  const [records, setRecords] = useState<ReceiptRow[] | null>(null);
  const [documents, setDocuments] = useState<ReceiptDocument[]>([]);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('neighborhood_assistance_records')
      .select('id, application_id, activity_date, activity_type, duration_minutes, expense_amount, expense_note, insurer_confirmation_status, neighborhood_volunteer_applications(recipient_id, care_recipients(full_name))')
      .order('activity_date', { ascending: false })
      .limit(200);
    if (error) {
      console.error('family neighborhood receipts load failed', error);
      setFailed(true);
      return;
    }
    const rows = (data ?? []) as unknown as ReceiptRow[];
    setRecords(rows);
    if (rows.length === 0) {
      setDocuments([]);
      return;
    }
    const { data: docs, error: docsError } = await supabase
      .from('neighborhood_assistance_documents')
      .select('id, record_id, storage_path, title, status')
      .in('record_id', rows.map((row) => row.id))
      .order('created_at', { ascending: false });
    if (docsError) {
      console.error('family neighborhood receipt documents load failed', docsError);
      setFailed(true);
      return;
    }
    setDocuments((docs ?? []) as ReceiptDocument[]);
  }, []);

  // This effect starts the private receipt load; state changes happen after the Supabase requests settle.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const openDocument = async (document: ReceiptDocument) => {
    if (document.status !== 'available') {
      toast.info(document.status === 'rejected' ? 'Diese Datei wurde abgelehnt.' : 'Diese Datei wird noch geprüft.');
      return;
    }
    const { data, error } = await supabase.storage
      .from('neighborhood-assistance')
      .createSignedUrl(document.storage_path, 60, { download: document.title });
    if (error || !data?.signedUrl) {
      console.error('family neighborhood receipt open failed', error);
      toast.error('Der private Beleg konnte nicht geöffnet werden.');
      return;
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
  };

  const printReceipt = (record: ReceiptRow) => {
    const recipient = record.neighborhood_volunteer_applications?.care_recipients?.full_name ?? 'Angehörige/r';
    const popup = window.open('', '_blank');
    if (!popup) {
      toast.error('Das Druckfenster wurde vom Browser blockiert.');
      return;
    }
    const safe = (value: string) => value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[character] ?? character);
    popup.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>Nachbarschaftshilfe-Beleg</title><style>body{font:16px/1.6 system-ui,sans-serif;color:#253a32;padding:36px;max-width:720px;margin:auto}h1{font:32px Georgia,serif}dt{font-weight:700;color:#52645a}dl{display:grid;grid-template-columns:200px 1fr;gap:10px;border-top:1px solid #ddd;padding-top:16px}dd{margin:0}.note{margin-top:28px;font-size:13px;color:#59685f}</style></head><body><p>Private Dokumentation · Nachbarschaftshilfe</p><h1>Nachweis geleisteter Hilfe</h1><dl><dt>Unterstützte Person</dt><dd>${safe(recipient)}</dd><dt>Datum</dt><dd>${safe(formatDate(record.activity_date))}</dd><dt>Art der Hilfe</dt><dd>${safe(ACTIVITY_LABELS[record.activity_type])}</dd><dt>Dauer</dt><dd>${record.duration_minutes} Minuten</dd><dt>Erfasste Auslagen</dt><dd>${safe(euro(record.expense_amount))}</dd><dt>Hinweis</dt><dd>${safe(record.expense_note || '—')}</dd><dt>Rückmeldung</dt><dd>${safe(INSURER_LABELS[record.insurer_confirmation_status])}</dd></dl><p class="note">Diese private Dokumentation ist keine Rechnung und keine Zusage zur Erstattung. Über eine mögliche Anerkennung und Erstattung entscheidet ausschließlich die zuständige Pflegekasse.</p><script>window.onload=()=>window.print()</script></body></html>`);
    popup.document.close();
  };

  return (
    <section className="mt-12 space-y-4">
      <div>
        <h2 className="font-display text-2xl">Nachbarschaftshilfe-Belege</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Sichtbar sind nur Hilfeleistungen für Personen, auf die Ihr Konto Zugriff hat. Dies sind private Nachweise, keine Rechnungen und keine Erstattungszusage.
        </p>
      </div>
      {failed ? (
        <ErrorNotice text="Die Belege konnten nicht geladen werden." onRetry={() => void load()} />
      ) : records === null ? (
        <LoadingBlock rows={2} />
      ) : records.length === 0 ? (
        <EmptyState icon={Printer} title="Noch keine Belege" text="Freigegebene Nachweise zur Nachbarschaftshilfe erscheinen hier, wenn sie für eine Person mit Ihrem Zugriff erfasst wurden." />
      ) : (
        <ul className="space-y-3">
          {records.map((record) => {
            const linked = documents.filter((document) => document.record_id === record.id);
            return (
              <li key={record.id} className="rounded-2xl border bg-white p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <p className="font-bold">{ACTIVITY_LABELS[record.activity_type]} · {record.neighborhood_volunteer_applications?.care_recipients?.full_name ?? 'Angehörige/r'}</p>
                    <p className="mt-1 text-sm text-muted-foreground">{formatDate(record.activity_date)} · {record.duration_minutes} Minuten · {euro(record.expense_amount)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{INSURER_LABELS[record.insurer_confirmation_status]} · keine Erstattungszusage</p>
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => printReceipt(record)}>
                    <Printer className="h-4 w-4" /> Beleg drucken
                  </Button>
                </div>
                {linked.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2 border-t pt-3">
                    {linked.map((document) => (
                      <Button key={document.id} type="button" variant="ghost" size="sm" disabled={document.status !== 'available'} onClick={() => void openDocument(document)}>
                        <Download className="h-4 w-4" />
                        {document.title}{document.status === 'quarantined' ? ' · Prüfung läuft' : document.status === 'rejected' ? ' · abgelehnt' : ''}
                      </Button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
