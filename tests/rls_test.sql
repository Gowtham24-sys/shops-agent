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
grant execute on function public.must_fail(text,text), public.must_be(text,bigint,text) to authenticated, anon;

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
grant execute on function public.must_fail(text,text), public.must_be(text,bigint,text) to authenticated;
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
update shops set tone='polite', open_time='09:30', close_time='16:50', is_closed=true;
update products set category='Sugar and salt', offer='x', push=true;
select confirm_prices();
select must_be('select count(*) from shops where tone=''polite''',1,'owner saves tone and timing');
select must_fail('update shops set blocked=false','still cannot unblock');
set test.uid = '00000000-0000-0000-0000-00000000000b';
with u as (update shops set tone='friendly' returning 1) select count(*) as n from u \gset
select must_be('select '||:n,0,'B cannot change A settings');
reset role; set role anon;
select must_fail('select public.confirm_prices()','anonymous cannot confirm prices');
reset role;
select id as a_shop from shops \gset
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
select must_fail(format('insert into storage.objects values (%L,%L)','item-photos','someone-else/a.jpg'),'owner cannot upload into another folder');
insert into storage.objects values ('item-photos', :'a_shop' || '/a.jpg');
select must_be('select count(*) from storage.objects',1,'owner uploads to own folder');
update products set photo = :'a_shop' || '/a.jpg', mrp = 10, brand = 'b';
select must_fail('update products set photo = ''https://evil.example/x.jpg''','photo must be in own folder');
update shops set basic_done = true;
update shops set photo = :'a_shop' || '/shop.jpg';
select must_fail('update shops set photo = ''https://evil.example/x.jpg''','shop photo must be in own folder');
set test.uid = '00000000-0000-0000-0000-00000000000b';
select must_be('select count(*) from storage.objects',0,'B cannot list A photos');
reset role; set role anon;
select must_fail('insert into storage.objects values (''item-photos'',''x/y.jpg'')','anonymous cannot upload');

-- money book, hide and delete
reset role;
select id as a_shop from shops where owner_id = '00000000-0000-0000-0000-00000000000a' \gset
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
insert into money_entries(shop_id, kind, amount, note) values (:'a_shop', 'income', 500, 'sales');
select must_be('select count(*) from money_entries',1,'owner sees own money entries');
update shops set hidden = true;
set test.uid = '00000000-0000-0000-0000-00000000000b';
select must_be('select count(*) from money_entries',0,'B cannot see A money');
select must_fail(format('insert into money_entries(shop_id,kind,amount) values (%L,''income'',1)', :'a_shop'),'B cannot write into A money');
select public.delete_my_shop();
reset role;
select must_be(format('select count(*) from shops where id=%L', :'a_shop'),1,'B cannot delete A shop');
set role anon;
select must_fail('select * from money_entries','anonymous reads no money');
select must_fail('select public.delete_my_shop()','anonymous cannot delete a shop');
reset role; set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
select public.delete_my_shop();
reset role;
select must_be(format('select count(*) from money_entries where shop_id=%L', :'a_shop'),0,'deleting a shop removes its money book');

-- notification tables are for the server only
set role authenticated;
select must_fail('select * from push_config','owner cannot read push keys');
select must_fail('select * from push_subs','owner cannot read subscriptions');
select must_fail('insert into offers(shop_id,kind,text) values (gen_random_uuid(),''offer'',''x'')','offers only through the server');
set role anon;
select must_fail('select * from push_config','anonymous cannot read push keys');
reset role;

-- live chat
reset role;
insert into shops(owner_id, name, lat, lng) values ('00000000-0000-0000-0000-00000000000a', 'Live shop', 13, 80) returning id as l_shop \gset
insert into chats(shop_id, chat_token) values (:'l_shop', '11111111-1111-4111-8111-111111111111');
insert into chat_lines(shop_id, chat_token, who, text) values (:'l_shop', '11111111-1111-4111-8111-111111111111', 'c', 'hello');
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000a';
insert into chat_lines(shop_id, chat_token, who, text) values (:'l_shop', '11111111-1111-4111-8111-111111111111', 'o', 'hi');
select must_be('select count(*) from chat_lines',2,'owner reads own chat and can reply');
select must_be('select count(*) from chats where live_until > now()',1,'owner message keeps the AI quiet');
select must_fail(format('insert into chat_lines(shop_id,chat_token,who,text) values (%L,''11111111-1111-4111-8111-111111111111'',''c'',''x'')', :'l_shop'),'owner cannot speak as the customer');
set test.uid = '00000000-0000-0000-0000-00000000000b';
select must_be('select count(*) from chat_lines',0,'B cannot read A chats');
select must_fail(format('insert into chat_lines(shop_id,chat_token,who,text) values (%L,''11111111-1111-4111-8111-111111111111'',''o'',''x'')', :'l_shop'),'B cannot write into A chat');
set role anon;
select must_fail('select * from chat_lines','anonymous reads no chats');
reset role;
delete from shops where id = :'l_shop';
select must_be('select count(*) from chat_lines',0,'deleting a shop removes its chats');

