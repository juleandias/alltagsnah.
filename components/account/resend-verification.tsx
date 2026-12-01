'use client';

import { useEffect, useState } from 'react';
import { Loader as Loader2, MailCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { supabase, supabaseConfigured } from '@/lib/supabase';

const COOLDOWN = 60;

export function verificationRedirect() {
  return `${window.location.origin}/konto-bestaetigt`;
}

export function ResendVerification({ email: initialEmail = '', askEmail = false }: { email?: string; askEmail?: boolean }) {
  const [email, setEmail] = useState(initialEmail);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabaseConfigured) {
      setMessage('E-Mail-Bestätigung ist in dieser Umgebung nicht eingerichtet.');
      return;
    }
    if (!email.trim()) return;
    setBusy(true);
    const { error } = await supabase.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: verificationRedirect() } });
    setBusy(false);
    if (error) console.error('resend verification failed', error);
    setMessage(
      error?.status === 429
        ? 'Bitte warten Sie einen Moment, bevor Sie eine weitere E-Mail anfordern.'
        : 'Falls zu dieser Adresse ein unbestätigtes Konto gehört, haben wir eine neue Bestätigungs-E-Mail gesendet.'
    );
    setWait(COOLDOWN);
  };

  return (
    <form onSubmit={send} className="space-y-3">
      {askEmail && (
        <div className="space-y-2">
          <Label htmlFor="resend-email" className="text-base font-bold">E-Mail-Adresse</Label>
          <Input id="resend-email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </div>
      )}
      <Button type="submit" variant="outline" size="lg" className="w-full" disabled={busy || wait > 0 || !supabaseConfigured}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <MailCheck className="h-5 w-5" />}
        {wait > 0 ? `Erneut senden in ${wait} s` : 'Bestätigungs-E-Mail erneut senden'}
      </Button>
      {!supabaseConfigured && <p role="status" className="text-sm text-muted-foreground">E-Mail-Bestätigung ist in dieser Umgebung nicht eingerichtet.</p>}
      {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    </form>
  );
}
