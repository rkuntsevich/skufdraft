-- Игру можно привязать только к групповому чату, не к личке с ботом.
create or replace function public.bot_link(p_token text, p_chat_id bigint, p_title text) returns jsonb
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

-- Отвязать игры, которые по ошибке привязались к личке.
update public.games g set tg_chat_title = null, rev = rev + 1
  from private.game_secrets s where s.game_id = g.id and s.tg_chat_id > 0;
update private.game_secrets set tg_chat_id = null where tg_chat_id > 0;
