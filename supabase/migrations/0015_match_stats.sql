-- Статистика матчей CS2 из демок — внутри игры.
-- Демку разбирает браузер (src/lib/demoStats.ts), сюда приходят только посчитанные числа.
-- Если демки уже нет — из .har страницы матча Cybershoke: тогда счётчики лежат в x, без разбивки по сторонам.
-- Один матч = одна демка. Смотрят статистику участники игры и хост, загружают хост и те, кому он разрешил.
-- Хост может загрузить сразу все демки вечера: матчи, счёт и победитель создаются из демок.
-- Одна карта за вечер может быть сыграна несколько раз: матчи различаются номером, повтор демки
-- узнаём по её содержимому, а не по карте или имени файла.

create table public.match_demos (
  match_id     uuid primary key references public.matches(id) on delete cascade,
  game_id      uuid not null references public.games(id) on delete cascade,
  uploaded_by  uuid references public.profiles(id) on delete set null,
  uploaded_at  timestamptz not null default now(),
  source       text not null,
  content_hash text not null,
  map          text not null,
  played_at    timestamptz,
  score_a      int not null check (score_a between 0 and 200),  -- уже в командах игры: a — команда A игры
  score_b      int not null check (score_b between 0 and 200),
  rounds       jsonb not null,                                   -- by — команда игры (a/b), w — сторона (t/ct)
  unique (game_id, content_hash)
);
create index on public.match_demos (game_id);

create table public.match_demo_players (
  match_id uuid not null references public.match_demos(match_id) on delete cascade,
  steam_id text not null check (steam_id ~ '^\d{17}$'),
  name     text not null,                                        -- ник из игры
  team     text not null check (team in ('a', 'b')),             -- команда игры
  user_id  uuid references public.profiles(id) on delete set null, -- кто это на сайте; null — не из состава
  data     jsonb not null,
  primary key (match_id, steam_id)
);
create index on public.match_demo_players (user_id);

-- Steam-аккаунт → человек. Запоминаем навсегда и подставляем в следующих играх.
-- У человека может быть несколько аккаунтов, у аккаунта — только один человек.
create table public.steam_links (
  steam_id   text primary key check (steam_id ~ '^\d{17}$'),
  user_id    uuid not null references public.profiles(id) on delete cascade,
  updated_at timestamptz not null default now()
);

