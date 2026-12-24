-- ДРАФТ — схема базы и правила игры.
-- Этот файл выполняется и в Supabase, и в демо-режиме (PGlite в браузере),
-- поэтому здесь только чистый Postgres без расширений Supabase.
-- Всё, что зависит от Supabase (хранилище фото, realtime, cron), — в 0002_supabase.sql.

create schema if not exists private;

-- ───────────────────────── Таблицы ─────────────────────────

create table public.profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  name        text not null,
  avatar_url  text,
  photo_url   text,
  xp          int  not null default 0,
  tg_chat_id  bigint,
  tg_token    text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  created_at  timestamptz not null default now()
);

create table public.games (
  id               uuid primary key default gen_random_uuid(),
  code             text not null unique,
  host_id          uuid not null references public.profiles(id),
  discipline       text not null default 'cs2',
  mode             text not null default '5x5' check (mode in ('5x5', '2x2')),
  starts_at        timestamptz not null,
  tz               text not null default 'Europe/Warsaw',
  duration_min     int  not null default 180 check (duration_min between 30 and 720),
  max_players      int  not null default 10 check (max_players between 2 and 30),
  waitlist         boolean not null default true,
  place_mode       text not null check (place_mode in ('fixed', 'vote')),
  place_text       text,
  place_hint       text,
  place_multi      boolean not null default false,
  place_deadline   timestamptz,
  place_status     text not null default 'open' check (place_status in ('open', 'tie', 'decided')),
  status           text not null default 'signup'
                   check (status in ('signup', 'captains', 'draft', 'ready', 'live', 'finished', 'cancelled')),
  captain_deadline timestamptz,
  captain_tie      boolean not null default false,
  captain_a        uuid references public.profiles(id),
  captain_b        uuid references public.profiles(id),
  first_pick       text check (first_pick in ('a', 'b')),
  draft_deadline   timestamptz,
  team_a           text,
  team_b           text,
  cancel_reason    text,
  reminded         boolean not null default false,
  tg_chat_title    text,
  tg_prefs         jsonb not null default
                   '{"open":true,"full":true,"captains":true,"teams":true,"remind":true,"results":true}',
  rev              int  not null default 0,
  created_at       timestamptz not null default now()
);

create table private.game_secrets (
  game_id    uuid primary key references public.games(id) on delete cascade,
  tg_token   text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 16),
  tg_chat_id bigint
);

create table public.place_options (
  id      uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games(id) on delete cascade,
  name    text not null,
  sort    int  not null default 0
);

