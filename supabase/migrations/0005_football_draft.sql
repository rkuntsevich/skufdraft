-- Футбол, часть 2: капитаны и драфт на 2–4 команды, замены, тактика на поле.
--   • команд и их размер считаются в момент закрытия записи (как в таблице при создании игры);
--   • капитанов столько, сколько команд; при равенстве на границе голосов и уровня — решает хост;
--   • первым выбирает капитан с наименьшим числом голосов, дальше «змейкой» (A→B→C→C→B→A);
--   • когда основные составы набраны, оставшиеся уходят заменами — начиная с команды, выбиравшей последней.
-- CS2 работает как раньше. Выполняется после 0001–0004.

alter table public.participants drop constraint if exists participants_team_check;
alter table public.participants add constraint participants_team_check check (team in ('a', 'b', 'c', 'd'));
alter table public.participants add column if not exists sub boolean not null default false;

alter table public.tactics drop constraint if exists tactics_team_check;
alter table public.tactics add constraint tactics_team_check check (team in ('a', 'b', 'c', 'd'));
alter table public.tactics drop constraint if exists tactics_side_check;
alter table public.tactics add constraint tactics_side_check check (side in ('ct', 't', 'fb'));

alter table public.match_players drop constraint if exists match_players_team_check;
alter table public.match_players add constraint match_players_team_check check (team in ('a', 'b', 'c', 'd'));

alter table public.games add column if not exists team_c     text;
alter table public.games add column if not exists team_d     text;
alter table public.games add column if not exists captain_c  uuid references public.profiles(id);
alter table public.games add column if not exists captain_d  uuid references public.profiles(id);
alter table public.games add column if not exists team_count int;
alter table public.games add column if not exists team_size  int;
alter table public.games add column if not exists pick_order text;

-- ───────────── Помощники ─────────────

-- Как соберутся команды из n игроков: больше команд — лучше, остаток — замены.
create or replace function private.fb_layout(p_n int, p_min int, p_max int, p_teams int) returns jsonb
language plpgsql immutable as $$
declare t int; sz int;
begin
  t := least(p_teams, p_n / greatest(p_min, 1));
  if t < 2 then return null; end if;
  sz := least(p_max, p_n / t);
  return jsonb_build_object('teams', t, 'size', sz, 'subs', p_n - t * sz);
end $$;

create or replace function private.fb_letters(g public.games) returns text[] language sql immutable as $$
  select (array['a', 'b', 'c', 'd'])[1:coalesce(g.team_count, 2)]
$$;

create or replace function private.fb_captain(g public.games, t text) returns uuid language sql immutable as $$
  select case t when 'a' then g.captain_a when 'b' then g.captain_b when 'c' then g.captain_c when 'd' then g.captain_d end
$$;

-- Чей ход в футбольном драфте: команда с наименьшим числом игроков; при равенстве — по порядку
-- выбора, а в каждом следующем круге порядок разворачивается («змейка»).
-- Когда все основные составы набраны — null (оставшиеся станут заменами).
create or replace function private.fb_turn(g public.games) returns text language plpgsql stable as $$
declare letters text[] := private.fb_letters(g); t text; n int; mn int; cnt jsonb := '{}'; ord text[];
begin
  if g.status <> 'draft' then return null; end if;
  if not exists (select 1 from public.participants where game_id = g.id and status = 'in' and team is null) then
    return null;
  end if;
  foreach t in array letters loop
    select count(*) into n from public.participants where game_id = g.id and status = 'in' and team = t;
    cnt := cnt || jsonb_build_object(t, n);
    if mn is null or n < mn then mn := n; end if;
  end loop;
  if mn >= coalesce(g.team_size, 5) then return null; end if;
  ord := string_to_array(coalesce(g.pick_order, array_to_string(letters, '')), null);
  if (mn - 1) % 2 = 1 then
    ord := (select array_agg(x order by i desc) from unnest(ord) with ordinality u(x, i));
  end if;
  foreach t in array ord loop
    if (cnt ->> t)::int = mn then return t; end if;
  end loop;
  return null;
