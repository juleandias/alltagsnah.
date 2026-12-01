import { createClient } from '@supabase/supabase-js';

const configuredUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const configuredAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

export const supabaseConfigured = Boolean(configuredUrl && configuredAnonKey);

const unavailableFetch: typeof fetch = async () =>
  new Response(
    JSON.stringify({ code: 'SUPABASE_NOT_CONFIGURED', message: 'Supabase is not configured in this environment.' }),
    { status: 503, headers: { 'content-type': 'application/json' } },
  );

export const supabase = createClient(
  configuredUrl || 'http://127.0.0.1:54321',
  configuredAnonKey || 'supabase-not-configured',
  supabaseConfigured ? undefined : { global: { fetch: unavailableFetch } },
);
