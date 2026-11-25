'use client';

import { useCallback, useEffect, useState } from 'react';
import { Bell, Check, Plus, Repeat, UserRound, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useAuth } from '@/components/auth-provider';
import { EmptyState, ErrorNotice, LoadingBlock, PageHeader } from '@/components/feedback';
import { ReminderDialog } from '@/components/family/reminder-dialog';
import { StatusBadge } from '@/components/status-badge';
import { formatDateTime } from '@/lib/format';
import { fetchRecipientRefs, type RecipientRef } from '@/lib/queries';
import { REMINDER_SELECT, RECURRENCE_LABELS, type Reminder } from '@/lib/senior-data';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

type Tab = 'active' | 'closed';

export default function RemindersPage() {
  const { session } = useAuth();
  const uid = session?.user.id;
  const [tab, setTab] = useState<Tab>('active');
  const [rows, setRows] = useState<Reminder[] | null>(null);
  const [recipients, setRecipients] = useState<RecipientRef[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!uid) return;
    setFailed(false);
    try {
      const [list, refs] = await Promise.all([
        supabase
          .from('reminders')
          .select(REMINDER_SELECT)
          .in('status', tab === 'active' ? ['active'] : ['completed', 'cancelled'])
          .order('due_at', { ascending: tab === 'active' })
          .limit(100),
        fetchRecipientRefs(uid),
      ]);
      if (list.error) throw list.error;
      setRows((list.data ?? []) as Reminder[]);
      setRecipients(refs);
    } catch (err) {
      console.error('reminders load failed', err);
      setFailed(true);
    }
  }, [uid, tab]);

  useEffect(() => {
    setRows(null);
    load();
  }, [load]);

  const setStatus = async (r: Reminder, status: 'completed' | 'cancelled') => {
    setBusy(r.id);
    const { data, error } = await supabase.rpc('set_reminder_status', { p_id: r.id, p_status: status });
    setBusy(null);
    if (error) {
      console.error('reminder status failed', error);
      toast.error('Die Erinnerung konnte nicht geändert werden.');
      return;
    }
    toast.success(data === 'rescheduled' ? 'Erledigt – die nächste Wiederholung ist eingeplant.' : status === 'completed' ? 'Als erledigt markiert.' : 'Erinnerung abgesagt.');
    load();
  };

  const names = new Map(recipients.map((r) => [r.id, r.full_name]));
  const now = new Date();

  return (
    <div>
      <PageHeader
        title="Erinnerungen"
        text="Wiederkehrende Aufgaben und Termine, an die Sie oder Ihre Angehörigen denken sollten."
        action={<Button size="lg" onClick={() => setOpen(true)}><Plus className="h-5 w-5" /> Neue Erinnerung</Button>}
      />
      <Tabs value={tab} onValueChange={(v) => setTab(v as Tab)} className="mb-6">
        <TabsList>
          <TabsTrigger value="active">Aktiv</TabsTrigger>
          <TabsTrigger value="closed">Erledigt & abgesagt</TabsTrigger>
        </TabsList>
      </Tabs>

      {failed ? (
        <ErrorNotice text="Die Erinnerungen konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <LoadingBlock rows={3} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={Bell}
          title={tab === 'active' ? 'Keine offenen Erinnerungen' : 'Noch nichts erledigt'}
          text={tab === 'active' ? 'Legen Sie Erinnerungen an, z. B. für Rezepte, Müllabfuhr oder Anrufe.' : 'Erledigte und abgesagte Erinnerungen erscheinen hier.'}
          action={tab === 'active' ? <Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> Erinnerung anlegen</Button> : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => {
            const due = r.status === 'active' && new Date(r.due_at) <= now;
            return (
              <li key={r.id} className={cn('flex flex-col gap-4 rounded-2xl border bg-white p-5 transition-shadow hover:shadow-sm sm:flex-row sm:items-center', due && 'border-amber-300 bg-amber-50/70')}>
                <span className={cn('flex h-12 w-12 shrink-0 items-center justify-center rounded-xl', due ? 'bg-amber-100 text-amber-800' : 'bg-secondary text-primary')}>
                  <Bell className="h-6 w-6" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-lg font-bold">{r.title}</p>
                    {due && <StatusBadge label="Fällig" tone="warning" />}
                    {r.status === 'completed' && <StatusBadge label="Erledigt" tone="success" />}
                    {r.status === 'cancelled' && <StatusBadge label="Abgesagt" tone="neutral" />}
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground">
                    <span>{formatDateTime(r.due_at)}</span>
                    <span className="inline-flex items-center gap-1"><UserRound className="h-4 w-4" />{r.recipient_id ? names.get(r.recipient_id) ?? 'Angehörige/r' : 'Nur für mich'}</span>
                    {r.recurrence !== 'none' && <span className="inline-flex items-center gap-1"><Repeat className="h-4 w-4" />{RECURRENCE_LABELS[r.recurrence]}</span>}
                    {r.completed_count > 0 && <span>{r.completed_count}× erledigt</span>}
                  </p>
                  {r.notes && <p className="mt-2 text-sm">{r.notes}</p>}
                </div>
                {r.status === 'active' && (
                  <div className="flex gap-2">
                    <Button disabled={busy === r.id} onClick={() => setStatus(r, 'completed')}><Check className="h-4 w-4" /> Erledigt</Button>
                    <Button variant="ghost" disabled={busy === r.id} onClick={() => setStatus(r, 'cancelled')}><X className="h-4 w-4" /> Absagen</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <ReminderDialog open={open} onOpenChange={setOpen} recipients={recipients} onSaved={load} />
    </div>
  );
}
