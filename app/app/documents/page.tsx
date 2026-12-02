'use client';

import { useCallback, useEffect, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FAMILY_RECORD_SELECT, ServiceRecordCard, type RecordWithHelper } from '@/components/booking-details';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { DocumentVault } from '@/components/family/document-vault';
import { FamilyInvoiceList } from '@/components/family/family-invoice-list';
import { FamilyNeighborhoodReceipts } from '@/components/family/neighborhood-receipts';
import { supabase } from '@/lib/supabase';

type Row = RecordWithHelper & {
  appointments: { bookings: { care_recipients: { full_name: string } | null; service_categories: { name: string } | null; organizations: { name: string } | null } | null } | null;
};

export default function DocumentsPage() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('service_records')
      .select(`${FAMILY_RECORD_SELECT}, appointments(bookings(care_recipients(full_name), service_categories(name)))`)
      .eq('status', 'released')
      .order('started_at', { ascending: false });
    if (error) {
      console.error('documents load failed', error);
      setFailed(true);
      return;
    }
    setRows((data ?? []) as unknown as Row[]);
  }, []);

  // This effect starts the released-document load; state changes happen after the Supabase request settles.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  return (
    <div>
      <PageHeader
        title="Dokumente"
        text="Ihre eigenen Unterlagen und freigegebene Leistungsnachweise – z. B. für die Abrechnung mit der Pflegekasse."
        action={rows && rows.length > 0 ? <Button variant="outline" size="lg" onClick={() => window.print()}><Printer className="h-5 w-5" /> Drucken</Button> : undefined}
      />
      <DocumentVault />
      <FamilyNeighborhoodReceipts />
      <FamilyInvoiceList />
      <h2 className="mb-4 mt-12 font-display text-2xl">Leistungsnachweise</h2>
      {failed ? (
        <ErrorNotice text="Die Leistungsnachweise konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState icon={FileText} title="Noch keine Nachweise" text="Nach jedem Einsatz dokumentiert die Helferin oder der Helfer die Leistung. Sobald der Anbieter den Nachweis freigibt, finden Sie ihn hier." />
      ) : (
        <div className="space-y-4">
          {rows.map((r) => {
            const b = r.appointments?.bookings;
            return (
              <ServiceRecordCard
                key={r.id}
                record={r}
                title={`${b?.service_categories?.name ?? 'Leistung'} · ${b?.care_recipients?.full_name ?? ''} · ${b?.organizations?.name ?? ''}`}
              />
            );
          })}
        </div>
      )}
    </div>
  );
}
