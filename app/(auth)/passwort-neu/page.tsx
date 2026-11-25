'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, Loader as Loader2, TriangleAlert as AlertTriangle } from 'lucide-react';
import { toast } from 'sonner';
import { MfaChallenge } from '@/components/account/mfa-challenge';
import { NewPasswordFields } from '@/components/account/password-fields';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { homePathFor, settingsPathFor } from '@/lib/access';
import { readAuthLinkProblem, sessionUsedMethodRecently, type LinkProblem } from '@/lib/auth-link';
import { passwordValid } from '@/lib/password';
import { supabase } from '@/lib/supabase';

const RECOVERY_WINDOW_SECONDS = 60 * 60;

function Notice({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div role="alert" className="mt-6 space-y-4 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-amber-950">
      <p className="flex items-center gap-2 text-lg font-bold"><AlertTriangle className="h-5 w-5" /> {title}</p>
      <div className="space-y-4 leading-relaxed">{children}</div>
    </div>
  );
}

export default function NewPasswordPage() {
  const router = useRouter();
  const { session, profile, loading, mfaPending } = useAuth();
  const [problem, setProblem] = useState<LinkProblem>(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setProblem(readAuthLinkProblem()), []);

  const isRecovery = !!session && sessionUsedMethodRecently(session, 'recovery', RECOVERY_WINDOW_SECONDS);
  const email = session?.user.email ?? '';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordValid(password, email) || password !== confirm) return;
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.updateUser({ password });
    if (err) {
      console.error('password update failed', err);
      setError(
        err.code === 'same_password'
          ? 'Das neue Passwort muss sich vom bisherigen unterscheiden.'
          : err.code === 'weak_password'
            ? 'Dieses Passwort ist zu leicht zu erraten. Bitte wählen Sie ein anderes.'
            : err.status === 429
              ? 'Zu viele Versuche. Bitte warten Sie einen Moment.'
              : 'Das Passwort konnte nicht gespeichert werden. Bitte fordern Sie einen neuen Link an.'
      );
      setBusy(false);
      return;
    }
    const { error: othersError } = await supabase.auth.signOut({ scope: 'others' });
    if (othersError) console.error('sign out other sessions failed', othersError);
    toast.success('Ihr neues Passwort ist gespeichert. Andere Geräte wurden abgemeldet.');
    router.replace(homePathFor(profile?.account_type));
  };

  let body: React.ReactNode;
  if (problem) {
    body = (
      <Notice title={problem === 'expired' ? 'Dieser Link ist abgelaufen' : 'Dieser Link ist nicht mehr gültig'}>
        <p>Links zum Zurücksetzen sind eine Stunde gültig und funktionieren nur einmal. Fordern Sie bitte einfach einen neuen an.</p>
        <Button asChild size="lg" className="w-full"><Link href="/passwort-vergessen">Neuen Link anfordern</Link></Button>
      </Notice>
    );
  } else if (loading) {
    body = <div className="mt-10 flex justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Wird geladen" /></div>;
  } else if (!session) {
    body = (
      <Notice title="Kein gültiger Link">
        <p>Bitte öffnen Sie den Link aus der E-Mail direkt oder fordern Sie einen neuen an.</p>
        <Button asChild size="lg" className="w-full"><Link href="/passwort-vergessen">Neuen Link anfordern</Link></Button>
      </Notice>
    );
  } else if (!isRecovery) {
    body = (
      <Notice title="Sie sind bereits angemeldet">
        <p>Ihr Passwort ändern Sie in Ihren Einstellungen unter „Sicherheit“. Dort bestätigen Sie die Änderung mit Ihrem aktuellen Passwort.</p>
        <Button asChild size="lg" className="w-full"><Link href={`${settingsPathFor(profile?.account_type)}#sicherheit`}>Zu den Einstellungen</Link></Button>
      </Notice>
    );
  } else if (mfaPending) {
    body = (
      <div className="mt-8 space-y-4">
        <p className="text-lg text-muted-foreground">Ihr Konto ist mit einer Authenticator-App geschützt. Bitte bestätigen Sie zuerst mit einem Code.</p>
        <MfaChallenge onRecovered={() => toast.info('Die Zwei-Faktor-Anmeldung wurde ausgeschaltet. Bitte richten Sie sie danach neu ein.')} />
      </div>
    );
  } else {
    body = (
      <form onSubmit={submit} className="mt-8 space-y-6">
        <NewPasswordFields email={email} password={password} confirm={confirm} onPasswordChange={setPassword} onConfirmChange={setConfirm} label="Neues Passwort" idPrefix="reset" />
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !passwordValid(password, email) || password !== confirm}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />} Neues Passwort speichern
        </Button>
      </form>
    );
  }

  return (
    <>
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"><KeyRound className="h-7 w-7" /></span>
      <h1 className="mt-5 font-display text-4xl">Neues Passwort festlegen</h1>
      {body}
    </>
  );
}
