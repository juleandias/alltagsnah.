'use client';

import { useCallback, useEffect, useState } from 'react';
import { Radio } from 'lucide-react';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { StatusBadge } from '@/components/status-badge';
import { formatDateTime, type Tone } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type PlatformEvent = {
  id: string;
  event_type: string;
  version: number;
  entity_type: string;
  entity_id: string;
  organization_id: string | null;
  organization_name: string | null;
  occurred_at: string;
  data: Record<string, unknown>;
  delivery_status: 'pending' | 'delivered' | 'failed';
  attempts: number;
  delivered_at: string | null;
};

const TYPE_LABELS: Record<string, string> = {
  'request.created': 'Anfrage erstellt',
  'request.withdrawn': 'Anfrage zurückgezogen',
  'request.offered': 'Anfrage an Anbieter verteilt',
  'request.accepted': 'Anfrage übernommen',
  'request.declined': 'Anbieter hat abgelehnt',
  'request.expired': 'Anfrage abgelaufen',
  'booking.created': 'Auftrag angelegt',
  'appointment.scheduled': 'Termin geplant',
  'appointment.changed': 'Termin geändert',
  'helper.assigned': 'Helfer/in zugeteilt',
  'visit.started': 'Einsatz begonnen',
  'visit.completed': 'Einsatz abgeschlossen',
  'document.uploaded': 'Dokument hochgeladen',
  'reminder.due': 'Erinnerung fällig',
  'helper.substitution_requested': 'Vertretung angefragt',
  'service_record.missing': 'Leistungsnachweis fehlt',
  'qualification.expiring': 'Qualifikation läuft ab',
  'provider.approved': 'Anbieter freigeschaltet',
  'provider.suspended': 'Anbieter gesperrt',
};

const DELIVERY: Record<PlatformEvent['delivery_status'], { label: string; tone: Tone }> = {
  pending: { label: 'Wartet', tone: 'warning' },
  delivered: { label: 'Zugestellt', tone: 'success' },
  failed: { label: 'Fehlgeschlagen', tone: 'error' },
};

export default function AdminEventsPage() {
  const [type, setType] = useState('');
  const [rows, setRows] = useState<PlatformEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    setRows(null);
    const { data, error } = await supabase.rpc('admin_list_platform_events', { p_limit: 200, p_type: type || null });
    if (error || !Array.isArray(data)) {
      console.error('events load failed', error);
      setFailed(true);
      return;
    }
    setRows(data as PlatformEvent[]);
  }, [type]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Systemereignisse"
        text="Technische Ereignisse für spätere Automatisierungen. Sie enthalten nur Kennungen und Status – keine Namen, Adressen oder Notizen."
        action={
          <select
            value={type}
            onChange={(e) => setType(e.target.value)}
            className="h-12 rounded-xl border bg-white px-4 font-bold"
            aria-label="Nach Ereignis filtern"
          >
            <option value="">Alle Ereignisse</option>
            {Object.entries(TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        }
      />
      <p className="mb-6 rounded-2xl bg-secondary px-5 py-4">
        Die Weitergabe an externe Automatisierung ist vorbereitet, aber erst aktiv, wenn „Automatisierung (n8n)“ eingeschaltet und ein Zugangsschlüssel hinterlegt ist.
      </p>
      {failed ? (
        <ErrorNotice text="Die Ereignisse konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={4} />
      ) : rows.length === 0 ? (
        <EmptyState icon={Radio} title="Noch keine Ereignisse" text="Sobald Anfragen, Termine oder Anbieter-Freigaben passieren, erscheinen sie hier." />
      ) : (
        <ul className="divide-y overflow-hidden rounded-3xl border bg-white">
          {rows.map((e) => {
            const d = DELIVERY[e.delivery_status] ?? DELIVERY.pending;
            return (
              <li key={e.id} className="flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:gap-4">
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{TYPE_LABELS[e.event_type] ?? e.event_type}</p>
                  <p className="truncate text-sm text-muted-foreground">
                    {formatDateTime(e.occurred_at)} · <code>{e.event_type}</code> v{e.version}
                    {e.organization_name && ` · ${e.organization_name}`}
                  </p>
                </div>
                <span className="text-sm text-muted-foreground">{e.attempts} Versuch{e.attempts === 1 ? '' : 'e'}</span>
                <StatusBadge label={d.label} tone={d.tone} />
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
