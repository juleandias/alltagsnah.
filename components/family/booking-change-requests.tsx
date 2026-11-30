'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader as Loader2, MessageCircle, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ErrorNotice, LoadingBlock } from '@/components/feedback';
import { formatDateTime } from '@/lib/format';
import { supabase } from '@/lib/supabase';

type RequestType = 'appointment' | 'recurring' | 'service' | 'other';
type ChangeRequest = {
  id: string;
  request_type: RequestType;
  message: string;
  status: 'open' | 'responded';
  provider_response: string;
  created_at: string;
  responded_at: string | null;
};

const TYPE_LABELS: Record<RequestType, string> = {
  appointment: 'Termin anpassen',
  recurring: 'Wiederkehrende Hilfe ändern',
  service: 'Leistung anpassen',
  other: 'Andere Frage',
};

export function BookingChangeRequests({
  bookingId,
  frequency,
  canManage,
}: {
  bookingId: string;
  frequency: string;
  canManage: boolean;
}) {
  const [requests, setRequests] = useState<ChangeRequest[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [requestType, setRequestType] = useState<RequestType>(frequency === 'once' ? 'appointment' : 'recurring');
  const [message, setMessage] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const { data, error } = await supabase
      .from('booking_change_requests')
      .select('id, request_type, message, status, provider_response, created_at, responded_at')
      .eq('booking_id', bookingId)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('booking change requests load failed', error);
      setFailed(true);
      return;
    }
    setRequests((data ?? []) as ChangeRequest[]);
  }, [bookingId]);

  // This effect starts the request-history load; state changes happen after the Supabase request settles.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void load(); }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!message.trim()) return;
    setSaving(true);
    const { error } = await supabase.rpc('create_booking_change_request', {
      p_booking: bookingId,
      p_request_type: requestType,
      p_message: message.trim(),
    });
    setSaving(false);
    if (error) {
      console.error('booking change request create failed', error);
      toast.error(
        error.message.includes('open request')
          ? 'Zu diesem Thema gibt es bereits eine offene Anfrage.'
          : 'Ihre Änderungsanfrage konnte nicht gesendet werden.'
      );
      return;
    }
    setMessage('');
    toast.success('Ihre Anfrage wurde an den Anbieter gesendet.');
    await load();
  };

  return (
    <section className="rounded-3xl border bg-white p-6">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-primary">
          <MessageCircle className="h-5 w-5" />
        </span>
        <div>
          <h2 className="text-xl font-bold">Änderung oder Rückfrage</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Bitten Sie den Anbieter um eine Anpassung. Der Termin oder die regelmäßige Hilfe wird erst geändert, wenn der Anbieter dies mit Ihnen abstimmt.
          </p>
        </div>
      </div>

      {canManage && (
        <form onSubmit={submit} className="mt-5 space-y-3">
          <label className="block space-y-1.5 text-sm font-bold">
            <span>Worum geht es?</span>
            <select
              value={requestType}
              onChange={(event) => setRequestType(event.target.value as RequestType)}
              className="min-h-11 w-full rounded-xl border bg-background px-3 font-normal"
            >
              {Object.entries(TYPE_LABELS)
                .filter(([type]) => type !== 'recurring' || frequency !== 'once')
                .map(([type, label]) => <option key={type} value={type}>{label}</option>)}
            </select>
          </label>
          <Textarea
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            maxLength={2000}
            rows={3}
            placeholder={requestType === 'recurring' ? 'Zum Beispiel: Bitte melden Sie sich wegen der nächsten Einsätze.' : 'Beschreiben Sie kurz, was Sie ändern möchten.'}
            required
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">Ihre Anfrage bleibt privat und ist nur für berechtigte Familienmitglieder und den Anbieter sichtbar.</p>
            <Button type="submit" disabled={saving || !message.trim()}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Anfrage senden
            </Button>
          </div>
        </form>
      )}

      {!canManage && (
        <p className="mt-5 rounded-xl bg-secondary/60 p-4 text-sm text-muted-foreground">
          Sie können diese Anfrage ansehen. Zum Senden einer Änderungsanfrage ist eine Berechtigung zum Verwalten erforderlich.
        </p>
      )}

      <div className="mt-6 border-t pt-5">
        <h3 className="font-bold">Bisherige Rückfragen</h3>
        {failed ? (
          <div className="mt-3"><ErrorNotice text="Die Rückfragen konnten nicht geladen werden." onRetry={load} /></div>
        ) : requests === null ? (
          <div className="mt-3"><LoadingBlock rows={1} /></div>
        ) : requests.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Noch keine Änderungsanfragen.</p>
        ) : (
          <ul className="mt-3 space-y-3">
            {requests.map((request) => (
              <li key={request.id} className="rounded-2xl bg-secondary/55 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-bold">{TYPE_LABELS[request.request_type]}</p>
                  <p className="text-xs text-muted-foreground">{formatDateTime(request.created_at)} · {request.status === 'open' ? 'Offen' : 'Antwort erhalten'}</p>
                </div>
                <p className="mt-2 whitespace-pre-line text-sm">{request.message}</p>
                {request.provider_response && (
                  <div className="mt-3 rounded-xl border border-primary/15 bg-white p-3">
                    <p className="text-xs font-bold text-primary">Antwort des Anbieters{request.responded_at ? ` · ${formatDateTime(request.responded_at)}` : ''}</p>
                    <p className="mt-1 whitespace-pre-line text-sm">{request.provider_response}</p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
