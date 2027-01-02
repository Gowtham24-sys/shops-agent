-- Chats are removed a day after their last message, even when no new customer comes.
-- Skipped where pg_cron does not exist (a local test database).
do $do$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('nearshop-old-chats', '17 * * * *', $$delete from public.chats where last_at < now() - interval '24 hours'$$);
  end if;
end $do$;
