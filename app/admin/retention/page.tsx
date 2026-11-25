'use client';

import { useCallback, useEffect, useState } from 'react';
import { Check, Loader as Loader2, Timer } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { supabase } from '@/lib/supabase';

type Policy = {
  data_category: string;
  retention_days: number;
  auto_delete: boolean;
  legal_basis: string;
  description: string;
};

const NAMES: Record<string, string> = {
  helper_address_access: 'Adresse für Helfer/innen nach dem Einsatz',
  recipient_invites: 'Offene Einladungen',
  closed_care_requests: 'Abgeschlossene Anfragen',
  audit_logs: 'Protokolleinträge',
  service_records: 'Leistungsnachweise',
  reminders: 'Erledigte und abgesagte Erinnerungen',
  platform_events: 'Zugestellte Systemereignisse',
  documents: 'Hochgeladene Dokumente',
};

function PolicyRow({ policy, onSaved }: { policy: Policy; onSaved: () => void }) {
  const [days, setDays] = useState(String(policy.retention_days));
  const [saving, setSaving] = useState(false);
  const value = Number(days);
  const valid = Number.isInteger(value) && value >= 1 && value <= 3650;
  const dirty = value !== policy.retention_days;

  const save = async () => {
    setSaving(true);
    const { error } = await supabase.rpc('admin_update_retention', { p_category: policy.data_category, p_days: value });
    setSaving(false);
    if (error) {
      console.error('retention update failed', error);
      toast.error('Die Frist konnte nicht gespeichert werden.');
      return;
    }
    toast.success('Frist gespeichert.');
    onSaved();
  };

  return (
    <li className="grid gap-4 p-5 lg:grid-cols-[1fr_auto] lg:items-center">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-lg font-bold">{NAMES[policy.data_category] ?? policy.data_category}</p>
          <StatusBadge label={policy.auto_delete ? 'Automatisch' : 'Ausblenden / manuell'} tone={policy.auto_delete ? 'primary' : 'neutral'} />
        </div>
        <p className="mt-1 text-muted-foreground">{policy.description}</p>
        {policy.legal_basis && <p className="mt-1 text-sm text-muted-foreground">Grundlage: {policy.legal_basis}</p>}
      </div>
      <div className="flex items-center gap-2">
        <Input
          type="number"
          min={1}
          max={3650}
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="w-28 text-right text-lg font-bold"
          aria-label="Tage"
          aria-invalid={!valid}
        />
        <span className="font-bold text-muted-foreground">Tage</span>
        <Button onClick={save} disabled={!dirty || !valid || saving} size="icon" aria-label="Speichern">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
        </Button>
      </div>
    </li>
  );
}

export default function AdminRetentionPage() {
  const [rows, setRows] = useState<Policy[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.from('retention_policies').select('data_category, retention_days, auto_delete, legal_basis, description').order('data_category');
    if (error) {
      console.error('retention load failed', error);
      setFailed(true);
      return;
    }
    setRows((data ?? []) as Policy[]);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Aufbewahrungsfristen"
        text="Wie lange Daten gespeichert bleiben. Automatische Fristen werden jede Nacht um 3:15 Uhr angewendet. Leistungsnachweise unterliegen gesetzlichen Aufbewahrungspflichten; bitte Änderungen rechtlich prüfen lassen."
      />
      {failed ? (
        <ErrorNotice text="Die Fristen konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState icon={Timer} title="Keine Fristen" text="Es sind noch keine Aufbewahrungsfristen hinterlegt." />
      ) : (
        <ul className="divide-y rounded-3xl border bg-white">
          {rows.map((p) => <PolicyRow key={`${p.data_category}-${p.retention_days}`} policy={p} onSaved={load} />)}
        </ul>
      )}
    </div>
  );
}