end $$;

create or replace function private.turn(g public.games) returns text language plpgsql stable as $$
declare na int; nb int;
begin
  if g.discipline = 'football' then return private.fb_turn(g); end if;
  if g.status <> 'draft' then return null; end if;
  select count(*) into na from public.participants where game_id = g.id and status = 'in' and team = 'a';
  select count(*) into nb from public.participants where game_id = g.id and status = 'in' and team = 'b';
  return case when na < nb then 'a' when nb < na then 'b' else coalesce(g.first_pick, 'b') end;
end $$;

-- ───────────── Этапы футбольной игры ─────────────

-- Запись закрыта: считаем команды и запускаем выборы капитанов.
create or replace function private.start_captains(p_game uuid) returns void language plpgsql as $$
declare g public.games; l jsonb;
begin
  select * into g from public.games where id = p_game;
  if g.discipline = 'football' then
    l := private.fb_layout(private.count_in(p_game), coalesce(g.team_min, 5), coalesce(g.team_max, 5), coalesce(g.max_teams, 2));
    update public.games set
      status = 'captains', captain_tie = false,
      captain_a = null, captain_b = null, captain_c = null, captain_d = null,
      team_count = coalesce((l ->> 'teams')::int, 2),
      team_size = coalesce((l ->> 'size')::int, g.team_min, 5),
      captain_deadline = greatest(least(now() + interval '6 hours', g.starts_at - interval '2 hours'),
                                  now() + interval '15 minutes')
    where id = p_game;
    update public.participants set team = null, pick_no = null, sub = false where game_id = p_game;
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

-- Капитаны выбраны (в порядке голосов): раздаём команды и начинаем драфт.
-- Первым выбирает капитан с наименьшим числом голосов.
create or replace function private.fb_start_draft(p_game uuid, p_caps uuid[]) returns void language plpgsql as $$
declare g public.games; letters text[]; i int;
begin
  select * into g from public.games where id = p_game;
  letters := private.fb_letters(g);
  update public.participants set team = null, pick_no = null, sub = false where game_id = p_game;
  for i in 1 .. array_length(letters, 1) loop
    update public.participants set team = letters[i], pick_no = 0 where game_id = p_game and user_id = p_caps[i];
  end loop;
  delete from public.tactics where game_id = p_game;
  update public.games set
    status = 'draft',
    captain_a = p_caps[1], captain_b = p_caps[2], captain_c = p_caps[3], captain_d = p_caps[4],
    captain_tie = false,
    pick_order = reverse(array_to_string(letters, '')),
    draft_deadline = greatest(least(now() + interval '24 hours', g.starts_at - interval '1 hour'),
                              now() + interval '30 minutes')
  where id = p_game;
  perform private.notify(p_game, 'captains');
  perform private.fb_after_pick(p_game);
end $$;

-- После пика: позвать следующего капитана или, когда основные составы набраны,
-- раздать оставшихся заменами (начиная с команды, которая выбирала последней) и закончить драфт.
create or replace function private.fb_after_pick(p_game uuid, p_quiet boolean default false) returns void language plpgsql as $$
declare g public.games; t text; ord text[]; u uuid; n int; i int := 0;
begin
  select * into g from public.games where id = p_game;
  if g.status <> 'draft' then return; end if;
  if exists (select 1 from public.participants where game_id = p_game and status = 'in' and team is null) then
    t := private.fb_turn(g);
    if t is not null then
      if not p_quiet then perform private.notify(p_game, 'turn', private.fb_captain(g, t)); end if;
      return;
    end if;
    select array_agg(team order by mx desc, team) into ord from (
      select team, max(pick_no) mx from public.participants
      where game_id = p_game and status = 'in' and team is not null group by team) s;
    for u in
      select p.user_id from public.participants p join public.profiles pr on pr.id = p.user_id
      where p.game_id = p_game and p.status = 'in' and p.team is null
      order by pr.xp_fb desc, p.joined_at
    loop
      select coalesce(max(pick_no), 0) + 1 into n from public.participants where game_id = p_game;
      update public.participants set team = ord[(i % array_length(ord, 1)) + 1], pick_no = n, sub = true
        where game_id = p_game and user_id = u;
      i := i + 1;
    end loop;
  end if;
  update public.games set status = 'ready' where id = p_game;
  perform private.notify(p_game, 'teams');
