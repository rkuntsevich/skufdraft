-- Статистика матчей CS2 из демок. Демку разбирает браузер, сюда приходят только посчитанные числа.
-- Если демки уже нет — из файла .har страницы матча: тогда счётчики лежат в x, без разбивки по сторонам.
-- Статистика общая для сайта и живёт отдельно от игр: счёт игр и опыт она не меняет.

-- owner раздаёт права, uploader загружает матчи; у остальных null — только смотрят.
-- Первого владельца назначают вручную (см. README).
alter table public.profiles add column if not exists stats_role text check (stats_role in ('owner', 'uploader'));
-- Игрок из статистики = человек на сайте. Привязывает owner или uploader.
alter table public.profiles add column if not exists steam_id text;
create unique index if not exists profiles_steam_idx on public.profiles (steam_id) where steam_id is not null;

create table public.demo_matches (
  id         uuid primary key default gen_random_uuid(),
  source     text not null unique,              -- «cybershoke:<номер матча>»
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  played_at  timestamptz not null,
  map        text not null,
  name_a     text not null,
  name_b     text not null,
  score_a    int not null check (score_a between 0 and 200),
  score_b    int not null check (score_b between 0 and 200),
  rounds     jsonb not null
);

create table public.demo_players (
  demo_id  uuid not null references public.demo_matches(id) on delete cascade,
  steam_id text not null check (steam_id ~ '^\d{17}$'),
  name     text not null,
  team     text not null check (team in ('a', 'b')),
  data     jsonb not null,
  primary key (demo_id, steam_id)
);
create index on public.demo_players (steam_id);

-- Как и остальные таблицы: читать и писать можно только через функции.
alter table public.demo_matches enable row level security;
alter table public.demo_players enable row level security;

create function private.require_stats(p_owner boolean default false) returns uuid language plpgsql stable as $$
declare me uuid := private.require_uid(); r text;
begin
  select stats_role into r from public.profiles where id = me;
  if r is null then raise exception 'Нет прав на загрузку статистики'; end if;
  if p_owner and r <> 'owner' then raise exception 'Это может сделать только владелец'; end if;
  return me;
end $$;

-- Сумма счётчика игрока за весь матч.
create function private.demo_sum(d jsonb, k text) returns numeric language sql immutable as $$
  select coalesce((d->'t'->>k)::numeric, 0) + coalesce((d->'ct'->>k)::numeric, 0) + coalesce((d->'x'->>k)::numeric, 0)
$$;

-- Объект «ключ → число»: одна битая запись не должна ломать страницу всем.
-- constructor и __proto__ — служебные имена JavaScript, такими ключами счётчики быть не могут.
create function private.all_numbers(d jsonb) returns boolean language sql immutable as $$
  select coalesce(jsonb_typeof(d) = 'object', false)
    and not exists (select 1 from jsonb_each(case when jsonb_typeof(d) = 'object' then d else '{}' end)
                    where jsonb_typeof(value) <> 'number' or key !~ '^[a-z0-9][a-z0-9_]{0,39}$' or key = 'constructor')
$$;

-- Загрузить матч. Повтор узнаём по номеру матча, а если файл переименован — по содержимому.
-- Демка заменяет тот же матч, загруженный без демки: в ней больше данных.
create function public.import_demo(p_demo jsonb) returns uuid language plpgsql security definer
set search_path = public, private as $$
declare
  me uuid := private.require_stats();
  v uuid; ps jsonb := p_demo->'players'; old uuid; author uuid; same boolean; sa int; sb int;
