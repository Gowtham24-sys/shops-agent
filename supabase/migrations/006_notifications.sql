-- Notifications and offers. Only the server (edge functions) can read or write these.
create table public.push_subs (
  endpoint text primary key check (length(endpoint) <= 1000),
  p256dh text not null,
  auth text not null,
  shop_id uuid references public.shops(id) on delete set null,  -- set when this browser is the owner's
  created_at timestamptz not null default now()
);
create index on public.push_subs(shop_id);
create table public.push_links (
  endpoint text not null references public.push_subs(endpoint) on delete cascade,
  kind text not null check (kind in ('follow','chat')),
  ref uuid not null,                                            -- shop id (follow) or chat id (chat)
  shop_id uuid not null references public.shops(id) on delete cascade,
  primary key (endpoint, kind, ref)
);
create index on public.push_links(kind, ref);
create table public.offers (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  kind text not null check (kind in ('offer','drop')),
  product_id uuid references public.products(id) on delete cascade,
  text text not null check (length(text) between 1 and 250),
  created_at timestamptz not null default now()
);
create index on public.offers(shop_id, created_at desc);
create table public.push_config (id boolean primary key default true check (id), public_key text not null, private_key text not null);

alter table public.push_subs enable row level security;
alter table public.push_links enable row level security;
alter table public.offers enable row level security;
alter table public.push_config enable row level security;
revoke all on public.push_subs, public.push_links, public.offers, public.push_config from anon, authenticated;
grant all on public.push_subs, public.push_links, public.offers, public.push_config to service_role;
