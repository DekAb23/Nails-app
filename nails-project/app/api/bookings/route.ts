import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'crypto';
import { getSupabaseAdmin, logServerActivity } from '@/lib/server/supabaseAdmin';
import { getCustomerPhone, setDeviceMarker } from '@/lib/server/auth';
import { isAnyPhoneBlocked } from '@/lib/server/customerFlags';
import { notifyManager } from '@/lib/server/push';
import { isSlotFree, keepBookingIfFirst } from '@/lib/bookingGuard';
import { FALLBACK_WEEKLY_HOURS } from '@/lib/businessHours';

const toMinutes = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};
const toTime = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

const israelToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const conflict = () => NextResponse.json({ error: 'SLOT_COLLISION' }, { status: 409 });
const invalid = (reason: string) => NextResponse.json({ error: 'INVALID_SLOT', reason }, { status: 400 });

/** Creates a pending booking for the phone verified in the session cookie. */
export async function POST(request: NextRequest) {
  const phone = getCustomerPhone(request);
  if (!phone) {
    return NextResponse.json({ error: 'NOT_VERIFIED' }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const customerName = String(body.customer_name ?? '').trim().slice(0, 80);
    const serviceId = String(body.service_id ?? '');
    const date = String(body.date ?? '');
    const startTime = String(body.start_time ?? '').slice(0, 5);
    if (!customerName || !serviceId || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(startTime)) {
      return invalid('MISSING_FIELDS');
    }

    const db = getSupabaseAdmin();

    // A blocked customer sees the time as taken; the device is marked so the calendar looks full.
    if (await isAnyPhoneBlocked(db, [phone])) {
      const response = conflict();
      setDeviceMarker(response, phone);
      await logServerActivity('blocked_attempt', `ניסיון קביעת תור ממספר חסום (${phone})`);
      return response;
    }
    const { data: service } = await db.from('services').select('id, title, duration_minutes').eq('id', serviceId).maybeSingle();
    if (!service) return invalid('UNKNOWN_SERVICE');
    const duration = Number(service.duration_minutes) || 60;
    const startMin = toMinutes(startTime);
    const endTime = toTime(startMin + duration);
    const endMin = startMin + duration;

    // Same availability rules the booking page applies.
    if (date < israelToday()) return invalid('PAST_DATE');
    if (date === israelToday()) {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Jerusalem', hour: '2-digit', minute: '2-digit', hour12: false })
        .format(new Date())
        .split(':')
        .map(Number);
      if (startMin <= parts[0] * 60 + parts[1]) return invalid('PAST_TIME');
    }

    const [{ data: blocked }, { data: schedules }, { data: breaks }, { data: weekly }] = await Promise.all([
      db.from('blocked_dates').select('date').eq('date', date),
      db.from('daily_schedules').select('date, start_time, end_time').in('date', [date, '2035-12-31']),
      db.from('blocked_time_slots').select('start_time, end_time').eq('date', date),
      db.from('business_hours').select('day_of_week, is_active, start_time, end_time'),
    ]);
    if (blocked && blocked.length > 0) return invalid('DAY_CLOSED');

    const maxDate = schedules?.find(s => s.date === '2035-12-31')?.start_time;
    if (maxDate && date > String(maxDate).slice(0, 10)) return invalid('BEYOND_BOOKING_WINDOW');

    const [y, m, d] = date.split('-').map(Number);
    const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    const weeklyRow = weekly?.find(w => w.day_of_week === weekday);
    const dayDefault = weeklyRow
      ? { active: !!weeklyRow.is_active, start: String(weeklyRow.start_time).slice(0, 5), end: String(weeklyRow.end_time).slice(0, 5) }
      : FALLBACK_WEEKLY_HOURS[weekday];
    if (!dayDefault.active) return invalid('DAY_CLOSED');

    const daySchedule = schedules?.find(s => s.date === date);
    const workStart = toMinutes(daySchedule ? daySchedule.start_time : dayDefault.start);
    const workEnd = toMinutes(daySchedule ? daySchedule.end_time : dayDefault.end);
    if (startMin < workStart || endMin > workEnd) return invalid('OUTSIDE_HOURS');
    if ((breaks || []).some(b => startMin < toMinutes(b.end_time) && endMin > toMinutes(b.start_time))) {
      return invalid('DURING_BREAK');
    }

    if (!(await isSlotFree(db, date, startTime, endTime))) return conflict();

    const { data: inserted, error: insertError } = await db
      .from('bookings')
      .insert([{
        customer_name: customerName,
        customer_phone: phone,
        service_id: String(service.id),
        service_title: service.title,
        service_duration: duration,
        date,
        start_time: startTime,
        end_time: endTime,
        status: 'pending',
        is_verified: true,
        cancellation_token: randomUUID(),
      }])
      .select('id, date, start_time, end_time, service_title, customer_name, customer_phone, status, created_at')
      .single();

    if (insertError) {
      if (insertError.code === '23P01') return conflict();
      console.error('Booking insert error:', insertError);
      return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
    }
    if (!(await keepBookingIfFirst(db, inserted))) return conflict();

    const formattedTime = startTime;
    await notifyManager({
      title: 'בקשת תור חדשה ✨',
      body: `${customerName} · ${service.title}\n${d}/${m} בשעה ${formattedTime}`,
      url: '/admin?tab=approvals',
      tag: `booking-${inserted.id}`,
      sms: `אדר, ממתינה בקשת תור חדשה לאישור שלך!\nלקוחה: ${customerName}\nטיפול: ${service.title}\nזמן: ${d}/${m} בשעה ${formattedTime}\nטלפון: ${phone}\n\nהכנסי לאפליקציית הניהול לאשר או לדחות.`,
    });
    await logServerActivity('booking_requested', `בקשת תור חדשה: ${customerName} ל-${d}/${m} בשעה ${formattedTime}`);

    return NextResponse.json({
      booking: {
        id: inserted.id,
        date: inserted.date,
        start_time: inserted.start_time,
        end_time: inserted.end_time,
        service_title: inserted.service_title,
        status: inserted.status,
      },
    });
  } catch (error) {
    console.error('Create booking error:', error);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
