'use client';

import { useState } from 'react';
import { KeyRound, Loader as Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { NewPasswordFields, PasswordInput } from '@/components/account/password-fields';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { passwordValid } from '@/lib/password';
import { verifyCurrentPassword } from '@/lib/reauth';
import { supabase } from '@/lib/supabase';

export function PasswordChange() {
  const { session } = useAuth();
  const email = session?.user.email ?? '';
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const reset = () => {
    setOpen(false);
    setCurrent('');
    setPassword('');
    setConfirm('');
    setError('');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordValid(password, email) || password !== confirm || !current) return;
    setBusy(true);
    setError('');
    const check = await verifyCurrentPassword(email, current);
    if (check !== 'ok') {
      setError(
        check === 'wrong'
          ? 'Ihr aktuelles Passwort ist nicht korrekt.'
          : check === 'rate_limited'
            ? 'Zu viele Versuche. Bitte warten Sie einen Moment.'
            : 'Die Prüfung ist gerade nicht möglich. Bitte versuchen Sie es später erneut.'
      );
      setBusy(false);
      return;
    }
    const { error: err } = await supabase.auth.updateUser({ password });
    setBusy(false);
    if (err) {
      console.error('password change failed', err);
      setError(
        err.code === 'same_password'
          ? 'Das neue Passwort muss sich vom bisherigen unterscheiden.'
          : err.code === 'weak_password'
            ? 'Dieses Passwort ist zu leicht zu erraten. Bitte wählen Sie ein anderes.'
            : err.code === 'reauthentication_needed'
              ? 'Bitte melden Sie sich einmal ab und wieder an und versuchen Sie es dann erneut.'
              : 'Das Passwort konnte nicht geändert werden. Bitte versuchen Sie es erneut.'
      );
      return;
    }
    const { error: othersError } = await supabase.auth.signOut({ scope: 'others' });
    if (othersError) console.error('sign out other sessions failed', othersError);
    toast.success('Ihr Passwort wurde geändert. Andere Geräte wurden abgemeldet.');
    reset();
  };

  if (!open) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="font-bold">Passwort</p>
          <p className="text-sm text-muted-foreground">Sie müssen Ihr Passwort nicht regelmäßig ändern – nur wenn Sie glauben, dass jemand es kennt.</p>
        </div>
        <Button variant="outline" onClick={() => setOpen(true)}><KeyRound className="h-4 w-4" /> Passwort ändern</Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-5">
      <p className="font-bold">Passwort ändern</p>
      <div className="space-y-2">
        <Label htmlFor="current-password" className="text-base font-bold">Aktuelles Passwort</Label>
        <PasswordInput id="current-password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
      </div>
      <NewPasswordFields email={email} password={password} confirm={confirm} onPasswordChange={setPassword} onConfirmChange={setConfirm} label="Neues Passwort" idPrefix="change" />
      {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy || !current || !passwordValid(password, email) || password !== confirm}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Neues Passwort speichern
        </Button>
        <Button type="button" variant="ghost" onClick={reset}>Abbrechen</Button>
      </div>
    </form>
  );
}
