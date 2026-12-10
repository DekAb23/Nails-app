import { supabase } from '@/lib/supabase';

export type DayHours = { active: boolean; start: string; end: string };
export type WeeklyHours = Record<number, DayHours>;

export const WEEKDAY_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const WEEKDAY_LETTERS = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];

// The hours the site used before weekly hours became editable; used until the table loads or if it fails.
export const FALLBACK_WEEKLY_HOURS: WeeklyHours = {
  0: { active: true, start: '09:00', end: '16:00' },
  1: { active: true, start: '09:00', end: '16:00' },
  2: { active: true, start: '09:00', end: '16:00' },
  3: { active: true, start: '09:00', end: '16:00' },
  4: { active: true, start: '09:00', end: '16:00' },
  5: { active: true, start: '09:00', end: '12:00' },
  6: { active: false, start: '09:00', end: '16:00' },
};

export async function fetchWeeklyHours(): Promise<WeeklyHours> {
  const { data, error } = await supabase
    .from('business_hours')
    .select('day_of_week, is_active, start_time, end_time');
  if (error || !data || data.length === 0) return FALLBACK_WEEKLY_HOURS;

  const hours: WeeklyHours = { ...FALLBACK_WEEKLY_HOURS };
  data.forEach((row: { day_of_week: number; is_active: boolean; start_time: string; end_time: string }) => {
    hours[row.day_of_week] = {
      active: !!row.is_active,
      start: String(row.start_time).slice(0, 5),
      end: String(row.end_time).slice(0, 5),
    };
  });
  return hours;
}

export async function saveWeeklyHours(hours: WeeklyHours) {
  const rows = Object.entries(hours).map(([day, h]) => ({
    day_of_week: Number(day),
    is_active: h.active,
    start_time: h.start,
    end_time: h.end,
  }));
  return supabase.from('business_hours').upsert(rows, { onConflict: 'day_of_week' });
}

/** Day of week (0 = Sunday) for a 'YYYY-MM-DD' string, in local time. */
export const weekdayOf = (dateStr: string) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d).getDay();
};
