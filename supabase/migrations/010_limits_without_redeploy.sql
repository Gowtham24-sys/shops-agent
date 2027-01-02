-- The server functions keep calling the two old counters; they now follow the limits set on the dashboard.
create or replace function public.bump_ai_usage(p_shop uuid, p_limit int) returns boolean language sql set search_path = '' as $$
  select public.take_ai(p_shop)
$$;
create or replace function public.bump_app_usage(p_limit int) returns boolean language sql set search_path = '' as $$
  select public.take_ai(null)
$$;

-- The customer's page counts each spoken turn of a call. Only a number; the ceilings stop flooding.
create function public.count_turn(p_slug text, p_call uuid) returns void language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  select id into sid from public.shops where slug = p_slug and not blocked;
  if sid is null or (select count(*) from public.call_days where shop_id = sid and day = current_date) >= 500 then return; end if;
  insert into public.call_days as c (shop_id, call_id) values (sid, p_call)
  on conflict (shop_id, day, call_id) do update set turns = least(c.turns + 1, 100);
end $$;
revoke all on function public.count_turn(text,uuid) from public;
grant execute on function public.count_turn(text,uuid) to anon, authenticated;
drop function public.count_call(uuid,uuid);
