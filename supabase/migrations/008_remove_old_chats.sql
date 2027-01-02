-- Chats are removed a day after their last message, even when no new customer comes.
create extension if not exists pg_cron;
select cron.schedule('nearshop-old-chats', '17 * * * *', $$delete from public.chats where last_at < now() - interval '24 hours'$$);
