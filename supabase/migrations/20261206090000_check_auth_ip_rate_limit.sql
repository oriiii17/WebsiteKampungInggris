create or replace function public.check_auth_ip_rate_limit(
  p_ip_hash text,
  p_ip_limit integer,
  p_window_seconds integer
) returns table (allowed boolean, retry_after_seconds integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_time_value timestamptz := clock_timestamp();
  current_count integer;
  started_at timestamptz;
  remaining_seconds integer;
begin
  if length(p_ip_hash) <> 64 or p_ip_limit < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit parameters';
  end if;

  select limits.request_count, limits.window_started_at
    into current_count, started_at
  from public.auth_email_rate_limits as limits
  where limits.scope = 'ip' and limits.subject_hash = p_ip_hash;

  if not found or started_at <= current_time_value - make_interval(secs => p_window_seconds) then
    return query select true, 0;
    return;
  end if;

  remaining_seconds := greatest(1, ceil(extract(epoch from (started_at + make_interval(secs => p_window_seconds) - current_time_value)))::integer);
  return query select current_count < p_ip_limit, remaining_seconds;
end;
$$;

revoke all on function public.check_auth_ip_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.check_auth_ip_rate_limit(text, integer, integer) to service_role;