begin
  if octet_length(p_demo::text) > 300000
     or coalesce(p_demo->>'source', '') !~ '^(cybershoke|file):.{1,200}$'
     or coalesce(p_demo->>'map', '') !~ '^[a-z0-9][a-z0-9_]{1,39}$' or p_demo->>'map' = 'constructor'
     or jsonb_typeof(p_demo->'rounds') is distinct from 'array'
     or jsonb_typeof(ps) is distinct from 'array' then
    raise exception 'Не получилось прочитать статистику из демки';
  end if;
  if jsonb_array_length(ps) not between 2 and 20
     or exists (select 1 from jsonb_array_elements(ps) p
                where not (private.all_numbers(p->'t') and private.all_numbers(p->'ct') and private.all_numbers(coalesce(p->'x', '{}'))
                  and private.all_numbers(p->'f') and private.all_numbers(p->'vs') and private.all_numbers(p->'tk') and private.all_numbers(p->'tb')
                  and jsonb_typeof(p->'w') is not distinct from 'object'))
     or exists (select 1 from jsonb_array_elements(ps) p, jsonb_each(case when jsonb_typeof(p->'w') = 'object' then p->'w' else '{}' end) w
                where not (w.key ~ '^[a-z0-9][a-z0-9_]{0,39}$' and w.key <> 'constructor' and private.all_numbers(w.value) and w.value ?& array['s', 'h', 'hh', 'd', 'k', 'hk']))
     or exists (select 1 from jsonb_array_elements(p_demo->'rounds') r
                where not (coalesce(r->>'w', '') in ('t', 'ct') and coalesce(r->>'by', '') in ('a', 'b')
                  and coalesce(jsonb_typeof(r->'why') = 'string' and r->>'why' ~ '^\d{0,3}$', false)
                  and coalesce(jsonb_typeof(r->'alive') = 'number', false))) then
    raise exception 'Не получилось прочитать статистику из демки';
  end if;
  sa := (p_demo->'a'->>'score')::int;
  sb := (p_demo->'b'->>'score')::int;

  lock table public.demo_matches in share row exclusive mode; -- двое могут загружать один матч одновременно
  -- Тот же матч: тот же номер или та же карта и счёт, и минимум у 80% игроков те же убийства и смерти.
  select d.id, d.created_by, c.same into old, author, same
  from public.demo_matches d, lateral (select
      d.map = p_demo->>'map' and least(d.score_a, d.score_b) = least(sa, sb) and greatest(d.score_a, d.score_b) = greatest(sa, sb)
      and 5 * (select count(*) from jsonb_array_elements(ps) p join public.demo_players dp on dp.demo_id = d.id and dp.steam_id = p->>'steam'
               where private.demo_sum(dp.data, 'k') = private.demo_sum(p, 'k') and private.demo_sum(dp.data, 'd') = private.demo_sum(p, 'd'))
          >= 4 * greatest(jsonb_array_length(ps), (select count(*) from public.demo_players where demo_id = d.id)) as same) c
  where d.source = p_demo->>'source' or c.same
  order by d.source = p_demo->>'source' desc limit 1;
  if old is not null then
    -- Чужой матч с другими числами под тем же номером подменить нельзя: это может только автор или владелец.
    if exists (select 1 from jsonb_array_elements(ps) p where p ? 'x')
       or not exists (select 1 from public.demo_players where demo_id = old and data ? 'x')
       or not (same or author is not distinct from me or (select stats_role from public.profiles where id = me) = 'owner') then
      raise exception 'Этот матч уже загружен';
    end if;
    delete from public.demo_matches where id = old;
  end if;

  insert into public.demo_matches (id, source, created_by, played_at, map, name_a, name_b, score_a, score_b, rounds)
  values (coalesce(old, gen_random_uuid()), p_demo->>'source', case when old is null then me else author end, least((p_demo->>'playedAt')::timestamptz, now()), p_demo->>'map',
          left(coalesce(p_demo->'a'->>'name', ''), 64), left(coalesce(p_demo->'b'->>'name', ''), 64), sa, sb, p_demo->'rounds')
  returning id into v;
  insert into public.demo_players (demo_id, steam_id, name, team, data)
    select v, p->>'steam', left(p->>'name', 64), p->>'team', p - 'steam' - 'name' - 'team'
    from jsonb_array_elements(ps) p;
  return v;
