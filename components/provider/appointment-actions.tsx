'use client';

import { useState } from 'react';
import { CalendarClock, Loader2, X } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { TeamMember } from '@/components/provider/data';
import { supabase } from '@/lib/supabase';

function isAppointmentConflict(error: { code?: string; message?: string }) {
  return error.code === '23P01' || error.message?.includes('overlapping appointment');
}

export function HelperSelect({
  appointmentId,
  helperId,
  team,
  onChanged,
}: {
  appointmentId: string;
  helperId: string | null;
  team: TeamMember[];
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);

  const assign = async (userId: string) => {
    setBusy(true);
    const { error } = await supabase.rpc('assign_helper', { p_appointment: appointmentId, p_helper: userId });
    setBusy(false);
    if (error) {
      console.error('assign failed', error);
      toast.error(
        isAppointmentConflict(error)
          ? 'Dieser Helfer ist in diesem Zeitraum bereits eingeplant oder abwesend.'
          : 'Die Zuteilung hat nicht geklappt.'
      );
      return;
    }
    toast.success('Helfer/in zugeteilt.');
    onChanged();
  };

  return (
    <Select value={helperId ?? undefined} onValueChange={assign} disabled={busy}>
      <SelectTrigger className={`h-11 w-full sm:w-56 ${helperId ? '' : 'border-red-300 bg-red-50 text-red-800'}`} aria-label="Helfer/in zuteilen">
        <SelectValue placeholder="Helfer/in zuteilen" />
      </SelectTrigger>
      <SelectContent>
        {team.map((m) => (
          <SelectItem key={m.user_id} value={m.user_id}>
            {m.profiles?.full_name || 'Ohne Namen'}{m.role !== 'helper' ? ' (Team)' : ''}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function toLocalDateTime(value: string) {
  return format(parseISO(value), "yyyy-MM-dd'T'HH:mm");
}

export function RescheduleAppointmentButton({
  appointmentId,
  startsAt,
  endsAt,
  onChanged,
}: {
  appointmentId: string;
  startsAt: string;
  endsAt: string;
  onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [starts, setStarts] = useState('');
  const [ends, setEnds] = useState('');
  const [saving, setSaving] = useState(false);

  const openDialog = () => {
    setStarts(toLocalDateTime(startsAt));
    setEnds(toLocalDateTime(endsAt));
    setOpen(true);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const start = new Date(starts);
    const end = new Date(ends);
    const duration = end.getTime() - start.getTime();
    if (!starts || !ends || Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())
      || duration <= 0 || duration > 12 * 60 * 60 * 1000) {
      toast.error('Bitte eine gültige Zeitspanne bis maximal 12 Stunden wählen.');
      return;
    }

    if (starts === toLocalDateTime(startsAt) && ends === toLocalDateTime(endsAt)) {
      setOpen(false);
      return;
    }

    setSaving(true);
    try {
      const { error } = await supabase.rpc('reschedule_appointment', {
        p_appointment: appointmentId,
        p_starts: start.toISOString(),
        p_ends: end.toISOString(),
      });
      if (error) {
        console.error('reschedule appointment failed', error);
        const message = error.code === '23P01'
          ? 'Der neue Zeitraum überschneidet sich mit einem anderen Termin oder einer Abwesenheit.'
          : error.code === 'PGRST202'
            ? 'Terminverschiebungen sind nach dem Datenbank-Update verfügbar.'
            : 'Der Termin konnte nicht verschoben werden.';
        toast.error(message);
        return;
      }

      setOpen(false);
      toast.success('Termin verschoben. Die Familie sieht die neue Uhrzeit.');
      onChanged();
    } catch (error) {
      console.error('reschedule appointment request failed', error);
      toast.error('Der Termin konnte nicht verschoben werden.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Button type="button" variant="outline" size="sm" onClick={openDialog}>
        <CalendarClock className="h-4 w-4" aria-hidden="true" />
        Termin ändern
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Besuch verschieben</DialogTitle>
            <DialogDescription>
              Die Familie sieht nach dem Speichern die neue Zeit. Bereits belegte Zeiten und Abwesenheiten werden abgelehnt.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor={`reschedule-start-${appointmentId}`} className="font-bold">Neuer Beginn</Label>
              <Input
                id={`reschedule-start-${appointmentId}`}
                type="datetime-local"
                value={starts}
                onChange={(event) => setStarts(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor={`reschedule-end-${appointmentId}`} className="font-bold">Neues Ende</Label>
              <Input
                id={`reschedule-end-${appointmentId}`}
                type="datetime-local"
                min={starts || undefined}
                value={ends}
                onChange={(event) => setEnds(event.target.value)}
                required
              />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">Der Besuch darf höchstens 12 Stunden dauern.</p>
            <Button type="submit" size="lg" disabled={saving} className="sm:col-span-2">
              {saving && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
              Zeit speichern
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function CancelAppointmentButton({ appointmentId, onChanged }: { appointmentId: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);

  const cancel = async () => {
    const { error } = await supabase.rpc('cancel_appointment', { p_appointment: appointmentId });
    if (error) {
      console.error('cancel appointment failed', error);
      toast.error('Der Termin konnte nicht abgesagt werden.');
      return;
    }
    toast.success('Termin abgesagt.');
    onChanged();
  };

  return (
    <>
      <button onClick={() => setOpen(true)} className="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-700" aria-label="Termin absagen" title="Termin absagen">
        <X className="h-5 w-5" />
      </button>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Termin absagen?</AlertDialogTitle>
            <AlertDialogDescription>Die Familie sieht den Termin danach als abgesagt.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Zurück</AlertDialogCancel>
            <AlertDialogAction onClick={cancel} className="bg-destructive hover:bg-destructive/90">Absagen</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
