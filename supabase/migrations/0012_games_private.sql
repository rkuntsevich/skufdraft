-- Таблицу игр напрямую видят только хост и участники игры.
-- Раньше её мог прочитать любой с публичным ключом сайта: список всех игр с кодами приглашений,
-- местами, временем и названиями Telegram-чатов. Сайт берёт игру через get_game по коду,
-- а прямой доступ к таблице нужен только для живых обновлений (realtime) у своих игр.

create or replace function public.is_game_member(p_game uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.games g where g.id = p_game and g.host_id = auth.uid())
      or exists (select 1 from public.participants p where p.game_id = p_game and p.user_id = auth.uid());
$$;

revoke all on function public.is_game_member(uuid) from public, anon;
grant execute on function public.is_game_member(uuid) to authenticated;

drop policy if exists games_read on public.games;
create policy games_read on public.games for select to authenticated using (public.is_game_member(id));

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
