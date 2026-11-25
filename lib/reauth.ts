import { createClient } from '@supabase/supabase-js';

export type ReauthResult = 'ok' | 'wrong' | 'rate_limited' | 'failed';

export async function verifyCurrentPassword(email: string, password: string): Promise<ReauthResult> {
  const probe = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL as string, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY as string, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'alltagsnah-reauth' },
  });
  const { data, error } = await probe.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.status === 429) return 'rate_limited';
    if (error.code === 'invalid_credentials' || error.status === 400) return 'wrong';
    console.error('password re-check failed', error);
    return 'failed';
  }
  if (data.session) {
    const { error: outError } = await probe.auth.signOut({ scope: 'local' });
    if (outError) console.error('re-check session cleanup failed', outError);
  }
  return 'ok';
}
