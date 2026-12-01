'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AuthChangeEvent, Session, SupabaseClient } from '@supabase/supabase-js';
import { toast } from 'sonner';
import type { Membership, Profile } from '@/lib/types';

type AuthContextValue = {
  session: Session | null;
  profile: Profile | null;
  profileError: boolean;
  memberships: Membership[];
  loading: boolean;
  mfaPending: boolean;
  lastEvent: AuthChangeEvent | null;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);
const hasSupabaseConfig = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim()
);

function sessionIdOf(accessToken: string | undefined) {
  try {
    const payload = (accessToken ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return String(JSON.parse(atob(payload)).session_id ?? '');
  } catch {
    return '';
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileError, setProfileError] = useState(false);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [mfaPending, setMfaPending] = useState(false);
  const [lastEvent, setLastEvent] = useState<AuthChangeEvent | null>(null);
  const [loading, setLoading] = useState(hasSupabaseConfig);
  const signingOut = useRef(false);
  const hadSession = useRef(false);
  const supabaseRef = useRef<SupabaseClient | null>(null);

  const loadUserData = useCallback(async (next: Session | null) => {
    const supabase = supabaseRef.current;
    const userId = next?.user.id;
    if (!userId || !supabase) {
      setProfile(null);
      setProfileError(false);
      setMemberships([]);
      setMfaPending(false);
      return;
    }
    const { data: aal, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (aalError) console.error('assurance level check failed', aalError);
    const pending = !!aal && aal.nextLevel === 'aal2' && aal.currentLevel !== 'aal2';
    setMfaPending(pending);
    if (pending) {
      setProfile(null);
      setProfileError(false);
      setMemberships([]);
      return;
    }
    if (aal?.currentLevel === 'aal2') {
      const { data: mfaStatus, error: statusError } = await supabase.rpc('my_mfa_session_status');
      if (statusError) console.error('mfa session status failed', statusError);
      if (mfaStatus === 'reused_code' || mfaStatus === 'too_many_attempts') {
        toast.error(
          mfaStatus === 'reused_code'
            ? 'Dieser Bestätigungscode wurde bereits verwendet. Bitte melden Sie sich erneut an und nutzen Sie einen neuen Code.'
            : 'Zu viele falsche Codes von diesem Netzwerk. Bitte warten Sie mindestens 15 Minuten und melden Sie sich dann erneut an.',
          { id: 'mfa-blocked', duration: 10000 }
        );
        signingOut.current = true;
        const { error: outError } = await supabase.auth.signOut({ scope: mfaStatus === 'reused_code' ? 'global' : 'local' });
        if (outError) await supabase.auth.signOut({ scope: 'local' });
        return;
      }
      const noticeKey = `security-notice:${userId}:${sessionIdOf(next?.access_token)}`;
      if (mfaStatus === 'ok' && !sessionStorage.getItem(noticeKey)) {
        sessionStorage.setItem(noticeKey, '1');
        const { data: notice, error: noticeError } = await supabase.rpc('my_security_notice');
        if (noticeError) console.error('security notice failed', noticeError);
        const failed = Number((notice as { failed_mfa_24h?: number } | null)?.failed_mfa_24h ?? 0);
        if (failed >= 3) {
          toast.warning(
            `In den letzten 24 Stunden wurden ${failed} falsche Bestätigungscodes für Ihr Konto eingegeben. Wenn Sie das nicht waren, ändern Sie bitte sofort Ihr Passwort.`,
            { id: 'security-notice', duration: 15000 }
          );
        }
      }
    }
    const [profileRes, memberRes] = await Promise.all([
      supabase.from('profiles').select('id, full_name, phone, account_type, avatar_path').eq('id', userId).maybeSingle(),
      supabase
        .from('organization_members')
        .select('organization_id, role, organizations(id, name, slug, status)')
        .eq('user_id', userId),
    ]);
    if (profileRes.error) console.error('profile load failed', profileRes.error);
    if (memberRes.error) console.error('membership load failed', memberRes.error);
    setProfile((profileRes.data as Profile | null) ?? null);
    setProfileError(!!profileRes.error || !profileRes.data);
    setMemberships((memberRes.data as unknown as Membership[] | null) ?? []);
  }, []);

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    if (!hasSupabaseConfig) {
      return () => {
        active = false;
      };
    }

    void import('@/lib/supabase')
      .then(({ supabase }) => {
        if (!active) return;
        supabaseRef.current = supabase;
        let authLoadTimer: number | undefined;
        void supabase.auth.getSession().then(async ({ data }) => {
          if (!active) return;
          setSession(data.session);
          hadSession.current = !!data.session;
          await loadUserData(data.session);
          if (active) setLoading(false);
        }).catch((error) => {
          console.error('session load failed', error);
          if (active) setLoading(false);
        });
        const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
          setLastEvent(event);
          if (event === 'SIGNED_OUT' && hadSession.current && !signingOut.current) {
            toast.info('Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an.', { id: 'session-expired' });
          }
          if (event === 'SIGNED_OUT') signingOut.current = false;
          hadSession.current = !!next;
          setSession(next);
          if (authLoadTimer !== undefined) window.clearTimeout(authLoadTimer);
          authLoadTimer = window.setTimeout(() => {
            authLoadTimer = undefined;
            if (!active) return;
            void loadUserData(next)
              .catch((error) => {
                console.error('account data load failed', error);
                if (active) setProfileError(true);
              })
              .finally(() => {
                if (active) setLoading(false);
              });
          }, 0);
        });
        unsubscribe = () => sub.subscription.unsubscribe();
        const unsubscribeWithTimerCleanup = unsubscribe;
        unsubscribe = () => {
          if (authLoadTimer !== undefined) window.clearTimeout(authLoadTimer);
          unsubscribeWithTimerCleanup();
        };
      })
      .catch((error) => {
        console.error('auth client initialization failed', error);
        if (active) setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
      supabaseRef.current = null;
    };
  }, [loadUserData]);

  const refresh = useCallback(async () => {
    const supabase = supabaseRef.current;
    if (!supabase) {
      setSession(null);
      setLoading(false);
      return;
    }
    const { data } = await supabase.auth.getSession();
    setSession(data.session);
    await loadUserData(data.session);
  }, [loadUserData]);

  const signOut = useCallback(async () => {
    const supabase = supabaseRef.current;
    if (!supabase) {
      setSession(null);
      return;
    }
    signingOut.current = true;
    const { error } = await supabase.auth.signOut();
    if (error) {
      console.error('sign out failed', error);
      await supabase.auth.signOut({ scope: 'local' });
    }
  }, []);

  return (
    <AuthContext.Provider value={{ session, profile, profileError, memberships, loading, mfaPending, lastEvent, refresh, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