-- customers, limits, feedback, admin
reset role;
insert into auth.users(id) values ('00000000-0000-0000-0000-00000000000c'), ('00000000-0000-0000-0000-00000000000d') on conflict do nothing;
delete from shops where owner_id in ('00000000-0000-0000-0000-00000000000a','00000000-0000-0000-0000-00000000000b');
insert into shops(owner_id, name, lat, lng) values ('00000000-0000-0000-0000-00000000000a', 'Count shop', 13, 80) returning id as c_shop, slug as c_slug \gset
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000c';
select must_be(format('select (join_shop(%L, true))::int', :'c_slug'),1,'customer joins a shop');
select must_be(format('select (join_shop(%L))::int', :'c_slug'),1,'joining again is harmless');
select must_fail('select * from shop_customers','customer cannot read the customer table');
select must_fail('select admin_stats()','customer is not admin');
select must_fail('select * from admins','nobody reads admins');
select must_fail('insert into admins values (auth.uid())','nobody can make themselves admin');
select must_fail(format('select take_ai(%L)', :'c_shop'),'browser cannot spend AI requests');
select must_fail(format('select usage_of(%L)', :'c_shop'),'browser cannot read any shop usage');
select must_be('select count(*) from my_customers()',0,'a customer sees no customer list');
set test.uid = '00000000-0000-0000-0000-00000000000a';
select must_be(format('select (join_shop(%L))::int', :'c_slug'),0,'the owner is not listed as own customer');
select must_be('select count(*) from my_customers() where installed',1,'owner sees the customer by number only');
select must_be(format('select (send_feedback(''problem'', ''voice is slow''))::int'),1,'owner sends feedback');
set role anon; set test.uid = '';
select must_be(format('select (send_feedback(''idea'', ''add photos'', %L))::int', :'c_slug'),1,'customer sends feedback');
select must_fail('select * from feedback','anonymous cannot read feedback');
select must_fail(format('select join_shop(%L)', :'c_slug'),'anonymous cannot join');
reset role;
insert into chats(shop_id, chat_token) values (:'c_shop', '22222222-2222-4222-8222-222222222222');
insert into chat_lines(shop_id, chat_token, who, text) values (:'c_shop', '22222222-2222-4222-8222-222222222222', 'c', 'hi'), (:'c_shop', '22222222-2222-4222-8222-222222222222', 'c', 'hi again');
set role anon;
select count_turn(:'c_slug', '33333333-3333-4333-8333-333333333333'); select count_turn(:'c_slug', '33333333-3333-4333-8333-333333333333');
reset role;
update app_settings set daily_budget = 3, shop_limit = 2;
select must_be(format('select take_ai(%L)::int + take_ai(%L)::int + take_ai(%L)::int', :'c_shop', :'c_shop', :'c_shop'),2,'shop limit stops the third request');
select must_be('select take_ai(null)::int + take_ai(null)::int',1,'app budget stops the next one');
update app_settings set daily_budget = 500, shop_limit = 2;
select must_be(format('select bump_ai_usage(%L, 1000)::int', :'c_shop'),0,'the old counter follows the new limit');
update app_settings set daily_budget = 500, shop_limit = null;
select must_be(format('select shop_ai_limit(%L)', :'c_shop'),150,'worked-out limit is capped');
insert into admins values ('00000000-0000-0000-0000-00000000000d');
set role authenticated; set test.uid = '00000000-0000-0000-0000-00000000000d';
select must_be('select (admin_stats()->>''chats_today'')::int',1,'one chat counted once');
select must_be('select (admin_stats()->''list''->0->''usage''->>''turns'')::int',2,'call turns counted');
select must_be('select (admin_stats()->>''installed'')::int',1,'installs counted');
select must_be('select json_array_length(admin_stats()->''feedback'')',2,'admin reads feedback');
select admin_block(:'c_shop', true);
reset role;
select must_be('select count(*) from shops where blocked and name = ''Count shop''',1,'admin can block');
delete from shops where id = :'c_shop';
select must_be('select count(*) from shop_customers',0,'deleting a shop removes its customer list');
