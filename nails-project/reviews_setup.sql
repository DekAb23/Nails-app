-- Customer reviews (1-5 stars + comment).
-- Customers post through the server API (service key) after verifying their phone by SMS
-- and only if they had a past confirmed treatment. Reviews are published immediately;
-- the manager can hide or delete them from the admin panel.

create table if not exists public.reviews (
  id bigint generated always as identity primary key,
  customer_phone text not null unique,          -- one review per customer (editing replaces it)
  customer_name text not null,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '' check (char_length(comment) <= 600),
  status text not null default 'published' check (status in ('published', 'hidden')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reviews_status_created_idx on public.reviews (status, created_at desc);

alter table public.reviews enable row level security;

-- No anonymous access at all (phones are private). The public list is served by the API with names shortened.
drop policy if exists "reviews_admin_all" on public.reviews;
create policy "reviews_admin_all" on public.reviews
  for all to authenticated using (true) with check (true);

revoke all on public.reviews from anon;
grant select, insert, update, delete on public.reviews to authenticated;
