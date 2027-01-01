-- Daily limit for the public "all shops" assistant, which is not tied to one shop.
create table public.app_usage (day date primary key default current_date, calls int not null default 0);
alter table public.app_usage enable row level security;
revoke all on public.app_usage from anon, authenticated;
grant all on public.app_usage to service_role;
create function public.bump_app_usage(p_limit int) returns boolean language plpgsql set search_path = '' as $$
declare n int;
begin
  insert into public.app_usage as u (calls) values (1)
  on conflict (day) do update set calls = u.calls + 1
  returning u.calls into n;
  return n <= p_limit;
end $$;
revoke all on function public.bump_app_usage(int) from public, anon, authenticated;
grant execute on function public.bump_app_usage(int) to service_role;
