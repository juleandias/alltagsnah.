'use client';

import { useCallback, useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type AuditEntry = {
  id: number;
  created_at: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  organization_name: string | null;
  actor_name: string | null;
  details: Record<string, unknown> | null;
};

const ACTION_LABELS: Record<string, string> = {
  'organization.status_changed': 'Anbieter-Status geändert',
  'organization.member_added': 'Teammitglied hinzugefügt',
  'organization.member_removed': 'Teammitglied entfernt',
  'recipient.access_granted': 'Zugriff auf Angehörige/n erteilt',
  'recipient.access_revoked': 'Zugriff auf Angehörige/n entzogen',
  'care_request.created': 'Anfrage erstellt',
  'care_request.matched': 'Anfrage an Anbieter verteilt',
  'care_request.confirmed': 'Anfrage bestätigt',
  'care_request.declined': 'Anfrage verworfen',
  'care_request.cancelled': 'Anfrage zurückgezogen',
  'care_request.accepted': 'Anfrage übernommen',
  'care_request.offered_by_admin': 'Anfrage manuell weitergeleitet',
  'care_request.offer_declined': 'Anbieter hat abgelehnt',
  'consent.granted': 'Einwilligung erteilt',
  'consent.revoked': 'Einwilligung widerrufen',
  'privacy.data_exported': 'Datenauskunft heruntergeladen',
  'account.deleted': 'Konto gelöscht',
  'retention.updated': 'Aufbewahrungsfrist geändert',
  'feature_flag.changed': 'Funktion ein-/ausgeschaltet',
  'document.uploaded': 'Dokument hochgeladen',
  'document.deleted': 'Dokument gelöscht',
};

const LIMITS = [100, 250, 500];

export default function AdminAuditPage() {
  const [limit, setLimit] = useState(100);
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase.rpc('admin_audit_log', { p_limit: limit });
    if (error || !Array.isArray(data)) {
      console.error('audit load failed', error);
      setFailed(true);
      return;
    }
    setRows(data as AuditEntry[]);
  }, [limit]);

  useEffect(() => {
    load();
  }, [load]);

  const q = query.trim().toLowerCase();
  const visible = (rows ?? []).filter(
    (r) => !q || [r.action, ACTION_LABELS[r.action], r.actor_name, r.organization_name].some((v) => v?.toLowerCase().includes(q))
  );

  return (
    <div>
      <PageHeader title="Protokoll" text="Nachvollziehbar, wer wann was an Zugriffen, Anbietern und Anfragen geändert hat. Einträge können nicht bearbeitet werden." />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nach Aktion, Person oder Anbieter filtern"
          className="h-11 min-w-0 flex-1 rounded-xl border bg-white px-4 outline-none transition-shadow focus:ring-2 focus:ring-primary/40"
        />
        <select value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="h-11 rounded-xl border bg-white px-3 font-bold" aria-label="Anzahl Einträge">
          {LIMITS.map((l) => <option key={l} value={l}>Letzte {l}</option>)}
        </select>
      </div>

      {failed ? (
        <ErrorNotice text="Das Protokoll konnte nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={4} />
      ) : visible.length === 0 ? (
        <EmptyState icon={History} title="Keine Einträge" text="Für diese Auswahl gibt es keine Protokolleinträge." />
      ) : (
        <ol className="divide-y overflow-hidden rounded-3xl border bg-white">
          {visible.map((r) => (
            <li key={r.id} className="grid gap-1 p-4 sm:grid-cols-[11rem_1fr] sm:gap-4">
              <time className="text-sm font-bold text-muted-foreground">{formatDateTime(r.created_at)}</time>
              <div className="min-w-0">
                <p className="font-bold">{ACTION_LABELS[r.action] ?? r.action}</p>
                <p className="text-sm text-muted-foreground">
                  {r.actor_name ? `von ${r.actor_name}` : 'System'}
                  {r.organization_name && ` · ${r.organization_name}`}
                </p>
                {r.details && Object.keys(r.details).length > 0 && (
                  <p className="mt-1 truncate font-mono text-xs text-muted-foreground">{JSON.stringify(r.details)}</p>
                )}
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