end $$;

-- Капитанов столько, сколько команд. Гости не капитаны. Равенство на границе (голоса и уровень) — решает хост.
create or replace function private.fb_resolve_captains(p_game uuid) returns void language plpgsql as $$
declare g public.games; k int; ranked uuid[] := '{}'; r record; last record; nxt record; i int := 0;
begin
  select * into g from public.games where id = p_game;
  if g.status <> 'captains' or g.captain_tie then return; end if;
  k := coalesce(g.team_count, 2);
  for r in
    select p.user_id, coalesce(v.n, 0) votes, private.tier(pr.xp_fb) tier
    from public.participants p
    join public.profiles pr on pr.id = p.user_id
    left join (select candidate_id, count(*) n from public.captain_votes
               where game_id = p_game group by candidate_id) v on v.candidate_id = p.user_id
    where p.game_id = p_game and p.status = 'in' and pr.guest_host is null
    order by votes desc, tier desc, p.joined_at
  loop
    i := i + 1;
    if i <= k then ranked := ranked || r.user_id; end if;
    if i = k then last := r; end if;
    if i = k + 1 then nxt := r; end if;
  end loop;
  if i < k then
    update public.games set captain_tie = true where id = p_game;
    perform private.notify(p_game, 'captain_tie', g.host_id);
    return;
  end if;
  if i > k then
    if last.votes = nxt.votes and last.tier = nxt.tier then
      update public.games set captain_tie = true where id = p_game;
      perform private.notify(p_game, 'captain_tie', g.host_id);
      return;
    end if;
  end if;
  perform private.fb_start_draft(p_game, ranked);
end $$;

-- Время на драфт вышло: за капитанов выбирает сайт (лучший по футбольному опыту).
create or replace function private.fb_autopick(p_game uuid) returns void language plpgsql as $$
declare g public.games; t text; u uuid; n int;
begin
  loop
    select * into g from public.games where id = p_game;
    exit when g.status <> 'draft';
    t := private.fb_turn(g);
    if t is null then perform private.fb_after_pick(p_game, true); exit; end if;
    select p.user_id into u from public.participants p join public.profiles pr on pr.id = p.user_id
      where p.game_id = p_game and p.status = 'in' and p.team is null
      order by pr.xp_fb desc, p.joined_at limit 1;
    select coalesce(max(pick_no), 0) + 1 into n from public.participants where game_id = p_game;
    update public.participants set team = t, pick_no = n where game_id = p_game and user_id = u;
  end loop;
end $$;


create or replace function private.resolve_captains(p_game uuid) returns void language plpgsql as $$
declare
  g public.games;
  ranked uuid[];
  r record;
  second record;
  third record;
  i int := 0;
begin
  select * into g from public.games where id = p_game;
  if g.discipline = 'football' then perform private.fb_resolve_captains(p_game); return; end if;
  if g.status <> 'captains' or g.captain_tie then return; end if;
  if private.count_in(p_game) < 2 then return; end if;

  for r in
    select p.user_id, coalesce(v.n, 0) votes, private.tier(pr.xp) tier
    from public.participants p
    join public.profiles pr on pr.id = p.user_id
    left join (select candidate_id, count(*) n from public.captain_votes
               where game_id = p_game group by candidate_id) v on v.candidate_id = p.user_id
    where p.game_id = p_game and p.status = 'in' and pr.guest_host is null
    order by votes desc, tier desc, p.joined_at
  loop
    i := i + 1;
    ranked := array_append(ranked, r.user_id);
    if i = 2 then second := r; end if;
    if i = 3 then third := r; end if;
  end loop;

  -- Меньше двух игроков с аккаунтом — капитанов назначает хост.
  if i < 2 then
    update public.games set captain_tie = true where id = p_game;
    perform private.notify(p_game, 'captain_tie', g.host_id);
    return;
  end if;

  -- Граница между 2-м и 3-м местом: равные голоса и равный уровень карточки → решает хост.
  if i >= 3 then
    if second.votes = third.votes and second.tier = third.tier then
      update public.games set captain_tie = true where id = p_game;
      perform private.notify(p_game, 'captain_tie', g.host_id);
      return;
    end if;
  end if;

  perform private.start_draft(p_game, ranked[1], ranked[2]);