end $$;

-- Удалить матч: uploader — свой, owner — любой.
create function public.delete_demo(p_demo uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_stats();
begin
  delete from public.demo_matches where id = p_demo
    and (created_by = me or (select stats_role from public.profiles where id = me) = 'owner');
  if not found then raise exception 'Удалить может тот, кто загрузил, или владелец'; end if;
end $$;

-- Связать игрока из статистики с человеком на сайте; p_user = null — отвязать.
create function public.link_steam(p_steam text, p_user uuid) returns void language plpgsql security definer
set search_path = public, private as $$
begin
  perform private.require_stats();
  if not exists (select 1 from public.demo_players where steam_id = p_steam)
     or (p_user is not null and not exists (select 1 from public.profiles where id = p_user and guest_host is null)) then
    raise exception 'Такого игрока нет';
  end if;
  update public.profiles set steam_id = null where steam_id = p_steam and id is distinct from p_user;
  update public.profiles set steam_id = p_steam where id = p_user;
end $$;

-- Дать или забрать право загружать.
create function public.set_stats_uploader(p_user uuid, p_on boolean) returns void language plpgsql security definer
set search_path = public, private as $$
begin
  perform private.require_stats(true);
  update public.profiles set stats_role = case when p_on then 'uploader' end
    where id = p_user and guest_host is null and stats_role is distinct from 'owner';
  if not found then raise exception 'Такого игрока нет'; end if;
end $$;

-- Страница прав: все, кто хоть раз вошёл. Почта — чтобы не перепутать тёзок, видит её только владелец.
create function public.get_stats_access() returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
begin
  perform private.require_stats(true);
  return (select jsonb_agg(jsonb_build_object('id', pr.id, 'name', pr.name, 'photo', coalesce(pr.photo_url, pr.avatar_url), 'tier', private.tier(pr.xp),
      'email', u.email, 'joined', pr.created_at, 'role', pr.stats_role,
      'nick', (select dp.name from public.demo_players dp join public.demo_matches d on d.id = dp.demo_id
               where dp.steam_id = pr.steam_id order by d.played_at desc limit 1)) order by lower(pr.name), pr.id)
    from public.profiles pr left join auth.users u on u.id = pr.id where pr.guest_host is null);
end $$;

-- Вся статистика — любому, кто вошёл. Средние, рейтинги и курьёзы считает сайт.
-- shortcut: отдаём все матчи целиком (~10 КБ на матч); после нескольких сотен — считать суммы здесь.
create function public.get_stats() returns jsonb language plpgsql stable security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); r text; my text;
begin
  select stats_role, steam_id into r, my from public.profiles where id = me;
  return jsonb_build_object(
    'me', my,
    'role', r,
    'matches', coalesce((select jsonb_agg(jsonb_build_object(
        'id', d.id, 'map', d.map, 'playedAt', d.played_at, 'canDelete', r is not null and (r = 'owner' or d.created_by is not distinct from me),
        'by', (select name from public.profiles where id = d.created_by), 'addedAt', d.created_at,
        'a', jsonb_build_object('name', d.name_a, 'score', d.score_a),
        'b', jsonb_build_object('name', d.name_b, 'score', d.score_b), 'rounds', d.rounds,
        'players', (select jsonb_agg(dp.data || jsonb_build_object('steam', dp.steam_id, 'name', dp.name, 'team', dp.team)
                                     order by dp.steam_id) from public.demo_players dp where dp.demo_id = d.id)
      ) order by d.played_at desc) from public.demo_matches d), '[]'),
    'people', coalesce((select jsonb_object_agg(pr.steam_id, private.player_json(pr.id)) from public.profiles pr
      where pr.steam_id is not null), '{}'),
    -- список людей сайта нужен только тем, кто связывает игроков
    'users', case when r is not null then (select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'steam', steam_id) order by lower(name), id)
      from public.profiles where guest_host is null) end);
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
