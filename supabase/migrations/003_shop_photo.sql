-- A photo of the shop, shown in the public list of shops. Same bucket and folder rules as item photos.
alter table public.shops
  add column photo text,
  add constraint shop_photo_in_own_folder check (photo ~ ('^' || id::text || '/[A-Za-z0-9-]{1,60}[.]jpg$'));
grant update (photo) on public.shops to authenticated;
