create or replace function public.consume_usage(
  p_user uuid,
  p_commands integer,
  p_seconds integer,
  p_max_commands integer,
  p_max_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_updated integer;
begin
  if p_user is null or p_commands is null or p_seconds is null
    or p_max_commands is null or p_max_seconds is null then
    raise exception 'consume_usage arguments must not be null';
  end if;

  if p_commands < 0 or p_seconds < 0 or p_max_commands < 0 or p_max_seconds < 0 then
    raise exception 'consume_usage arguments must be non-negative';
  end if;

  insert into public.usage (user_id, day, sandbox_seconds, commands)
  values (p_user, v_day, 0, 0)
  on conflict (user_id, day) do nothing;

  update public.usage
  set sandbox_seconds = sandbox_seconds + p_seconds,
      commands = commands + p_commands
  where user_id = p_user
    and day = v_day
    and commands < p_max_commands
    and sandbox_seconds < p_max_seconds
    and sandbox_seconds + p_seconds <= p_max_seconds
    and commands + p_commands <= p_max_commands;

  get diagnostics v_updated = row_count;
  return v_updated = 1;
end;
$$;

revoke execute on function public.consume_usage(uuid, integer, integer, integer, integer)
  from public, anon, authenticated;

grant execute on function public.consume_usage(uuid, integer, integer, integer, integer)
  to service_role;
