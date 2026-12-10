import { createClient, SupabaseClient } from '@supabase/supabase-js';

if (typeof window !== 'undefined') {
  throw new Error('lib/server modules must not be imported in the browser');
}

let cached: SupabaseClient | null = null;

/**
 * Server-only Supabase client using the service role key. It bypasses row level security,
 * so it must never be imported from client components.
 */
export function getSupabaseAdmin(): SupabaseClient {
  if (cached) return cached;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured');
  }
  cached = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return cached;
}

export async function logServerActivity(type: string, description: string) {
  try {
    await getSupabaseAdmin().from('activity_log').insert([{ type, description }]);
  } catch (err) {
    console.error('Activity log failed:', err);
  }
}
