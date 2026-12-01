import type { Session } from '@supabase/supabase-js';

export type LinkProblem = 'expired' | 'invalid' | null;

export function readAuthLinkProblem(): LinkProblem {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = hash.get('error_code') ?? params.get('error_code');
  const error = hash.get('error') ?? params.get('error');
  if (!code && !error) return null;
  return code === 'otp_expired' ? 'expired' : 'invalid';
}

function sessionClaims(session: Session): { amr?: { method: string; timestamp: number }[] } {
  try {
    const payload = session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload));
  } catch {
    return {};
  }
}

export function sessionUsedMethodRecently(session: Session, method: string, maxAgeSeconds: number) {
  const now = Date.now() / 1000;
  return (sessionClaims(session).amr ?? []).some((entry) => entry.method === method && now - entry.timestamp <= maxAgeSeconds);
}
