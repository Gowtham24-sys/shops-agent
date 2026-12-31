alter table public.shops
  add column tone text not null default 'friendly' check (tone in ('friendly','polite')),
  add column open_time time, add column close_time time,
  add column is_closed boolean not null default false,
  add column phone text check (length(phone) <= 20),
  add column delivery text check (length(delivery) <= 200),
  add column payment text check (length(payment) <= 200);
alter table public.products
  add column category text not null default 'Other' check (length(category) <= 40),
  add column offer text check (length(offer) <= 100),
  add column push boolean not null default false,
  add column brand text check (length(brand) <= 100),
  add column mrp numeric(10,2) check (mrp >= 0 and mrp <= 1000000),
  add column photo text,
  add constraint photo_in_own_folder check (photo ~ ('^' || shop_id::text || '/[A-Za-z0-9-]{1,60}[.]jpg$'));
alter table public.shops add column basic_done boolean not null default false;
alter table public.questions add column topic text check (length(topic) <= 60);
grant update (tone, open_time, close_time, is_closed, phone, delivery, payment) on public.shops to authenticated;
grant update (basic_done) on public.shops to authenticated;
grant insert (category, offer, push, brand, mrp, photo) on public.products to authenticated;
grant update (category, offer, push, brand, mrp, photo) on public.products to authenticated;
-- "All prices are still correct": refreshes the date on the caller's own items only (RLS applies).
create function public.confirm_prices() returns void language sql set search_path = '' as $$
  update public.products set price = price
  where shop_id in (select id from public.shops where owner_id = (select auth.uid()))
$$;
revoke all on function public.confirm_prices() from public, anon;
grant execute on function public.confirm_prices() to authenticated;

-- The full grocery list is more than 200 items.
create or replace function public.limit_products() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.products where shop_id = new.shop_id) >= 1000 then
    raise exception 'product limit reached';
  end if;
  return new;
end $$;

-- Item photos: anyone can view them, each owner writes only inside their own shop's folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('item-photos', 'item-photos', true, 307200, array['image/jpeg'])
on conflict (id) do nothing;
create policy item_photos_select on storage.objects for select to authenticated using (
  bucket_id = 'item-photos' and (storage.foldername(name))[1] in (select id::text from public.shops where owner_id = (select auth.uid())));
create policy item_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'item-photos' and (storage.foldername(name))[1] in (select id::text from public.shops where owner_id = (select auth.uid())));
create policy item_photos_delete on storage.objects for delete to authenticated using (
  bucket_id = 'item-photos' and (storage.foldername(name))[1] in (select id::text from public.shops where owner_id = (select auth.uid())));
