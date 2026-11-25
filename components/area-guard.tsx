'use client';

import { useEffect, useRef } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { useAuth } from '@/components/auth-provider';
import { accountMayEnter, homePathFor, type Area } from '@/lib/access';

export type GuardState = 'loading' | 'allowed' | 'redirecting' | 'profile-error';

export const AREA_DENIED_MESSAGE = 'Dieser Bereich ist für Ihr Konto nicht freigegeben. Wir haben Sie zu Ihrem Bereich weitergeleitet.';

// Visibility gate only: every data operation behind these pages is authorized again by the database.
export function useAreaGuard(area: Area): GuardState {
  const { session, profile, profileError, loading, mfaPending } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const redirected = useRef<string | null>(null);

  const profileMatches = !!profile && profile.id === session?.user.id;
  let state: GuardState;
  let target: string | null = null;
  let denied = false;

  if (loading) state = 'loading';
  else if (!session) {
    state = 'redirecting';
    target = `/anmelden?next=${encodeURIComponent(pathname)}`;
  } else if (mfaPending) {
    state = 'redirecting';
    target = `/anmelden/bestaetigen?next=${encodeURIComponent(pathname)}`;
  } else if (!profileMatches) {
    state = profileError ? 'profile-error' : 'loading';
  } else if (area !== 'admin' && !accountMayEnter(area, profile.account_type)) {
    state = 'redirecting';
    target = homePathFor(profile.account_type);
    denied = true;
  } else state = 'allowed';

  useEffect(() => {
    if (!target || redirected.current === target) return;
    redirected.current = target;
    if (denied) toast.error(AREA_DENIED_MESSAGE, { id: 'area-denied' });
    router.replace(target);
  }, [target, denied, router]);

  useEffect(() => {
    if (state === 'allowed') redirected.current = null;
  }, [state]);

  return state;
}
