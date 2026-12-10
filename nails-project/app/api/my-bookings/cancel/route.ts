import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, logServerActivity } from '@/lib/server/supabaseAdmin';
import { getCustomerPhone } from '@/lib/server/auth';
import { notifyManager } from '@/lib/server/push';

const israelNow = () => {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const get = (t: string) => f.find(p => p.type === t)?.value ?? '00';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
};

// Cancels one of the verified customer's own future bookings.
export async function POST(request: NextRequest) {
  const phone = getCustomerPhone(request);
  if (!phone) {
    return NextResponse.json({ error: 'NOT_VERIFIED' }, { status: 401 });
  }
  try {
    const { id } = await request.json().catch(() => ({}));
    const db = getSupabaseAdmin();
    const { data: booking } = await db
      .from('bookings')
      .select('id, date, start_time, service_title, customer_name, customer_phone, status')
      .eq('id', id)
      .maybeSingle();

    if (!booking || booking.customer_phone !== phone || !['confirmed', 'pending'].includes(booking.status)) {
      return NextResponse.json({ error: 'NOT_FOUND' }, { status: 404 });
    }
    const now = israelNow();
    if (booking.date < now.date || (booking.date === now.date && booking.start_time.slice(0, 5) <= now.time)) {
      return NextResponse.json({ error: 'PAST_BOOKING' }, { status: 400 });
    }

    const { error } = await db.from('bookings').update({ status: 'cancelled' }).eq('id', booking.id);
    if (error) throw error;

    const [, m, d] = booking.date.split('-').map(Number);
    await notifyManager({
      title: 'לקוחה ביטלה תור',
      body: `${booking.customer_name} · ${booking.service_title}\n${d}/${m} בשעה ${booking.start_time.slice(0, 5)} — השעה התפנתה`,
      url: '/admin',
      tag: `cancel-${booking.id}`,
      sms: `אדר, לקוחה ביטלה תור:\nשם: ${booking.customer_name}\nזמן: ${d}.${m} בשעה ${booking.start_time}\nטיפול: ${booking.service_title}`,
    });
    await logServerActivity('booking_cancelled_by_customer', `${booking.customer_name} ביטלה את התור ל-${d}/${m} בשעה ${booking.start_time.slice(0, 5)}`);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Customer cancel error:', error);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
