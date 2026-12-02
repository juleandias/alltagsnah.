'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { toast } from 'sonner';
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
