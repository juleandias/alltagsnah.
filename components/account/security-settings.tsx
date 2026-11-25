'use client';

import { useState } from 'react';
import { ChevronDown, CircleCheck as CheckCircle2, MailWarning } from 'lucide-react';
import { MfaSettings } from '@/components/account/mfa-settings';
import { PasswordChange } from '@/components/account/password-change';
import { ResendVerification } from '@/components/account/resend-verification';
import { useAuth } from '@/components/auth-provider';
import { cn } from '@/lib/utils';

function EmailStatus() {
  const { session } = useAuth();
  const email = session?.user.email ?? '';
  const confirmed = !!session?.user.email_confirmed_at;
  return (
    <div className="space-y-3">
      <p className="flex flex-wrap items-center gap-2 font-bold">
        E-Mail-Adresse
        {confirmed ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800"><CheckCircle2 className="h-3.5 w-3.5" /> Bestätigt</span>
        ) : (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900"><MailWarning className="h-3.5 w-3.5" /> Nicht bestätigt</span>
        )}
      </p>
      <p className="break-all text-sm text-muted-foreground">{email}</p>
      {!confirmed && (
        <div className="max-w-sm">
          <ResendVerification email={email} />
        </div>
      )}
    </div>
  );
}

export function SecuritySettings({ mfaRequired = false, simple = false }: { mfaRequired?: boolean; simple?: boolean }) {
  const [showMfa, setShowMfa] = useState(!simple);
  return (
    <section id="sicherheit" className="scroll-mt-24 space-y-6 rounded-3xl border bg-white p-6">
      <h2 className="text-xl font-bold">Sicherheit</h2>
      <EmailStatus />
      <div className="border-t pt-6"><PasswordChange /></div>
      <div className="border-t pt-6">
        {showMfa ? (
          <MfaSettings required={mfaRequired} />
        ) : (
          <button type="button" onClick={() => setShowMfa(true)} className="flex w-full items-center justify-between gap-4 text-left" aria-expanded={showMfa}>
            <span>
              <span className="block font-bold">Zusätzlicher Schutz (freiwillig)</span>
              <span className="block text-sm text-muted-foreground">Für Menschen, die eine Authenticator-App nutzen möchten.</span>
            </span>
            <ChevronDown className={cn('h-5 w-5 shrink-0 transition-transform', showMfa && 'rotate-180')} />
          </button>
        )}
      </div>
    </section>
  );
}
