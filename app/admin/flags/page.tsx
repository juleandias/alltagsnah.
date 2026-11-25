'use client';

import { useCallback, useEffect, useState } from 'react';
import { ToggleRight } from 'lucide-react';
import { toast } from 'sonner';
import { Switch } from '@/components/ui/switch';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { MaturityBadge } from '@/components/maturity-badge';
import { fetchFeatureFlags, type FeatureFlag } from '@/lib/feature-flags';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

export default function AdminFlagsPage() {
  const [flags, setFlags] = useState<FeatureFlag[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setFlags(await fetchFeatureFlags());
    } catch (err) {
      console.error('flags load failed', err);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggle = async (f: FeatureFlag, enabled: boolean) => {
    setBusy(f.key);
    const { error } = await supabase.rpc('admin_set_feature_flag', { p_key: f.key, p_enabled: enabled });
    setBusy(null);
    if (error) {
      console.error('flag toggle failed', error);
      toast.error('Die Funktion konnte nicht umgeschaltet werden.');
      return;
    }
    toast.success(`${f.label} ${enabled ? 'eingeschaltet' : 'ausgeschaltet'}.`);
    load();
  };

  return (
    <div>
      <PageHeader title="Funktionen" text="Neue Bereiche gezielt ein- oder ausschalten. Jede Änderung wird im Protokoll festgehalten." />
      {failed ? (
        <ErrorNotice text="Die Funktionen konnten nicht geladen werden." onRetry={load} />
      ) : flags === null ? (
        <LoadingBlock rows={4} />
      ) : flags.length === 0 ? (
        <EmptyState icon={ToggleRight} title="Keine Funktionen" text="Es sind noch keine schaltbaren Funktionen eingerichtet." />
      ) : (
        <ul className="divide-y overflow-hidden rounded-3xl border bg-white">
          {flags.map((f) => {
            const planned = f.maturity === 'planned';
            return (
              <li key={f.key} className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 text-lg font-bold">
                    {f.label} <MaturityBadge maturity={f.maturity} />
                  </p>
                  <p className="text-muted-foreground">{f.description}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    <code className="rounded bg-muted px-1.5 py-0.5">{f.key}</code> · zuletzt geändert {formatDateTime(f.updated_at)}
                  </p>
                </div>
                {planned ? (
                  <span className="rounded-full bg-muted px-4 py-2 text-sm font-bold text-muted-foreground">Noch nicht verfügbar</span>
                ) : (
                  <label className="flex items-center gap-3 font-bold">
                    {f.enabled ? 'An' : 'Aus'}
                    <Switch checked={f.enabled} disabled={busy === f.key} onCheckedChange={(v) => toggle(f, v)} aria-label={`${f.label} umschalten`} />
                  </label>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
