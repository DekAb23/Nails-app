-- Sync the weekly business hours table with the hours the site uses today.
-- Run ONCE in the Supabase SQL Editor before deploying the version that reads this table.
-- After this, the manager changes the hours from the admin screen ("זמינות" → "שעות פעילות קבועות").

INSERT INTO public.business_hours (day_of_week, is_active, start_time, end_time) VALUES
  (0, true,  '09:00', '16:00'),  -- Sunday
  (1, true,  '09:00', '16:00'),  -- Monday
  (2, true,  '09:00', '16:00'),  -- Tuesday
  (3, true,  '09:00', '16:00'),  -- Wednesday
  (4, true,  '09:00', '16:00'),  -- Thursday
  (5, true,  '09:00', '12:00'),  -- Friday
  (6, false, '09:00', '16:00')   -- Saturday (closed)
ON CONFLICT (day_of_week) DO UPDATE
  SET is_active = EXCLUDED.is_active,
      start_time = EXCLUDED.start_time,
      end_time = EXCLUDED.end_time;

-- Check:
SELECT day_of_week, is_active, start_time, end_time FROM public.business_hours ORDER BY day_of_week;
