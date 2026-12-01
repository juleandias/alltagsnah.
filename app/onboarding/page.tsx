'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Loader2, TriangleAlert } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { Button } from '@/components/ui/button';
import { OnboardingWizard } from '@/components/onboarding/onboarding-wizard';
import { useAuth } from '@/components/auth-provider';
import { EMPTY_ONBOARDING_VALUES, persistableOnboardingData, type OnboardingValues } from '@/lib/onboarding';
import { homePathFor, landingPathFor, safeNext } from '@/lib/access';
import { supabase } from '@/lib/supabase';

type OnboardingDraftResponse = {
  status: 'in_progress' | 'completed';
  current_step: number;
  data: Partial<OnboardingValues>;
  updated_at: string;
};

function OnboardingView() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedNext = safeNext(searchParams.get('next'));
  const next = requestedNext?.startsWith('/onboarding') ? null : requestedNext;
  const { session, profile, profileError, loading, mfaPending, refresh } = useAuth();
  const [draft, setDraft] = useState<OnboardingDraftResponse | null>(null);
  const [initialValues, setInitialValues] = useState<OnboardingValues>(EMPTY_ONBOARDING_VALUES);
  const [pageLoading, setPageLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const loadedFor = useRef('');
  const role = profile?.account_type;

  const loginPath = useMemo(
    () => `/anmelden?next=${encodeURIComponent(next ? `/onboarding?next=${encodeURIComponent(next)}` : '/onboarding')}`,
    [next],
  );

  useEffect(() => {
    if (loading) return;
    if (mfaPending) {
      router.replace(`/anmelden/bestaetigen?next=${encodeURIComponent('/onboarding')}`);
      return;
    }
    if (!session) {
      router.replace(loginPath);
      return;
    }
    if (profileError) return;
    if (!profile || profile.id !== session.user.id) return;
    if (loadedFor.current === session.user.id) return;

    let active = true;
    void Promise.all([supabase.rpc('my_admin_status'), supabase.rpc('my_onboarding_draft')])
      .then(([adminResult, draftResult]) => {
        if (!active) return;
        const isAdmin = (adminResult.data as { is_admin?: boolean } | null)?.is_admin;
        if (!adminResult.error && isAdmin) {
          loadedFor.current = session.user.id;
          router.replace('/admin');
          return;
        }
        const { data, error: draftError } = draftResult;
        if (draftError) {
          console.error('onboarding draft load failed', draftError);
          setError('Ihre Einrichtung konnte nicht geladen werden. Bitte versuchen Sie es erneut.');
          setPageLoading(false);
          return;
        }
        const nextDraft = data as OnboardingDraftResponse | null;
        if (!nextDraft || nextDraft.status === 'completed') {
          loadedFor.current = session.user.id;
          router.replace(landingPathFor(profile.account_type, next));
          return;
        }
        loadedFor.current = session.user.id;
        setDraft(nextDraft);
        setInitialValues({
          ...EMPTY_ONBOARDING_VALUES,
          fullName: profile.full_name ?? '',
          phone: profile.phone ?? '',
          ...nextDraft.data,
          joinCode: '',
        });
        setPageLoading(false);
      })
      .catch((loadError) => {
        if (!active) return;
        console.error('onboarding draft request failed', loadError);
        setError('Ihre Einrichtung konnte nicht geladen werden. Bitte versuchen Sie es erneut.');
        setPageLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loading, mfaPending, session, profile, profileError, loginPath, router, next]);

  const saveDraft = useCallback(async (values: OnboardingValues, step: number) => {
    if (!role) throw new Error('Role not available');
    setSaving(true);
    try {
      const { data, error: saveError } = await supabase.rpc('save_my_onboarding_draft', {
        p_data: persistableOnboardingData(role, values),
        p_step: step,
      });
      if (saveError) throw saveError;
      setDraft(data as OnboardingDraftResponse);
    } finally {
      setSaving(false);
    }
  }, [role]);

  const complete = useCallback(async (values: OnboardingValues) => {
    if (!role) throw new Error('Role not available');
    setSaving(true);
    try {
      const { error: completeError } = await supabase.rpc('complete_my_onboarding', {
        p_data: persistableOnboardingData(role, values),
        p_join_code: role === 'helper' ? values.joinCode.trim() || null : null,
      });
      if (completeError) throw completeError;
      await refresh();
    } finally {
      setSaving(false);
    }
  }, [role, refresh]);

  if (loading || (pageLoading && !profileError)) {
    return (
      <main className="flex min-h-[80vh] items-center justify-center px-4" aria-live="polite">
        <Loader2 className="h-8 w-8 animate-spin text-primary" aria-label="Einrichtung wird geladen" />
      </main>
    );
  }

  if (error || profileError || !role || !draft) {
    return (
      <main className="mx-auto flex min-h-[80vh] max-w-2xl flex-col items-center justify-center px-4 py-12 text-center">
        <TriangleAlert className="h-10 w-10 text-amber-700" aria-hidden="true" />
        <h1 className="mt-4 font-display text-3xl">Einrichtung nicht verfügbar</h1>
        <p className="mt-3 text-muted-foreground" role="alert">
          {error || (profileError ? 'Ihr Profil konnte nicht geladen werden. Bitte melden Sie sich erneut an.' : 'Für dieses Konto ist keine offene Einrichtung vorhanden.')}
        </p>
        <Button type="button" className="mt-6" onClick={() => router.replace(homePathFor(profile?.account_type))}>
          Zu meinem Bereich
        </Button>
      </main>
    );
  }

  return (
    <main id="inhalt" tabIndex={-1} className="min-h-screen focus:outline-none bg-background px-4 py-6 sm:px-8 sm:py-10">
      <div className="mx-auto mb-8 max-w-5xl">
        <Logo href="/" />
      </div>
      <OnboardingWizard
        role={role}
        initialValues={initialValues}
        savedStep={draft.current_step}
        saving={saving}
        onSave={saveDraft}
        onComplete={complete}
        onContinue={() => router.replace(landingPathFor(role, next))}
      />
    </main>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense fallback={<main className="min-h-[80vh]" />}>
      <OnboardingView />
    </Suspense>
  );
}
