-- Live chat: a shop's recent customer chats, so the owner can step in. Removed after a day.
create table public.chats (
  shop_id uuid not null references public.shops(id) on delete cascade,
  chat_token uuid not null,
  live_until timestamptz,                       -- the AI stays quiet until then
  last_at timestamptz not null default now(),
  primary key (shop_id, chat_token)
);
create table public.chat_lines (
  id bigint generated always as identity primary key,
  shop_id uuid not null,
  chat_token uuid not null,
  who text not null check (who in ('c','a','o')), -- customer, AI, owner
  text text not null check (length(text) between 1 and 2000),
  created_at timestamptz not null default now(),
  foreign key (shop_id, chat_token) references public.chats(shop_id, chat_token) on delete cascade
);
create index on public.chat_lines(shop_id, chat_token, id);

alter table public.chats enable row level security;
alter table public.chat_lines enable row level security;
revoke all on public.chats, public.chat_lines from anon, authenticated;
grant all on public.chats, public.chat_lines to service_role;
grant select, delete on public.chats to authenticated;
grant update (live_until) on public.chats to authenticated;
grant select on public.chat_lines to authenticated;
grant insert (shop_id, chat_token, who, text) on public.chat_lines to authenticated;

create policy chats_own on public.chats for all to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())));
create policy lines_read on public.chat_lines for select to authenticated
  using (shop_id in (select id from public.shops where owner_id = (select auth.uid())));
-- An owner can only speak as the owner, never as the customer or the AI.
create policy lines_owner on public.chat_lines for insert to authenticated
  with check (who = 'o' and shop_id in (select id from public.shops where owner_id = (select auth.uid())));

-- Each owner message keeps the AI quiet for five more minutes.
create function public.owner_spoke() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.who = 'o' then
    update public.chats set live_until = now() + interval '5 minutes', last_at = now() where shop_id = new.shop_id and chat_token = new.chat_token;
  end if;
  return new;
end $$;
revoke all on function public.owner_spoke() from public, anon, authenticated;
create trigger owner_spoke after insert on public.chat_lines for each row execute function public.owner_spoke();
