import webpush from 'web-push';
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin';
import { MANAGER_PHONE, sendSms } from '@/lib/server/sms';

export type PushPayload = {
  title: string;
  body: string;
  /** Page to open when the notification is tapped. */
  url?: string;
  /** Notifications with the same tag replace each other instead of stacking. */
  tag?: string;
};

let configured: boolean | null = null;

function configure(): boolean {
  if (configured !== null) return configured;
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const privateKey = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT || 'https://nails-app-omega.vercel.app';
  if (!publicKey || !privateKey) {
    console.error('Push is not configured (missing VAPID keys)');
    configured = false;
    return false;
  }
  webpush.setVapidDetails(subject, publicKey, privateKey);
  configured = true;
  return true;
}

/** Sends to every registered manager device. Returns how many devices accepted the notification. */
export async function sendPushToManager(payload: PushPayload): Promise<number> {
  if (!configure()) return 0;
  const db = getSupabaseAdmin();
  const { data: subs, error } = await db.from('push_subscriptions').select('id, endpoint, p256dh, auth');
  if (error || !subs?.length) return 0;

  const body = JSON.stringify({ url: '/admin', ...payload });
  const results = await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
          body,
          { TTL: 60 * 60 * 24, urgency: 'high' }
        );
        await db.from('push_subscriptions').update({ last_success_at: new Date().toISOString() }).eq('id', s.id);
        return true;
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        // The device unsubscribed or the app was removed: forget it.
        if (status === 404 || status === 410) await db.from('push_subscriptions').delete().eq('id', s.id);
        else console.error('Push send failed:', status, (err as Error).message);
        return false;
      }
    })
  );
  return results.filter(Boolean).length;
}

/** Notifies the manager by push; falls back to SMS when no device received it. */
export async function notifyManager(payload: PushPayload & { sms: string }): Promise<'push' | 'sms' | 'failed'> {
  const { sms, ...push } = payload;
  try {
    if ((await sendPushToManager(push)) > 0) return 'push';
  } catch (err) {
    console.error('Push notify error:', err);
  }
  return (await sendSms(MANAGER_PHONE, sms)) ? 'sms' : 'failed';
}
