-- Security hardening. Run in the Supabase SQL Editor in TWO separate steps.

-- =====================================================================
-- PART 1 — run BEFORE deploying the new code.
-- Stores SMS verification codes on the server (hashed, with expiry).
-- No policies are created, so only the server (service role) can access it.
-- =====================================================================
CREATE TABLE IF NOT EXISTS public.otp_codes (
  phone         text PRIMARY KEY,
  code_hash     text        NOT NULL,
  expires_at    timestamptz NOT NULL,
  attempts      integer     NOT NULL DEFAULT 0,
  last_sent_at  timestamptz NOT NULL DEFAULT now(),
  send_count    integer     NOT NULL DEFAULT 1,
  window_start  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.otp_codes ENABLE ROW LEVEL SECURITY;


-- =====================================================================
-- PART 2 — run ONLY AFTER the new code is live and a test booking works.
-- Locks the bookings table: only the signed-in manager can read/write it
-- directly; customers go through the server API.
-- =====================================================================
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'bookings' LOOP
    EXECUTE format('DROP POLICY %I ON public.bookings', p.policyname);
  END LOOP;
END $$;

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Manager full access to bookings"
  ON public.bookings FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Activity log: only the signed-in manager (and the server) may read or write it.
DO $$
DECLARE p record;
BEGIN
  FOR p IN SELECT policyname FROM pg_policies WHERE schemaname = 'public' AND tablename = 'activity_log' LOOP
    EXECUTE format('DROP POLICY %I ON public.activity_log', p.policyname);
  END LOOP;
END $$;

ALTER TABLE public.activity_log ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Manager full access to activity_log"
  ON public.activity_log FOR ALL
  TO authenticated
  USING (true)
  WITH CHECK (true);

-- Check (should list only the "Manager full access" policies):
SELECT tablename, policyname, roles, cmd FROM pg_policies
WHERE schemaname = 'public' AND tablename IN ('bookings', 'activity_log');
