import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin, logServerActivity } from '@/lib/server/supabaseAdmin';
import { hashCode, normalizePhone, safeEqual, setCustomerSession } from '@/lib/server/auth';

const MAX_ATTEMPTS = 5;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const phone = normalizePhone(body.phone);
    const code = String(body.code ?? '').replace(/\D/g, '');
    if (!phone || code.length !== 4) {
      return NextResponse.json({ verified: false, error: 'INVALID_INPUT' }, { status: 400 });
    }

    const db = getSupabaseAdmin();
    const { data: row } = await db.from('otp_codes').select('*').eq('phone', phone).maybeSingle();
    if (!row || new Date(row.expires_at).getTime() < Date.now()) {
      return NextResponse.json({ verified: false, error: 'EXPIRED' }, { status: 401 });
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      return NextResponse.json({ verified: false, error: 'TOO_MANY_ATTEMPTS' }, { status: 429 });
    }

    if (!safeEqual(row.code_hash, hashCode(phone, code))) {
      await db.from('otp_codes').update({ attempts: row.attempts + 1 }).eq('phone', phone);
      await logServerActivity('verification_failed', `אימות נכשל ל-${phone}: קוד שגוי`);
      return NextResponse.json({ verified: false, error: 'WRONG_CODE' }, { status: 401 });
    }

    // A code can be used once.
    await db.from('otp_codes').update({ expires_at: new Date(0).toISOString() }).eq('phone', phone);
    await logServerActivity('verified', `אימות הצליח ל-${phone}`);

    const response = NextResponse.json({ verified: true, phone });
    setCustomerSession(response, phone);
    return response;
  } catch (error) {
    console.error('OTP verify error:', error);
    return NextResponse.json({ verified: false, error: 'SERVER_ERROR' }, { status: 500 });
  }
}
