'use client';

import { useEffect, useState } from 'react';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { KeyRound, Loader as Loader2, LifeBuoy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/components/auth-provider';
import { supabase } from '@/lib/supabase';

export function mfaErrorMessage(error: { code?: string; status?: number } | null) {
  if (!error) return '';
  if (error.status === 429 || error.code === 'over_request_rate_limit') return 'Zu viele Versuche. Bitte warten Sie einen Moment.';
  if (error.code === 'mfa_challenge_expired') return 'Der Code ist abgelaufen. Bitte geben Sie den aktuellen Code ein.';
  return 'Der Code ist nicht korrekt. Bitte geben Sie den aktuellen 6-stelligen Code aus Ihrer App ein.';
}

export function MfaChallenge({ onRecovered }: { onRecovered: () => void }) {
  const { refresh } = useAuth();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [mode, setMode] = useState<'code' | 'recovery'>('code');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    supabase.auth.mfa.listFactors().then(({ data, error: err }) => {
      if (err) console.error('list factors failed', err);
      const factor = data?.totp.find((f) => f.status === 'verified');
      if (!factor) setLoadFailed(true);
      else setFactorId(factor.id);
    });
  }, []);

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, '') });
    if (err) {
      console.error('mfa verify failed', err);
      setError(mfaErrorMessage(err));
      setCode('');
      setBusy(false);
      return;
    }
    await refresh();
  };

  const recover = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const { error: err } = await supabase.functions.invoke('mfa-recovery', { body: { code } });
    if (err) {
      const status = err instanceof FunctionsHttpError ? (err.context as Response).status : 0;
      console.error('mfa recovery failed', err);
      setError(
        status === 429
          ? 'Zu viele Fehlversuche. Bitte warten Sie 15 Minuten.'
          : status === 400
            ? 'Dieser Wiederherstellungscode ist ungültig oder wurde bereits verwendet.'
            : 'Die Wiederherstellung ist gerade nicht möglich. Bitte versuchen Sie es später erneut.'
      );
      setBusy(false);
      return;
    }
    const { error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError) console.error('session refresh failed', refreshError);
    await refresh();
    onRecovered();
  };

  if (loadFailed) {
    return <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">Die Zwei-Faktor-Anmeldung konnte nicht geladen werden. Bitte melden Sie sich erneut an.</p>;
  }

  return mode === 'code' ? (
    <form onSubmit={verify} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="mfa-code" className="text-base font-bold">6-stelliger Code aus Ihrer Authenticator-App</Label>
        <Input
          id="mfa-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9 ]{6,7}"
          maxLength={7}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))}
          className="h-16 text-center font-mono text-3xl tracking-[0.4em]"
        />
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy || !factorId}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <KeyRound className="h-5 w-5" />} Bestätigen
      </Button>
      <button type="button" onClick={() => { setMode('recovery'); setCode(''); setError(''); }} className="w-full text-center text-sm font-bold text-primary underline-offset-4 hover:underline">
        Kein Zugriff auf die App? Wiederherstellungscode verwenden
      </button>
    </form>
  ) : (
    <form onSubmit={recover} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="recovery-code" className="text-base font-bold">Wiederherstellungscode</Label>
        <Input
          id="recovery-code"
          autoComplete="off"
          autoCapitalize="characters"
          placeholder="XXXX-XXXX-XXXX"
          maxLength={20}
          required
          autoFocus
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="h-14 text-center font-mono text-xl tracking-widest"
        />
        <p className="text-sm text-muted-foreground">
          Jeder Code funktioniert nur einmal. Danach ist die Zwei-Faktor-Anmeldung ausgeschaltet und Sie richten sie neu ein.
        </p>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <LifeBuoy className="h-5 w-5" />} Mit Code wiederherstellen
      </Button>
      <button type="button" onClick={() => { setMode('code'); setCode(''); setError(''); }} className="w-full text-center text-sm font-bold text-primary underline-offset-4 hover:underline">
        Zurück zur Eingabe des App-Codes
      </button>
    </form>
  );
}
