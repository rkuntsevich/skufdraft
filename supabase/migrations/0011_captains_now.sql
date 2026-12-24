-- Хост подводит итоги выборов капитанов досрочно, не дожидаясь таймера.
-- Итоги считаются так же, как по таймеру: при ничьей капитанов назначает хост.

create or replace function public.host_finish_captains(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status <> 'captains' or g.captain_tie then raise exception 'Голосование за капитанов закрыто'; end if;
  if not exists (select 1 from public.captain_votes where game_id = g.id) then
    raise exception 'Пока никто не проголосовал — назначь капитанов сам';
  end if;
  perform private.resolve_captains(g.id);
  perform private.touch(g.id);
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