create table public.place_votes (
  game_id   uuid not null references public.games(id) on delete cascade,
  option_id uuid not null references public.place_options(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  primary key (option_id, user_id)
);

create table public.participants (
  game_id   uuid not null references public.games(id) on delete cascade,
  user_id   uuid not null references public.profiles(id) on delete cascade,
  status    text not null default 'in' check (status in ('in', 'wait', 'out')),
  kicked    boolean not null default false,
  team      text check (team in ('a', 'b')),
  pick_no   int,
  joined_at timestamptz not null default clock_timestamp(),
  primary key (game_id, user_id)
);

create table public.captain_votes (
  game_id      uuid not null references public.games(id) on delete cascade,
  voter_id     uuid not null references public.profiles(id) on delete cascade,
  candidate_id uuid not null references public.profiles(id) on delete cascade,
  primary key (game_id, voter_id, candidate_id)
);

create table public.map_votes (
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  map     text not null,
  primary key (game_id, user_id, map)
);

create table public.tactics (
  game_id    uuid not null references public.games(id) on delete cascade,
  team       text not null check (team in ('a', 'b')),
  map        text not null,
  side       text not null check (side in ('ct', 't')),
  data       jsonb not null default '{"positions":[]}',
  updated_at timestamptz not null default now(),
  primary key (game_id, team, map, side)
);

create table public.matches (
  id          uuid primary key default gen_random_uuid(),
  game_id     uuid not null references public.games(id) on delete cascade,
  n           int  not null,
  map         text not null,
  score_a     int  not null default 0 check (score_a >= 0),
  score_b     int  not null default 0 check (score_b >= 0),
  finished    boolean not null default false,
  finished_at timestamptz,
  unique (game_id, n)
);

-- Состав на момент завершения матча и сколько опыта он принёс каждому.
create table public.match_players (
  match_id uuid not null references public.matches(id) on delete cascade,
  user_id  uuid not null references public.profiles(id) on delete cascade,
  team     text not null check (team in ('a', 'b')),
  delta    int  not null default 0,
  xp_after int  not null default 0,
  primary key (match_id, user_id)
);

-- Очередь сообщений для Telegram-бота.
create table public.notifications (
  id         bigserial primary key,
  game_id    uuid references public.games(id) on delete cascade,
  user_id    uuid references public.profiles(id) on delete cascade,
  kind       text not null,
  payload    jsonb not null default '{}',
  created_at timestamptz not null default now(),
  sent_at    timestamptz,
  attempts   int not null default 0,
  error      text
);

create index on public.participants (user_id);
create index on public.notifications (sent_at) where sent_at is null;
create index on public.matches (game_id);

-- Все таблицы закрыты: читать и писать можно только через функции ниже.
-- Исключение — games: на неё подписан realtime, чтобы экраны обновлялись у всех.
alter table public.profiles      enable row level security;
alter table public.games         enable row level security;
alter table public.place_options enable row level security;
alter table public.place_votes   enable row level security;
alter table public.participants  enable row level security;
alter table public.captain_votes enable row level security;
alter table public.map_votes     enable row level security;
alter table public.tactics       enable row level security;
alter table public.matches       enable row level security;
alter table public.match_players enable row level security;
alter table public.notifications enable row level security;
alter table private.game_secrets enable row level security;

create policy games_read on public.games for select to anon, authenticated using (true);

-- ───────────────────────── Справочники ─────────────────────────

create function private.maps() returns text[] language sql immutable as $$
  select array['mirage','inferno','dust2','ancient','nuke','anubis','train','overpass','vertigo']
$$;

-- 0 бронза · 1 серебро · 2 золото · 3 платина
create function private.tier(p_xp int) returns int language sql immutable as $$
  select case when p_xp >= 100 then 3 when p_xp >= 40 then 2 when p_xp >= 10 then 1 else 0 end
$$;

create function private.uid() returns uuid language sql stable as $$
  select auth.uid()
$$;

create function private.require_uid() returns uuid language plpgsql stable as $$
declare v uuid := auth.uid();
begin
  if v is null then raise exception 'Нужно войти'; end if;
  return v;
end $$;

-- Новый пользователь Google → профиль игрока.
create function private.on_auth_user() returns trigger language plpgsql security definer
set search_path = public, private as $$
begin
  insert into public.profiles (id, name, avatar_url)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''),
             nullif(new.raw_user_meta_data ->> 'name', ''),
             'Игрок'),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function private.on_auth_user();

-- ───────────────────────── Служебные функции ─────────────────────────

create function private.touch(p_game uuid) returns void language sql as $$
  update public.games set rev = rev + 1 where id = p_game
$$;

create function private.notify(p_game uuid, p_kind text, p_user uuid default null, p_payload jsonb default '{}')
returns void language sql as $$
  insert into public.notifications (game_id, user_id, kind, payload) values (p_game, p_user, p_kind, p_payload)
$$;

create function private.lock_game(p_game uuid) returns public.games language plpgsql as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game for update;
  if not found then raise exception 'Игра не найдена'; end if;
  return g;
end $$;

create function private.require_host(g public.games) returns void language plpgsql as $$
begin
  if g.host_id is distinct from auth.uid() then raise exception 'Это может сделать только хост'; end if;
end $$;

create function private.count_in(p_game uuid) returns int language sql stable as $$
  select count(*)::int from public.participants where game_id = p_game and status = 'in'
$$;

create function private.new_code() returns text language plpgsql as $$
declare
  alphabet text := 'abcdefghjkmnpqrstuvwxyz23456789';
  c text;
begin
  loop
    c := '';
    for i in 1..6 loop
      c := c || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    end loop;
    exit when not exists (select 1 from public.games where code = c);
  end loop;
  return c;
end $$;

-- Чей ход в драфте: команда, где меньше игроков; при равенстве — та, что пикает первой.
create function private.turn(g public.games) returns text language sql stable as $$
  select case
    when g.status <> 'draft' then null
    when a.n < b.n then 'a'
    when b.n < a.n then 'b'
    else coalesce(g.first_pick, 'b')
  end
  from (select count(*) n from public.participants where game_id = g.id and status = 'in' and team = 'a') a,
       (select count(*) n from public.participants where game_id = g.id and status = 'in' and team = 'b') b
$$;

create function private.promote_waitlist(p_game uuid) returns void language plpgsql as $$
declare g public.games; w uuid;
begin
  select * into g from public.games where id = p_game;
  while private.count_in(p_game) < g.max_players loop
    select user_id into w from public.participants
      where game_id = p_game and status = 'wait' order by joined_at limit 1;
    exit when w is null;
    update public.participants set status = 'in', team = null, pick_no = null
      where game_id = p_game and user_id = w;
    perform private.notify(p_game, 'promoted', w);
  end loop;
end $$;

-- ───────────────────────── Этапы игры ─────────────────────────

