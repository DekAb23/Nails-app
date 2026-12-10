import { logServerActivity } from '@/lib/server/supabaseAdmin';

const SMS_API_URL = 'https://api.sms4free.co.il/ApiSMS/v2/SendSMS';

export const MANAGER_PHONE = '0508917748';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

// Converts 05XXXXXXXX / +9725XXXXXXXX to 9725XXXXXXXX.
function formatPhoneNumber(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.startsWith('0')) digits = digits.substring(1);
  if (!digits.startsWith('972')) digits = '972' + digits;
  return digits;
}

export async function sendSms(phone: string, message: string): Promise<boolean> {
  const { SMS_KEY, SMS_USER, SMS_PASS, SMS_SENDER } = process.env;
  if (!SMS_KEY?.trim() || !SMS_USER?.trim() || !SMS_PASS?.trim() || !SMS_SENDER?.trim()) {
    console.error('SMS provider configuration is incomplete');
    return false;
  }

  try {
    const response = await fetch(SMS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        key: SMS_KEY,
        user: SMS_USER,
        pass: SMS_PASS,
        sender: SMS_SENDER,
        recipient: formatPhoneNumber(phone),
        msg: message,
      }),
    });

    const rawText = await response.text();
    let result: unknown;
    try {
      result = rawText ? JSON.parse(rawText) : {};
    } catch {
      result = { message: rawText || 'Unknown error' };
    }

    const ok =
      response.ok &&
      ((isRecord(result) && (result.status === 'success' || result.success === true)) || response.status === 200);
    if (!ok) {
      console.error('SMS API Error:', result);
      return false;
    }
    await logServerActivity('sms_sent', `SMS נשלח ל-${phone}`);
    return true;
  } catch (error) {
    console.error('Error sending SMS:', error);
    return false;
  }
}
