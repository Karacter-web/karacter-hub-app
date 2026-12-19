-- Usage tracking for cloud sandbox execution
-- Tracks per-user daily usage of sandbox time and commands

create table if not exists public.usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default (current_date),
  sandbox_seconds integer not null default 0,
  commands integer not null default 0,
  primary key (user_id, day)
);

-- Enable Row Level Security
alter table public.usage enable row level security;

-- Users can only read their own usage rows
create policy "Users can view own usage"
  on public.usage for select
  using (auth.uid() = user_id);

-- Only the service role can insert/update usage rows
-- (the API server uses the service role key for writes)
