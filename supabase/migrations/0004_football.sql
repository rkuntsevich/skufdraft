-- Футбол — вторая дисциплина (часть 1: создание игры и запись).
--   • у игры: гибкий или строгий состав (от N до M в команде, до K команд), счёт голов по желанию;
--   • у игрока: свой опыт за футбол и позиции (до двух; подсказка капитанам, на драфт не влияет);
--   • запись на футбол закрывается сама: набрали максимум или за 2 часа до игры.
-- Выполняется после 0001–0003 (и в Supabase, и в демо).

-- ───────────── Игра ─────────────
alter table public.games drop constraint if exists games_mode_check;
alter table public.games add constraint games_mode_check check (mode in ('5x5', '2x2', 'football'));
alter table public.games drop constraint if exists games_max_players_check;
alter table public.games add constraint games_max_players_check check (max_players between 2 and 60);
alter table public.games drop constraint if exists games_discipline_check;
alter table public.games add constraint games_discipline_check check (discipline in ('cs2', 'football'));

alter table public.games add column if not exists team_min    int;
alter table public.games add column if not exists team_max    int;
alter table public.games add column if not exists max_teams   int;
alter table public.games add column if not exists flex        boolean not null default false;
alter table public.games add column if not exists count_goals boolean not null default false;
-- Проверка «за 2 часа до игры» уже сделана (чтобы не повторять её каждую минуту).
alter table public.games add column if not exists autoclosed  boolean not null default false;

-- ───────────── Игрок ─────────────
alter table public.profiles add column if not exists xp_fb     int    not null default 0;
alter table public.profiles add column if not exists positions text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_positions_check;
alter table public.profiles add constraint profiles_positions_check
  check (positions <@ array['gk', 'df', 'mf', 'fw', 'uni']::text[] and cardinality(positions) <= 2);

