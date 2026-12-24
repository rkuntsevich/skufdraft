-- Хост снимает бан: исключённый игрок снова может записаться на эту игру.
-- В состав он сам не возвращается — записывается по ссылке, как все (или в лист ожидания).

alter table public.participants add column if not exists kicked_at timestamptz;
alter table public.participants add column if not exists unbanned_at timestamptz;

-- Время исключения ставится само при любом кике; плашка «запись снова открыта» пропадает,
-- как только игрок снова записался.
create or replace function private.participants_kick_marks() returns trigger language plpgsql as $$
begin
  if new.kicked and not coalesce(old.kicked, false) then
    new.kicked_at := now();
    new.unbanned_at := null;
  end if;
  if new.status in ('in', 'wait') and old.status = 'out' then
    new.unbanned_at := null;
  end if;
  return new;
end $$;

drop trigger if exists participants_kick_marks on public.participants;
create trigger participants_kick_marks before update on public.participants
  for each row execute function private.participants_kick_marks();

create or replace function public.host_unban(p_game uuid, p_user uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games; v_name text;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if g.status in ('finished', 'cancelled') then raise exception 'Игра уже закончилась'; end if;
  update public.participants set kicked = false, unbanned_at = now()
   where game_id = g.id and user_id = p_user and kicked;
  if not found then raise exception 'Этот игрок не исключён'; end if;
  select name into v_name from public.profiles where id = p_user;
  perform private.notify(g.id, 'unbanned', p_user);                                        -- в личку игроку
  perform private.notify(g.id, 'unbanned_chat', null, jsonb_build_object('name', v_name));  -- в чат игры
  perform private.touch(g.id);
end $$;

-- get_game дополняется двумя полями: me.unbanned (для плашки у игрока) и banned (список
-- исключённых, только для хоста). Основная функция переименована в get_game_core;
-- если когда-нибудь понадобится менять get_game — меняй get_game_core.
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'public' and p.proname = 'get_game_core') then
    alter function public.get_game(text) rename to get_game_core;
  end if;
end $$;
revoke all on function public.get_game_core(text) from public, anon, authenticated;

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
  return r || jsonb_build_object('banned', case when me is not null and me = hid then coalesce((
    select jsonb_agg(private.player_json(p.user_id) || jsonb_build_object('kicked_at', p.kicked_at)
                     order by p.kicked_at desc nulls last)
      from public.participants p join public.profiles pr on pr.id = p.user_id and pr.guest_host is null
     where p.game_id = gid and p.kicked), '[]'::jsonb) else '[]'::jsonb end);
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
