import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin';
import { sendSms } from '@/lib/server/sms';
import { clientIp, hashCode, normalizePhone, rateLimit, setDeviceMarker } from '@/lib/server/auth';
import { findPastTreatment } from '@/lib/server/reviews';
import { isAnyPhoneBlocked } from '@/lib/server/customerFlags';
import { logServerActivity } from '@/lib/server/supabaseAdmin';

const CODE_TTL_MINUTES = 10;
const RESEND_COOLDOWN_SECONDS = 25;
const MAX_SENDS_PER_HOUR = 6;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const phone = normalizePhone(body.phone);
    const purpose = body.purpose === 'appointments' || body.purpose === 'review' ? body.purpose : 'booking';
    if (!phone) {
      return NextResponse.json({ error: 'INVALID_PHONE' }, { status: 400 });
    }

    if (!rateLimit(`otp-ip:${clientIp(request)}`, 10, 10 * 60 * 1000)) {
      return NextResponse.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429 });
    }

    const db = getSupabaseAdmin();

    // "My appointments" only sends a code to numbers that actually have bookings.
    if (purpose === 'appointments') {
      const { count } = await db
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('customer_phone', phone)
        .neq('service_id', 'verification')
        .in('status', ['confirmed', 'pending']);
      if (!count) {
        return NextResponse.json({ success: false, reason: 'NO_BOOKINGS' });
      }
    }

    // Reviews are open only to customers who already had a treatment.
    if (purpose === 'review' && !(await findPastTreatment(db, phone))) {
      return NextResponse.json({ success: false, reason: 'NOT_ELIGIBLE' });
    }

    // Blocked customer: never reveal it. Booking looks like the time was just taken, reviews look ineligible,
    // and this device is marked so every day shows as fully booked from now on.
    if (purpose !== 'appointments' && (await isAnyPhoneBlocked(db, [phone]))) {
      const response = purpose === 'review'
        ? NextResponse.json({ success: false, reason: 'NOT_ELIGIBLE' })
        : NextResponse.json({ error: 'SLOT_COLLISION' }, { status: 409 });
      setDeviceMarker(response, phone);
      await logServerActivity('blocked_attempt', `ניסיון ${purpose === 'review' ? 'כתיבת ביקורת' : 'קביעת תור'} ממספר חסום (${phone})`);
      return response;
    }

    const { data: existing } = await db.from('otp_codes').select('*').eq('phone', phone).maybeSingle();
    const now = Date.now();
    let sendCount = 1;
    let windowStart = new Date(now).toISOString();
    if (existing) {
      if (now - new Date(existing.last_sent_at).getTime() < RESEND_COOLDOWN_SECONDS * 1000) {
        return NextResponse.json({ error: 'COOLDOWN' }, { status: 429 });
      }
      if (now - new Date(existing.window_start).getTime() < 60 * 60 * 1000) {
        if (existing.send_count >= MAX_SENDS_PER_HOUR) {
          return NextResponse.json({ error: 'TOO_MANY_REQUESTS' }, { status: 429 });
        }
        sendCount = existing.send_count + 1;
        windowStart = existing.window_start;
      }
    }

    const code = String(randomInt(1000, 10000));
    const { error: saveError } = await db.from('otp_codes').upsert({
      phone,
      code_hash: hashCode(phone, code),
      expires_at: new Date(now + CODE_TTL_MINUTES * 60 * 1000).toISOString(),
      attempts: 0,
      last_sent_at: new Date(now).toISOString(),
      send_count: sendCount,
      window_start: windowStart,
    });
    if (saveError) {
      console.error('OTP save error:', saveError);
      return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
    }

    const sent = await sendSms(phone, `קוד האימות שלך לאדר הוא: ${code}`);
    if (!sent) {
      return NextResponse.json({ error: 'SMS_FAILED' }, { status: 502 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('OTP send error:', error);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
