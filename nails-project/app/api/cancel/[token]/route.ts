import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, logServerActivity } from '@/lib/server/supabaseAdmin';

type Params = { params: Promise<{ token: string }> };

const FIELDS = 'id, service_title, date, start_time, end_time, customer_name, status';

// The cancellation token in the link is the credential; it is a random UUID.
async function findBooking(token: string) {
  if (!/^[0-9a-f-]{20,}$/i.test(token)) return null;
  const { data } = await getSupabaseAdmin().from('bookings').select(FIELDS).eq('cancellation_token', token).maybeSingle();
  return data;
}

export async function GET(_request: NextRequest, { params }: Params) {
  const { token } = await params;
  const booking = await findBooking(token);
  if (!booking) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  const { id: _id, ...publicFields } = booking;
  void _id;
  return NextResponse.json({ booking: publicFields }, { headers: { 'Cache-Control': 'no-store' } });
}

export async function POST(_request: NextRequest, { params }: Params) {
  const { token } = await params;
  const booking = await findBooking(token);
  if (!booking) return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
  if (booking.status !== 'cancelled') {
    const { error } = await getSupabaseAdmin().from('bookings').update({ status: 'cancelled' }).eq('id', booking.id);
    if (error) return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
    await logServerActivity('booking_cancelled_by_link', `${booking.customer_name} ביטלה תור דרך קישור ביטול (${booking.date} ${String(booking.start_time).slice(0, 5)})`);
  }
  return NextResponse.json({ success: true });
}
