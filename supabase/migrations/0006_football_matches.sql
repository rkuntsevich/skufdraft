-- Футбол, часть 3: матчи вечера.
--   • перед играми хост указывает аренду зала и длительность матча (время и/или «до N голов»);
--   • «Готовимся» → «Начать игру» → таймер и счёт → итог; матч заканчивается по времени, по голам или досрочно;
--   • 3+ команды: победитель остаётся, проигравший уходит в конец очереди, заходит следующая;
--     ничья — уходит та, что дольше на поле; 2 команды играют друг с другом;
--   • опыт: победа +10, поражение −7, ничья 0 (только тем, кто был на поле в этом матче).
-- Выполняется после 0001–0005.

alter table public.matches add column if not exists side_a     text not null default 'a';
alter table public.matches add column if not exists side_b     text not null default 'b';
alter table public.matches add column if not exists started_at timestamptz;
alter table public.matches add column if not exists paused_at  timestamptz;
alter table public.matches add column if not exists paused_sec int not null default 0;
alter table public.matches add column if not exists end_reason text;
alter table public.matches add column if not exists state_before jsonb;
alter table public.matches drop constraint if exists matches_sides_check;
alter table public.matches add constraint matches_sides_check
  check (side_a in ('a', 'b', 'c', 'd') and side_b in ('a', 'b', 'c', 'd') and side_a <> side_b);

alter table public.games add column if not exists match_min   int;
alter table public.games add column if not exists match_goals int;
alter table public.games add column if not exists rental_from timestamptz;
alter table public.games add column if not exists rental_to   timestamptz;
alter table public.games add column if not exists fb_on       text;
alter table public.games add column if not exists fb_queue    text;
alter table public.games add column if not exists fb_streak   jsonb not null default '{}';

-- Итог матча для игрока: 1 — победа, 0 — ничья, −1 — поражение (команда игрока — одна из сторон матча).
create or replace function private.mp_result(p_team text, m public.matches) returns int language sql immutable as $$
  select case
    when m.score_a = m.score_b then 0
    when (p_team = m.side_a and m.score_a > m.score_b) or (p_team = m.side_b and m.score_b > m.score_a) then 1
    else -1 end
$$;

create or replace function private.recalc_xp(p_user uuid) returns void language plpgsql as $$
declare r record; x int; d int; sp text;
begin
  foreach sp in array array['cs2', 'football'] loop
    x := 0;
    for r in
      select mp.match_id, private.mp_result(mp.team, m) res
      from public.match_players mp
      join public.matches m on m.id = mp.match_id
      join public.games g on g.id = m.game_id
      where mp.user_id = p_user and m.finished and g.status <> 'cancelled' and g.discipline = sp
      order by m.finished_at, m.n
    loop
      d := case r.res when 1 then 10 when 0 then 0 else -7 end;
      d := greatest(x + d, 0) - x;
      x := x + d;
      update public.match_players set delta = d, xp_after = x where match_id = r.match_id and user_id = p_user;
    end loop;
    if sp = 'cs2' then update public.profiles set xp = x where id = p_user;
    else update public.profiles set xp_fb = x where id = p_user; end if;
  end loop;
end $$;

create or replace function private.my_stats(p_user uuid, p_sport text) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'games', count(distinct m.game_id),
    'matches', count(*),
    'wins', count(*) filter (where private.mp_result(mp.team, m) = 1),
    'draws', count(*) filter (where private.mp_result(mp.team, m) = 0),
    'losses', count(*) filter (where private.mp_result(mp.team, m) = -1))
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
          'won', count(*) filter (where private.mp_result(mp.team, m) = 1),
          'lost', count(*) filter (where private.mp_result(mp.team, m) = -1),
          'drawn', count(*) filter (where private.mp_result(mp.team, m) = 0),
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

create or replace function public.get_game(p_code text) returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
declare
  g public.games;
  me uuid := auth.uid();
  my public.participants;
  result jsonb;
  my_team text;
