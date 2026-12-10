import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin';
import { isAdminRequest } from '@/lib/server/auth';

type SubscriptionBody = { endpoint?: string; keys?: { p256dh?: string; auth?: string }; label?: string };

const isPushEndpoint = (url: string) => /^https:\/\/[^\s]+$/.test(url) && url.length < 1000;

// Registers the manager's device for push notifications.
export async function POST(request: NextRequest) {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const body: SubscriptionBody = await request.json().catch(() => ({}));
  const endpoint = String(body.endpoint || '');
  const p256dh = String(body.keys?.p256dh || '');
  const auth = String(body.keys?.auth || '');
  if (!isPushEndpoint(endpoint) || !p256dh || !auth) return NextResponse.json({ error: 'INVALID' }, { status: 400 });

  const { error } = await getSupabaseAdmin()
    .from('push_subscriptions')
    .upsert({ endpoint, p256dh, auth, device_label: String(body.label || '').slice(0, 80) || null }, { onConflict: 'endpoint' });
  if (error) {
    console.error('Push subscribe error:', error);
    return NextResponse.json({ error: error.code === 'PGRST205' ? 'NOT_SET_UP' : 'SERVER_ERROR' }, { status: 500 });
  }
  return NextResponse.json({ success: true });
}

// Removes a device (when the manager turns notifications off).
export async function DELETE(request: NextRequest) {
  if (!(await isAdminRequest(request))) return NextResponse.json({ error: 'UNAUTHORIZED' }, { status: 401 });
  const { endpoint } = await request.json().catch(() => ({}));
  if (endpoint) await getSupabaseAdmin().from('push_subscriptions').delete().eq('endpoint', String(endpoint));
  return NextResponse.json({ success: true });
}