create function private.start_captains(p_game uuid) returns void language plpgsql as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game;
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

create function private.start_draft(p_game uuid, p_a uuid, p_b uuid) returns void language plpgsql as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game;
  update public.participants set team = null, pick_no = null where game_id = p_game;
  update public.participants set team = 'a', pick_no = 0 where game_id = p_game and user_id = p_a;
  update public.participants set team = 'b', pick_no = 0 where game_id = p_game and user_id = p_b;
  delete from public.tactics where game_id = p_game;
  update public.games set
    status = 'draft',
    captain_a = p_a, captain_b = p_b,
    captain_tie = false,
    first_pick = 'b',
    draft_deadline = greatest(least(now() + interval '24 hours', g.starts_at - interval '1 hour'),
                              now() + interval '30 minutes')
  where id = p_game;
  perform private.notify(p_game, 'captains');
  perform private.after_pick(p_game);
end $$;

-- После каждого пика: закончить драфт или позвать следующего капитана.
create function private.after_pick(p_game uuid) returns void language plpgsql as $$
declare g public.games; t text;
begin
  select * into g from public.games where id = p_game;
  if not exists (select 1 from public.participants
                 where game_id = p_game and status = 'in' and team is null) then
    update public.games set status = 'ready' where id = p_game;
    perform private.notify(p_game, 'teams');
    return;
  end if;
  t := private.turn(g);
  perform private.notify(p_game, 'turn', case t when 'a' then g.captain_a else g.captain_b end);
end $$;

create function private.resolve_captains(p_game uuid) returns void language plpgsql as $$
declare
  g public.games;
  ranked uuid[];
  r record;
  second record;
  third record;
  i int := 0;
begin
  select * into g from public.games where id = p_game;
  if g.status <> 'captains' or g.captain_tie then return; end if;
  if private.count_in(p_game) < 2 then return; end if;

  for r in
    select p.user_id, coalesce(v.n, 0) votes, private.tier(pr.xp) tier
    from public.participants p
    join public.profiles pr on pr.id = p.user_id
    left join (select candidate_id, count(*) n from public.captain_votes
               where game_id = p_game group by candidate_id) v on v.candidate_id = p.user_id
    where p.game_id = p_game and p.status = 'in'
    order by votes desc, tier desc, p.joined_at
  loop
    i := i + 1;
    ranked := array_append(ranked, r.user_id);
    if i = 2 then second := r; end if;
    if i = 3 then third := r; end if;
  end loop;

  -- Граница между 2-м и 3-м местом: равные голоса и равный уровень карточки → решает хост.
  if third.user_id is not null and second.votes = third.votes and second.tier = third.tier then
    update public.games set captain_tie = true where id = p_game;
    perform private.notify(p_game, 'captain_tie', g.host_id);
    return;
  end if;

  perform private.start_draft(p_game, ranked[1], ranked[2]);
end $$;

create function private.autopick(p_game uuid) returns void language plpgsql as $$
declare g public.games; t text; u uuid; n int;
begin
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

create function private.resolve_place(p_game uuid) returns void language plpgsql as $$
declare g public.games; winners int; pick text;
begin
  select * into g from public.games where id = p_game;
  if g.place_mode <> 'vote' or g.place_status <> 'open' then return; end if;
  with c as (
    select o.id, o.name, o.sort, count(v.user_id) n
    from public.place_options o left join public.place_votes v on v.option_id = o.id
    where o.game_id = p_game group by o.id, o.name, o.sort
  )
  select (select count(*) from c where n = (select max(n) from c)),
         (select name from c order by n desc, sort limit 1)
    into winners, pick;
  if winners = 1 then
    update public.games set place_status = 'decided', place_text = pick where id = p_game;
    perform private.notify(p_game, 'place', null, jsonb_build_object('place', pick));
  else
    update public.games set place_status = 'tie' where id = p_game;
    perform private.notify(p_game, 'place_tie', g.host_id);
  end if;
end $$;

-- Пересчёт опыта игрока по всем его завершённым матчам: +10 за победу, −7 за поражение, не ниже 0.
create function private.recalc_xp(p_user uuid) returns void language plpgsql as $$
declare r record; x int := 0; d int;
begin
  for r in
    select mp.match_id, mp.team, m.score_a, m.score_b
    from public.match_players mp
    join public.matches m on m.id = mp.match_id
    join public.games g on g.id = m.game_id
    where mp.user_id = p_user and m.finished and g.status <> 'cancelled'
    order by m.finished_at, m.n
  loop
    d := case when (r.team = 'a' and r.score_a > r.score_b) or (r.team = 'b' and r.score_b > r.score_a)
              then 10 else -7 end;
    d := greatest(x + d, 0) - x;
    x := x + d;
    update public.match_players set delta = d, xp_after = x where match_id = r.match_id and user_id = p_user;
  end loop;
  update public.profiles set xp = x where id = p_user;
