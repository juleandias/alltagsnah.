'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, KeyRound, Loader as Loader2, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, supabaseConfigured } from '@/lib/supabase';

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      setError('Das Zurücksetzen des Passworts ist in dieser Umgebung nicht eingerichtet.');
      return;
    }
    setBusy(true);
    setError('');
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/passwort-neu`,
    });
    setBusy(false);
    if (err) console.error('password reset request failed', err);
    if (err?.status === 429) {
      setError('Bitte warten Sie einen Moment, bevor Sie einen weiteren Link anfordern.');
      return;
    }
    setSent(true);
  };

  return (
    <>
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"><KeyRound className="h-7 w-7" /></span>
      <h1 className="mt-5 font-display text-4xl">Passwort vergessen?</h1>
      {sent ? (
        <div className="mt-6 space-y-6" role="status">
          <div className="flex gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900">
            <MailCheck className="mt-0.5 h-6 w-6 shrink-0" />
            <p className="text-lg leading-relaxed">
              Falls zu <strong>{email.trim()}</strong> ein Konto gehört, haben wir Ihnen einen Link zum Zurücksetzen geschickt.
              Der Link ist eine Stunde gültig und funktioniert nur einmal.
            </p>
          </div>
          <p className="text-muted-foreground">Keine E-Mail erhalten? Prüfen Sie bitte auch den Spam-Ordner.</p>
          <Button variant="outline" size="lg" className="w-full" onClick={() => setSent(false)}>Andere Adresse eingeben</Button>
        </div>
      ) : (
        <>
          <p className="mt-2 text-lg text-muted-foreground">Geben Sie Ihre E-Mail-Adresse ein. Wir schicken Ihnen einen Link, mit dem Sie ein neues Passwort festlegen.</p>
          {!supabaseConfigured && (
            <p className="mt-5 rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950" role="status">
              Das Zurücksetzen des Passworts ist in dieser Umgebung nicht eingerichtet.
            </p>
          )}
          <form onSubmit={submit} className="mt-8 space-y-5">
            <div className="space-y-2">
              <Label htmlFor="email" className="text-base font-bold">E-Mail-Adresse</Label>
              <Input id="email" type="email" autoComplete="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-red-800">{error}</p>}
            <Button type="submit" size="lg" className="w-full" disabled={busy || !supabaseConfigured}>
              {busy && <Loader2 className="h-5 w-5 animate-spin" />} Link anfordern
            </Button>
          </form>
        </>
      )}
      <Link href="/anmelden" className="mt-8 inline-flex items-center gap-2 font-bold text-primary underline-offset-4 hover:underline">
        <ArrowLeft className="h-4 w-4" /> Zurück zur Anmeldung
      </Link>
    </>
  );
}
