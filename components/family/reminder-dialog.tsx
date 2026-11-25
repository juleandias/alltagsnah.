'use client';

import { useEffect, useState } from 'react';
import { addDays, format } from 'date-fns';
import { Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/components/auth-provider';
import { useFeatureFlags } from '@/lib/feature-flags';
import type { RecipientRef } from '@/lib/queries';
import { RECURRENCE_LABELS, type Reminder } from '@/lib/senior-data';
import { supabase } from '@/lib/supabase';
import { cn } from '@/lib/utils';

export type ReminderPrefill = { title?: string; date?: string; time?: string; recurrence?: Reminder['recurrence'] };

const SELF = 'self';

export function ReminderDialog({
  open,
  onOpenChange,
  recipients,
  prefill,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recipients: RecipientRef[];
  prefill?: ReminderPrefill;
  onSaved: () => void;
}) {
  const { session } = useAuth();
  const { isOn } = useFeatureFlags();
  const managed = recipients.filter((r) => r.canManage);
  const [target, setTarget] = useState<string>(SELF);
  const [title, setTitle] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('09:00');
  const [recurrence, setRecurrence] = useState<Reminder['recurrence']>('none');
  const [notes, setNotes] = useState('');
  const [mine, setMine] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTarget(managed[0]?.id ?? SELF);
    setTitle(prefill?.title ?? '');
    setDay(prefill?.date ?? format(addDays(new Date(), 1), 'yyyy-MM-dd'));
    setTime(prefill?.time ?? '09:00');
    setRecurrence(prefill?.recurrence ?? 'none');
    setNotes('');
    setMine(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !day || !time) return;
    setBusy(true);
    const { error } = await supabase.rpc('save_reminder', {
      p_id: null,
      p_recipient: target === SELF ? null : target,
      p_title: title.trim(),
      p_notes: notes.trim(),
      p_due_at: new Date(`${day}T${time}`).toISOString(),
      p_recurrence: isOn('recurring_tasks') ? recurrence : 'none',
      p_assigned_to: mine || target === SELF ? session?.user.id ?? null : null,
    });
    setBusy(false);
    if (error) {
      console.error('save reminder failed', error);
      toast.error(error.message.includes('Rate limit') ? 'Sie haben heute schon sehr viele Erinnerungen angelegt.' : 'Die Erinnerung konnte nicht gespeichert werden.');
      return;
    }
    toast.success('Erinnerung gespeichert.');
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display text-2xl">Neue Erinnerung</DialogTitle>
          <DialogDescription>Erinnerungen erscheinen in der App. Benachrichtigungen per SMS, Anruf oder E-Mail gibt es noch nicht.</DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-5">
          <div className="space-y-2">
            <Label className="font-bold">Für wen?</Label>
            <Select value={target} onValueChange={setTarget}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {managed.map((r) => <SelectItem key={r.id} value={r.id}>{r.full_name}</SelectItem>)}
                <SelectItem value={SELF}>Nur für mich</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rd-title" className="font-bold">Woran erinnern?</Label>
            <Input id="rd-title" required maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="z. B. Rezept beim Hausarzt abholen" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="rd-day" className="font-bold">Tag</Label>
              <Input id="rd-day" type="date" required min={format(new Date(), 'yyyy-MM-dd')} value={day} onChange={(e) => setDay(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="rd-time" className="font-bold">Uhrzeit</Label>
              <Input id="rd-time" type="time" required value={time} onChange={(e) => setTime(e.target.value)} />
            </div>
          </div>
          {isOn('recurring_tasks') && (
            <div className="space-y-2">
              <Label className="font-bold">Wiederholen</Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(Object.keys(RECURRENCE_LABELS) as Reminder['recurrence'][]).map((r) => (
                  <button
                    type="button"
                    key={r}
                    aria-pressed={recurrence === r}
                    onClick={() => setRecurrence(r)}
                    className={cn('rounded-xl border-2 px-3 py-2 text-sm font-bold transition-colors', recurrence === r ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-accent')}
                  >
                    {RECURRENCE_LABELS[r]}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="rd-notes" className="font-bold">Notiz (optional)</Label>
            <Textarea id="rd-notes" maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Keine Gesundheitsdaten eintragen" />
          </div>
          {target !== SELF && (
            <label className="flex items-center justify-between gap-4 rounded-xl border p-4">
              <span>
                <span className="block font-bold">Ich bin zuständig</span>
                <span className="text-sm text-muted-foreground">Sonst ist die Erinnerung für die Person selbst gedacht.</span>
              </span>
              <Switch checked={mine} onCheckedChange={setMine} />
            </label>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Abbrechen</Button>
            <Button type="submit" disabled={busy}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Speichern</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
