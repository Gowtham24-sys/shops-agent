-- Owner's income and expense book. Only the shop's owner can see it.
create table public.money_entries (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  kind text not null check (kind in ('income','expense')),
  amount numeric(12,2) not null check (amount > 0 and amount <= 10000000),
  note text not null default '' check (length(note) <= 100),
  on_date date not null default current_date,
  created_at timestamptz not null default now()
);
create index on public.money_entries(shop_id, on_date desc);
alter table public.money_entries enable row level security;
revoke all on public.money_entries from anon, authenticated;
grant all on public.money_entries to service_role;
grant select, delete on public.money_entries to authenticated;
grant insert (shop_id, kind, amount, note, on_date) on public.money_entries to authenticated;
create policy money_own on public.money_entries for all to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())))
  with check (shop_id in (select id from public.shops where owner_id = (select auth.uid())));

-- Owner can leave the public list of shops; their own chat link keeps working.
alter table public.shops add column hidden boolean not null default false;
grant update (hidden) on public.shops to authenticated;

-- Owner can delete their shop and everything in it. The sign-in account stays.
create function public.delete_my_shop() returns void language sql security definer set search_path = '' as $$
  delete from public.shops where owner_id = (select auth.uid()) and not blocked
$$;
revoke all on function public.delete_my_shop() from public, anon;
grant execute on function public.delete_my_shop() to authenticated;

-- Daily limit for each logged-in customer of the all-shops assistant.
create table public.user_usage (user_id uuid not null references auth.users(id) on delete cascade, day date not null default current_date, calls int not null default 0, primary key (user_id, day));
alter table public.user_usage enable row level security;
revoke all on public.user_usage from anon, authenticated;
grant all on public.user_usage to service_role;
create function public.bump_user_usage(p_user uuid, p_limit int) returns boolean language plpgsql set search_path = '' as $$
declare n int;
begin
  insert into public.user_usage as u (user_id, calls) values (p_user, 1)
  on conflict (user_id, day) do update set calls = u.calls + 1
  returning u.calls into n;
  return n <= p_limit;
end $$;
revoke all on function public.bump_user_usage(uuid,int) from public, anon, authenticated;
grant execute on function public.bump_user_usage(uuid,int) to service_role;