-- Карточка: опыт и уровень по обеим дисциплинам, позиция для футбола.
-- На карточке одна позиция: если среди выбранных есть «универсал» — он, иначе первая выбранная.
create or replace function private.player_json(p_user uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('id', pr.id, 'name', pr.name, 'photo', coalesce(pr.photo_url, pr.avatar_url),
                            'has_photo', pr.photo_url is not null,
                            'xp', pr.xp, 'tier', private.tier(pr.xp),
                            'xp_fb', pr.xp_fb, 'tier_fb', private.tier(pr.xp_fb),
                            'pos', case when 'uni' = any(pr.positions) then 'uni' else pr.positions[1] end,
                            'positions', to_jsonb(pr.positions),
                            'guest', pr.guest_host is not null)
  from public.profiles pr where pr.id = p_user
$$;

-- Опыт считается отдельно по каждой дисциплине. Ничья (бывает только в футболе) — 0.
create or replace function private.recalc_xp(p_user uuid) returns void language plpgsql as $$
declare r record; x int; d int; sp text;
begin
  foreach sp in array array['cs2', 'football'] loop
    x := 0;
    for r in
      select mp.match_id, mp.team, m.score_a, m.score_b
      from public.match_players mp
      join public.matches m on m.id = mp.match_id
      join public.games g on g.id = m.game_id
      where mp.user_id = p_user and m.finished and g.status <> 'cancelled' and g.discipline = sp
      order by m.finished_at, m.n
    loop
      d := case when r.score_a = r.score_b then 0
                when (r.team = 'a' and r.score_a > r.score_b) or (r.team = 'b' and r.score_b > r.score_a) then 10
                else -7 end;
      d := greatest(x + d, 0) - x;
      x := x + d;
      update public.match_players set delta = d, xp_after = x where match_id = r.match_id and user_id = p_user;
    end loop;
    if sp = 'cs2' then
      update public.profiles set xp = x where id = p_user;
    else
      update public.profiles set xp_fb = x where id = p_user;
    end if;
  end loop;
end $$;

-- Сколько игроков нужно, чтобы футбольная игра состоялась: две команды минимального размера.
create or replace function private.fb_min_players(g public.games) returns int language sql immutable as $$
  select coalesce(g.team_min, 5) * 2
$$;

-- Запись закрылась. Для футбола капитанов и драфт добавит следующая часть,
-- пока игра просто фиксирует состав (без таймеров, чтобы ничего не запустилось само).
create or replace function private.start_captains(p_game uuid) returns void language plpgsql as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game;
  if g.discipline = 'football' then
    update public.games set status = 'captains', captain_tie = false, captain_a = null, captain_b = null,
                            captain_deadline = null
    where id = p_game;
    update public.participants set team = null, pick_no = null where game_id = p_game;
    perform private.notify(p_game, 'full');
    return;
  end if;
  update public.games set
    status = 'captains',
    captain_tie = false,
    captain_a = null, captain_b = null,
    captain_deadline = greatest(least(now() + interval '6 hours', g.starts_at - interval '2 hours'),
                                now() + interval '15 minutes')
  where id = p_game;
  update public.participants set team = null, pick_no = null where game_id = p_game;
  perform private.notify(p_game, 'full');
end $$;

create or replace function private.tick() returns void language plpgsql as $$
declare g public.games; n int;
begin
  for g in select * from public.games
           where place_mode = 'vote' and place_status = 'open' and place_deadline <= now()
             and status not in ('cancelled', 'finished')
  loop
    perform private.resolve_place(g.id);
    perform private.touch(g.id);
  end loop;

  -- Футбол: за 2 часа до игры запись закрывается сама. Если людей не хватает — пишем хосту.
  for g in select * from public.games
           where discipline = 'football' and status = 'signup' and not autoclosed
             and starts_at - interval '2 hours' <= now()
  loop
    update public.games set autoclosed = true where id = g.id;
    n := private.count_in(g.id);
    if n >= private.fb_min_players(g) then
      perform private.start_captains(g.id);
    else
      perform private.notify(g.id, 'not_enough', g.host_id,
                             jsonb_build_object('need', private.fb_min_players(g) - n));
    end if;
    perform private.touch(g.id);
  end loop;

  for g in select * from public.games
           where status = 'captains' and not captain_tie and captain_deadline <= now()
  loop
    perform private.resolve_captains(g.id);
    perform private.touch(g.id);
  end loop;

  for g in select * from public.games where status = 'draft' and draft_deadline <= now()
  loop
    perform private.autopick(g.id);
    perform private.touch(g.id);
  end loop;

  for g in select * from public.games
           where not reminded and status in ('signup', 'captains', 'draft', 'ready')
             and starts_at - interval '60 minutes' <= now() and starts_at > now() - interval '30 minutes'
  loop
    update public.games set reminded = true where id = g.id;
    perform private.notify(g.id, 'remind');
  end loop;
end $$;

-- ───────────── Действия ─────────────

create or replace function public.create_game(p jsonb) returns text language plpgsql security definer
set search_path = public, private as $$
declare
  me uuid := private.require_uid();
  v_code text := private.new_code();
  v_id uuid;
  v_starts timestamptz := (p ->> 'starts_at')::timestamptz;
  v_sport text := coalesce(nullif(p ->> 'discipline', ''), 'cs2');
  v_mode text := coalesce(p ->> 'mode', '5x5');
  v_place_mode text := coalesce(p ->> 'place_mode', 'fixed');
  v_min int; v_max int; v_teams int; v_flex boolean := false; v_max_players int;
  v_opt text;
  i int := 0;
begin
  if v_sport not in ('cs2', 'football') then raise exception 'Неизвестная дисциплина'; end if;
  if v_starts is null or v_starts < now() then raise exception 'Время игры уже прошло'; end if;
  if v_place_mode = 'fixed' and coalesce(trim(p ->> 'place_text'), '') = '' then
    raise exception 'Укажи место игры';
  end if;
  if v_place_mode = 'vote' and (select count(*) from jsonb_array_elements_text(coalesce(p -> 'place_options', '[]')) x
                                 where trim(x) <> '') < 2 then
    raise exception 'Для голосования нужно минимум два варианта';
  end if;

  if v_sport = 'football' then
    v_mode := 'football';
    v_flex := coalesce((p ->> 'flex')::boolean, false);
    v_max := coalesce((p ->> 'team_max')::int, 5);
    v_min := case when v_flex then coalesce((p ->> 'team_min')::int, v_max) else v_max end;
    v_teams := coalesce((p ->> 'max_teams')::int, 2);
    if v_min < 3 or v_max > 11 or v_min > v_max then raise exception 'В команде от 3 до 11 игроков'; end if;
    if v_teams not between 2 and 4 then raise exception 'Команд может быть от 2 до 4'; end if;
    v_max_players := v_max * v_teams;
  else
    if v_mode not in ('5x5', '2x2') then raise exception 'Неизвестный режим'; end if;
    v_max_players := coalesce((p ->> 'max_players')::int, case v_mode when '2x2' then 4 else 10 end);
  end if;

  insert into public.games (code, host_id, discipline, mode, starts_at, tz, duration_min, max_players, waitlist,
                            place_mode, place_text, place_hint, place_multi, place_deadline, place_status,
                            team_min, team_max, max_teams, flex, count_goals)
  values (v_code, me, v_sport, v_mode, v_starts, coalesce(nullif(p ->> 'tz', ''), 'Europe/Warsaw'),
          coalesce((p ->> 'duration_min')::int, 180),
          v_max_players,
          coalesce((p ->> 'waitlist')::boolean, true),
          v_place_mode,
          case when v_place_mode = 'fixed' then trim(p ->> 'place_text') end,
          nullif(trim(coalesce(p ->> 'place_hint', '')), ''),
          coalesce((p ->> 'place_multi')::boolean, false),
          case when v_place_mode = 'vote'
               then least(coalesce((p ->> 'place_deadline')::timestamptz, v_starts - interval '1 day'), v_starts) end,
          case when v_place_mode = 'fixed' then 'decided' else 'open' end,
          v_min, v_max, v_teams, v_flex,
          v_sport = 'football' and coalesce((p ->> 'count_goals')::boolean, false))
  returning id into v_id;

  insert into private.game_secrets (game_id) values (v_id);
  insert into public.participants (game_id, user_id) values (v_id, me);

  if v_place_mode = 'vote' then
    for v_opt in select trim(x) from jsonb_array_elements_text(p -> 'place_options') x where trim(x) <> '' loop
      i := i + 1;
      insert into public.place_options (game_id, name, sort) values (v_id, v_opt, i);
    end loop;
  end if;
  return v_code;
end $$;

create or replace function public.host_close_signup(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status <> 'signup' then raise exception 'Запись уже закрыта'; end if;
  if g.discipline = 'football' and private.count_in(g.id) < private.fb_min_players(g) then
    raise exception 'Для футбола нужно минимум % игроков', private.fb_min_players(g);
  end if;
  if private.count_in(g.id) < 2 then raise exception 'Нужно хотя бы два игрока'; end if;
  perform private.start_captains(g.id);
  perform private.touch(g.id);
end $$;

-- Позиции в футболе: до двух, порядок выбора сохраняется (первая показывается на карточке).
create or replace function public.set_positions(p_positions text[]) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); v text[] := '{}'; x text;
begin
  foreach x in array coalesce(p_positions, '{}') loop
    if x in ('gk', 'df', 'mf', 'fw', 'uni') and not x = any(v) then v := v || x; end if;
  end loop;
  if cardinality(v) > 2 then raise exception 'Можно выбрать до двух позиций'; end if;
  update public.profiles set positions = v where id = me;
  update public.games g set rev = rev + 1
    from public.participants p where p.game_id = g.id and p.user_id = me
     and g.status not in ('finished', 'cancelled');
end $$;

-- ───────────── Профиль ─────────────

create or replace function private.my_stats(p_user uuid, p_sport text) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'games', count(distinct m.game_id),
    'matches', count(*),
    'wins', count(*) filter (where (mp.team = 'a' and m.score_a > m.score_b) or (mp.team = 'b' and m.score_b > m.score_a)),
    'draws', count(*) filter (where m.score_a = m.score_b),
    'losses', count(*) filter (where (mp.team = 'a' and m.score_a < m.score_b) or (mp.team = 'b' and m.score_b < m.score_a)))
  from public.match_players mp
  join public.matches m on m.id = mp.match_id
  join public.games g on g.id = m.game_id
  where mp.user_id = p_user and m.finished and g.status <> 'cancelled' and g.discipline = p_sport
