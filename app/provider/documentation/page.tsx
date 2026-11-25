'use client';

import { useCallback, useEffect, useState } from 'react';
import { CheckCheck, ClipboardCheck, Loader as Loader2, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { RECORD_SELECT, ServiceRecordCard, type RecordWithHelper } from '@/components/booking-details';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { useOrg } from '@/components/provider/org-context';
import { RECORD_STATUS } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';
import type { RecordStatus } from '@/lib/types';

type Row = RecordWithHelper & { appointments: { bookings: { care_recipients: { full_name: string } | null; service_categories: { name: string } | null } | null } | null };

const TABS: RecordStatus[] = ['submitted', 'returned', 'released'];

export default function ProviderDocumentationPage() {
  const { orgId } = useOrg();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<RecordStatus>('submitted');
  const [busy, setBusy] = useState<string | null>(null);
  const [returning, setReturning] = useState<Row | null>(null);
  const [comment, setComment] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('service_records')
      .select(`${RECORD_SELECT}, appointments(bookings(care_recipients(full_name), service_categories(name)))`)
      .eq('organization_id', orgId)
      .order('started_at', { ascending: false });
    if (error) {
      console.error('records load failed', error);
      setFailed(true);
      return;
    }
    setRows((data ?? []) as unknown as Row[]);
  }, [orgId]);

  useEffect(() => {
    load();
  }, [load]);

  const release = async (id: string) => {
    setBusy(id);
    const { error } = await supabase.rpc('release_service_record', { p_record: id });
    setBusy(null);
    if (error) {
      console.error('release failed', error);
      toast.error('Der Nachweis konnte nicht freigegeben werden.');
      return;
    }
    toast.success('Freigegeben. Die Familie kann den Nachweis jetzt sehen.');
    load();
  };

  const sendBack = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!returning || !comment.trim()) return;
    setBusy(returning.id);
    const { error } = await supabase.rpc('return_service_record', { p_record: returning.id, p_comment: comment.trim() });
    setBusy(null);
    if (error) {
      console.error('return failed', error);
      toast.error('Der Nachweis konnte nicht zurückgegeben werden.');
      return;
    }
    toast.success('Zur Korrektur zurückgegeben.');
    setReturning(null);
    setComment('');
    load();
  };

  const visible = rows?.filter((r) => r.status === tab) ?? [];

  return (
    <div>
      <PageHeader title="Leistungsnachweise" text="Prüfen Sie die Dokumentation Ihres Teams. Erst nach Ihrer Freigabe sieht die Familie den Nachweis." />
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={cn('rounded-full border-2 px-5 py-2.5 font-bold transition-all', tab === t ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-white hover:border-primary/40')}
          >
            {RECORD_STATUS[t].label} <span className="ml-1 opacity-70">{rows?.filter((r) => r.status === t).length ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="mt-6 space-y-4">
        {failed ? (
          <ErrorNotice text="Die Nachweise konnten nicht geladen werden." onRetry={load} />
        ) : rows === null ? (
          <LoadingBlock rows={3} />
        ) : visible.length === 0 ? (
          <EmptyState icon={ClipboardCheck} title="Nichts zu tun" text={tab === 'submitted' ? 'Neue Nachweise Ihres Teams erscheinen hier zur Prüfung.' : 'Hier ist noch nichts.'} />
        ) : (
          visible.map((r) => (
            <div key={r.id}>
              <ServiceRecordCard record={r} showStatus title={`${r.appointments?.bookings?.service_categories?.name ?? 'Leistung'} · ${r.appointments?.bookings?.care_recipients?.full_name ?? ''}`} />
              {r.status === 'submitted' && (
                <div className="-mt-3 flex flex-wrap gap-3 rounded-b-3xl border border-t-0 bg-white px-6 pb-5 pt-6">
                  <Button onClick={() => release(r.id)} disabled={busy === r.id}>
                    {busy === r.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCheck className="h-4 w-4" />} Freigeben
                  </Button>
                  <Button variant="outline" onClick={() => setReturning(r)} disabled={busy === r.id}>
                    <Undo2 className="h-4 w-4" /> Zur Korrektur
                  </Button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      <Dialog open={!!returning} onOpenChange={(o) => !o && setReturning(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Zur Korrektur zurückgeben</DialogTitle>
            <DialogDescription>Was soll die Helferin oder der Helfer ändern?</DialogDescription>
          </DialogHeader>
          <form onSubmit={sendBack} className="space-y-4">
            <Textarea required maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="z. B. Bitte die tatsächliche Endzeit eintragen." />
            <Button type="submit" size="lg" className="w-full" disabled={!comment.trim() || !!busy}>Zurückgeben</Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
