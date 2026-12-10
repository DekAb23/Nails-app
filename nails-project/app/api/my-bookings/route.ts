import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin';
import { getCustomerPhone } from '@/lib/server/auth';

// Returns the active bookings of the phone verified in the session cookie.
export async function GET(request: NextRequest) {
  const phone = getCustomerPhone(request);
  if (!phone) {
    return NextResponse.json({ error: 'NOT_VERIFIED' }, { status: 401 });
  }
  try {
    const { data, error } = await getSupabaseAdmin()
      .from('bookings')
      .select('id, date, start_time, end_time, service_title, service_duration, status, customer_name, customer_phone')
      .eq('customer_phone', phone)
      .neq('service_id', 'verification')
      .in('status', ['confirmed', 'pending']);
    if (error) throw error;
    return NextResponse.json({ phone, bookings: data || [] }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('My bookings error:', error);
    return NextResponse.json({ error: 'SERVER_ERROR' }, { status: 500 });
  }
}