end $$;

create or replace function private.after_pick(p_game uuid) returns void language plpgsql as $$
declare g public.games; t text;
begin
  select * into g from public.games where id = p_game;
  if g.discipline = 'football' then perform private.fb_after_pick(p_game); return; end if;
  if not exists (select 1 from public.participants
                 where game_id = p_game and status = 'in' and team is null) then
    update public.games set status = 'ready' where id = p_game;
    perform private.notify(p_game, 'teams');
    return;
  end if;
  t := private.turn(g);
  perform private.notify(p_game, 'turn', case t when 'a' then g.captain_a else g.captain_b end);
end $$;

create or replace function private.after_pick_quiet(p_game uuid) returns void language plpgsql as $$
begin
  if (select discipline from public.games where id = p_game) = 'football' then
    perform private.fb_after_pick(p_game, true); return;
  end if;
  if not exists (select 1 from public.participants
                 where game_id = p_game and status = 'in' and team is null) then
    update public.games set status = 'ready' where id = p_game;
    perform private.notify(p_game, 'teams');
  end if;
end $$;

create or replace function private.autopick(p_game uuid) returns void language plpgsql as $$
declare g public.games; t text; u uuid; n int;
begin
  if (select discipline from public.games where id = p_game) = 'football' then
    perform private.fb_autopick(p_game); return;
  end if;
  loop
    select * into g from public.games where id = p_game;
    exit when g.status <> 'draft';
    t := private.turn(g);
    select p.user_id into u from public.participants p join public.profiles pr on pr.id = p.user_id
      where p.game_id = p_game and p.status = 'in' and p.team is null
      order by pr.xp desc, p.joined_at limit 1;
    if u is null then perform private.after_pick(p_game); exit; end if;
    select coalesce(max(pick_no), 0) + 1 into n from public.participants where game_id = p_game;
    update public.participants set team = t, pick_no = n where game_id = p_game and user_id = u;
    if not exists (select 1 from public.participants
                   where game_id = p_game and status = 'in' and team is null) then
      update public.games set status = 'ready' where id = p_game;
      perform private.notify(p_game, 'teams', null, '{"auto":true}');
      exit;
    end if;
  end loop;
end $$;

