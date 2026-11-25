'use client';

import { useCallback, useEffect, useState } from 'react';
import { ClipboardList, Undo2 } from 'lucide-react';
import { toast } from 'sonner';
import { useSenior } from '@/components/senior/senior-context';
import { SeniorButton, SeniorCard, SeniorEmpty, SeniorError, SeniorLinkButton, SeniorLoading, SeniorPageTitle } from '@/components/senior/senior-ui';
import { formatDate } from '@/lib/format';
import { SIMPLE_REQUEST_STATUS, fetchSeniorRequests, type SeniorRequest } from '@/lib/senior-data';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

const TONE = {
  wait: 'bg-amber-100 text-amber-950 border-amber-700',
  ok: 'bg-emerald-100 text-emerald-950 border-emerald-700',
  stop: 'bg-stone-200 text-stone-800 border-stone-500',
};

export default function SeniorRequestsPage() {
  const { self } = useSenior();
  const [rows, setRows] = useState<SeniorRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setRows(await fetchSeniorRequests(self.id));
    } catch (err) {
      console.error('senior requests failed', err);
      setFailed(true);
    }
  }, [self.id]);

  useEffect(() => {
    load();
  }, [load]);

  const withdraw = async (id: string) => {
    setBusy(true);
    const { error } = await supabase.rpc('cancel_care_request', { p_request: id });
    setBusy(false);
    setConfirming(null);
    if (error) {
      console.error('senior withdraw failed', error);
      toast.error('Das Zurücknehmen hat nicht geklappt. Vielleicht wurde schon jemand gefunden.');
      load();
      return;
    }
    toast.success('Die Anfrage ist zurückgenommen.');
    load();
  };

  return (
    <div>
      <SeniorPageTitle title="Meine Anfragen" text="Hier sehen Sie, ob schon jemand für Sie gefunden wurde." />
      {failed ? (
        <SeniorError text="Die Anfragen konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <SeniorLoading />
      ) : rows.length === 0 ? (
        <SeniorEmpty
          icon={ClipboardList}
          title="Noch keine Anfragen"
          text="Wenn Sie Hilfe brauchen, ist das schnell erledigt."
          action={<SeniorLinkButton href="/senior/hilfe" className="w-full">Hilfe holen</SeniorLinkButton>}
        />
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => {
            const s = SIMPLE_REQUEST_STATUS[r.matching_status];
            const open = ['unmatched', 'offered', 'no_match'].includes(r.matching_status);
            return (
              <li key={r.id}>
                <SeniorCard>
                  <span className={cn('inline-block rounded-full border-2 px-4 py-1 text-lg font-bold', TONE[s.tone])}>{s.label}</span>
                  <p className="mt-3 text-2xl font-bold">{r.service_categories?.name ?? 'Hilfe im Alltag'}</p>
                  {r.preferred_date && <p className="text-xl text-foreground/80">ab {formatDate(r.preferred_date, 'EEEE, d. MMMM')}</p>}
                  <p className="mt-2 text-xl">
                    {r.matching_status === 'accepted' && r.organizations?.name ? `${r.organizations.name} hilft Ihnen. Der Dienst meldet sich wegen des Termins.` : s.text}
                  </p>
                  {open && (
                    confirming === r.id ? (
                      <div className="mt-5 rounded-2xl border-[3px] border-red-700 bg-red-50 p-4">
                        <p className="text-xl font-bold text-red-900">Wirklich zurücknehmen?</p>
                        <div className="mt-4 grid gap-3 sm:grid-cols-2">
                          <SeniorButton variant="danger" busy={busy} onClick={() => withdraw(r.id)}>Ja, zurücknehmen</SeniorButton>
                          <SeniorButton variant="outline" onClick={() => setConfirming(null)}>Nein, behalten</SeniorButton>
                        </div>
                      </div>
                    ) : (
                      <SeniorButton variant="outline" icon={Undo2} className="mt-5 w-full sm:w-auto" onClick={() => setConfirming(r.id)}>
                        Anfrage zurücknehmen
                      </SeniorButton>
                    )
                  )}
                </SeniorCard>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
