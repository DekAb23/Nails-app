import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin';
import { getKnownPhones } from '@/lib/server/auth';
import { FULL_DAY_BUSY, isAnyPhoneBlocked } from '@/lib/server/customerFlags';

// Public: returns only the busy time ranges of a day, never customer details.
export async function GET(request: NextRequest) {
  const date = request.nextUrl.searchParams.get('date') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return NextResponse.json({ error: 'INVALID_DATE' }, { status: 400 });
  }
  try {
    const db = getSupabaseAdmin();
    // Blocked customers silently see a fully booked day.
    if (await isAnyPhoneBlocked(db, getKnownPhones(request))) {
      return NextResponse.json({ busy: FULL_DAY_BUSY }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const { data, error } = await db
      .from('bookings')
      .select('start_time, end_time, service_id')
      .eq('date', date)
      .in('status', ['confirmed', 'pending']);
    if (error) throw error;
    const busy = (data || [])
      .filter(b => b.service_id !== 'verification')
      .map(b => ({ start_time: b.start_time, end_time: b.end_time }));
    return NextResponse.json({ busy }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('Availability error:', error);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}