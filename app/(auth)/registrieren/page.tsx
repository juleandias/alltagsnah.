'use client';

import Link from 'next/link';
import { Suspense, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Building2, HandHeart, HandHelping, Loader as Loader2, MailOpen, Users } from 'lucide-react';
import { NewPasswordFields } from '@/components/account/password-fields';
import { ResendVerification, verificationRedirect } from '@/components/account/resend-verification';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { passwordValid } from '@/lib/password';
import { supabase, supabaseConfigured } from '@/lib/supabase';
import type { AccountType } from '@/lib/types';
import { cn } from '@/lib/utils';

const TYPES: { value: AccountType; param: string; icon: typeof Users; title: string; text: string }[] = [
  { value: 'senior', param: 'senior', icon: HandHeart, title: 'Senior/in', text: 'Ich suche Hilfe für mich selbst' },
  { value: 'family', param: 'familie', icon: Users, title: 'Angehörige', text: 'Ich organisiere Hilfe für andere' },
  { value: 'provider', param: 'anbieter', icon: Building2, title: 'Anbieter', text: 'Alltagshilfe-Dienst' },
  { value: 'helper', param: 'helfer', icon: HandHelping, title: 'Helfer', text: 'Ich arbeite für einen Anbieter' },
];

function SignUpForm() {
  const router = useRouter();
  const params = useSearchParams();
  const initial = TYPES.find((t) => t.param === params.get('typ'))?.value ?? 'family';
  const [type, setType] = useState<AccountType>(initial);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      setError('Die Registrierung ist in dieser Umgebung nicht eingerichtet.');
      return;
    }
    if (!passwordValid(password, email)) {
      setError('Bitte wählen Sie ein Passwort, das alle Anforderungen erfüllt.');
      return;
    }
    if (password !== confirm) {
      setError('Die beiden Passwörter stimmen nicht überein.');
      return;
    }
    setBusy(true);
    setError('');
    const { data, error: err } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim(), account_type: type }, emailRedirectTo: verificationRedirect() },
    });
    if (err) {
      console.error('sign up failed', err);
      setError(
        err.code === 'email_provider_disabled' || err.code === 'signup_disabled'
          ? 'Die E-Mail-Registrierung ist für dieses Projekt derzeit nicht aktiviert.'
          : err.code === 'weak_password'
          ? 'Dieses Passwort wird nicht akzeptiert. Bitte wählen Sie ein anderes.'
          : err.status === 429
            ? 'Zu viele Versuche. Bitte warten Sie einen Moment.'
            : 'Mit diesen Angaben ist eine Registrierung nicht möglich. Falls Sie schon ein Konto haben, melden Sie sich an oder setzen Sie Ihr Passwort zurück.'
      );
      setBusy(false);
      return;
    }
    if (!data.session) {
      setSentTo(email.trim());
      setBusy(false);
      return;
    }
    router.replace('/onboarding');
  };

  if (sentTo) {
    return (
      <>
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"><MailOpen className="h-7 w-7" /></span>
        <h1 className="mt-5 font-display text-4xl">Bitte bestätigen Sie Ihre E-Mail</h1>
        <p className="mt-3 text-lg leading-relaxed text-muted-foreground">
          Wir haben einen Bestätigungslink an <strong className="text-foreground">{sentTo}</strong> gesendet. Öffnen Sie ihn, um Ihr Konto zu aktivieren. Schauen Sie auch im Spam-Ordner nach.
        </p>
        <div className="mt-8"><ResendVerification email={sentTo} /></div>
        <p className="mt-8 text-center text-muted-foreground">
          Bereits bestätigt? <Link href="/anmelden" className="font-bold text-primary hover:underline">Anmelden</Link>
        </p>
      </>
    );
  }

  return (
    <>
      <h1 className="font-display text-4xl">Konto erstellen</h1>
      <p className="mt-2 text-lg text-muted-foreground">Kostenlos und in unter zwei Minuten.</p>
      {!supabaseConfigured && (
        <p className="mt-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
          Die Registrierung ist in dieser Umgebung nicht eingerichtet.
        </p>
      )}
      <form onSubmit={submit} className="mt-8 space-y-5">
        <fieldset>
          <legend className="mb-3 text-base font-bold">Ich bin …</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {TYPES.map((t) => (
              <button
                type="button"
                key={t.value}
                onClick={() => setType(t.value)}
                aria-pressed={type === t.value}
                className={cn(
                  'flex flex-col items-start rounded-2xl border-2 p-4 text-left transition-all duration-200',
                  type === t.value ? 'border-primary bg-accent shadow-sm' : 'border-border bg-white hover:border-primary/40'
                )}
              >
                <t.icon className={cn('h-6 w-6', type === t.value ? 'text-primary' : 'text-muted-foreground')} />
                <span className="mt-2 font-bold">{t.title}</span>
                <span className="text-sm text-muted-foreground">{t.text}</span>
              </button>
            ))}
          </div>
        </fieldset>
        <div className="space-y-2">
          <Label htmlFor="name" className="text-base font-bold">Ihr Name</Label>
          <Input id="name" autoComplete="name" required maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email" className="text-base font-bold">E-Mail-Adresse</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <NewPasswordFields
          email={email}
          password={password}
          confirm={confirm}
          onPasswordChange={setPassword}
          onConfirmChange={setConfirm}
          idPrefix="signup"
        />
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !supabaseConfigured}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />} Registrieren
        </Button>
        <p className="text-sm text-muted-foreground">
          Mit der Registrierung akzeptieren Sie unsere{' '}
          <Link href="/datenschutz" className="underline">Datenschutzerklärung</Link>.
        </p>
      </form>
      <p className="mt-8 text-center text-muted-foreground">
        Schon registriert?{' '}
        <Link href="/anmelden" className="font-bold text-primary hover:underline">Anmelden</Link>
      </p>
    </>
  );
}

export default function SignUpPage() {
  return (
    <Suspense>
      <SignUpForm />
    </Suspense>
  );
}
