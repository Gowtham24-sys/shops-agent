-- Customer accounts per shop, daily AI limits, counts for the admin dashboard, and feedback.

-- Who runs the app. Rows are added only by hand in the database.
create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);

-- A logged-in customer of one shop. The owner never sees who it is, only a number.
create table public.shop_customers (
  shop_id uuid not null references public.shops(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  installed boolean not null default false,
  endpoint text references public.push_subs(endpoint) on delete set null,
  primary key (shop_id, user_id)
);
create index on public.shop_customers(user_id);

-- Counts only, no words: chats are removed after a day, these stay.
create table public.chat_days (
  shop_id uuid not null references public.shops(id) on delete cascade,
  day date not null default current_date,
  chat_token uuid not null,
  primary key (shop_id, day, chat_token)
);
create index on public.chat_days(day);
create table public.call_days (
  shop_id uuid not null references public.shops(id) on delete cascade,
  day date not null default current_date,
  call_id uuid not null,
  turns int not null default 1,
  primary key (shop_id, day, call_id)
);
create index on public.call_days(day);

create table public.feedback (
  id bigint generated always as identity primary key,
  role text not null check (role in ('owner','customer')),
  shop_id uuid references public.shops(id) on delete cascade,
  kind text not null check (kind in ('problem','idea','other')),
  text text not null check (length(text) between 3 and 1000),
  done boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.feedback(created_at desc);

-- shop_limit empty means: work it out from the budget.
create table public.app_settings (
  id boolean primary key default true check (id),
  daily_budget int not null default 500 check (daily_budget between 0 and 1000000),
  shop_limit int check (shop_limit between 0 and 100000),
  own_limit int not null default 1000 check (own_limit between 0 and 100000)
);
insert into public.app_settings default values;

alter table public.admins enable row level security;
alter table public.shop_customers enable row level security;
alter table public.chat_days enable row level security;
alter table public.call_days enable row level security;
alter table public.feedback enable row level security;
alter table public.app_settings enable row level security;
revoke all on public.admins, public.shop_customers, public.chat_days, public.call_days, public.feedback, public.app_settings from anon, authenticated;
grant all on public.admins, public.shop_customers, public.chat_days, public.call_days, public.feedback, public.app_settings to service_role;

create function public.count_chat() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.who = 'c' then
    insert into public.chat_days (shop_id, chat_token) values (new.shop_id, new.chat_token) on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function public.count_chat() from public, anon, authenticated;
create trigger count_chat after insert on public.chat_lines for each row execute function public.count_chat();

create function public.count_call(p_shop uuid, p_call uuid) returns void language sql set search_path = '' as $$
  insert into public.call_days as c (shop_id, call_id) values (p_shop, p_call)
  on conflict (shop_id, day, call_id) do update set turns = c.turns + 1
$$;
revoke all on function public.count_call(uuid,uuid) from public, anon, authenticated;
grant execute on function public.count_call(uuid,uuid) to service_role;

-- AI requests are counted by Google's day, which starts at midnight in California.
create function public.ai_day() returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Los_Angeles')::date
$$;

create function public.shop_ai_limit(p_shop uuid) returns int language plpgsql stable set search_path = '' as $$
declare s public.app_settings; sharing int;
begin
  select * into s from public.app_settings;
  if exists (select 1 from public.shop_secrets where shop_id = p_shop) then return s.own_limit; end if;
  if s.shop_limit is not null then return s.shop_limit; end if;
  select count(*) into sharing from public.shops x where not x.blocked and not exists (select 1 from public.shop_secrets k where k.shop_id = x.id);
  -- The app key's budget shared out, but never so little that a shop cannot work, nor so much that one shop eats it.
  return least(150, greatest(40, s.daily_budget / greatest(1, sharing)));
end $$;
revoke all on function public.shop_ai_limit(uuid) from public, anon, authenticated;
grant execute on function public.shop_ai_limit(uuid) to service_role;

-- One AI request: true and counted when allowed. A null shop is the all-shops assistant.
create function public.take_ai(p_shop uuid) returns boolean language plpgsql set search_path = '' as $$
declare own boolean; s public.app_settings; lim int; n int;
begin
  select * into s from public.app_settings;
  own := p_shop is not null and exists (select 1 from public.shop_secrets where shop_id = p_shop);
  if not own and coalesce((select calls from public.app_usage where day = public.ai_day()), 0) >= s.daily_budget then return false; end if;
  if p_shop is not null then
    lim := public.shop_ai_limit(p_shop);
    if lim <= 0 then return false; end if;
    insert into public.ai_usage as u (shop_id, day, calls) values (p_shop, public.ai_day(), 1)
    on conflict (shop_id, day) do update set calls = u.calls + 1 where u.calls < lim
    returning u.calls into n;
    if n is null then return false; end if;
  end if;
  if not own then
    insert into public.app_usage as u (day, calls) values (public.ai_day(), 1)
    on conflict (day) do update set calls = u.calls + 1;
  end if;
  return true;
end $$;
revoke all on function public.take_ai(uuid) from public, anon, authenticated;
grant execute on function public.take_ai(uuid) to service_role;
revoke all on function public.ai_day() from public, anon, authenticated;
grant execute on function public.ai_day() to service_role;

create function public.usage_of(p_shop uuid) returns json language sql stable set search_path = '' as $$
  select json_build_object(
    'used', coalesce((select calls from public.ai_usage where shop_id = p_shop and day = public.ai_day()), 0),
    'limit', public.shop_ai_limit(p_shop),
    'own_key', exists (select 1 from public.shop_secrets where shop_id = p_shop),
    'chats', (select count(*) from public.chat_days where shop_id = p_shop and day = current_date),
    'calls', (select count(*) from public.call_days where shop_id = p_shop and day = current_date),
    'turns', coalesce((select sum(turns) from public.call_days where shop_id = p_shop and day = current_date), 0))
$$;
revoke all on function public.usage_of(uuid) from public, anon, authenticated;

-- The owner's own numbers.
create function public.my_ai_usage() returns json language sql stable security definer set search_path = '' as $$
  select public.usage_of(id) from public.shops where owner_id = auth.uid()
$$;
create function public.my_customers() returns table (number bigint, joined_at timestamptz, last_seen timestamptz, installed boolean, alerts boolean)
language sql stable security definer set search_path = '' as $$
  select row_number() over (order by c.joined_at, c.user_id), c.joined_at, c.last_seen, c.installed, c.endpoint is not null
  from public.shop_customers c join public.shops s on s.id = c.shop_id
  where s.owner_id = auth.uid() order by 1 desc limit 500
$$;

-- A logged-in customer joins the shop whose link they used.
create function public.join_shop(p_slug text, p_installed boolean default false, p_endpoint text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare sid uuid; uid uuid := auth.uid(); ep text;
begin
  -- The owner looking at their own shop is not a customer.
  select id into sid from public.shops where slug = p_slug and not blocked and owner_id is distinct from uid;
  if uid is null or sid is null then return false; end if;
  if not exists (select 1 from public.shop_customers where shop_id = sid and user_id = uid)
     and (select count(*) from public.shop_customers where user_id = uid) >= 100 then return false; end if;
  select endpoint into ep from public.push_subs where endpoint = p_endpoint;
  insert into public.shop_customers as c (shop_id, user_id, installed, endpoint) values (sid, uid, coalesce(p_installed, false), ep)
  on conflict (shop_id, user_id) do update set last_seen = now(), installed = c.installed or excluded.installed, endpoint = coalesce(excluded.endpoint, c.endpoint);
  return true;
end $$;

-- Anyone can tell us about a problem. Daily ceilings stop flooding.
create function public.send_feedback(p_kind text, p_text text, p_slug text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
declare sid uuid; who text := 'customer';
begin
  if p_slug is null then
    select id into sid from public.shops where owner_id = auth.uid();
    if sid is null then return false; end if;
    who := 'owner';
  else
    select id into sid from public.shops where slug = p_slug;
    if sid is null then return false; end if;
  end if;
  if (select count(*) from public.feedback where shop_id = sid and role = who and created_at > now() - interval '1 day') >= 20
     or (select count(*) from public.feedback where created_at > now() - interval '1 day') >= 500 then return false; end if;
  insert into public.feedback (role, shop_id, kind, text) values (who, sid, p_kind, left(trim(p_text), 1000));
  return true;
end $$;

-- ---------- admin ----------
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

create function public.admin_stats() returns json language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  return json_build_object(
    'shops', (select count(*) from public.shops),
    'ready', (select count(*) from public.shops where basic_done and not blocked),
    'own_keys', (select count(*) from public.shop_secrets),
    'customers', (select count(distinct user_id) from public.shop_customers),
    'installed', (select count(distinct user_id) from public.shop_customers where installed),
    'alerts', (select count(*) from public.push_subs where shop_id is null),
    'owner_alerts', (select count(distinct shop_id) from public.push_subs where shop_id is not null),
    'chats_today', (select count(*) from public.chat_days where day = current_date),
    'calls_today', (select count(*) from public.call_days where day = current_date),
    'app_used', coalesce((select calls from public.app_usage where day = public.ai_day()), 0),
    'settings', (select row_to_json(s) from public.app_settings s),
    'week', (select json_agg(json_build_object('day', d::date,
        'chats', (select count(*) from public.chat_days where day = d::date),
        'calls', (select count(*) from public.call_days where day = d::date)) order by d)
      from generate_series(current_date - 6, current_date, interval '1 day') d),
    'list', coalesce((select json_agg(x) from (
        select s.id, s.name, s.blocked, s.basic_done, s.created_at, public.usage_of(s.id) as usage,
          (select count(*) from public.shop_customers c where c.shop_id = s.id) as customers,
          (select count(*) from public.chat_days c where c.shop_id = s.id and c.day > current_date - 7) as chats_week
        from public.shops s order by s.created_at desc limit 500) x), '[]'::json),
    'feedback', coalesce((select json_agg(x) from (
        select f.id, f.role, f.kind, f.text, f.done, f.created_at, s.name as shop
        from public.feedback f left join public.shops s on s.id = f.shop_id order by f.done, f.created_at desc limit 100) x), '[]'::json));
end $$;

create function public.admin_limits(p_budget int, p_shop int, p_own int) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  update public.app_settings set daily_budget = p_budget, shop_limit = p_shop, own_limit = p_own where id;
end $$;
create function public.admin_block(p_shop uuid, p_blocked boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  update public.shops set blocked = p_blocked where id = p_shop;
end $$;
create function public.admin_feedback_done(p_id bigint, p_done boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'admin only'; end if;
  update public.feedback set done = p_done where id = p_id;
end $$;

revoke all on function public.my_ai_usage(), public.my_customers(), public.join_shop(text,boolean,text), public.is_admin(), public.admin_stats(), public.admin_limits(int,int,int), public.admin_block(uuid,boolean), public.admin_feedback_done(bigint,boolean), public.send_feedback(text,text,text) from public, anon;
grant execute on function public.my_ai_usage(), public.my_customers(), public.join_shop(text,boolean,text), public.is_admin(), public.admin_stats(), public.admin_limits(int,int,int), public.admin_block(uuid,boolean), public.admin_feedback_done(bigint,boolean), public.send_feedback(text,text,text) to authenticated;
grant execute on function public.send_feedback(text,text,text) to anon;

-- Counts older than three months are not needed. (pg_cron is already on; skipped where it is not.)
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('nearshop-old-counts', '40 3 * * *', 'delete from public.chat_days where day < current_date - 90; delete from public.call_days where day < current_date - 90');
  end if;
end $$;