-- Кому хост разрешил загружать демки в этой игре.
create table public.game_stat_uploaders (
  game_id uuid not null references public.games(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  primary key (game_id, user_id)
);

alter table public.match_demos         enable row level security;
alter table public.match_demo_players  enable row level security;
alter table public.steam_links         enable row level security;
alter table public.game_stat_uploaders enable row level security;

-- ───────────────────────── Права ─────────────────────────

create function private.can_upload_stats(p_game uuid, p_user uuid) returns boolean language sql stable as $$
  select p_user is not null and (
    exists (select 1 from public.games where id = p_game and host_id = p_user)
    or exists (select 1 from public.game_stat_uploaders where game_id = p_game and user_id = p_user))
$$;

-- Состав игры: кто сейчас в командах и кто играл хоть один матч (замены).
create function private.roster(p_game uuid) returns table (user_id uuid) language sql stable as $$
  select p.user_id from public.participants p where p.game_id = p_game and p.status = 'in' and p.team is not null
  union
  select mp.user_id from public.match_players mp join public.matches m on m.id = mp.match_id where m.game_id = p_game
$$;

-- Смотреть статистику: хост и состав. Лист ожидания, вышедшие до игры и исключённые — нет.
create function private.can_view_stats(p_game uuid, p_user uuid) returns boolean language sql stable as $$
  select p_user is not null and (
    exists (select 1 from public.games where id = p_game and host_id = p_user)
    or (exists (select 1 from private.roster(p_game) r where r.user_id = p_user)
        and not exists (select 1 from public.participants where game_id = p_game and user_id = p_user and kicked)))
$$;

-- ───────────────────────── Проверка данных из браузера ─────────────────────────

-- Объект «ключ → число»: одна битая запись не должна ломать страницу всем.
-- constructor и __proto__ — служебные имена JavaScript, такими ключами счётчики быть не могут.
create function private.all_numbers(d jsonb) returns boolean language sql immutable as $$
  select coalesce(jsonb_typeof(d) = 'object', false)
    and not exists (select 1 from jsonb_each(case when jsonb_typeof(d) = 'object' then d else '{}' end)
                    where jsonb_typeof(value) <> 'number' or key !~ '^[a-z0-9][a-z0-9_]{0,39}$' or key = 'constructor')
$$;

create function private.demo_sum(d jsonb, k text) returns numeric language sql immutable as $$
  select coalesce((d->'t'->>k)::numeric, 0) + coalesce((d->'ct'->>k)::numeric, 0) + coalesce((d->'x'->>k)::numeric, 0)
$$;

create function private.demo_ok(p_demo jsonb) returns boolean language plpgsql immutable as $$
declare ps jsonb := p_demo->'players';
begin
  if jsonb_typeof(p_demo) is distinct from 'object' or octet_length(p_demo::text) > 300000
     or coalesce(p_demo->>'source', '') !~ '^(cybershoke|file):.{1,200}$'
     or coalesce(p_demo->>'map', '') !~ '^[a-z0-9][a-z0-9_]{1,39}$' or p_demo->>'map' = 'constructor'
     or jsonb_typeof(p_demo->'rounds') is distinct from 'array'
     or jsonb_typeof(p_demo->'a'->'score') is distinct from 'number'
     or jsonb_typeof(p_demo->'b'->'score') is distinct from 'number'
     or (p_demo->'a'->>'score')::numeric not between 0 and 200 or (p_demo->'b'->>'score')::numeric not between 0 and 200
     or jsonb_typeof(ps) is distinct from 'array' then
    return false;
  end if;
  if jsonb_array_length(ps) not between 2 and 20
     or exists (select 1 from jsonb_array_elements(ps) p
                where not (coalesce(p->>'steam', '') ~ '^\d{17}$' and coalesce(p->>'team', '') in ('a', 'b')
                  and jsonb_typeof(p->'name') = 'string'
                  and private.all_numbers(p->'t') and private.all_numbers(p->'ct') and private.all_numbers(coalesce(p->'x', '{}'))
                  and private.all_numbers(p->'f') and private.all_numbers(p->'vs') and private.all_numbers(p->'tk') and private.all_numbers(p->'tb')
                  and jsonb_typeof(p->'w') is not distinct from 'object'))
     or (select count(distinct p->>'steam') from jsonb_array_elements(ps) p) <> jsonb_array_length(ps)
     or exists (select 1 from jsonb_array_elements(ps) p, jsonb_each(case when jsonb_typeof(p->'w') = 'object' then p->'w' else '{}' end) w
                where not (w.key ~ '^[a-z0-9][a-z0-9_]{0,39}$' and w.key <> 'constructor' and private.all_numbers(w.value) and w.value ?& array['s', 'h', 'hh', 'd', 'k', 'hk']))
     or exists (select 1 from jsonb_array_elements(p_demo->'rounds') r
                where not (coalesce(r->>'w', '') in ('t', 'ct') and coalesce(r->>'by', '') in ('a', 'b')
                  and coalesce(jsonb_typeof(r->'why') = 'string' and r->>'why' ~ '^\d{0,3}$', false)
                  and coalesce(jsonb_typeof(r->'alive') = 'number', false))) then
    return false;
  end if;
  return true;
end $$;

-- Отпечаток демки: одна и та же демка (даже переименованная или из .zip) даёт тот же отпечаток.
create function private.demo_hash(p_demo jsonb) returns text language sql immutable as $$
  select md5(concat_ws('|', p_demo->>'map', least((p_demo->'a'->>'score')::int, (p_demo->'b'->>'score')::int),
                       greatest((p_demo->'a'->>'score')::int, (p_demo->'b'->>'score')::int),
                       (select string_agg(concat(r->>'w', r->>'why', r->>'alive'), ',' order by i)
                          from jsonb_array_elements(p_demo->'rounds') with ordinality x(r, i)),
                       (select string_agg(concat(p->>'steam', ':', private.demo_sum(p, 'k'), ':', private.demo_sum(p, 'd'),
                                                 ':', private.demo_sum(p, 'dmg')), ',' order by p->>'steam')
                          from jsonb_array_elements(p_demo->'players') p)))
$$;

-- ───────────────────────── Загрузка ─────────────────────────

-- Право загружать демки в этой игре. Только хост.
create function public.host_set_stat_uploader(p_game uuid, p_user uuid, p_on boolean) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if p_user = g.host_id then return; end if;
  if p_on then
    if not exists (select 1 from public.participants p join public.profiles pr on pr.id = p.user_id
                   where p.game_id = g.id and p.user_id = p_user and p.status = 'in' and pr.guest_host is null) then
      raise exception 'Этого игрока нет в составе';
    end if;
    insert into public.game_stat_uploaders (game_id, user_id) values (g.id, p_user) on conflict do nothing;
  else
    delete from public.game_stat_uploaders where game_id = g.id and user_id = p_user;
  end if;
  perform private.touch(g.id);
end $$;

-- Какие из этих Steam-аккаунтов мы уже знаем: связки только с людьми из состава этой игры,
-- и сколько аккаунтов знаем вообще (для «Похоже, это демка другой игры»).
create function public.get_steam_links(p_game uuid, p_steams text[]) returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
begin
  if not private.can_upload_stats(p_game, auth.uid()) then
    raise exception 'Нет прав на загрузку. Загружать демки могут хост и те, кому он разрешил в панели хоста.';
  end if;
  return jsonb_build_object(
    'links', coalesce((select jsonb_object_agg(l.steam_id, l.user_id) from public.steam_links l
                       where l.steam_id = any(p_steams)
                         and l.user_id in (select user_id from private.roster(p_game)
                                           union select user_id from public.participants where game_id = p_game and status = 'in')), '{}'),
    'known', (select count(*) from public.steam_links where steam_id = any(p_steams)));
end $$;

-- Прикрепить демки. p_items — [{ match: id матча или null (создать новый), demo: {...},
-- map: 'fix' — исправить карту матча по демке, score: 'demo' — исправить счёт по демке / 'keep' — оставить }].
-- p_map — «Кто есть кто»: { steam: id человека или null — не из состава }.
-- Новые матчи создаются по порядку игры демок; опыт за них начисляется, как при обычном вводе счёта.
create function public.attach_demos(p_game uuid, p_items jsonb, p_map jsonb) returns jsonb language plpgsql security definer
set search_path = public, private as $$
declare
  me uuid := private.require_uid();
  g public.games; it jsonb; d jsonb; h text; v_n int; m public.matches; mid uuid;
  agree int; disagree int; flip boolean; sa int; sb int; u uuid; res jsonb := '[]';
begin
  g := private.lock_game(p_game);
  if g.discipline <> 'cs2' then raise exception 'Статистика есть только для CS2'; end if;
  if not private.can_upload_stats(g.id, me) then
    raise exception 'Нет прав на загрузку. Загружать демки могут хост и те, кому он разрешил в панели хоста.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 20
     or jsonb_typeof(p_map) is distinct from 'object' then
    raise exception 'Не получилось прочитать статистику из демки';
  end if;
  -- в «Кто есть кто» можно выбрать только людей из состава
  if exists (select 1 from jsonb_each(p_map) e where e.key !~ '^\d{17}$'
               or (jsonb_typeof(e.value) <> 'null' and (e.value #>> '{}') !~ '^[0-9a-f-]{36}$')
               or (jsonb_typeof(e.value) <> 'null' and (e.value #>> '{}')::uuid not in (select user_id from private.roster(g.id)))) then
    raise exception 'Этого игрока нет в составе';
  end if;

  for it in select x.value from jsonb_array_elements(p_items) with ordinality x(value, i)
            order by x.value->>'match' nulls last, x.value->'demo'->>'playedAt', x.i loop
    d := it->'demo';
    if not private.demo_ok(d) then raise exception 'Не получилось прочитать статистику из демки'; end if;
    h := private.demo_hash(d);
    mid := nullif(it->>'match', '')::uuid;

    select m2.n into v_n from public.match_demos md join public.matches m2 on m2.id = md.match_id
     where md.game_id = g.id and md.content_hash = h and md.match_id is distinct from mid;
    if found then
      raise exception 'Эта демка была уже прикреплена к матчу номер %. Загрузите другую демку.', v_n;
    end if;

    if mid is not null then
      select * into m from public.matches where id = mid and game_id = g.id;
      if not found then raise exception 'Матч не найден'; end if;
      if not m.finished then
        raise exception 'Сначала заверши матч. Статистику можно добавить, когда у матча записан счёт и он окончен.';
      end if;
    end if;

    -- Какая команда демки — команда A игры: по отмеченным игрокам.
    select count(*) filter (where x.team = p->>'team'), count(*) filter (where x.team <> p->>'team')
      into agree, disagree
      from jsonb_array_elements(d->'players') p
      join lateral (select coalesce(
              (select mp.team from public.match_players mp where mid is not null and mp.match_id = mid
                 and mp.user_id = (p_map ->> (p->>'steam'))::uuid),
              (select pa.team from public.participants pa where pa.game_id = g.id and pa.status = 'in'
                 and pa.user_id = (p_map ->> (p->>'steam'))::uuid)) as team) x on true
     where x.team is not null;
    if agree + disagree = 0 then raise exception 'Отметь хотя бы одного игрока из состава'; end if;
    flip := disagree > agree;
    sa := (d->(case when flip then 'b' else 'a' end)->>'score')::int;
    sb := (d->(case when flip then 'a' else 'b' end)->>'score')::int;

    if mid is null then
      if g.status not in ('ready', 'live', 'finished') then raise exception 'Сначала соберите команды'; end if;
      if not ((d->>'map') = any(private.maps())) then raise exception 'Неизвестная карта'; end if;
      if sa = sb then raise exception 'Ничьей быть не может — в демке ничья'; end if;
      insert into public.matches (game_id, n, map, score_a, score_b, finished, finished_at)
      values (g.id, (select coalesce(max(n), 0) + 1 from public.matches where game_id = g.id), d->>'map', sa, sb, true,
              least(coalesce((d->>'playedAt')::timestamptz, clock_timestamp()), clock_timestamp()))
      returning * into m;
      insert into public.match_players (match_id, user_id, team)
        select m.id, user_id, team from public.participants
        where game_id = g.id and status = 'in' and team is not null;
      for u in select user_id from public.match_players where match_id = m.id loop perform private.recalc_xp(u); end loop;
      if g.status = 'ready' then update public.games set status = 'live' where id = g.id; g.status := 'live'; end if;
    else
      if m.map <> d->>'map' then
        if coalesce(it->>'map', '') <> 'fix' then raise exception 'В демке другая карта'; end if;
        if not ((d->>'map') = any(private.maps())) then raise exception 'Неизвестная карта'; end if;
        update public.matches set map = d->>'map' where id = m.id;
      end if;
      if m.score_a <> sa or m.score_b <> sb then
        if coalesce(it->>'score', '') = 'demo' then
          if sa = sb then raise exception 'Ничьей быть не может'; end if;
          update public.matches set score_a = sa, score_b = sb where id = m.id;
          for u in select user_id from public.match_players where match_id = m.id loop perform private.recalc_xp(u); end loop;
        elsif coalesce(it->>'score', '') <> 'keep' then
          raise exception 'Счёт в демке другой';
        end if;
      end if;
      if exists (select 1 from public.match_demos where match_id = m.id) then
        if not exists (select 1 from public.match_demos where match_id = m.id and uploaded_by = me) and me <> g.host_id then
          raise exception 'Заменить демку может тот, кто её загрузил, или хост';
        end if;
        delete from public.match_demos where match_id = m.id;
      end if;
    end if;

    insert into public.match_demos (match_id, game_id, uploaded_by, source, content_hash, map, played_at, score_a, score_b, rounds)
    values (m.id, g.id, me, left(d->>'source', 210), h, d->>'map',
            least(nullif(d->>'playedAt', '')::timestamptz, now()),
            (d->(case when flip then 'b' else 'a' end)->>'score')::int, (d->(case when flip then 'a' else 'b' end)->>'score')::int,
            coalesce((select jsonb_agg(case when flip then r || jsonb_build_object('by', case r->>'by' when 'a' then 'b' else 'a' end) else r end order by i)
                        from jsonb_array_elements(d->'rounds') with ordinality x(r, i)), '[]'));
    insert into public.match_demo_players (match_id, steam_id, name, team, user_id, data)
      select m.id, p->>'steam', left(p->>'name', 64),
             case when flip then (case p->>'team' when 'a' then 'b' else 'a' end) else p->>'team' end,
             nullif(p_map ->> (p->>'steam'), '')::uuid, p - 'steam' - 'name' - 'team'
        from jsonb_array_elements(d->'players') p;
    res := res || jsonb_build_object('match', m.id, 'n', m.n);
  end loop;

  insert into public.steam_links (steam_id, user_id)
    select e.key, (e.value #>> '{}')::uuid from jsonb_each(p_map) e where jsonb_typeof(e.value) <> 'null'
  on conflict (steam_id) do update set user_id = excluded.user_id, updated_at = now();
  perform private.touch(g.id);
  return res;
end $$;

-- Поправить «Кто есть кто» у загруженного матча.
create function public.set_demo_mapping(p_match uuid, p_map jsonb) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games;
begin
  select gm.* into g from public.games gm join public.match_demos md on md.game_id = gm.id where md.match_id = p_match;
  if not found then raise exception 'Матч не найден'; end if;
  g := private.lock_game(g.id);
  if not private.can_upload_stats(g.id, me) then
    raise exception 'Нет прав на загрузку. Загружать демки могут хост и те, кому он разрешил в панели хоста.';
  end if;
  if jsonb_typeof(p_map) is distinct from 'object'
     or exists (select 1 from jsonb_each(p_map) e where e.key !~ '^\d{17}$'
               or (jsonb_typeof(e.value) <> 'null' and (e.value #>> '{}') !~ '^[0-9a-f-]{36}$')
               or (jsonb_typeof(e.value) <> 'null' and (e.value #>> '{}')::uuid not in (select user_id from private.roster(g.id)))) then
    raise exception 'Этого игрока нет в составе';
  end if;
  update public.match_demo_players dp set user_id = nullif(p_map ->> dp.steam_id, '')::uuid
   where dp.match_id = p_match and p_map ? dp.steam_id;
  insert into public.steam_links (steam_id, user_id)
    select e.key, (e.value #>> '{}')::uuid from jsonb_each(p_map) e where jsonb_typeof(e.value) <> 'null'
  on conflict (steam_id) do update set user_id = excluded.user_id, updated_at = now();
  perform private.touch(g.id);
end $$;

-- Удалить демку: тот, кто загрузил, или хост. Счёт и опыт матча не трогаем.
create function public.delete_match_demo(p_match uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); md public.match_demos; g public.games;
begin
  select * into md from public.match_demos where match_id = p_match;
  if not found then return; end if;
  g := private.lock_game(md.game_id);
  if md.uploaded_by is distinct from me and g.host_id <> me then
    raise exception 'Удалить демку может тот, кто её загрузил, или хост';
  end if;
  delete from public.match_demos where match_id = p_match;
  perform private.touch(g.id);
end $$;

-- ───────────────────────── Просмотр ─────────────────────────

create function private.demo_json(p_match uuid, p_me uuid, p_host uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('id', m.id, 'n', m.n, 'map', m.map, 'score_a', m.score_a, 'score_b', m.score_b,
    'playedAt', coalesce(md.played_at, m.finished_at), 'by', md.uploaded_by, 'by_name', (select name from public.profiles where id = md.uploaded_by),
    'canDelete', md.uploaded_by = p_me or p_host = p_me, 'rounds', md.rounds,
    'a', jsonb_build_object('name', '', 'score', md.score_a), 'b', jsonb_build_object('name', '', 'score', md.score_b),
    'players', coalesce((select jsonb_agg(dp.data || jsonb_build_object('steam', dp.steam_id, 'name', dp.name, 'team', dp.team, 'user', dp.user_id)
                                          order by dp.team, dp.steam_id)
                           from public.match_demo_players dp where dp.match_id = m.id), '[]'))
  from public.match_demos md join public.matches m on m.id = md.match_id where md.match_id = p_match
$$;

-- Статистика игры: только хост и состав. Средние, рейтинги и приколы считает сайт.
create function public.get_game_stats(p_game uuid) returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games;
begin
  select * into g from public.games where id = p_game;
  if not found then raise exception 'Игра не найдена'; end if;
  if not private.can_view_stats(g.id, me) then raise exception 'Статистику видят только те, кто играл'; end if;
  return jsonb_build_object(
    'canUpload', private.can_upload_stats(g.id, me),
    'matches', coalesce((select jsonb_agg(private.demo_json(md.match_id, me, g.host_id) order by m.n)
                           from public.match_demos md join public.matches m on m.id = md.match_id where md.game_id = g.id), '[]'),
    'people', coalesce((select jsonb_object_agg(x.user_id, private.player_json(x.user_id))
                          from (select distinct dp.user_id from public.match_demo_players dp join public.match_demos md on md.match_id = dp.match_id
                                 where md.game_id = g.id and dp.user_id is not null) x), '{}'));
end $$;

-- «Мой прогресс»: только свои строки из демок, по вечерам. Видит только сам игрок.
create function public.get_my_progress() returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
declare me uuid := private.require_uid();
begin
  return coalesce((select jsonb_agg(x.j order by x.starts_at) from (
    select g.starts_at, jsonb_build_object('code', g.code, 'starts_at', g.starts_at, 'tz', g.tz,
      'matches', jsonb_agg(jsonb_build_object('id', m.id, 'n', m.n, 'map', m.map, 'score_a', m.score_a, 'score_b', m.score_b,
                                              'won', (dp.team = 'a') = (m.score_a > m.score_b),
                                              'p', dp.data || jsonb_build_object('steam', dp.steam_id, 'name', dp.name, 'team', dp.team))
                           order by m.n)) as j
    from public.match_demo_players dp
    join public.matches m on m.id = dp.match_id
    join public.games g on g.id = m.game_id
    where dp.user_id = me and g.status <> 'cancelled'
    group by g.id, g.code, g.starts_at, g.tz) x), '[]');
end $$;

-- get_game дополняется данными о демках: у какого матча есть демка и кто её загрузил,
-- может ли этот человек загружать и смотреть, и (только хосту) кому разрешено загружать.
-- Логика 0013 (me.unbanned, banned) сохранена. Менять дальше — здесь или в get_game_core.
create or replace function public.get_game(p_code text) returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
declare r jsonb; gid uuid; hid uuid; me uuid := auth.uid();
begin
  r := public.get_game_core(p_code);
  if r is null or r -> 'game' is null then return r; end if;
  gid := (r -> 'game' ->> 'id')::uuid;
  hid := (r -> 'game' ->> 'host_id')::uuid;
  if jsonb_typeof(r -> 'me') = 'object' then
    r := jsonb_set(r, '{me,unbanned}', to_jsonb(coalesce((
      select p.unbanned_at is not null and not p.kicked and p.status = 'out'
        from public.participants p where p.game_id = gid and p.user_id = me), false)));
  end if;
  return r || jsonb_build_object(
    'banned', case when me is not null and me = hid then coalesce((
      select jsonb_agg(private.player_json(p.user_id) || jsonb_build_object('kicked_at', p.kicked_at)
                       order by p.kicked_at desc nulls last)
        from public.participants p join public.profiles pr on pr.id = p.user_id and pr.guest_host is null
       where p.game_id = gid and p.kicked), '[]'::jsonb) else '[]'::jsonb end,
    'stats', jsonb_build_object(
      'can_view', private.can_view_stats(gid, me),
      'can_upload', private.can_upload_stats(gid, me),
      'demos', case when private.can_view_stats(gid, me) then coalesce((
        select jsonb_agg(jsonb_build_object('match_id', md.match_id, 'by', md.uploaded_by,
                                            'by_name', (select name from public.profiles where id = md.uploaded_by),
                                            'can_delete', md.uploaded_by = me or hid = me))
          from public.match_demos md where md.game_id = gid), '[]'::jsonb) else '[]'::jsonb end,
      'uploaders', case when me is not null and me = hid then coalesce((
        select jsonb_agg(user_id) from public.game_stat_uploaders where game_id = gid), '[]'::jsonb) else '[]'::jsonb end));
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
