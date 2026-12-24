-- Демо: 12 друзей и 10 прошедших пятниц, чтобы у карточек был разный опыт.
select setseed(0.42);

do $$
declare
  names  text[]  := array['Рома','Дима','Артём','Саша','Макс','Илья','Влад','Женя','Костя','Паша','Олег','Миша'];
  freq   float[] := array[1, 1, .9, .85, .75, .65, .5, .45, .35, .3, .25, .2];
  skill  float[] := array[.95, .8, .75, .6, .55, .5, .45, .4, .35, .3, .3, .25];
  tnames text[]  := array['Барсы','Без шансов','Тигры','Сова','Эко-раунд','Пятничные','Флешка','Пиксели','Дымы','Раш Б'];
  ids    uuid[];
  uid    uuid;
  picked int[];
  gid    uuid;
  mid    uuid;
  w int; k int; sa float; sb float; win text; day timestamptz;
begin
  for k in 1..12 loop
    insert into auth.users (email, raw_user_meta_data)
    values ('demo' || k || '@example.com', jsonb_build_object('full_name', names[k]))
    returning id into uid;
    ids := ids || uid;
  end loop;

  for w in reverse 10..1 loop
    day := date_trunc('day', now()) - (w * 7 || ' days')::interval + interval '21 hours';
    select array_agg(idx order by r desc) into picked
      from (select idx, random() * freq[idx] r from generate_series(1, 12) idx) s;
    picked := picked[1:10];

    insert into public.games (code, host_id, starts_at, place_mode, place_text, place_status, status,
                              captain_a, captain_b, first_pick, team_a, team_b, reminded)
    values (private.new_code(), ids[1], day, 'fixed', 'Клуб «Бункер»', 'decided', 'finished',
            ids[picked[1]], ids[picked[2]], 'b',
            tnames[1 + (w * 2) % 10], tnames[1 + (w * 2 + 1) % 10], true)
    returning id into gid;

    sa := 0; sb := 0;
    for k in 1..10 loop
      insert into public.participants (game_id, user_id, status, team, pick_no, joined_at)
      values (gid, ids[picked[k]], 'in', case when k % 2 = 1 then 'a' else 'b' end, k,
              day - interval '2 days' + k * interval '1 minute');
      if k % 2 = 1 then sa := sa + skill[picked[k]]; else sb := sb + skill[picked[k]]; end if;
    end loop;

    for k in 1..3 loop
      win := case when random() < sa / (sa + sb) then 'a' else 'b' end;
      insert into public.matches (game_id, n, map, score_a, score_b, finished, finished_at)
      values (gid, k, (private.maps())[1 + floor(random() * 7)::int],
              case when win = 'a' then 13 else 4 + floor(random() * 9)::int end,
              case when win = 'b' then 13 else 4 + floor(random() * 9)::int end,
              true, day + k * interval '40 minutes')
      returning id into mid;
      insert into public.match_players (match_id, user_id, team)
        select mid, user_id, team from public.participants where game_id = gid;
    end loop;
  end loop;

  for k in 1..12 loop perform private.recalc_xp(ids[k]); end loop;
  update public.profiles set stats_role = 'owner' where id = ids[1];
  delete from public.notifications;
end $$;
