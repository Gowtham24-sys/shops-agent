\set ON_ERROR_STOP on
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b');
create function public.must_fail(q text, label text) returns void language plpgsql as $$
begin
  begin execute q; exception when others then raise notice 'PASS blocked: %', label; return; end;
  raise exception 'FAIL allowed: %', label;
end $$;
create function public.must_be(q text, n bigint, label text) returns void language plpgsql as $$
declare got bigint;
begin execute q into got;
  if got <> n then raise exception 'FAIL % (got %)', label, got; end if;
  raise notice 'PASS %', label;
end $$;
grant execute on all functions in schema public to authenticated, anon;
revoke execute on function public.bump_ai_usage(uuid,int) from authenticated, anon;

set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
insert into shops(name,lat,lng) values ('Shop A',13,80);
insert into products(shop_id,name,size,price) select id,'Sugar','1 kg',45 from shops;
reset role;
insert into questions(shop_id,chat_token,question) select id, gen_random_uuid(), 'Do you have honey?' from shops;
insert into shop_secrets(shop_id,key_cipher) select id,'xx' from shops;

set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000b';
select must_be('select count(*) from shops',0,'B cannot see A shop');
select must_be('select count(*) from products',0,'B cannot see A products');
select must_be('select count(*) from questions',0,'B cannot see A questions');
with u as (update products set price=1 returning 1) select count(*) as b_updated from u \gset
select must_be('select '||:b_updated, 0, 'B cannot change A price');
select must_fail($q$insert into products(shop_id,name) values ((select '00000000-0000-0000-0000-000000000001'::uuid),'x')$q$,'B insert into other shop');
reset role;
select id as a_shop from shops \gset
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000b';
select must_fail(format('insert into products(shop_id,name) values (%L,%L)', :'a_shop','x'),'B adds product to A shop');

set test.uid = '00000000-0000-0000-0000-00000000000a';
select must_be('select count(*) from questions',1,'A sees own question');
update questions set answer = 'Yes, 500 g for 250';
select must_be('select count(*) from questions where answered_at is not null',1,'answer time stamped');
select must_be('select has_own_key()::int',1,'A knows a key is saved');
select must_fail('select * from shop_secrets','owner cannot read stored key');
select must_fail('update shops set blocked=false','owner cannot unblock');
select must_fail('update questions set question=''changed''','owner cannot rewrite question');
select must_fail('update products set updated_at=now()-interval ''1 year''','owner cannot fake update date');
reset role; set role anon;
select must_fail('select * from shops','anonymous reads nothing: shops');
select must_fail('select * from products','anonymous reads nothing: products');
select must_fail('select * from questions','anonymous reads nothing: questions');
reset role;