end $$;

-- Игрок вышел или исключён.
create function private.drop_player(p_game uuid, p_user uuid, p_kicked boolean) returns void language plpgsql as $$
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
  if g.status in ('draft', 'ready', 'live') and p_user in (g.captain_a, g.captain_b) then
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

create function private.resolve_captains_if_all_voted(p_game uuid) returns void language plpgsql as $$
begin
  if not exists (
    select 1 from public.participants p
    where p.game_id = p_game and p.status = 'in'
      and not exists (select 1 from public.captain_votes v where v.game_id = p_game and v.voter_id = p.user_id)
  ) then
    perform private.resolve_captains(p_game);
  end if;
end $$;

-- Если после выхода игрока в пуле никого не осталось — драфт окончен.
create function private.after_pick_quiet(p_game uuid) returns void language plpgsql as $$
begin
  if not exists (select 1 from public.participants
                 where game_id = p_game and status = 'in' and team is null) then
    update public.games set status = 'ready' where id = p_game;
    perform private.notify(p_game, 'teams');
  end if;
end $$;

-- Всё, что происходит по времени. В Supabase вызывается pg_cron раз в минуту.
create function private.tick() returns void language plpgsql as $$
declare g public.games;
begin
  for g in select * from public.games
           where place_mode = 'vote' and place_status = 'open' and place_deadline <= now()
             and status not in ('cancelled', 'finished')
  loop
    perform private.resolve_place(g.id);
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

-- ───────────────────────── Чтение ─────────────────────────

