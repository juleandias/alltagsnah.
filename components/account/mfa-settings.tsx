'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader as Loader2, RefreshCw, ShieldCheck, ShieldOff, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { mfaErrorMessage } from '@/components/account/mfa-challenge';
import { RecoveryCodesPanel } from '@/components/account/recovery-codes-panel';
import { useAuth } from '@/components/auth-provider';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase } from '@/lib/supabase';

type Enrollment = { factorId: string; qr: string; secret: string };
type Step = 'idle' | 'enrolling' | 'codes' | 'disabling';

function CodeInput({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      required
      value={value}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, ''))}
      className="h-14 max-w-[220px] text-center font-mono text-2xl tracking-[0.35em]"
    />
  );
}

export function MfaSettings({ required = false }: { required?: boolean }) {
  const { refresh } = useAuth();
  const [factorId, setFactorId] = useState<string | null>(null);
  const [remaining, setRemaining] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [step, setStep] = useState<Step>('idle');
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [codes, setCodes] = useState<string[]>([]);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const { data, error: err } = await supabase.auth.mfa.listFactors();
    if (err) console.error('list factors failed', err);
    const verified = data?.totp.find((f) => f.status === 'verified') ?? null;
    setFactorId(verified?.id ?? null);
    if (verified) {
      const { data: count, error: countError } = await supabase.rpc('mfa_recovery_codes_remaining');
      if (countError) console.error('recovery count failed', countError);
      setRemaining(typeof count === 'number' ? count : null);
    }
    setLoaded(true);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const generateCodes = async (showFailureToast = true) => {
    const { data, error: err } = await supabase.rpc('generate_mfa_recovery_codes');
    if (err || !Array.isArray(data)) {
      console.error('recovery code generation failed', err);
      if (showFailureToast) {
        toast.error('Die Wiederherstellungscodes konnten nicht erstellt werden. Bitte versuchen Sie es erneut.');
      }
      return false;
    }
    setCodes(data as string[]);
    setStep('codes');
    return true;
  };

  const startEnroll = async () => {
    setBusy(true);
    setError('');
    const { data: list } = await supabase.auth.mfa.listFactors();
    for (const stale of (list?.all ?? []).filter((f) => f.status === 'unverified')) {
      const { error: cleanError } = await supabase.auth.mfa.unenroll({ factorId: stale.id });
      if (cleanError) console.error('stale factor cleanup failed', cleanError);
    }
    const { data, error: err } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `Alltagsnah ${Date.now()}` });
    setBusy(false);
    if (err || !data) {
      console.error('mfa enroll failed', err);
      toast.error('Die Einrichtung konnte nicht gestartet werden. Bitte versuchen Sie es erneut.');
      return;
    }
    setEnrollment({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
    setCode('');
    setStep('enrolling');
  };

  const confirmEnroll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enrollment) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.mfa.challengeAndVerify({ factorId: enrollment.factorId, code });
    if (err) {
      console.error('mfa first verify failed', err);
      setError(mfaErrorMessage(err));
      setBusy(false);
      return;
    }
    await refresh();
    const codesGenerated = await generateCodes(false);
    setEnrollment(null);
    if (!codesGenerated) {
      setStep('idle');
      await load();
      setBusy(false);
      toast.warning('Die Zwei-Faktor-Anmeldung ist eingeschaltet, aber Wiederherstellungscodes konnten nicht erstellt werden. Sie können später neue Codes erzeugen.');
      return;
    }
    setBusy(false);
    toast.success('Die Zwei-Faktor-Anmeldung ist eingeschaltet.');
  };

  const cancelEnroll = async () => {
    if (enrollment) {
      const { error: err } = await supabase.auth.mfa.unenroll({ factorId: enrollment.factorId });
      if (err) console.error('cancel enroll failed', err);
    }
    setEnrollment(null);
    setStep('idle');
    setError('');
  };

  const confirmDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId) return;
    setBusy(true);
    setError('');
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
    if (verifyError) {
      console.error('mfa re-verify failed', verifyError);
      setError(mfaErrorMessage(verifyError));
      setBusy(false);
      return;
    }
    const { error: err } = await supabase.auth.mfa.unenroll({ factorId });
    if (err) {
      console.error('mfa unenroll failed', err);
      setError('Die Zwei-Faktor-Anmeldung konnte nicht ausgeschaltet werden. Bitte versuchen Sie es erneut.');
      setBusy(false);
      return;
    }
    const { error: clearError } = await supabase.rpc('clear_mfa_recovery_codes');
    if (clearError) console.error('clear recovery codes failed', clearError);
    const { error: refreshError } = await supabase.auth.refreshSession();
    if (refreshError) console.error('session refresh failed', refreshError);
    const { error: othersError } = await supabase.auth.signOut({ scope: 'others' });
    if (othersError) console.error('sign out other sessions failed', othersError);
    await refresh();
    await load();
    setStep('idle');
    setCode('');
    setBusy(false);
    toast.success('Die Zwei-Faktor-Anmeldung ist ausgeschaltet.');
  };

  if (!loaded) return <Loader2 className="h-5 w-5 animate-spin text-primary" aria-label="Wird geladen" />;

  if (step === 'codes') {
    return <RecoveryCodesPanel codes={codes} onDone={() => { setCodes([]); setStep('idle'); load(); }} />;
  }

  if (step === 'enrolling' && enrollment) {
    return (
      <form onSubmit={confirmEnroll} className="space-y-5">
        <p className="font-bold">Zwei-Faktor-Anmeldung einrichten</p>
        <ol className="list-decimal space-y-2 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li>Öffnen Sie eine Authenticator-App (zum Beispiel Google Authenticator, Microsoft Authenticator oder 1Password).</li>
          <li>Scannen Sie den QR-Code oder geben Sie den Schlüssel von Hand ein.</li>
          <li>Tragen Sie den 6-stelligen Code aus der App unten ein.</li>
        </ol>
        <div className="flex flex-col items-start gap-5 sm:flex-row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrollment.qr} alt="QR-Code für die Authenticator-App" className="h-44 w-44 rounded-xl border bg-white p-2" />
          <div className="min-w-0 space-y-2">
            <p className="text-sm font-bold">Schlüssel zum Eintippen</p>
            <code className="block break-all rounded-lg bg-muted px-3 py-2 font-mono text-sm">{enrollment.secret}</code>
          </div>
        </div>
        <div className="space-y-2">
          <Label htmlFor="mfa-enroll-code" className="text-base font-bold">Code aus der App</Label>
          <CodeInput id="mfa-enroll-code" value={code} onChange={setCode} />
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" disabled={busy || code.length !== 6}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Bestätigen und einschalten</Button>
          <Button type="button" variant="ghost" onClick={cancelEnroll} disabled={busy}>Abbrechen</Button>
        </div>
      </form>
    );
  }

  if (step === 'disabling') {
    return (
      <form onSubmit={confirmDisable} className="space-y-4">
        <p className="font-bold">Zwei-Faktor-Anmeldung ausschalten</p>
        <p className="text-sm text-muted-foreground">
          Bitte bestätigen Sie mit einem aktuellen Code aus Ihrer App. Ihre Wiederherstellungscodes werden dabei ungültig.
          {required && ' Ohne Zwei-Faktor-Anmeldung können Sie die Plattform-Verwaltung nicht mehr öffnen.'}
        </p>
        <CodeInput id="mfa-disable-code" value={code} onChange={setCode} />
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="destructive" disabled={busy || code.length !== 6}>{busy && <Loader2 className="h-4 w-4 animate-spin" />} Ausschalten</Button>
          <Button type="button" variant="ghost" onClick={() => { setStep('idle'); setCode(''); setError(''); }}>Abbrechen</Button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="flex flex-wrap items-center gap-2 font-bold">
            Zwei-Faktor-Anmeldung
            {factorId ? <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Eingeschaltet</Badge> : <Badge variant="outline">Aus</Badge>}
            {required && !factorId && <Badge className="bg-amber-100 text-amber-900 hover:bg-amber-100">Für Sie erforderlich</Badge>}
          </p>
          <p className="text-sm text-muted-foreground">
            {factorId
              ? `Bei jeder Anmeldung fragen wir zusätzlich nach einem Code aus Ihrer App.${remaining !== null ? ` Noch ${remaining} von 10 Wiederherstellungscodes übrig.` : ''}`
              : required
                ? 'Für die Plattform-Verwaltung ist ein zweiter Schritt bei der Anmeldung Pflicht.'
                : 'Optional: Ein zusätzlicher Code aus einer App schützt Ihr Konto, auch wenn jemand Ihr Passwort kennt.'}
          </p>
        </div>
        {factorId ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={busy} onClick={async () => { setBusy(true); await generateCodes(); setBusy(false); }}>
              <RefreshCw className="h-4 w-4" /> Neue Codes
            </Button>
            <Button variant="outline" onClick={() => { setStep('disabling'); setCode(''); }}><ShieldOff className="h-4 w-4" /> Ausschalten</Button>
          </div>
        ) : (
          <Button onClick={startEnroll} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Smartphone className="h-4 w-4" />} Einrichten
          </Button>
        )}
      </div>
      {factorId && remaining !== null && remaining <= 2 && (
        <p className="flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-950">
          <ShieldCheck className="h-4 w-4" /> Nur noch wenige Wiederherstellungscodes übrig – erzeugen Sie neue.
        </p>
      )}
    </div>
  );
}
