import { SupabaseClient } from '@supabase/supabase-js';

/** True when any of the phones was blocked by the manager. Fails open if the table is missing. */
export async function isAnyPhoneBlocked(db: SupabaseClient, phones: string[]): Promise<boolean> {
  if (!phones.length) return false;
  const { data, error } = await db.from('customer_flags').select('phone').in('phone', phones).not('blocked_at', 'is', null).limit(1);
  if (error) return false;
  return !!data?.length;
}

/** The whole day, reported as busy, so a blocked customer sees no available times. */
export const FULL_DAY_BUSY = [{ start_time: '00:00:00', end_time: '23:59:00' }];
