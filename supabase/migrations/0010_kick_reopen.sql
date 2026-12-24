-- Правки:
--   • капитан может менять название команды и после драфта — до конца игры;
--   • хост исключает игрока после закрытия записи (выборы капитанов, драфт, команды готовы) —
--     игра откатывается: первый из листа ожидания встаёт на освободившееся место;
--     состав снова полный → выборы капитанов начинаются заново, иначе — снова запись.
--     Когда наберётся полный состав, выборы капитанов запустятся сами.
--     Если матчи уже начались (есть хотя бы один матч) — как раньше: команда без игрока, хост ставит замену.
-- Выполняется после 0001–0009.

-- Сбросить капитанов, драфт и составы и вернуть игру в запись. Голоса за место и карты остаются.
create or replace function private.reopen_signup(p_game uuid) returns void language plpgsql as $$
begin
  delete from public.captain_votes where game_id = p_game;
  delete from public.tactics where game_id = p_game;
  update public.participants set team = null, pick_no = null, sub = false where game_id = p_game;
  update public.games set
    status = 'signup', captain_tie = false,
    captain_a = null, captain_b = null, captain_c = null, captain_d = null,
    captain_deadline = null, draft_deadline = null, first_pick = null, pick_order = null,
    team_a = null, team_b = null, team_c = null, team_d = null,
    team_count = null, team_size = null
  where id = p_game;
end $$;

create or replace function public.host_kick(p_game uuid, p_user uuid) returns void language plpgsql security definer
set search_path = public, private as $$
declare g public.games; p public.participants;
begin
  g := private.lock_game(p_game);
  perform private.require_host(g);
  if p_user = g.host_id then raise exception 'Нельзя исключить себя'; end if;
  select * into p from public.participants where game_id = g.id and user_id = p_user;

  if found and p.status = 'in' and (g.status in ('captains', 'draft', 'ready')
      or (g.status = 'live' and not exists (select 1 from public.matches where game_id = g.id))) then
    delete from public.captain_votes where game_id = g.id and (voter_id = p_user or candidate_id = p_user);
    delete from public.place_votes where game_id = g.id and user_id = p_user;
    delete from public.map_votes where game_id = g.id and user_id = p_user;
    update public.participants set status = 'out', kicked = true, team = null, pick_no = null, sub = false
      where game_id = g.id and user_id = p_user;
    perform private.reopen_signup(g.id);
    perform private.promote_waitlist(g.id);
    if private.count_in(g.id) >= g.max_players then
      perform private.start_captains(g.id);
    end if;
  else
    perform private.drop_player(g.id, p_user, true);
  end if;

  perform private.notify(g.id, 'kicked', p_user);
  perform private.touch(g.id);
end $$;

-- Название команды: капитан меняет во время драфта и после — пока игра не закончилась.
create or replace function public.set_team_name(p_game uuid, p_name text) returns void language plpgsql security definer
set search_path = public, private as $$
declare me uuid := private.require_uid(); g public.games; v text := nullif(trim(p_name), '');
begin
  g := private.lock_game(p_game);
  if g.discipline = 'football' then raise exception 'В футболе команды называются по цвету манишек'; end if;
  if g.status not in ('draft', 'ready', 'live') then raise exception 'Название уже не поменять — игра закончилась'; end if;
  if v is not null and length(v) > 20 then raise exception 'Слишком длинное название'; end if;
  if me = g.captain_a then update public.games set team_a = v where id = g.id;
  elsif me = g.captain_b then update public.games set team_b = v where id = g.id;
  else raise exception 'Название меняет капитан'; end if;
  perform private.touch(g.id);
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
