import { createHmac, timingSafeEqual } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin';

const CUSTOMER_COOKIE = 'adar_customer';
const CUSTOMER_SESSION_HOURS = 24;

function sessionSecret(): string {
  const secret = process.env.SESSION_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error('No session secret configured');
  return secret;
}

function sign(value: string): string {
  return createHmac('sha256', sessionSecret()).update(value).digest('base64url');
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Normalizes an Israeli mobile number to 05XXXXXXXX, or returns null if invalid. */
export function normalizePhone(input: unknown): string | null {
  let digits = String(input ?? '').replace(/\D/g, '');
  if (digits.startsWith('972')) digits = '0' + digits.slice(3);
  return /^05\d{8}$/.test(digits) ? digits : null;
}

/* ---------------- Admin (the logged-in manager) ---------------- */

/** Returns true when the request carries a valid Supabase access token of a signed-in user. */
export async function isAdminRequest(request: NextRequest): Promise<boolean> {
  const header = request.headers.get('authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return false;
  try {
    const { data, error } = await getSupabaseAdmin().auth.getUser(token);
    return !error && !!data.user;
  } catch {
    return false;
  }
}

/* ---------------- Customer session (phone verified by SMS code) ---------------- */

export function setCustomerSession(response: NextResponse, phone: string) {
  const expires = Date.now() + CUSTOMER_SESSION_HOURS * 60 * 60 * 1000;
  const payload = `${phone}.${expires}`;
  response.cookies.set(CUSTOMER_COOKIE, `${payload}.${sign(payload)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: CUSTOMER_SESSION_HOURS * 60 * 60,
  });
}

export function clearCustomerSession(response: NextResponse) {
  response.cookies.set(CUSTOMER_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
}

/** Returns the verified phone from the signed session cookie, or null. */
export function getCustomerPhone(request: NextRequest): string | null {
  const raw = request.cookies.get(CUSTOMER_COOKIE)?.value;
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 3) return null;
  const [phone, expires, signature] = parts;
  try {
    if (!safeEqual(signature, sign(`${phone}.${expires}`))) return null;
  } catch {
    return null;
  }
  if (Number(expires) < Date.now()) return null;
  return normalizePhone(phone);
}

/* ---------------- Device marker for blocked customers ---------------- */

// Neutral name on purpose: the customer must not learn she is blocked.
const DEVICE_COOKIE = 'adar_pref';

/** Remembers on this device a phone the manager blocked, so availability looks fully booked. */
export function setDeviceMarker(response: NextResponse, phone: string) {
  response.cookies.set(DEVICE_COOKIE, `${phone}.${sign(`device:${phone}`)}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 365,
  });
}

/** Phones known for this browser: the verified session and the signed device marker. */
export function getKnownPhones(request: NextRequest): string[] {
  const phones = new Set<string>();
  const session = getCustomerPhone(request);
  if (session) phones.add(session);
  const raw = request.cookies.get(DEVICE_COOKIE)?.value;
  if (raw) {
    const [phone, signature] = raw.split('.');
    try {
      if (phone && signature && safeEqual(signature, sign(`device:${phone}`))) {
        const normalized = normalizePhone(phone);
        if (normalized) phones.add(normalized);
      }
    } catch {
      // Ignore malformed markers.
    }
  }
  return [...phones];
}

/* ---------------- Scheduled jobs ---------------- */

/** Accepts the cron secret as `Authorization: Bearer <secret>` or `?secret=<secret>`. */
export function isCronRequest(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const header = request.headers.get('authorization') || '';
  const provided = header.startsWith('Bearer ') ? header.slice(7) : request.nextUrl.searchParams.get('secret') || '';
  return provided.length > 0 && safeEqual(provided, secret);
}

/* ---------------- Best-effort rate limiting ---------------- */

const hits = new Map<string, number[]>();

/** In-memory limiter (per server instance). Returns false when the key exceeded `limit` within `windowMs`. */
export function rateLimit(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

export function clientIp(request: NextRequest): string {
  return (request.headers.get('x-forwarded-for') || '').split(',')[0].trim() || 'unknown';
}

export function hashCode(phone: string, code: string): string {
  return sign(`otp:${phone}:${code}`);
}

export { safeEqual };
