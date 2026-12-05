import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

let client: SupabaseClient | null = null;

/** True when SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are both set in .env. */
export const supabaseConfigured = Boolean(env.supabaseUrl && env.supabaseServiceKey);

/**
 * Server-side Supabase client (service_role key, bypasses Row Level Security).
 * Created lazily so the backend still starts on SQLite when Supabase is not configured.
 */
export function getSupabase(): SupabaseClient {
  if (!supabaseConfigured) {
    throw new Error('Supabase is not configured. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in backend/.env');
  }
  if (!client) {
    client = createClient(env.supabaseUrl, env.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
