import { SupabaseClient } from '@supabase/supabase-js';

export const REVIEW_MAX_LENGTH = 600;

export type PublicReview = {
  id: number;
  name: string;
  rating: number;
  comment: string;
  created_at: string;
};

export function israelToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** Returns the latest confirmed treatment up to today for this phone, or null if she never had one. */
export async function findPastTreatment(db: SupabaseClient, phone: string): Promise<{ customer_name: string } | null> {
  const { data } = await db
    .from('bookings')
    .select('customer_name, date')
    .eq('customer_phone', phone)
    .eq('status', 'confirmed')
    .neq('service_id', 'verification')
    .lte('date', israelToday())
    .order('date', { ascending: false })
    .limit(1);
  return data && data.length ? { customer_name: String(data[0].customer_name || '') } : null;
}

/** "Dana Cohen" -> "Dana C." so full names are never exposed publicly. */
export function shortName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'לקוחה';
  if (parts.length === 1) return parts[0];
  return `${parts[0]} ${parts[parts.length - 1].charAt(0)}.`;
}
