-- Per-customer flags managed by the manager:
--   hidden_at  : removed from the customers list (booking history is kept; she reappears if she books again)
--   blocked_at : blocked customer - the booking page silently shows no available times to her
-- Read/write by the signed-in manager (admin page) and by the server (service key). No anonymous access.

create table if not exists public.customer_flags (
  phone text primary key check (phone ~ '^05[0-9]{8}$'),
  name text,
  hidden_at timestamptz,
  blocked_at timestamptz,
  note text,
  updated_at timestamptz not null default now()
);

alter table public.customer_flags enable row level security;

drop policy if exists "customer_flags_admin_all" on public.customer_flags;
create policy "customer_flags_admin_all" on public.customer_flags
  for all to authenticated using (true) with check (true);

revoke all on public.customer_flags from anon;
grant select, insert, update, delete on public.customer_flags to authenticated;