create or replace function public.draft_pick(p_game uuid, p_user uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; t text; n int;
begin
  g := private.lock_game(p_game);
  if g.status <> 'draft' then raise exception 'Драфт не идёт'; end if;
  t := private.turn(g);
  if t is null or me is distinct from private.fb_captain(g, t) then
    raise exception 'Сейчас не твой ход';
  end if;
  if not exists (select 1 from public.participants
                 where game_id = g.id and user_id = p_user and status = 'in' and team is null) then
    raise exception 'Этого игрока уже забрали';
  end if;
  select coalesce(max(pick_no), 0) + 1 into n from public.participants where game_id = g.id;
  update public.participants set team = t, pick_no = n where game_id = g.id and user_id = p_user;
  perform private.after_pick(g.id);
  perform private.touch(g.id);
end $$;

create or replace function public.vote_captains(p_game uuid, p_candidates uuid[]) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; k int;
begin
  g := private.lock_game(p_game);
  if g.status <> 'captains' or g.captain_tie then raise exception 'Голосование за капитанов закрыто'; end if;
  if not exists (select 1 from public.participants where game_id = g.id and user_id = me and status = 'in') then
    raise exception 'Голосуют только игроки из состава';
  end if;
  k := case when g.discipline = 'football' then coalesce(g.team_count, 2) else 2 end;
  if coalesce(array_length(p_candidates, 1), 0) not between 1 and k then
    if k = 2 then raise exception 'Отметь одного или двух игроков'; end if;
    raise exception 'Отметь от одного до % игроков', k;
  end if;
  if exists (select 1 from public.profiles where id = any(p_candidates) and guest_host is not null) then
    raise exception 'Гость не может быть капитаном';
  end if;
  delete from public.captain_votes where game_id = g.id and voter_id = me;
  insert into public.captain_votes (game_id, voter_id, candidate_id)
    select distinct g.id, me, p.user_id from public.participants p
    join public.profiles pr on pr.id = p.user_id and pr.guest_host is null
    where p.game_id = g.id and p.status = 'in' and p.user_id = any(p_candidates);
  perform private.resolve_captains_if_all_voted(g.id);
  perform private.touch(g.id);
end $$;

create or replace function public.host_set_captains(p_game uuid, p_a uuid, p_b uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.discipline = 'football' then raise exception 'Для футбола назначь капитанов всех команд'; end if;
  if g.status not in ('signup', 'captains') then raise exception 'Капитаны уже выбраны'; end if;
  if p_a = p_b then raise exception 'Нужны два разных капитана'; end if;
  if (select count(*) from public.participants where game_id = g.id and status = 'in' and user_id in (p_a, p_b)) <> 2 then
    raise exception 'Капитаны должны быть в составе';
  end if;
  if exists (select 1 from public.profiles where id in (p_a, p_b) and guest_host is not null) then
    raise exception 'Гость не может быть капитаном';
  end if;
  perform private.start_draft(g.id, p_a, p_b);
  perform private.touch(g.id);
end $$;

create or replace function public.host_redraft(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status not in ('draft', 'ready') then raise exception 'Перезапустить драфт можно только до начала игры'; end if;
  update public.participants set team = null where game_id = g.id and status = 'out';
  perform private.promote_waitlist(g.id);
  if g.discipline = 'football' then
    perform private.fb_start_draft(g.id, (array[g.captain_a, g.captain_b, g.captain_c, g.captain_d])[1:coalesce(g.team_count, 2)]);
  else
    perform private.start_draft(g.id, g.captain_a, g.captain_b);
  end if;
  perform private.touch(g.id);
end $$;

create or replace function public.set_team_name(p_game uuid, p_name text) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; v text := nullif(trim(p_name), '');
begin
  g := private.lock_game(p_game);
  if g.discipline = 'football' then raise exception 'В футболе команды называются по цвету манишек'; end if;
  if v is not null and length(v) > 20 then raise exception 'Слишком длинное название'; end if;
  if me = g.captain_a then update public.games set team_a = v where id = g.id;
  elsif me = g.captain_b then update public.games set team_b = v where id = g.id;
  else raise exception 'Название меняет капитан'; end if;
  perform private.touch(g.id);
end $$;

-- Игра: капитаны третьей и четвёртой команды, пометка «замена».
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
               'score_b', m.score_b, 'finished', m.finished) order by m.n)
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

-- Ушёл капитан любой из команд — заново выбираем капитанов.
create or replace function private.drop_player(p_game uuid, p_user uuid, p_kicked boolean) returns void language plpgsql as $$
declare g public.games; p public.participants;
begin
  select * into g from public.games where id = p_game;
  select * into p from public.participants where game_id = p_game and user_id = p_user;
  if not found or p.status = 'out' then
    if p_kicked and found then update public.participants set kicked = true where game_id = p_game and user_id = p_user; end if;
    return;
  end if;
  if p_user = g.host_id then raise exception 'Хост не может выйти из своей игры — её можно только отменить'; end if;

  delete from public.captain_votes where game_id = p_game and (voter_id = p_user or candidate_id = p_user);
  delete from public.place_votes where game_id = p_game and user_id = p_user;
  delete from public.map_votes where game_id = p_game and user_id = p_user;

  if p.status = 'wait' then
    update public.participants set status = 'out', kicked = p_kicked where game_id = p_game and user_id = p_user;
    return;
  end if;

  -- Ушёл капитан — драфт начинается заново с выбора капитанов.
  if g.status in ('draft', 'ready', 'live') and p_user in (g.captain_a, g.captain_b, g.captain_c, g.captain_d) then
    update public.participants set status = 'out', kicked = p_kicked, team = null, pick_no = null
      where game_id = p_game and user_id = p_user;
    perform private.promote_waitlist(p_game);
    perform private.start_captains(p_game);
    perform private.notify(p_game, 'dropped', g.host_id, jsonb_build_object('user', p_user, 'captain', true));
    return;
  end if;

  if g.status in ('ready', 'live') then
    -- Команда остаётся без игрока: хост ставит замену или перезапускает драфт.
    update public.participants set status = 'out', kicked = p_kicked where game_id = p_game and user_id = p_user;
    perform private.notify(p_game, 'dropped', g.host_id, jsonb_build_object('user', p_user));
  else
    update public.participants set status = 'out', kicked = p_kicked, team = null, pick_no = null
      where game_id = p_game and user_id = p_user;
    perform private.promote_waitlist(p_game);
    if g.status = 'captains' then perform private.resolve_captains_if_all_voted(p_game); end if;
    if g.status = 'draft' then perform private.after_pick_quiet(p_game); end if;
  end if;
end $$;

-- Хост назначает капитанов футбольных команд сам (в порядке: первый — команда «Лайм» и т. д.).
create or replace function public.host_set_captains_fb(p_game uuid, p_caps uuid[]) returns void
language plpgsql security definer set search_path = public, private as $$
declare g public.games; k int;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.discipline <> 'football' then raise exception 'Это для футбола'; end if;
  if g.status not in ('signup', 'captains') then raise exception 'Капитаны уже выбраны'; end if;
  if g.status = 'signup' then
    if private.count_in(g.id) < private.fb_min_players(g) then
      raise exception 'Для футбола нужно минимум % игроков', private.fb_min_players(g);
    end if;
    perform private.start_captains(g.id);
    select * into g from public.games where id = g.id;
  end if;
  k := coalesce(g.team_count, 2);
  if coalesce(array_length(p_caps, 1), 0) <> k then raise exception 'Нужно % капитана', k; end if;
  if (select count(distinct x) from unnest(p_caps) x) <> k then raise exception 'Капитаны должны быть разными'; end if;
  if (select count(*) from public.participants p join public.profiles pr on pr.id = p.user_id
      where p.game_id = g.id and p.status = 'in' and pr.guest_host is null and p.user_id = any(p_caps)) <> k then
    raise exception 'Капитаны должны быть в составе (гость не может быть капитаном)';
  end if;
  perform private.fb_start_draft(g.id, p_caps);
  perform private.touch(g.id);
end $$;

-- Тактика: в CS2 — по карте и стороне, в футболе — одна схема на поле для каждой команды.
create or replace function public.save_tactics(p_game uuid, p_map text, p_side text, p_data jsonb) returns void
language plpgsql security definer set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; t text;
begin
  g := private.lock_game(p_game);
  t := case when me = g.captain_a then 'a' when me = g.captain_b then 'b'
            when me = g.captain_c then 'c' when me = g.captain_d then 'd' end;
  if t is null then raise exception 'Тактику рисует капитан'; end if;
  if g.status not in ('draft', 'ready', 'live') then raise exception 'Сейчас тактику менять нельзя'; end if;
  if g.discipline = 'football' then
    if p_map <> 'football' or p_side <> 'fb' then raise exception 'Неизвестная схема'; end if;
  elsif not (p_map = any(private.maps())) or p_side not in ('ct', 't') then
    raise exception 'Неизвестная карта';
  end if;
  insert into public.tactics (game_id, team, map, side, data, updated_at)
  values (g.id, t, p_map, p_side, coalesce(p_data, '{"positions":[]}'), now())
  on conflict (game_id, team, map, side) do update set data = excluded.data, updated_at = now();
  perform private.touch(g.id);
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