create function private.player_json(p_user uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('id', pr.id, 'name', pr.name, 'photo', coalesce(pr.photo_url, pr.avatar_url),
                            'has_photo', pr.photo_url is not null, 'xp', pr.xp, 'tier', private.tier(pr.xp))
  from public.profiles pr where pr.id = p_user
$$;

create function public.get_game(p_code text) returns jsonb language plpgsql stable security definer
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
      'is_captain', me in (g.captain_a, g.captain_b),
      'captain_team', case when me = g.captain_a then 'a' when me = g.captain_b then 'b' end,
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
               'status', p.status, 'team', p.team, 'pick_no', p.pick_no, 'kicked', p.kicked,
               'joined_at', p.joined_at,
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
  return result;
end $$;

create function public.get_me() returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
declare me uuid := auth.uid(); pr public.profiles;
begin
  if me is null then return null; end if;
  select * into pr from public.profiles where id = me;
  if not found then return null; end if;
  return private.player_json(me) || jsonb_build_object(
    'tg_linked', pr.tg_chat_id is not null,
    'tg_token', pr.tg_token,
    'stats', (
      select jsonb_build_object(
        'games', count(distinct m.game_id),
        'matches', count(*),
        'wins', count(*) filter (where (mp.team = 'a' and m.score_a > m.score_b)
                                    or (mp.team = 'b' and m.score_b > m.score_a)),
        'losses', count(*) filter (where not ((mp.team = 'a' and m.score_a > m.score_b)
                                              or (mp.team = 'b' and m.score_b > m.score_a))))
      from public.match_players mp join public.matches m on m.id = mp.match_id
      join public.games g on g.id = m.game_id
      where mp.user_id = me and m.finished and g.status <> 'cancelled'),
    'history', coalesce((
      select jsonb_agg(h order by (h ->> 'starts_at') desc) from (
        select jsonb_build_object(
          'code', g.code, 'starts_at', g.starts_at, 'status', g.status,
          'team', mp.team,
          'team_name', case mp.team when 'a' then g.team_a when 'b' then g.team_b end,
          'won', count(*) filter (where (mp.team = 'a' and m.score_a > m.score_b) or (mp.team = 'b' and m.score_b > m.score_a)),
          'lost', count(*) filter (where not ((mp.team = 'a' and m.score_a > m.score_b) or (mp.team = 'b' and m.score_b > m.score_a))),
          'delta', sum(mp.delta)) h
        from public.match_players mp
        join public.matches m on m.id = mp.match_id
        join public.games g on g.id = m.game_id
        where mp.user_id = me and m.finished and g.status <> 'cancelled'
        group by g.id, g.code, g.starts_at, g.status, mp.team, g.team_a, g.team_b
      ) s
    ), '[]'),
    'games', coalesce((
      select jsonb_agg(jsonb_build_object('code', g.code, 'starts_at', g.starts_at, 'status', g.status,
               'is_host', g.host_id = me, 'my_status', p.status,
               'count_in', private.count_in(g.id), 'max_players', g.max_players,
               'place', g.place_text) order by g.starts_at desc)
      from public.participants p join public.games g on g.id = p.game_id
      where p.user_id = me and (p.status <> 'out' or g.host_id = me)
    ), '[]')
  );
end $$;

-- ───────────────────────── Действия игроков ─────────────────────────

create function public.update_profile(p_name text default null, p_photo_url text default null, p_clear_photo boolean default false)
returns void language plpgsql security definer set search_path = public, private as $$
declare me uuid := private.require_uid();
begin
  if p_name is not null and length(trim(p_name)) between 1 and 24 then
    update public.profiles set name = trim(p_name) where id = me;
  end if;
  if p_clear_photo then
    update public.profiles set photo_url = null where id = me;
  elsif p_photo_url is not null then
    update public.profiles set photo_url = p_photo_url where id = me;
  end if;
  update public.games g set rev = rev + 1
    from public.participants p where p.game_id = g.id and p.user_id = me
     and g.status not in ('finished', 'cancelled');
end $$;

create function public.create_game(p jsonb) returns text language plpgsql security definer
set search_path = public, private as $$
declare
  me uuid := private.require_uid();
  v_code text := private.new_code();
  v_id uuid;
  v_starts timestamptz := (p ->> 'starts_at')::timestamptz;
  v_mode text := coalesce(p ->> 'mode', '5x5');
  v_place_mode text := coalesce(p ->> 'place_mode', 'fixed');
  v_opt text;
  i int := 0;
begin
  if v_starts is null or v_starts < now() then raise exception 'Время игры уже прошло'; end if;
  if v_place_mode = 'fixed' and coalesce(trim(p ->> 'place_text'), '') = '' then
    raise exception 'Укажи место игры';
  end if;
  if v_place_mode = 'vote' and (select count(*) from jsonb_array_elements_text(coalesce(p -> 'place_options', '[]')) x
                                 where trim(x) <> '') < 2 then
    raise exception 'Для голосования нужно минимум два варианта';
  end if;

  insert into public.games (code, host_id, mode, starts_at, tz, duration_min, max_players, waitlist,
                            place_mode, place_text, place_hint, place_multi, place_deadline, place_status)
  values (v_code, me, v_mode, v_starts, coalesce(nullif(p ->> 'tz', ''), 'Europe/Warsaw'),
          coalesce((p ->> 'duration_min')::int, 180),
          coalesce((p ->> 'max_players')::int, case v_mode when '2x2' then 4 else 10 end),
          coalesce((p ->> 'waitlist')::boolean, true),
          v_place_mode,
          case when v_place_mode = 'fixed' then trim(p ->> 'place_text') end,
          nullif(trim(coalesce(p ->> 'place_hint', '')), ''),
          coalesce((p ->> 'place_multi')::boolean, false),
          case when v_place_mode = 'vote'
               then least(coalesce((p ->> 'place_deadline')::timestamptz, v_starts - interval '1 day'), v_starts) end,
          case when v_place_mode = 'fixed' then 'decided' else 'open' end)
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

create function public.join_game(p_game uuid) returns text language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; p public.participants; st text;
begin
  g := private.lock_game(p_game);
  if g.status in ('finished', 'cancelled') then raise exception 'Запись закрыта'; end if;
  select * into p from public.participants where game_id = g.id and user_id = me;
  if found and p.kicked then raise exception 'Хост исключил тебя из этой игры'; end if;
  if found and p.status in ('in', 'wait') then return p.status; end if;

  if g.status = 'signup' and private.count_in(g.id) < g.max_players then
    st := 'in';
  elsif g.waitlist then
    st := 'wait';
  else
    raise exception 'Мест нет';
  end if;

  insert into public.participants (game_id, user_id, status, joined_at)
  values (g.id, me, st, clock_timestamp())
  on conflict (game_id, user_id) do update set status = excluded.status, team = null, pick_no = null,
                                               joined_at = excluded.joined_at;

  if st = 'in' and private.count_in(g.id) >= g.max_players then
    perform private.start_captains(g.id);
  end if;
  perform private.touch(g.id);
  return st;
end $$;

create function public.leave_game(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games;
begin
  g := private.lock_game(p_game);
  if g.status in ('live', 'finished') then raise exception 'Игра уже идёт — напиши хосту'; end if;
  perform private.drop_player(g.id, me, false);
  perform private.touch(g.id);
end $$;

create function public.vote_place(p_game uuid, p_options uuid[]) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games;
begin
  g := private.lock_game(p_game);
  if g.place_mode <> 'vote' or g.place_status <> 'open' then raise exception 'Голосование за место закрыто'; end if;
  if not exists (select 1 from public.participants where game_id = g.id and user_id = me and status in ('in', 'wait')) then
    raise exception 'Сначала запишись на игру';
  end if;
  if not g.place_multi and coalesce(array_length(p_options, 1), 0) > 1 then
    raise exception 'Можно выбрать только один вариант';
  end if;
  delete from public.place_votes where game_id = g.id and user_id = me;
  insert into public.place_votes (game_id, option_id, user_id)
    select g.id, o.id, me from public.place_options o where o.game_id = g.id and o.id = any(p_options);
  perform private.touch(g.id);
end $$;

create function public.vote_captains(p_game uuid, p_candidates uuid[]) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games;
begin
  g := private.lock_game(p_game);
  if g.status <> 'captains' or g.captain_tie then raise exception 'Голосование за капитанов закрыто'; end if;
  if not exists (select 1 from public.participants where game_id = g.id and user_id = me and status = 'in') then
    raise exception 'Голосуют только игроки из состава';
  end if;
  if coalesce(array_length(p_candidates, 1), 0) not between 1 and 2 then
    raise exception 'Отметь одного или двух игроков';
  end if;
  delete from public.captain_votes where game_id = g.id and voter_id = me;
  insert into public.captain_votes (game_id, voter_id, candidate_id)
    select distinct g.id, me, p.user_id from public.participants p
    where p.game_id = g.id and p.status = 'in' and p.user_id = any(p_candidates);
  perform private.resolve_captains_if_all_voted(g.id);
  perform private.touch(g.id);
end $$;

create function public.draft_pick(p_game uuid, p_user uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; t text; n int;
begin
  g := private.lock_game(p_game);
  if g.status <> 'draft' then raise exception 'Драфт не идёт'; end if;
  t := private.turn(g);
  if (t = 'a' and me is distinct from g.captain_a) or (t = 'b' and me is distinct from g.captain_b) then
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

create function public.set_team_name(p_game uuid, p_name text) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; v text := nullif(trim(p_name), '');
begin
  g := private.lock_game(p_game);
  if v is not null and length(v) > 20 then raise exception 'Слишком длинное название'; end if;
  if me = g.captain_a then update public.games set team_a = v where id = g.id;
  elsif me = g.captain_b then update public.games set team_b = v where id = g.id;
  else raise exception 'Название меняет капитан'; end if;
  perform private.touch(g.id);
end $$;

create function public.vote_maps(p_game uuid, p_maps text[]) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games;
begin
  g := private.lock_game(p_game);
  if g.status not in ('captains', 'draft', 'ready') then raise exception 'Голосование за карты закрыто'; end if;
  if not exists (select 1 from public.participants where game_id = g.id and user_id = me and status = 'in') then
    raise exception 'Голосуют только игроки из состава';
  end if;
  if coalesce(array_length(p_maps, 1), 0) > 3 then raise exception 'Можно выбрать до трёх карт'; end if;
  delete from public.map_votes where game_id = g.id and user_id = me;
  insert into public.map_votes (game_id, user_id, map)
    select distinct g.id, me, m from unnest(p_maps) m where m = any(private.maps());
  perform private.touch(g.id);
end $$;

create function public.save_tactics(p_game uuid, p_map text, p_side text, p_data jsonb) returns void
language plpgsql security definer set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; t text;
begin
  g := private.lock_game(p_game);
  t := case when me = g.captain_a then 'a' when me = g.captain_b then 'b' end;
  if t is null then raise exception 'Тактику рисует капитан'; end if;
  if g.status not in ('draft', 'ready', 'live') then raise exception 'Сейчас тактику менять нельзя'; end if;
  if not (p_map = any(private.maps())) or p_side not in ('ct', 't') then raise exception 'Неизвестная карта'; end if;
  insert into public.tactics (game_id, team, map, side, data, updated_at)
  values (g.id, t, p_map, p_side, coalesce(p_data, '{"positions":[]}'), now())
  on conflict (game_id, team, map, side) do update set data = excluded.data, updated_at = now();
  perform private.touch(g.id);
end $$;

-- ───────────────────────── Действия хоста ─────────────────────────

create function public.host_close_signup(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status <> 'signup' then raise exception 'Запись уже закрыта'; end if;
  if private.count_in(g.id) < 2 then raise exception 'Нужно хотя бы два игрока'; end if;
  perform private.start_captains(g.id);
  perform private.touch(g.id);
end $$;

create function public.host_set_captains(p_game uuid, p_a uuid, p_b uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status not in ('signup', 'captains') then raise exception 'Капитаны уже выбраны'; end if;
  if p_a = p_b then raise exception 'Нужны два разных капитана'; end if;
  if (select count(*) from public.participants where game_id = g.id and status = 'in' and user_id in (p_a, p_b)) <> 2 then
    raise exception 'Капитаны должны быть в составе';
  end if;
  perform private.start_draft(g.id, p_a, p_b);
  perform private.touch(g.id);
end $$;

create function public.host_set_place(p_game uuid, p_option uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games; v text;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  select name into v from public.place_options where id = p_option and game_id = g.id;
  if v is null then raise exception 'Нет такого варианта'; end if;
  update public.games set place_text = v, place_status = 'decided' where id = g.id;
  perform private.notify(g.id, 'place', null, jsonb_build_object('place', v, 'by_host', true));
  perform private.touch(g.id);
end $$;

create function public.host_kick(p_game uuid, p_user uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if p_user = g.host_id then raise exception 'Нельзя исключить себя'; end if;
  perform private.drop_player(g.id, p_user, true);
  perform private.notify(g.id, 'kicked', p_user);
  perform private.touch(g.id);
end $$;

create function public.host_cancel(p_game uuid, p_reason text default null) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games; u uuid;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status in ('finished', 'cancelled') then raise exception 'Игра уже завершена'; end if;
  update public.games set status = 'cancelled', cancel_reason = nullif(trim(coalesce(p_reason, '')), '') where id = g.id;
  for u in select distinct mp.user_id from public.match_players mp join public.matches m on m.id = mp.match_id
           where m.game_id = g.id loop
    perform private.recalc_xp(u);
  end loop;
  perform private.notify(g.id, 'cancelled', null, jsonb_build_object('reason', p_reason));
  perform private.touch(g.id);
end $$;

create function public.host_replace(p_game uuid, p_out uuid, p_in uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games; t text;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  select team into t from public.participants where game_id = g.id and user_id = p_out and status = 'out';
  if t is null then raise exception 'Замена не нужна'; end if;
  if not exists (select 1 from public.participants where game_id = g.id and user_id = p_in and status = 'wait') then
    raise exception 'Замена должна быть в листе ожидания';
  end if;
  update public.participants set team = null, pick_no = null where game_id = g.id and user_id = p_out;
  update public.participants set status = 'in', team = t,
         pick_no = (select coalesce(max(pick_no), 0) + 1 from public.participants where game_id = g.id)
    where game_id = g.id and user_id = p_in;
  perform private.notify(g.id, 'replaced', p_in);
  perform private.touch(g.id);
end $$;

create function public.host_redraft(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status not in ('draft', 'ready') then raise exception 'Перезапустить драфт можно только до начала игры'; end if;
  update public.participants set team = null where game_id = g.id and status = 'out';
  perform private.promote_waitlist(g.id);
  perform private.start_draft(g.id, g.captain_a, g.captain_b);
  perform private.touch(g.id);
end $$;

create function public.host_set_tg_prefs(p_game uuid, p_prefs jsonb) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  update public.games set tg_prefs = tg_prefs || p_prefs where id = g.id;
  perform private.touch(g.id);
end $$;

create function public.host_tg_token(p_game uuid) returns text language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  select * into g from public.games where id = p_game;
  perform private.require_host(g);
  return (select tg_token from private.game_secrets where game_id = p_game);
end $$;

create function public.host_tg_unlink(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  update private.game_secrets set tg_chat_id = null where game_id = g.id;
  update public.games set tg_chat_title = null where id = g.id;
  perform private.touch(g.id);
end $$;

-- Счёт: хост добавляет матчи, вводит раунды и завершает их.
create function public.host_add_match(p_game uuid, p_map text) returns uuid language plpgsql security definer
set search_path = public, private as $$
declare g public.games; v uuid;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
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

create function public.host_set_score(p_match uuid, p_a int, p_b int) returns void language plpgsql security definer
set search_path = public, private as $$
declare m public.matches; g public.games; u uuid;
begin
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Матч не найден'; end if;
  g := private.lock_game(m.game_id);
  perform private.require_host(g);
  if p_a < 0 or p_b < 0 then raise exception 'Счёт не может быть отрицательным'; end if;
  if m.finished and p_a = p_b then raise exception 'Ничьей быть не может'; end if;
  update public.matches set score_a = p_a, score_b = p_b where id = p_match;
  if m.finished then
    for u in select user_id from public.match_players where match_id = p_match loop
      perform private.recalc_xp(u);
    end loop;
  end if;
  perform private.touch(g.id);
end $$;

create function public.host_finish_match(p_match uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare m public.matches; g public.games; u uuid;
begin
  select * into m from public.matches where id = p_match;
  if not found then raise exception 'Матч не найден'; end if;
  g := private.lock_game(m.game_id);
  perform private.require_host(g);
  if m.finished then return; end if;
  if m.score_a = m.score_b then raise exception 'Ничьей быть не может — доиграйте овертайм'; end if;
  update public.matches set finished = true, finished_at = clock_timestamp() where id = p_match;
  insert into public.match_players (match_id, user_id, team)
    select p_match, user_id, team from public.participants
    where game_id = g.id and status = 'in' and team is not null;
  for u in select user_id from public.match_players where match_id = p_match loop
    perform private.recalc_xp(u);
  end loop;
  perform private.touch(g.id);
end $$;

create function public.host_delete_match(p_match uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare m public.matches; g public.games; users uuid[]; u uuid;
begin
  select * into m from public.matches where id = p_match;
  if not found then return; end if;
  g := private.lock_game(m.game_id);
  perform private.require_host(g);
  select array_agg(user_id) into users from public.match_players where match_id = p_match;
  delete from public.matches where id = p_match;
  foreach u in array coalesce(users, '{}') loop perform private.recalc_xp(u); end loop;
  perform private.touch(g.id);
end $$;

create function public.host_finish_game(p_game uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status <> 'live' then raise exception 'Игра ещё не началась'; end if;
  if exists (select 1 from public.matches where game_id = g.id and not finished) then
    raise exception 'Сначала заверши текущий матч';
  end if;
  update public.games set status = 'finished' where id = g.id;
  perform private.notify(g.id, 'results');
  perform private.touch(g.id);
end $$;

-- ───────────────────────── Telegram-бот ─────────────────────────

-- Для Telegram-бота: привязать чат к игре или игрока к личке. Вызывается только функцией бота.
create function public.bot_link(p_token text, p_chat_id bigint, p_title text) returns jsonb
language plpgsql security definer set search_path = public, private as $$
declare v_game uuid; v_code text; v_user uuid; v_name text;
begin
  select s.game_id, g.code into v_game, v_code
    from private.game_secrets s join public.games g on g.id = s.game_id where s.tg_token = p_token;
  if v_game is not null then
    -- Личные чаты в Telegram имеют положительный id, группы — отрицательный. Игру привязываем только к группе.
    if p_chat_id > 0 then return jsonb_build_object('kind', 'need_group'); end if;
    update private.game_secrets set tg_chat_id = p_chat_id where game_id = v_game;
    update public.games set tg_chat_title = p_title, rev = rev + 1 where id = v_game;
    return jsonb_build_object('kind', 'game', 'code', v_code);
  end if;
  select id, name into v_user, v_name from public.profiles where tg_token = p_token;
  if v_user is not null then
    update public.profiles set tg_chat_id = p_chat_id where id = v_user;
    return jsonb_build_object('kind', 'user', 'name', v_name);
  end if;
  return null;
end $$;

-- Следующая порция сообщений для рассылки (с chat_id, куда их слать).
create function public.bot_outbox(p_limit int default 30) returns jsonb
language sql security definer set search_path = public, private as $$
  select coalesce(jsonb_agg(x), '[]') from (
    select jsonb_build_object(
      'id', n.id, 'kind', n.kind, 'payload', n.payload, 'user_id', n.user_id,
      'code', g.code,
      'chat_id', case when n.user_id is not null then pr.tg_chat_id else s.tg_chat_id end,
      'enabled', case
        when n.user_id is not null then true
        when n.kind in ('linked', 'cancelled') then true
        when n.kind = 'place' then coalesce((g.tg_prefs ->> 'open')::boolean, true)
        else coalesce((g.tg_prefs ->> n.kind)::boolean, true) end
    ) x
    from public.notifications n
    left join public.games g on g.id = n.game_id
    left join private.game_secrets s on s.game_id = n.game_id
    left join public.profiles pr on pr.id = n.user_id
    where n.sent_at is null and n.attempts < 5
    order by n.id
    limit p_limit
  ) t
$$;

create function public.bot_mark(p_id bigint, p_error text default null) returns void
language sql security definer set search_path = public, private as $$
  update public.notifications
     set sent_at = case when p_error is null then now() end,
         attempts = attempts + 1,
         error = p_error
   where id = p_id
$$;

-- Эти три функции может вызывать только сервер бота (service_role), не браузер.
revoke all on function public.bot_link(text, bigint, text) from public, anon, authenticated;
revoke all on function public.bot_outbox(int) from public, anon, authenticated;
revoke all on function public.bot_mark(bigint, text) from public, anon, authenticated;
grant execute on function public.bot_link(text, bigint, text) to service_role;
grant execute on function public.bot_outbox(int) to service_role;
grant execute on function public.bot_mark(bigint, text) to service_role;

-- Служебные функции недоступны снаружи.
revoke all on all functions in schema private from public;
revoke all on schema private from public;
