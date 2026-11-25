'use client';

import { useCallback, useEffect, useState } from 'react';
import { addDays, format } from 'date-fns';
import { Bell, Check, Plus, Repeat } from 'lucide-react';
import { toast } from 'sonner';
import { useSenior } from '@/components/senior/senior-context';
import { SeniorButton, SeniorCard, SeniorEmpty, SeniorError, SeniorField, SeniorLoading, SeniorPageTitle, seniorInput } from '@/components/senior/senior-ui';
import { useFeatureFlags } from '@/lib/feature-flags';
import { formatDateTime } from '@/lib/format';
import { RECURRENCE_LABELS, fetchActiveReminders, type Reminder } from '@/lib/senior-data';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

export default function SeniorRemindersPage() {
  const { self } = useSenior();
  const { isOn } = useFeatureFlags();
  const [rows, setRows] = useState<Reminder[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  const [time, setTime] = useState('09:00');
  const [recurrence, setRecurrence] = useState<Reminder['recurrence']>('none');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setRows(await fetchActiveReminders(self.id));
    } catch (err) {
      console.error('senior reminders failed', err);
      setFailed(true);
    }
  }, [self.id]);

  useEffect(() => {
    load();
  }, [load]);

  const done = async (r: Reminder) => {
    setBusy(r.id);
    const { data, error } = await supabase.rpc('set_reminder_status', { p_id: r.id, p_status: 'completed' });
    setBusy(null);
    if (error) {
      console.error('senior reminder done failed', error);
      toast.error('Das hat leider nicht geklappt.');
      return;
    }
    toast.success(data === 'rescheduled' ? 'Erledigt! Die nächste Erinnerung ist eingeplant.' : 'Erledigt!');
    load();
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    const { error } = await supabase.rpc('save_reminder', {
      p_id: null,
      p_recipient: self.id,
      p_title: title.trim(),
      p_notes: '',
      p_due_at: new Date(`${day}T${time}`).toISOString(),
      p_recurrence: isOn('recurring_tasks') ? recurrence : 'none',
      p_assigned_to: null,
    });
    setSaving(false);
    if (error) {
      console.error('senior reminder save failed', error);
      toast.error('Die Erinnerung konnte nicht gespeichert werden.');
      return;
    }
    toast.success('Erinnerung gespeichert.');
    setAdding(false);
    setTitle('');
    setRecurrence('none');
    load();
  };

  const now = new Date();

  return (
    <div>
      <SeniorPageTitle title="Meine Erinnerungen" text="Woran Sie denken möchten. Ihre Familie kann hier auch Erinnerungen für Sie eintragen." />
      <p className="mb-6 rounded-2xl border-[3px] border-foreground/15 bg-white p-4 text-lg">
        Hinweis: Die Erinnerungen stehen nur hier in der App. Anrufe oder SMS gibt es dafür noch nicht.
      </p>

      {adding ? (
        <SeniorCard className="mb-6">
          <form onSubmit={save} className="space-y-6">
            <SeniorField id="rem-title" label="Woran soll ich Sie erinnern?">
              <input id="rem-title" className={seniorInput} required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Mülltonne rausstellen" />
            </SeniorField>
            <div className="grid gap-6 sm:grid-cols-2">
              <SeniorField id="rem-day" label="Tag">
                <input id="rem-day" type="date" className={seniorInput} required min={format(new Date(), 'yyyy-MM-dd')} value={day} onChange={(e) => setDay(e.target.value)} />
              </SeniorField>
              <SeniorField id="rem-time" label="Uhrzeit">
                <input id="rem-time" type="time" className={seniorInput} required value={time} onChange={(e) => setTime(e.target.value)} />
              </SeniorField>
            </div>
            {isOn('recurring_tasks') && (
              <fieldset>
                <legend className="mb-3 text-xl font-bold">Wie oft?</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(Object.keys(RECURRENCE_LABELS) as Reminder['recurrence'][]).map((r) => (
                    <button
                      type="button"
                      key={r}
                      onClick={() => setRecurrence(r)}
                      aria-pressed={recurrence === r}
                      className={cn('min-h-[64px] rounded-2xl border-[3px] text-xl font-bold', recurrence === r ? 'border-primary bg-primary text-primary-foreground' : 'border-foreground/20 bg-white')}
                    >
                      {RECURRENCE_LABELS[r]}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            <div className="flex flex-col-reverse gap-4 sm:flex-row">
              <SeniorButton type="button" variant="outline" onClick={() => setAdding(false)}>Abbrechen</SeniorButton>
              <SeniorButton type="submit" busy={saving} icon={Check} className="flex-1">Speichern</SeniorButton>
            </div>
          </form>
        </SeniorCard>
      ) : (
        <SeniorButton icon={Plus} className="mb-6 w-full" onClick={() => setAdding(true)}>Neue Erinnerung</SeniorButton>
      )}

      {failed ? (
        <SeniorError text="Die Erinnerungen konnten nicht geladen werden." onRetry={load} />
      ) : rows === null ? (
        <SeniorLoading />
      ) : rows.length === 0 ? (
        <SeniorEmpty icon={Bell} title="Keine Erinnerungen" text="Zurzeit gibt es nichts, woran Sie denken müssen." />
      ) : (
        <ul className="space-y-4">
          {rows.map((r) => {
            const due = new Date(r.due_at) <= now;
            return (
              <li key={r.id}>
                <SeniorCard className={cn(due && 'border-amber-700 bg-amber-50')}>
                  {due && <p className="mb-2 text-lg font-bold text-amber-900">Jetzt fällig</p>}
                  <p className="text-2xl font-bold">{r.title}</p>
                  <p className="mt-1 text-xl text-foreground/80">{formatDateTime(r.due_at)}</p>
                  {r.recurrence !== 'none' && (
                    <p className="mt-1 flex items-center gap-2 text-xl text-foreground/80"><Repeat className="h-6 w-6" /> {RECURRENCE_LABELS[r.recurrence]}</p>
                  )}
                  {r.notes && <p className="mt-2 text-xl">{r.notes}</p>}
                  <SeniorButton icon={Check} busy={busy === r.id} className="mt-5 w-full sm:w-auto" onClick={() => done(r)}>Erledigt</SeniorButton>
                </SeniorCard>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
