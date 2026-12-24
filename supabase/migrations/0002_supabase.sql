-- Часть, которая есть только в Supabase: фото игроков, realtime, задачи по расписанию.
-- Перед этим файлом выполните 0001_init.sql.

-- Фото игроков: публичная папка, каждый пишет только в свою подпапку <id пользователя>/...
insert into storage.buckets (id, name, public)
values ('photos', 'photos', true)
on conflict (id) do nothing;

create policy "photos: upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos: read own" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos: update own" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "photos: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Экраны обновляются у всех, когда меняется игра.
alter publication supabase_realtime add table public.games;

-- Раз в минуту: дедлайны (место, капитаны, драфт), напоминания и отправка сообщений в Telegram.
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule('draft-tick', '* * * * *', $$ select private.tick() $$);

select cron.schedule('draft-telegram', '* * * * *', $$
  select net.http_post(
    url     := (select decrypted_secret from vault.decrypted_secrets where name = 'project_url')
               || '/functions/v1/telegram-notify',
    headers := jsonb_build_object(
                 'Content-Type', 'application/json',
                 'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                                                where name = 'notify_secret')),
    body    := '{}'::jsonb)
  where exists (select 1 from public.notifications where sent_at is null and attempts < 5)
$$);
