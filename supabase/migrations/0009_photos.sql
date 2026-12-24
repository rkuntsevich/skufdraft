-- Фото на карточке — своё для каждой дисциплины (CS2 — photo_url, футбол — photo_fb).
-- Хост может поставить фото любому игроку своей игры: оно сохраняется в профиль игрока
-- для дисциплины этой игры. Игрок потом может его поменять — остаётся последнее изменение.
-- Если футбольного фото нет, на футбольной карточке показывается фото из CS2.
-- Выполняется после 0001–0008.

alter table public.profiles add column if not exists photo_fb text;

create or replace function private.player_json(p_user uuid) returns jsonb language sql stable as $$
  select jsonb_build_object('id', pr.id, 'name', pr.name, 'photo', coalesce(pr.photo_url, pr.avatar_url),
                            'has_photo', pr.photo_url is not null,
                            'photo_fb', coalesce(pr.photo_fb, pr.photo_url, pr.avatar_url),
                            'has_photo_fb', pr.photo_fb is not null,
                            'xp', pr.xp, 'tier', private.tier(pr.xp),
                            'xp_fb', pr.xp_fb, 'tier_fb', private.tier(pr.xp_fb),
                            'pos', case when 'uni' = any(pr.positions) then 'uni' else pr.positions[1] end,
                            'positions', to_jsonb(pr.positions),
                            'guest', pr.guest_host is not null)
  from public.profiles pr where pr.id = p_user
$$;

create or replace function private.check_photo_url(p_url text) returns void language plpgsql immutable as $$
begin
  if p_url is null or not (p_url ~ '^https?://' or p_url ~ '^data:image/') then
    raise exception 'Не получилось сохранить фото';
  end if;
end $$;

-- Своё фото для дисциплины (cs2 или football). p_clear — убрать.
create or replace function public.set_photo(p_sport text, p_url text default null, p_clear boolean default false) returns void
language plpgsql security definer set search_path = public, private as $$
declare me uuid := private.require_uid();
begin
  if not p_clear then perform private.check_photo_url(p_url); end if;
  if p_sport = 'football' then
    update public.profiles set photo_fb = case when p_clear then null else p_url end where id = me;
  else
    update public.profiles set photo_url = case when p_clear then null else p_url end where id = me;
  end if;
end $$;

-- Хост ставит фото игроку своей игры — в профиль игрока, для дисциплины игры.
create or replace function public.host_set_photo(p_game uuid, p_user uuid, p_url text default null, p_clear boolean default false) returns void
language plpgsql security definer set search_path = public, private as $$
declare g public.games;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if not exists (select 1 from public.participants where game_id = g.id and user_id = p_user) then
    raise exception 'Этого игрока нет в игре';
  end if;
  if not p_clear then perform private.check_photo_url(p_url); end if;
  if g.discipline = 'football' then
    update public.profiles set photo_fb = case when p_clear then null else p_url end where id = p_user;
  else
    update public.profiles set photo_url = case when p_clear then null else p_url end where id = p_user;
  end if;
  perform private.touch(g.id);
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
