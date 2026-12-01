'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CircleCheck as CheckCircle2, Loader as Loader2, TriangleAlert as AlertTriangle } from 'lucide-react';
import { ResendVerification } from '@/components/account/resend-verification';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { readAuthLinkProblem, type LinkProblem } from '@/lib/auth-link';

export default function AccountConfirmedPage() {
  const { session, loading } = useAuth();
  const [problem, setProblem] = useState<LinkProblem>(null);

  useEffect(() => {
    const nextProblem = readAuthLinkProblem();
    if (!nextProblem) return;
    const handle = window.setTimeout(() => setProblem(nextProblem), 0);
    return () => window.clearTimeout(handle);
  }, []);

  const confirmed = !!session?.user.email_confirmed_at;

  if (!problem && loading) {
    return <div className="flex justify-center py-10"><Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Wird geladen" /></div>;
  }

  if (!problem && confirmed) {
    return (
      <div role="status">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-7 w-7" /></span>
        <h1 className="mt-5 font-display text-4xl">E-Mail bestätigt</h1>
        <p className="mt-2 text-lg text-muted-foreground">Vielen Dank. Ihre E-Mail-Adresse ist bestätigt. Als Nächstes richten Sie Ihren Zugang passend zu Ihrer Rolle ein.</p>
        <Button asChild size="lg" className="mt-8 w-full"><Link href="/onboarding">Einrichtung fortsetzen</Link></Button>
      </div>
    );
  }

  return (
    <>
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-50 text-amber-700"><AlertTriangle className="h-7 w-7" /></span>
      <h1 className="mt-5 font-display text-4xl">{problem === 'expired' ? 'Link abgelaufen' : 'Bestätigung nicht möglich'}</h1>
      <p className="mt-2 text-lg text-muted-foreground">
        {problem === 'expired'
          ? 'Der Bestätigungslink ist abgelaufen. Fordern Sie einfach eine neue E-Mail an.'
          : 'Der Link ist ungültig oder wurde bereits verwendet. Falls Ihr Konto schon bestätigt ist, können Sie sich direkt anmelden.'}
      </p>
      <div className="mt-8 space-y-4">
        <ResendVerification email={session?.user.email ?? ''} askEmail />
        <Button asChild variant="ghost" size="lg" className="w-full"><Link href="/anmelden">Zur Anmeldung</Link></Button>
      </div>
    </>
  );
}
