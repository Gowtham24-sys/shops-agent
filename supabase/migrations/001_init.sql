-- NearShop first version. Each owner sees only their own shop.
create table public.shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  slug text not null unique default substr(replace(gen_random_uuid()::text,'-',''),1,10),
  name text not null check (length(trim(name)) between 2 and 120),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  compare_consent_at timestamptz not null default now(),
  blocked boolean not null default false,   -- only the admin can change this
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  size text not null default '' check (length(size) <= 30),
  price numeric(10,2) check (price >= 0 and price <= 1000000),
  in_stock boolean not null default true,
  aliases text[] not null default '{}',
  updated_at timestamptz not null default now()
);
create index on public.products(shop_id);
create unique index on public.products(shop_id, lower(name), lower(size));

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  chat_token uuid not null,                 -- random id of the customer's browser chat
  question text not null check (length(question) between 1 and 500),
  product_id uuid references public.products(id) on delete set null,
  answer text check (length(answer) between 1 and 500),
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.questions(shop_id, created_at desc);
create index on public.questions(chat_token);

-- Owner's own AI key (encrypted). No access from the browser at all.
create table public.shop_secrets (
  shop_id uuid primary key references public.shops(id) on delete cascade,
  key_cipher text not null,
  updated_at timestamptz not null default now()
);

-- Daily AI use per shop, to protect the shared default key.
create table public.ai_usage (
  shop_id uuid not null references public.shops(id) on delete cascade,
  day date not null default current_date,
  calls int not null default 0,
  primary key (shop_id, day)
);

create function public.touch_product() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger touch_product before insert or update on public.products
  for each row execute function public.touch_product();

create function public.stamp_answer() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.answer is distinct from old.answer then new.answered_at := now(); end if;
  return new;
end $$;
create trigger stamp_answer before update on public.questions
  for each row execute function public.stamp_answer();

create function public.limit_products() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.products where shop_id = new.shop_id) >= 200 then
    raise exception 'product limit reached';
  end if;
  return new;
end $$;
create trigger limit_products before insert on public.products
  for each row execute function public.limit_products();

create function public.bump_ai_usage(p_shop uuid, p_limit int) returns boolean
language plpgsql set search_path = '' as $$
declare n int;
begin
  insert into public.ai_usage as u (shop_id, calls) values (p_shop, 1)
  on conflict (shop_id, day) do update set calls = u.calls + 1
  returning u.calls into n;
  return n <= p_limit;
end $$;
revoke all on function public.bump_ai_usage(uuid,int) from public, anon, authenticated;
grant execute on function public.bump_ai_usage(uuid,int) to service_role;

alter table public.shops enable row level security;
alter table public.products enable row level security;
alter table public.questions enable row level security;
alter table public.shop_secrets enable row level security;
alter table public.ai_usage enable row level security;

revoke all on public.shops, public.products, public.questions, public.shop_secrets, public.ai_usage from anon, authenticated;
grant all on public.shops, public.products, public.questions, public.shop_secrets, public.ai_usage to service_role;

grant select on public.shops to authenticated;
grant insert (name, lat, lng) on public.shops to authenticated;
grant update (name, lat, lng) on public.shops to authenticated;
grant select, delete on public.products to authenticated;
grant insert (shop_id, name, size, price, in_stock, aliases) on public.products to authenticated;
grant update (name, size, price, in_stock, aliases) on public.products to authenticated;
grant select on public.questions to authenticated;
grant update (answer) on public.questions to authenticated;

create policy shops_select on public.shops for select to authenticated using (owner_id = (select auth.uid()));
create policy shops_insert on public.shops for insert to authenticated with check (owner_id = (select auth.uid()));
create policy shops_update on public.shops for update to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy products_own on public.products for all to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())))
  with check (shop_id in (select id from public.shops where owner_id = (select auth.uid())));

create policy questions_select on public.questions for select to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())));
create policy questions_answer on public.questions for update to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())))
  with check (shop_id in (select id from public.shops where owner_id = (select auth.uid())));

-- Lets the owner page know whether an own key is saved, without ever reading it.
create function public.has_own_key() returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from public.shop_secrets k join public.shops s on s.id = k.shop_id where s.owner_id = auth.uid())
$$;
revoke all on function public.has_own_key() from public, anon;
grant execute on function public.has_own_key() to authenticated;
