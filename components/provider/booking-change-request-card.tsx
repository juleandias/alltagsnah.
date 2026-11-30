'use client';

import { useState } from 'react';
import { Loader as Loader2, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

const TYPE_LABELS: Record<string, string> = {
  appointment: 'Termin anpassen',
  recurring: 'Wiederkehrende Hilfe ändern',
  service: 'Leistung anpassen',
  other: 'Andere Frage',
};

export type ProviderBookingChangeRequest = {
  id: string;
  request_type: string;
  message: string;
  status: 'open' | 'responded';
  provider_response: string;
  created_at: string;
  responded_at: string | null;
};

export function BookingChangeRequestCard({
  request,
  onResponded,
}: {
  request: ProviderBookingChangeRequest;
  onResponded: () => void;
}) {
  const [response, setResponse] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!response.trim()) return;
    setSaving(true);
    const { error } = await supabase.rpc('respond_to_booking_change_request', {
      p_request: request.id,
      p_response: response.trim(),
    });
    setSaving(false);
    if (error) {
      console.error('booking change request response failed', error);
      toast.error('Die Antwort konnte nicht gespeichert werden.');
      return;
    }
    toast.success('Antwort an die Familie gesendet.');
    onResponded();
  };

  return (
    <article className="rounded-2xl border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-bold">{TYPE_LABELS[request.request_type] ?? 'Änderungsanfrage'}</p>
          <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(request.created_at)}</p>
        </div>
        <span className={`rounded-full px-3 py-1 text-xs font-bold ${request.status === 'open' ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>
          {request.status === 'open' ? 'Antwort ausstehend' : 'Beantwortet'}
        </span>
      </div>
      <p className="mt-3 whitespace-pre-line rounded-xl bg-secondary/60 p-3 text-sm">{request.message}</p>
      {request.status === 'open' ? (
        <form onSubmit={submit} className="mt-3 space-y-2">
          <Textarea
            value={response}
            onChange={(event) => setResponse(event.target.value)}
            maxLength={2000}
            rows={2}
            placeholder="Ihre Antwort an die Familie"
            required
          />
          <div className="flex justify-end">
            <Button type="submit" size="sm" disabled={saving || !response.trim()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Antwort senden
            </Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 rounded-xl border border-primary/15 p-3">
          <p className="text-xs font-bold text-primary">Ihre Antwort{request.responded_at ? ` · ${formatDateTime(request.responded_at)}` : ''}</p>
          <p className="mt-1 whitespace-pre-line text-sm">{request.provider_response}</p>
        </div>
      )}
    </article>
  );
}
