-- Футбол, правки: если собрались ровно 2 команды.
--   • настройки матча не нужны — команды играют всё время игры одним матчем, хост ведёт счёт;
--   • опыт за такую игру — по голам: сколько забила команда, столько опыта у каждого её игрока
--     (победа или поражение не важны);
--   • 3–4 команды — как раньше: победа +10, поражение −7, ничья 0.
-- Выполняется после 0001–0006.

create or replace function private.recalc_xp(p_user uuid) returns void language plpgsql as $$
declare r record; x int; d int; sp text;
begin
  foreach sp in array array['cs2', 'football'] loop
    x := 0;
    for r in
      select mp.match_id, private.mp_result(mp.team, m) res,
             (g.discipline = 'football' and coalesce(g.team_count, 2) = 2) duel,
             case when mp.team = m.side_a then m.score_a else m.score_b end goals
      from public.match_players mp
      join public.matches m on m.id = mp.match_id
      join public.games g on g.id = m.game_id
      where mp.user_id = p_user and m.finished and g.status <> 'cancelled' and g.discipline = sp
      order by m.finished_at, m.n
    loop
      if r.duel then d := greatest(coalesce(r.goals, 0), 0);
      else d := case r.res when 1 then 10 when 0 then 0 else -7 end;
      end if;
      d := greatest(x + d, 0) - x;
      x := x + d;
      update public.match_players set delta = d, xp_after = x where match_id = r.match_id and user_id = p_user;
    end loop;
    if sp = 'cs2' then update public.profiles set xp = x where id = p_user;
    else update public.profiles set xp_fb = x where id = p_user; end if;
  end loop;
end $$;

-- Начать матч. Для двух команд — сразу из «Команды готовы», без настроек: игра идёт до конца времени игры.
create or replace function public.host_fb_start_match(p_game uuid) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare g public.games; v uuid;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.discipline <> 'football' then raise exception 'Это для футбола'; end if;
  if g.status = 'ready' and coalesce(g.team_count, 2) = 2 then
    update public.games set status = 'live', fb_on = 'ab', fb_queue = '', fb_streak = '{}',
                            match_min = null, match_goals = null,
                            rental_from = g.starts_at,
                            rental_to = g.starts_at + make_interval(mins => coalesce(g.duration_min, 120))
      where id = g.id;
    select * into g from public.games where id = g.id;
  end if;
  if g.status <> 'live' then raise exception 'Сначала настрой матч'; end if;
  if exists (select 1 from public.matches where game_id = g.id and not finished) then
    raise exception 'Матч уже идёт';
  end if;
  insert into public.matches (game_id, n, map, side_a, side_b, started_at, state_before)
  values (g.id, (select coalesce(max(n), 0) + 1 from public.matches where game_id = g.id), 'football',
          substr(g.fb_on, 1, 1), substr(g.fb_on, 2, 1), now(),
          jsonb_build_object('on', g.fb_on, 'queue', g.fb_queue, 'streak', g.fb_streak))
  returning id into v;
  perform private.touch(g.id);
  return v;
end $$;

-- Пересчитать опыт всем, кто уже играл в футбол на две команды.
do $$
declare u uuid;
begin
  for u in
    select distinct mp.user_id from public.match_players mp
    join public.matches m on m.id = mp.match_id join public.games g on g.id = m.game_id
    where g.discipline = 'football'
  loop
    perform private.recalc_xp(u);
  end loop;
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