begin
  select * into g from public.games where code = lower(p_code);
  if not found then return null; end if;
  select * into my from public.participants where game_id = g.id and user_id = me;
  my_team := case when my.status in ('in', 'out') then my.team end;

  result := jsonb_build_object(
    'game', to_jsonb(g) - 'tg_prefs' || jsonb_build_object(
      'tg_linked', exists (select 1 from private.game_secrets s where s.game_id = g.id and s.tg_chat_id is not null),
      'tg_prefs', case when me = g.host_id then g.tg_prefs end,
      'turn', private.turn(g),
      'count_in', private.count_in(g.id),
      'server_now', now(),
      'count_wait', (select count(*) from public.participants where game_id = g.id and status = 'wait')
    ),
    'host', private.player_json(g.host_id),
    'me', case when me is null then null else jsonb_build_object(
      'id', me,
      'status', my.status,
      'kicked', coalesce(my.kicked, false),
      'team', my_team,
      'is_host', me = g.host_id,
      'is_captain', me in (g.captain_a, g.captain_b, g.captain_c, g.captain_d),
      'captain_team', case when me = g.captain_a then 'a' when me = g.captain_b then 'b'
                            when me = g.captain_c then 'c' when me = g.captain_d then 'd' end,
      'wait_pos', case when my.status = 'wait' then (
         select count(*) from public.participants w
         where w.game_id = g.id and w.status = 'wait' and w.joined_at <= my.joined_at) end,
      'place_votes', coalesce((select jsonb_agg(option_id) from public.place_votes
                               where game_id = g.id and user_id = me), '[]'),
      'captain_votes', coalesce((select jsonb_agg(candidate_id) from public.captain_votes
                                 where game_id = g.id and voter_id = me), '[]'),
      'map_votes', coalesce((select jsonb_agg(map) from public.map_votes
                             where game_id = g.id and user_id = me), '[]')
    ) end,
    'players', coalesce((
      select jsonb_agg(private.player_json(p.user_id) || jsonb_build_object(
               'status', p.status, 'team', p.team, 'pick_no', p.pick_no, 'kicked', p.kicked, 'sub', coalesce(p.sub, false),
               'joined_at', p.joined_at,
               'plus_of', p.plus_of,
               'captain_votes', (select count(*) from public.captain_votes v
                                 where v.game_id = g.id and v.candidate_id = p.user_id),
               'voted_captains', exists (select 1 from public.captain_votes v
                                         where v.game_id = g.id and v.voter_id = p.user_id))
             order by p.joined_at)
      from public.participants p where p.game_id = g.id and not (p.status = 'out' and p.team is null)
    ), '[]'),
    'place_options', coalesce((
      select jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name,
               'votes', (select count(*) from public.place_votes v where v.option_id = o.id))
             order by o.sort)
      from public.place_options o where o.game_id = g.id
    ), '[]'),
    'maps', coalesce((
      select jsonb_agg(jsonb_build_object('map', m, 'votes',
               (select count(*) from public.map_votes v where v.game_id = g.id and v.map = m)))
      from unnest(private.maps()) m
    ), '[]'),
    'tactics', case when my_team is null then '[]'::jsonb else coalesce((
      select jsonb_agg(jsonb_build_object('map', t.map, 'side', t.side, 'data', t.data, 'updated_at', t.updated_at))
      from public.tactics t where t.game_id = g.id and t.team = my_team
    ), '[]') end,
    'matches', coalesce((
      select jsonb_agg(jsonb_build_object('id', m.id, 'n', m.n, 'map', m.map, 'score_a', m.score_a,
               'score_b', m.score_b, 'finished', m.finished,
               'side_a', m.side_a, 'side_b', m.side_b, 'started_at', m.started_at, 'paused_at', m.paused_at,
               'paused_sec', m.paused_sec, 'finished_at', m.finished_at, 'end_reason', m.end_reason) order by m.n)
      from public.matches m where m.game_id = g.id
    ), '[]'),
    'results', coalesce((
      select jsonb_agg(r) from (
        select jsonb_build_object(
          'user_id', mp.user_id,
          'delta', sum(mp.delta),
          'xp_before', (array_agg(mp.xp_after - mp.delta order by m.finished_at, m.n))[1],
          'xp_after', (array_agg(mp.xp_after order by m.finished_at desc, m.n desc))[1]) r
        from public.match_players mp join public.matches m on m.id = mp.match_id
        where m.game_id = g.id and m.finished
        group by mp.user_id
      ) s
    ), '[]')
  );
  if me = g.host_id then
    result := result || jsonb_build_object('my_guests', coalesce((
      select jsonb_agg(private.player_json(pr.id) || jsonb_build_object(
               'last_plus_of', (select b.name from public.participants pp join public.profiles b on b.id = pp.plus_of
                                where pp.user_id = pr.id order by pp.joined_at desc limit 1))
             order by pr.created_at desc)
      from public.profiles pr where pr.guest_host = me
    ), '[]'));
  end if;
  return result;
end $$;

