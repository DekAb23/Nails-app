-- Prevent double booking at the database level.
-- Run in the Supabase SQL Editor, one step at a time.

-- Historical data (before 2026-12-10) already contains a few overlapping bookings, so the rule
-- applies from that date onward and past records are left untouched.

-- STEP 1: Make sure there are no overlapping active bookings from 2026-12-10 onward.
-- This must return 0 rows before running STEP 3. If it returns rows,
-- cancel or move one booking from each pair first.
SELECT a.id AS booking_a, b.id AS booking_b, a.date,
       a.start_time AS a_start, a.end_time AS a_end,
       b.start_time AS b_start, b.end_time AS b_end,
       a.customer_name AS a_customer, b.customer_name AS b_customer
FROM public.bookings a
JOIN public.bookings b
  ON a.date = b.date AND a.id < b.id
WHERE a.status IN ('pending', 'confirmed')
  AND b.status IN ('pending', 'confirmed')
  AND COALESCE(a.service_id, '') <> 'verification'
  AND COALESCE(b.service_id, '') <> 'verification'
  AND a.date >= '2026-12-10'
  AND a.start_time < b.end_time
  AND b.start_time < a.end_time;

-- STEP 2: Helpers.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Converts a time to minutes since midnight (works whether the column is TIME or TEXT 'HH:MM[:SS]').
CREATE OR REPLACE FUNCTION public.booking_minutes(t time)
RETURNS integer LANGUAGE sql IMMUTABLE AS
$$ SELECT (EXTRACT(HOUR FROM t) * 60 + EXTRACT(MINUTE FROM t))::integer $$;

CREATE OR REPLACE FUNCTION public.booking_minutes(t text)
RETURNS integer LANGUAGE sql IMMUTABLE AS
$$ SELECT split_part(t, ':', 1)::integer * 60 + split_part(t, ':', 2)::integer $$;

-- STEP 3: The constraint. Two pending/confirmed bookings on the same date can never overlap.
-- Any attempt fails with error code 23P01, which the site already shows as "slot taken".
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_no_overlap
  EXCLUDE USING gist (
    date WITH =,
    int4range(public.booking_minutes(start_time), public.booking_minutes(end_time)) WITH &&
  )
  WHERE (
    status IN ('pending', 'confirmed')
    AND COALESCE(service_id, '') <> 'verification'
    AND date >= '2026-12-10'
  );

-- To undo:
-- ALTER TABLE public.bookings DROP CONSTRAINT bookings_no_overlap;
