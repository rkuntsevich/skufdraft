-- Гости: игроки без аккаунта, которых в состав записывает хост («+1» от кого-то из игроков).
-- Выполняется после 0001_init.sql (и в Supabase, и в демо).

-- Профиль гостя не привязан к аккаунту Google, поэтому связь профиля с auth.users убираем
-- и заменяем триггером: удалили аккаунт — удалился профиль.
alter table public.profiles drop constraint if exists profiles_id_fkey;
alter table public.profiles alter column id set default gen_random_uuid();
alter table public.profiles add column if not exists guest_host uuid references public.profiles(id) on delete cascade;
create index if not exists profiles_guest_host_idx on public.profiles (guest_host) where guest_host is not null;

-- Кто привёл гостя в эту игру.
alter table public.participants add column if not exists plus_of uuid references public.profiles(id) on delete set null;

create or replace function private.on_auth_user_deleted() returns trigger language plpgsql security definer
set search_path = public, private as $$
begin
  delete from public.profiles where id = old.id;
  return old;
end $$;
drop trigger if exists on_auth_user_deleted on auth.users;
create trigger on_auth_user_deleted after delete on auth.users
for each row execute function private.on_auth_user_deleted();


-- В карточке игрока — признак гостя.
create or replace function private.player_json(p_user uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('id', pr.id, 'name', pr.name, 'photo', coalesce(pr.photo_url, pr.avatar_url),
                            'has_photo', pr.photo_url is not null, 'xp', pr.xp, 'tier', private.tier(pr.xp),
                            'guest', pr.guest_host is not null)
  from public.profiles pr where pr.id = p_user
$$;

-- Гость не может стать капитаном: у него нет аккаунта, чтобы выбирать игроков.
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

-- Гости не голосуют, их голосов не ждём.
create or replace function private.resolve_captains_if_all_voted(p_game uuid) returns void language plpgsql as $$
begin
  if not exists (
    select 1 from public.participants p join public.profiles pr on pr.id = p.user_id
    where p.game_id = p_game and p.status = 'in' and pr.guest_host is null
      and not exists (select 1 from public.captain_votes v where v.game_id = p_game and v.voter_id = p.user_id)
  ) then
    perform private.resolve_captains(p_game);
  end if;
end $$;

create or replace function public.vote_captains(p_game uuid, p_candidates uuid[]) returns void language plpgsql security definer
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

-- В игре: кто кого привёл; хосту — его гости из прошлых игр.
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

-- Хост записывает гостя: нового (p_name) или уже игравшего у него (p_guest).
create or replace function public.host_add_guest(p_game uuid, p_name text default null, p_guest uuid default null,
                                      p_plus_of uuid default null, p_photo_url text default null)
returns text language plpgsql security definer set search_path = public, private as $$
declare
  me uuid := private.require_uid();
  g public.games;
  v_id uuid := p_guest;
  v_name text := nullif(trim(p_name), '');
  v_plus uuid := p_plus_of;
  p public.participants;
  st text;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status in ('live', 'finished', 'cancelled') then raise exception 'Запись закрыта'; end if;
  if v_name is not null and length(v_name) > 24 then raise exception 'Слишком длинное имя'; end if;

  if v_id is null then
    if v_name is null then raise exception 'Впиши имя гостя'; end if;
    insert into public.profiles (id, name, photo_url, guest_host)
    values (gen_random_uuid(), v_name, p_photo_url, me) returning id into v_id;
  else
    if not exists (select 1 from public.profiles where id = v_id and guest_host = me) then
      raise exception 'Гость не найден';
    end if;
    update public.profiles set name = coalesce(v_name, name), photo_url = coalesce(p_photo_url, photo_url)
      where id = v_id;
  end if;

  if v_plus is not null and not exists (select 1 from public.participants
      where game_id = g.id and user_id = v_plus and status in ('in', 'wait')) then
    v_plus := null;
  end if;

  select * into p from public.participants where game_id = g.id and user_id = v_id;
  if found and p.status in ('in', 'wait') then raise exception 'Этот гость уже записан'; end if;

  if g.status = 'signup' and private.count_in(g.id) < g.max_players then
    st := 'in';
  elsif g.waitlist then
    st := 'wait';
  else
    raise exception 'Мест нет';
  end if;

  insert into public.participants (game_id, user_id, status, joined_at, plus_of)
  values (g.id, v_id, st, clock_timestamp(), v_plus)
  on conflict (game_id, user_id) do update set status = excluded.status, team = null, pick_no = null, kicked = false,
                                               joined_at = excluded.joined_at, plus_of = excluded.plus_of;

  if st = 'in' and private.count_in(g.id) >= g.max_players then
    perform private.start_captains(g.id);
  end if;
  perform private.touch(g.id);
  return st;
end $$;

revoke all on function private.on_auth_user_deleted() from public;

-- Чтобы сайт сразу увидел новые функции.
notify pgrst, 'reload schema';