create or replace function public.host_set_score(p_match uuid, p_a int, p_b int) returns void language plpgsql security definer
set search_path = public, private as $$
declare m public.matches; g public.games; u uuid;
begin
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Матч не найден'; end if;
  g := private.lock_game(m.game_id);
  perform private.require_host(g);
  if p_a < 0 or p_b < 0 then raise exception 'Счёт не может быть отрицательным'; end if;
  if m.finished and p_a = p_b and g.discipline <> 'football' then raise exception 'Ничьей быть не может'; end if;
  update public.matches set score_a = p_a, score_b = p_b where id = p_match;
  if m.finished then
    for u in select user_id from public.match_players where match_id = p_match loop
      perform private.recalc_xp(u);
    end loop;
  end if;
  perform private.touch(g.id);
end $$;

create or replace function public.host_add_match(p_game uuid, p_map text) returns uuid language plpgsql security definer
set search_path = public, private as $$
declare g public.games; v uuid;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.discipline = 'football' then raise exception 'Для футбола матчи запускаются кнопкой «Начать игру»'; end if;
  if g.status not in ('ready', 'live') then raise exception 'Сначала соберите команды'; end if;
  if exists (select 1 from public.matches where game_id = g.id and not finished) then
    raise exception 'Сначала заверши текущий матч';
  end if;
  if not (p_map = any(private.maps())) then raise exception 'Неизвестная карта'; end if;
  insert into public.matches (game_id, n, map)
  values (g.id, (select coalesce(max(n), 0) + 1 from public.matches where game_id = g.id), p_map)
  returning id into v;
  update public.games set status = 'live' where id = g.id;
  perform private.touch(g.id);
  return v;
end $$;

-- ───────────── Действия хоста: вечер матчей ─────────────

-- Перед играми (и между матчами — поправить): аренда зала, длительность, лимит голов, кто выходит первым.
create or replace function public.host_fb_setup(p_game uuid, p_from timestamptz, p_to timestamptz, p_min int,
                                                p_goals int default null, p_on text default null)
returns void language plpgsql security definer set search_path = public, private as $$
declare g public.games; letters text[]; on_ text;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.discipline <> 'football' then raise exception 'Это для футбола'; end if;
  if g.status not in ('ready', 'live') then raise exception 'Сначала соберите команды'; end if;
  if p_min is null or p_min not between 1 and 90 then raise exception 'Матч — от 1 до 90 минут'; end if;
  if p_goals is not null and p_goals not between 1 and 20 then raise exception 'Лимит голов — от 1 до 20'; end if;
  letters := private.fb_letters(g);
  update public.games set match_min = p_min, match_goals = p_goals, rental_from = p_from, rental_to = p_to
    where id = g.id;
  if g.status = 'ready' then
    on_ := coalesce(p_on, letters[1] || letters[2]);
    perform private.fb_set_on(g.id, on_, true);
    update public.games set status = 'live' where id = g.id;
  end if;
  perform private.touch(g.id);
end $$;

-- Кто выходит на поле: две команды, остальные ждут в прежнем порядке.
create or replace function private.fb_set_on(p_game uuid, p_on text, p_reset boolean default false) returns void
language plpgsql as $$
declare g public.games; letters text[]; q text := ''; t text; a text := substr(p_on, 1, 1); b text := substr(p_on, 2, 1);
begin
  select * into g from public.games where id = p_game;
  letters := private.fb_letters(g);
  if length(p_on) <> 2 or a = b or not (a = any(letters)) or not (b = any(letters)) then
    raise exception 'Выбери две разные команды';
  end if;
  -- очередь: те, кто сейчас ждёт (в их порядке), затем сошедшие с поля
  foreach t in array string_to_array(coalesce(case when p_reset then null else g.fb_queue end, ''), null) || letters loop
    if t <> a and t <> b and position(t in q) = 0 then q := q || t; end if;
  end loop;
  update public.games set fb_on = a || b, fb_queue = q,
                          fb_streak = case when p_reset then '{}'::jsonb else fb_streak end
    where id = p_game;
end $$;

create or replace function public.host_fb_set_on(p_game uuid, p_on text) returns void
language plpgsql security definer set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status <> 'live' then raise exception 'Игры ещё не начались'; end if;
  if exists (select 1 from public.matches where game_id = g.id and not finished) then
    raise exception 'Сначала заверши текущий матч';
  end if;
  perform private.fb_set_on(g.id, p_on);
  update public.games set fb_streak = '{}' where id = g.id;
  perform private.touch(g.id);
end $$;

create or replace function public.host_fb_start_match(p_game uuid) returns uuid
language plpgsql security definer set search_path = public, private as $$
declare g public.games; v uuid;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.discipline <> 'football' or g.status <> 'live' then raise exception 'Сначала настрой матчи'; end if;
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

