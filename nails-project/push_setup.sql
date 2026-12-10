-- Push notification subscriptions for the manager's devices (the installed admin app).
-- Written and read only by the server (service key); no access for anonymous or logged-in browser clients.

create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device_label text,
  created_at timestamptz not null default now(),
  last_success_at timestamptz
);

alter table public.push_subscriptions enable row level security;

revoke all on public.push_subscriptions from anon, authenticated;
