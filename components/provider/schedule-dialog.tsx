'use client';

import { useState } from 'react';
import { addMonths, addWeeks, format } from 'date-fns';
import { CalendarPlus, Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { TeamMember } from '@/components/provider/data';
import { shortTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';
import type { Booking } from '@/lib/types';

function addMinutes(time: string, minutes: number) {
  const [h, m] = time.split(':').map(Number);
  const total = Math.min(h * 60 + m + minutes, 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

function seriesDates(start: string, frequency: Booking['frequency'], count: number) {
  const base = new Date(`${start}T12:00:00`);
  return Array.from({ length: count }, (_, i) => {
    const d = frequency === 'monthly' ? addMonths(base, i) : addWeeks(base, frequency === 'biweekly' ? i * 2 : i);
    return format(d, 'yyyy-MM-dd');
  });
}

export function ScheduleDialog({ booking, team, onScheduled }: { booking: Booking; team: TeamMember[]; onScheduled: () => void }) {
  const today = format(new Date(), 'yyyy-MM-dd');
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState(booking.preferred_date < today ? today : booking.preferred_date);
  const [start, setStart] = useState(shortTime(booking.time_from));
  const [end, setEnd] = useState(addMinutes(shortTime(booking.time_from), booking.duration_minutes));
  const [helper, setHelper] = useState('none');
  const [count, setCount] = useState(booking.frequency === 'once' ? 1 : 4);
  const [saving, setSaving] = useState(false);

  const valid = date >= today && end > start;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSaving(true);
    const dates = seriesDates(date, booking.frequency, booking.frequency === 'once' ? 1 : count);
    let ok = 0;
    let conflict = false;
    for (const d of dates) {
      const { error } = await supabase.rpc('schedule_appointment', {
        p_booking: booking.id,
        p_starts: new Date(`${d}T${start}`).toISOString(),
        p_ends: new Date(`${d}T${end}`).toISOString(),
        p_helper: helper === 'none' ? null : helper,
      });
      if (error) {
        console.error('schedule failed', error);
        conflict = error.code === '23P01' || error.message?.includes('overlapping appointment') === true;
        break;
      }
      ok++;
    }
    setSaving(false);
    if (ok === 0) {
      toast.error(conflict ? 'Der Helfer ist in diesem Zeitraum bereits eingeplant oder abwesend.' : 'Der Termin konnte nicht geplant werden.');
      return;
    }
    if (ok < dates.length && conflict) toast.warning(`${ok} von ${dates.length} Terminen wurden geplant. Ein weiterer Zeitraum ist bereits belegt oder als Abwesenheit eingetragen.`);
    else if (ok < dates.length) toast.warning(`${ok} von ${dates.length} Terminen wurden geplant.`);
    else toast.success(ok === 1 ? 'Termin geplant.' : `${ok} Termine geplant.`);
    setOpen(false);
    onScheduled();
  };

  return (
    <>
      <Button size="lg" onClick={() => setOpen(true)}><CalendarPlus className="h-5 w-5" /> Termin planen</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Termin planen</DialogTitle>
            <DialogDescription>Wunsch der Familie: {shortTime(booking.time_from)}–{shortTime(booking.time_to)} Uhr.</DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="s-date" className="font-bold">{booking.frequency === 'once' ? 'Datum' : 'Erster Termin'}</Label>
              <Input id="s-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="s-start" className="font-bold">Beginn</Label>
              <Input id="s-start" type="time" value={start} onChange={(e) => setStart(e.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="s-end" className="font-bold">Ende</Label>
              <Input id="s-end" type="time" value={end} onChange={(e) => setEnd(e.target.value)} required />
            </div>
            {booking.frequency !== 'once' && (
              <div className="space-y-2 sm:col-span-2">
                <Label className="font-bold">Wie viele Termine im Voraus anlegen?</Label>
                <Select value={String(count)} onValueChange={(v) => setCount(Number(v))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{[1, 2, 4, 6, 8, 12].map((n) => <SelectItem key={n} value={String(n)}>{n} {n === 1 ? 'Termin' : 'Termine'}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-2 sm:col-span-2">
              <Label className="font-bold">Helfer/in</Label>
              <Select value={helper} onValueChange={setHelper}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Später zuteilen</SelectItem>
                  {team.map((m) => <SelectItem key={m.user_id} value={m.user_id}>{m.profiles?.full_name || 'Ohne Namen'}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {!valid && <p className="text-sm font-bold text-red-700 sm:col-span-2">Bitte ein Datum ab heute und ein Ende nach dem Beginn wählen.</p>}
            <Button type="submit" size="lg" disabled={saving || !valid} className="sm:col-span-2">
              {saving && <Loader2 className="h-5 w-5 animate-spin" />} Planen
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
