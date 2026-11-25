'use client';

import { useEffect, useState } from 'react';
import { Check, Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { supabase } from '@/lib/supabase';
import { SERVICE_TASKS, formatDate, formatDuration, formatTime } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Assignment } from '@/components/helper/data';

function toIso(dayIso: string, time: string) {
  return new Date(`${formatDate(dayIso, 'yyyy-MM-dd')}T${time}:00`).toISOString();
}

export function RecordForm({ a, onSaved }: { a: Assignment; onSaved: () => void }) {
  const [start, setStart] = useState(formatTime(a.starts_at));
  const [end, setEnd] = useState(formatTime(a.ends_at));
  const [tasks, setTasks] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (a.record_status !== 'returned') return;
    supabase
      .from('service_records')
      .select('started_at, ended_at, tasks, notes')
      .eq('appointment_id', a.appointment_id)
      .maybeSingle()
      .then(({ data, error }) => {
        if (error || !data) {
          if (error) console.error('previous record load failed', error);
          return;
        }
        setStart(formatTime(data.started_at));
        setEnd(formatTime(data.ended_at));
        setTasks(Array.isArray(data.tasks) ? data.tasks : []);
        setNotes(data.notes ?? '');
      });
  }, [a.appointment_id, a.record_status]);

  const startIso = toIso(a.starts_at, start);
  const endIso = toIso(a.starts_at, end);
  const minutes = Math.round((Date.parse(endIso) - Date.parse(startIso)) / 60000);
  const timeValid = minutes > 0 && minutes <= 720;

  const toggle = (task: string) =>
    setTasks((t) => (t.includes(task) ? t.filter((x) => x !== task) : [...t, task]));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!timeValid) {
      toast.error('Bitte prüfen Sie Beginn und Ende des Einsatzes.');
      return;
    }
    if (tasks.length === 0 && !notes.trim()) {
      toast.error('Bitte wählen Sie mindestens eine Tätigkeit oder schreiben Sie eine Notiz.');
      return;
    }
    setSaving(true);
    const { error } = await supabase.rpc('submit_service_record', {
      p_appointment: a.appointment_id,
      p_started: startIso,
      p_ended: endIso,
      p_tasks: tasks,
      p_notes: notes.trim(),
    });
    setSaving(false);
    if (error) {
      console.error('submit record failed', error);
      toast.error('Der Nachweis konnte nicht gesendet werden. Bitte versuchen Sie es erneut.');
      return;
    }
    toast.success('Danke! Ihr Nachweis wurde an den Dienst gesendet.');
    onSaved();
  };

  return (
    <form onSubmit={submit} className="space-y-6 rounded-3xl border bg-white p-6">
      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="start" className="text-base font-bold">Beginn</Label>
          <Input id="start" type="time" required value={start} onChange={(e) => setStart(e.target.value)} className="h-14 text-xl" />
        </div>
        <div className="space-y-2">
          <Label htmlFor="end" className="text-base font-bold">Ende</Label>
          <Input id="end" type="time" required value={end} onChange={(e) => setEnd(e.target.value)} className="h-14 text-xl" />
        </div>
        <p className={cn('col-span-2 font-bold', timeValid ? 'text-muted-foreground' : 'text-red-700')}>
          {timeValid ? `Dauer: ${formatDuration(minutes)}` : 'Das Ende muss nach dem Beginn liegen (höchstens 12 Stunden).'}
        </p>
      </div>

      <fieldset>
        <legend className="text-base font-bold">Was wurde erledigt?</legend>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {SERVICE_TASKS.map((task) => {
            const on = tasks.includes(task);
            return (
              <button
                type="button"
                key={task}
                aria-pressed={on}
                onClick={() => toggle(task)}
                className={cn(
                  'flex items-center gap-3 rounded-xl border-2 px-4 py-3.5 text-left text-lg font-bold transition-all',
                  on ? 'border-primary bg-accent text-accent-foreground' : 'border-border bg-white hover:border-primary/40'
                )}
              >
                <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border-2 transition-colors', on ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/40')}>
                  {on && <Check className="h-5 w-5" />}
                </span>
                {task}
              </button>
            );
          })}
        </div>
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="notes" className="text-base font-bold">Notiz für den Dienst</Label>
        <Textarea id="notes" maxLength={2000} rows={4} placeholder="z. B. Besonderheiten, Wünsche oder Auffälligkeiten" value={notes} onChange={(e) => setNotes(e.target.value)} />
      </div>

      <Button type="submit" size="lg" disabled={saving} className="h-14 w-full text-lg">
        {saving && <Loader2 className="h-5 w-5 animate-spin" />} Nachweis senden
      </Button>
    </form>
  );
}