$$;

create or replace function public.get_me() returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
declare me uuid := auth.uid(); pr public.profiles;
begin
  if me is null then return null; end if;
  select * into pr from public.profiles where id = me;
  if not found then return null; end if;
  return private.player_json(me) || jsonb_build_object(
    'tg_linked', pr.tg_chat_id is not null,
    'tg_token', pr.tg_token,
    'stats', private.my_stats(me, 'cs2'),
    'stats_fb', private.my_stats(me, 'football'),
    'history', coalesce((
      select jsonb_agg(h order by (h ->> 'starts_at') desc) from (
        select jsonb_build_object(
          'code', g.code, 'starts_at', g.starts_at, 'status', g.status, 'discipline', g.discipline,
          'team', mp.team,
          'team_name', case mp.team when 'a' then g.team_a when 'b' then g.team_b end,
          'won', count(*) filter (where (mp.team = 'a' and m.score_a > m.score_b) or (mp.team = 'b' and m.score_b > m.score_a)),
          'lost', count(*) filter (where (mp.team = 'a' and m.score_a < m.score_b) or (mp.team = 'b' and m.score_b < m.score_a)),
          'drawn', count(*) filter (where m.score_a = m.score_b),
          'delta', sum(mp.delta)) h
        from public.match_players mp
        join public.matches m on m.id = mp.match_id
        join public.games g on g.id = m.game_id
        where mp.user_id = me and m.finished and g.status <> 'cancelled'
        group by g.id, g.code, g.starts_at, g.status, g.discipline, mp.team, g.team_a, g.team_b
      ) s
    ), '[]'),
    'games', coalesce((
      select jsonb_agg(jsonb_build_object('code', g.code, 'starts_at', g.starts_at, 'status', g.status,
               'discipline', g.discipline,
               'is_host', g.host_id = me, 'my_status', p.status,
               'count_in', private.count_in(g.id), 'max_players', g.max_players,
               'place', g.place_text) order by g.starts_at desc)
      from public.participants p join public.games g on g.id = p.game_id
      where p.user_id = me and (p.status <> 'out' or g.host_id = me)
    ), '[]')
  );
end $$;

revoke all on all functions in schema private from public;

-- Чтобы сайт сразу увидел новые функции.
notify pgrst, 'reload schema';