create or replace function public.host_fb_pause(p_match uuid, p_pause boolean) returns void
language plpgsql security definer set search_path = public, private as $$
declare m public.matches; g public.games;
begin
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Матч не найден'; end if;
  g := private.lock_game(m.game_id);
  perform private.require_host(g);
  if m.finished then return; end if;
  if p_pause and m.paused_at is null then
    update public.matches set paused_at = now() where id = p_match;
  elsif not p_pause and m.paused_at is not null then
    update public.matches set paused_sec = paused_sec + extract(epoch from now() - paused_at)::int, paused_at = null
      where id = p_match;
  end if;
  perform private.touch(g.id);
end $$;

-- Матч окончен (время, голы или досрочно). Без счёта голов хост указывает победителя: 'a' / 'b' / 'draw'
-- (стороны матча). Начисляем опыт тем, кто был на поле, и двигаем очередь команд.
create or replace function public.host_fb_finish_match(p_match uuid, p_reason text default 'manual', p_winner text default null)
returns void language plpgsql security definer set search_path = public, private as $$
declare m public.matches; g public.games; u uuid; k int; loser text; winner text; nxt text; q text; st jsonb;
begin
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Матч не найден'; end if;
  g := private.lock_game(m.game_id);
  perform private.require_host(g);
  if m.finished then return; end if;
  if p_winner is not null then
    update public.matches set score_a = case p_winner when 'a' then 1 else 0 end,
                              score_b = case p_winner when 'b' then 1 else 0 end where id = p_match;
  end if;
  update public.matches set finished = true, finished_at = clock_timestamp(),
         end_reason = coalesce(p_reason, 'manual'),
         paused_sec = paused_sec + coalesce(extract(epoch from now() - paused_at)::int, 0), paused_at = null
    where id = p_match;
  select * into m from public.matches where id = p_match;

  insert into public.match_players (match_id, user_id, team)
    select p_match, user_id, team from public.participants
    where game_id = g.id and status = 'in' and team in (m.side_a, m.side_b);
  for u in select user_id from public.match_players where match_id = p_match loop
    perform private.recalc_xp(u);
  end loop;

  k := array_length(private.fb_letters(g), 1);
  if k > 2 then
    st := coalesce(g.fb_streak, '{}'::jsonb);
    st := st || jsonb_build_object(m.side_a, coalesce((st ->> m.side_a)::int, 0) + 1,
                                   m.side_b, coalesce((st ->> m.side_b)::int, 0) + 1);
    if m.score_a > m.score_b then winner := m.side_a; loser := m.side_b;
    elsif m.score_b > m.score_a then winner := m.side_b; loser := m.side_a;
    -- ничья: уходит та, что дольше на поле (при равенстве — та, что вышла первой стороной)
    elsif (st ->> m.side_b)::int > (st ->> m.side_a)::int then winner := m.side_a; loser := m.side_b;
    else winner := m.side_b; loser := m.side_a;
    end if;
    q := coalesce(g.fb_queue, '');
    nxt := substr(q, 1, 1);
    q := substr(q, 2) || loser;
    st := st || jsonb_build_object(loser, 0, nxt, 0);
    update public.games set fb_on = winner || nxt, fb_queue = q, fb_streak = st where id = g.id;
  end if;
  perform private.touch(g.id);
end $$;

-- Отменить последний результат: матч удаляется, опыт пересчитывается, очередь возвращается.
create or replace function public.host_fb_undo_last(p_game uuid) returns void
language plpgsql security definer set search_path = public, private as $$
declare g public.games; m public.matches; users uuid[]; u uuid;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status <> 'live' then raise exception 'Игры уже закончились'; end if;
  if exists (select 1 from public.matches where game_id = g.id and not finished) then
    raise exception 'Сначала заверши текущий матч';
  end if;
  select * into m from public.matches where game_id = g.id and finished order by n desc limit 1;
  if not found then raise exception 'Отменять нечего'; end if;
  select array_agg(user_id) into users from public.match_players where match_id = m.id;
  delete from public.matches where id = m.id;
  foreach u in array coalesce(users, '{}') loop perform private.recalc_xp(u); end loop;
  if m.state_before is not null then
    update public.games set fb_on = m.state_before ->> 'on', fb_queue = m.state_before ->> 'queue',
                            fb_streak = coalesce(m.state_before -> 'streak', '{}') where id = g.id;
  end if;
  perform private.touch(g.id);
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
