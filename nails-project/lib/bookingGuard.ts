import type { SupabaseClient } from '@supabase/supabase-js';

// Statuses that occupy a slot in the calendar.
const ACTIVE_STATUSES = ['pending', 'confirmed'];

export const SLOT_TAKEN_MESSAGE = 'השעה שנבחרה כבר נתפסה. אנא בחרי שעה אחרת.';

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

type ActiveBooking = {
  id: number | string;
  start_time: string;
  end_time: string;
  customer_phone: string;
  service_id?: string | null;
  created_at?: string | null;
};

/**
 * Returns active bookings on `date` that overlap [startTime, endTime), read live from the database.
 * Bookings whose phone is in `ignorePhones` (e.g. the manager's own placeholder bookings) are skipped.
 */
export async function findOverlappingBookings(
  supabase: SupabaseClient,
  date: string,
  startTime: string,
  endTime: string,
  options: { excludeId?: number | string; ignorePhones?: string[] } = {}
): Promise<ActiveBooking[]> {
  const { data, error } = await supabase
    .from('bookings')
    .select('id, start_time, end_time, customer_phone, service_id, created_at')
    .eq('date', date)
    .in('status', ACTIVE_STATUSES);

  if (error) throw error;

  const start = toMinutes(startTime);
  const end = toMinutes(endTime);
  return (data || []).filter((b: ActiveBooking) =>
    String(b.id) !== String(options.excludeId ?? '') &&
    b.service_id !== 'verification' &&
    !(options.ignorePhones || []).includes(b.customer_phone) &&
    start < toMinutes(b.end_time) &&
    end > toMinutes(b.start_time)
  );
}

export async function isSlotFree(
  supabase: SupabaseClient,
  date: string,
  startTime: string,
  endTime: string,
  options: { ignorePhones?: string[] } = {}
): Promise<boolean> {
  const overlaps = await findOverlappingBookings(supabase, date, startTime, endTime, options);
  return overlaps.length === 0;
}

/**
 * Called right after inserting a booking. If another active booking for the same slot was created
 * first (two people submitting at the same moment), the newer booking yields: it is cancelled and
 * `false` is returned. The ordering rule is deterministic, so exactly one of the two survives.
 */
export async function keepBookingIfFirst(
  supabase: SupabaseClient,
  booking: { id?: number | string; date: string; start_time: string; end_time: string; created_at?: string | null },
  options: { ignorePhones?: string[] } = {}
): Promise<boolean> {
  if (booking.id === undefined || booking.id === null) return true;

  const overlaps = await findOverlappingBookings(supabase, booking.date, booking.start_time, booking.end_time, {
    excludeId: booking.id,
    ignorePhones: options.ignorePhones,
  });
  if (overlaps.length === 0) return true;

  const mine = booking.created_at ? new Date(booking.created_at).getTime() : Number.POSITIVE_INFINITY;
  const otherWasFirst = overlaps.some((other) => {
    const theirs = other.created_at ? new Date(other.created_at).getTime() : Number.NEGATIVE_INFINITY;
    if (theirs !== mine) return theirs < mine;
    return Number(other.id) < Number(booking.id);
  });
  if (!otherWasFirst) return true;

  await supabase.from('bookings').update({ status: 'cancelled' }).eq('id', booking.id);
  return false;
}
