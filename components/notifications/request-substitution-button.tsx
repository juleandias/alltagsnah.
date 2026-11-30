'use client';

import { useState } from 'react';
import { HandHelping } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabase';

export function RequestSubstitutionButton({ appointmentId }: { appointmentId: string }) {
  const [requested, setRequested] = useState(false);
  const [saving, setSaving] = useState(false);

  const request = async () => {
    setSaving(true);
    const { data, error } = await supabase.rpc('request_helper_substitution', {
      p_appointment: appointmentId,
    });
    setSaving(false);
    if (error) {
      toast.error('Ihre Bitte konnte nicht weitergegeben werden.');
      return;
    }
    setRequested(true);
    toast.success(data === true
      ? 'Ihre Bitte wurde an Ihr Team weitergegeben.'
      : 'Ihr Team hat bereits eine Bitte für diesen Einsatz erhalten.');
  };

  return (
    <section className="mt-8 rounded-3xl border border-accent bg-accent/25 p-5" data-testid="request-substitution">
      <h2 className="font-bold">Sie können den Einsatz nicht übernehmen?</h2>
      <p className="mt-1 text-sm text-muted-foreground">Ihr Team wird informiert. Der Termin bleibt bis zur Rückmeldung bestehen.</p>
      <Button className="mt-4" variant="outline" onClick={() => void request()} disabled={saving || requested} data-testid="button-request-substitution">
        <HandHelping className="h-5 w-5" />
        {saving ? 'Wird weitergegeben …' : requested ? 'Team informiert' : 'Team um Vertretung bitten'}
      </Button>
    </section>
  );
}
