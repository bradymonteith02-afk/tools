-- Run once in Supabase: SQL Editor -> New query -> paste -> Run.
-- One row per (user, tool). Row-level security lets each signed-in user see only their own rows.
create table if not exists public.kv (
  user_id    uuid        not null default auth.uid() references auth.users on delete cascade,
  key        text        not null,
  value      jsonb       not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, key)
);

alter table public.kv enable row level security;

drop policy if exists "own rows" on public.kv;
create policy "own rows" on public.kv
  for all to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Let signed-in users use the table (row-level security above still limits them to their own rows).
grant select, insert, update, delete on public.kv to authenticated;
