import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/server/supabaseAdmin';
import { isCronRequest } from '@/lib/server/auth';
import { sendSms } from '@/lib/server/sms';

// Triggered daily by the external scheduler, which must send the CRON_SECRET.
export async function GET(request: NextRequest) {
  if (!isCronRequest(request)) {
    return NextResponse.json({ success: false, error: 'UNAUTHORIZED' }, { status: 401 });
  }

  try {
    const supabase = getSupabaseAdmin();
    // 1. חישוב התאריך של מחר לפי שעון ישראל
    const options = { timeZone: 'Asia/Jerusalem', hour12: false };
    const ilDateStr = new Date().toLocaleString('en-US', options);
    const nowIL = new Date(ilDateStr);

    const tomorrow = new Date(nowIL);
    tomorrow.setDate(tomorrow.getDate() + 1);

    const year = tomorrow.getFullYear();
    const month = String(tomorrow.getMonth() + 1).padStart(2, '0');
    const day = String(tomorrow.getDate()).padStart(2, '0');
    const tomorrowStr = `${year}-${month}-${day}`;

    // 2. שליפת כל התורים המאושרים של מחר שעדיין לא קיבלו תזכורת
    const { data: tomorrowBookings, error } = await supabase
      .from('bookings')
      .select('*')
      .eq('date', tomorrowStr)
      .eq('status', 'confirmed')
      .neq('service_id', 'verification');

    if (error) {
      console.error('Supabase fetch error in reminders:', error);
      return NextResponse.json({ success: false, error: error.message }, { status: 200 });
    }

    if (!tomorrowBookings || tomorrowBookings.length === 0) {
      return NextResponse.json({
        success: true,
        message: `No bookings found for tomorrow (${tomorrowStr})`,
        tomorrow: tomorrowStr,
      });
    }

    let sentCount = 0;
    const processedReminders = [];

    // 3. מעבר על כל התורים של מחר ושליחת התזכורת
    for (const booking of tomorrowBookings) {
      // הגנה מכפל שליחות
      if (booking.verification_code && booking.verification_code.includes('rem-sent')) {
        continue;
      }

      const formattedTime = (booking.start_time || '').slice(0, 5);
      const firstName = (booking.customer_name || 'לקוחה').trim().split(' ')[0];

      // הודעה קצרה וממוקדת (מתחת ל-70 תווים = SMS בודד)
      const reminderMessage = `היי ${firstName}, תזכורת לתור שלך מחר ב-${formattedTime} אצל אדר קוסמטיקס 💕`;

      const isSuccess = await sendSms(booking.customer_phone, reminderMessage);

      if (isSuccess) {
        // סימון התור ב-DB למניעת שליחה חוזרת
        await supabase
          .from('bookings')
          .update({ verification_code: `rem-sent-${Date.now()}` })
          .eq('id', booking.id);

        sentCount++;
        processedReminders.push({ customer: booking.customer_name, time: formattedTime });
      }
    }

    return NextResponse.json({
      success: true,
      executionDate: `${year}-${month}-${day}`,
      tomorrow: tomorrowStr,
      remindersSent: sentCount,
      details: processedReminders,
    });
  } catch (err: unknown) {
    console.error('Reminder cron error:', err);
    return NextResponse.json(
      { success: false, error: err instanceof Error ? err.message : 'Internal cron error' },
      { status: 200 }
    );
  }
}