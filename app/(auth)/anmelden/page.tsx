'use client';

import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader as Loader2 } from 'lucide-react';
import { PasswordInput } from '@/components/account/password-fields';
import { ResendVerification } from '@/components/account/resend-verification';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAuth } from '@/components/auth-provider';
import { landingPathFor, safeNext } from '@/lib/access';
import { supabase, supabaseConfigured } from '@/lib/supabase';

function afterOnboarding(target: string | null) {
  if (!target) return null;
  if (target.split('?')[0] !== '/onboarding') return target;
  const nested = new URLSearchParams(target.split('?')[1] ?? '').get('next');
  return safeNext(nested);
}

function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { session, profile, profileError, loading, mfaPending } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [unconfirmed, setUnconfirmed] = useState(false);

  useEffect(() => {
    if (loading || !session) return;
    if (mfaPending) {
      router.replace(`/anmelden/bestaetigen${next ? `?next=${encodeURIComponent(next)}` : ''}`);
      return;
    }
    if (profile && profile.id === session.user.id) {
      let active = true;
      const redirect = async () => {
        try {
          const { data: adminData, error: adminError } = await supabase.rpc('my_admin_status');
          if (!active) return;
          if (!adminError && (adminData as { is_admin?: boolean } | null)?.is_admin) {
            router.replace(afterOnboarding(next) ?? '/admin');
            return;
          }
          const { data, error: draftError } = await supabase.rpc('my_onboarding_draft');
          if (!active) return;
          if (draftError) {
            console.error('onboarding status check failed', draftError);
            const destination = afterOnboarding(next);
            router.replace(`/onboarding${destination ? `?next=${encodeURIComponent(destination)}` : ''}`);
            return;
          }
          const draft = data as { status?: string } | null;
          if (draft?.status === 'in_progress') {
            const destination = afterOnboarding(next);
            router.replace(`/onboarding${destination ? `?next=${encodeURIComponent(destination)}` : ''}`);
            return;
          }
          router.replace(landingPathFor(profile.account_type, afterOnboarding(next)));
        } catch (redirectError) {
          if (!active) return;
          console.error('onboarding status lookup failed', redirectError);
          const destination = afterOnboarding(next);
          router.replace(`/onboarding${destination ? `?next=${encodeURIComponent(destination)}` : ''}`);
        }
      };
      void redirect();
      return () => {
        active = false;
      };
    }
    else if (profileError) router.replace(next ?? '/app/dashboard');
  }, [loading, session, profile, profileError, mfaPending, next, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      setError('Die Anmeldung ist in dieser Umgebung nicht eingerichtet.');
      return;
    }
    setBusy(true);
    setError('');
    setUnconfirmed(false);
    const { error: err } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (err) {
      console.error('sign in failed', err);
      if (err.code === 'email_not_confirmed') {
        setUnconfirmed(true);
        setError('Ihre E-Mail-Adresse ist noch nicht bestätigt. Bitte öffnen Sie den Link aus unserer E-Mail.');
      } else if (err.code === 'email_provider_disabled' || err.code === 'signup_disabled') {
        setError('Die E-Mail-Anmeldung ist für dieses Projekt derzeit nicht aktiviert.');
      } else if (err.status === 429) {
        setError('Zu viele Anmeldeversuche. Bitte warten Sie einen Moment und versuchen Sie es dann erneut.');
      } else if (err.code === 'invalid_credentials' || err.status === 400) {
        setError('E-Mail-Adresse oder Passwort ist nicht korrekt.');
      } else {
        setError('Anmeldung gerade nicht möglich. Bitte versuchen Sie es erneut.');
      }
      setBusy(false);
    }
  };

  return (
    <>
      <h1 className="font-display text-4xl">Willkommen zurück</h1>
      <p className="mt-2 text-lg text-muted-foreground">Melden Sie sich mit Ihrer E-Mail-Adresse an.</p>
      {!supabaseConfigured && (
        <p className="mt-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
          Die Anmeldung ist in dieser Umgebung nicht eingerichtet.
        </p>
      )}
      <form onSubmit={submit} className="mt-8 space-y-5">
        <div className="space-y-2">
          <Label htmlFor="email" className="text-base font-bold">E-Mail-Adresse</Label>
          <Input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-4">
            <Label htmlFor="password" className="text-base font-bold">Passwort</Label>
            <Link href="/passwort-vergessen" className="text-sm font-bold text-primary underline-offset-4 hover:underline">
              Passwort vergessen?
            </Link>
          </div>
          <PasswordInput id="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
        </div>
        {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
        <Button type="submit" size="lg" className="w-full" disabled={busy || !supabaseConfigured}>
          {busy && <Loader2 className="h-5 w-5 animate-spin" />} Anmelden
        </Button>
      </form>
      {unconfirmed && (
        <div className="mt-5">
          <ResendVerification email={email.trim()} />
        </div>
      )}
      <p className="mt-8 text-center text-muted-foreground">
        Noch kein Konto?{' '}
        <Link href="/registrieren" className="font-bold text-primary hover:underline">Kostenlos registrieren</Link>
      </p>
    </>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInForm />
    </Suspense>
  );
}
