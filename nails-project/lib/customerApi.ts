// Client-side helpers for the customer API routes.

export type OtpPurpose = 'booking' | 'appointments' | 'review';

export function normalizeIsraeliMobile(input: string): string | null {
  let digits = input.replace(/\D/g, '');
  if (digits.startsWith('972')) digits = '0' + digits.slice(3);
  return /^05\d{8}$/.test(digits) ? digits : null;
}

/** "0501234567" -> "050-123-4567" */
export function formatPhone(phone: string): string {
  const d = phone.replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : phone;
}

export async function requestOtp(phone: string, purpose: OtpPurpose) {
  try {
    const res = await fetch('/api/otp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, purpose }),
    });
    const json = await res.json().catch(() => ({}));
    return {
      ok: res.ok && json.success === true,
      noBookings: json.reason === 'NO_BOOKINGS',
      notEligible: json.reason === 'NOT_ELIGIBLE',
      status: res.status,
    };
  } catch {
    return { ok: false, noBookings: false, notEligible: false, status: 0 };
  }
}

export async function verifyOtp(phone: string, code: string) {
  try {
    const res = await fetch('/api/otp/verify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone, code }),
    });
    const json = await res.json().catch(() => ({}));
    return { verified: json.verified === true, error: String(json.error || '') };
  } catch {
    return { verified: false, error: 'NETWORK' };
  }
}

export const otpErrorMessage = (error: string) =>
  error === 'EXPIRED' ? 'הקוד פג תוקף. אפשר לבקש קוד חדש.'
    : error === 'TOO_MANY_ATTEMPTS' ? 'יותר מדי ניסיונות. אפשר לבקש קוד חדש.'
      : error === 'NETWORK' ? 'אין חיבור לאינטרנט. נסי שוב.'
        : 'הקוד שגוי, נסי שוב';

export const otpSendFailedMessage = (status: number) =>
  status === 429
    ? 'נשלחו יותר מדי קודים. אפשר לנסות שוב בעוד כמה דקות.'
    : status === 0
      ? 'אין חיבור לאינטרנט. נסי שוב.'
      : 'לא הצלחנו לשלוח SMS. כדאי לבדוק את המספר ולנסות שוב.';

/* Remembers the customer's details on this device to prefill the form next time. */
const PROFILE_KEY = 'adar_profile_v1';

export function loadProfile(): { name: string; phone: string } | null {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return typeof p?.name === 'string' && typeof p?.phone === 'string' ? p : null;
  } catch {
    return null;
  }
}

export function saveProfile(name: string, phone: string) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ name, phone }));
  } catch {
    // Storage may be unavailable (private mode); prefill is optional.
  }
}
