'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { LogOut, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { MfaChallenge } from '@/components/account/mfa-challenge';
import { useAuth } from '@/components/auth-provider';
import { Button } from '@/components/ui/button';
import { landingPathFor, safeNext, settingsPathFor } from '@/lib/access';

function ConfirmStep() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { session, profile, loading, mfaPending, signOut } = useAuth();
  const [recovered, setRecovered] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!session) {
      router.replace('/anmelden');
      return;
    }
    if (mfaPending || !profile || profile.id !== session.user.id) return;
    router.replace(recovered ? `${settingsPathFor(profile.account_type)}#sicherheit` : landingPathFor(profile.account_type, next));
  }, [loading, session, profile, mfaPending, next, recovered, router]);

  const onRecovered = () => {
    setRecovered(true);
    toast.success('Sie sind angemeldet. Die Zwei-Faktor-Anmeldung ist jetzt ausgeschaltet – bitte richten Sie sie neu ein.', { duration: 10000 });
  };

  const cancel = async () => {
    await signOut();
    router.replace('/anmelden');
  };

  return (
    <>
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-primary"><ShieldCheck className="h-7 w-7" /></span>
      <h1 className="mt-5 font-display text-4xl">Anmeldung bestätigen</h1>
      <p className="mt-2 text-lg text-muted-foreground">Ihr Konto ist mit einer Authenticator-App geschützt.</p>
      <div className="mt-8">{session && mfaPending && <MfaChallenge onRecovered={onRecovered} />}</div>
      <Button variant="ghost" className="mt-6 w-full" onClick={cancel}>
        <LogOut className="h-4 w-4" /> Abbrechen und abmelden
      </Button>
    </>
  );
}

export default function ConfirmPage() {
  return (
    <Suspense>
      <ConfirmStep />
    </Suspense>
  );
}
