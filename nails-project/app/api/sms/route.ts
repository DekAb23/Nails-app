import { NextRequest, NextResponse } from 'next/server';
import { isAdminRequest, normalizePhone } from '@/lib/server/auth';
import { sendSms } from '@/lib/server/sms';

// Free-text SMS is available to the signed-in manager only.
// Customer-facing messages (codes, manager notifications) are sent by their dedicated routes.
export async function POST(request: NextRequest) {
  try {
    if (!(await isAdminRequest(request))) {
      return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
    }

    const body = await request.json().catch(() => ({}));
    const phone = normalizePhone(body.phone);
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!phone || !message) {
      return NextResponse.json({ error: 'Phone number and message are required' }, { status: 400 });
    }

    const sent = await sendSms(phone, message.slice(0, 1000));
    if (!sent) {
      return NextResponse.json({ error: 'Failed to send SMS' }, { status: 502 });
    }
    return NextResponse.json({ success: true });
  } catch (error: unknown) {
    console.error('Error sending SMS:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
