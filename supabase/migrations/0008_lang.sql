-- Язык игры: русский или польский. Задаётся по языку сайта хоста при создании, хост может поменять.
-- На нём бот пишет в чат и в личку, на нём открывается ссылка-приглашение.
-- Выполняется после 0001–0007.

alter table public.games add column if not exists lang text not null default 'ru';
alter table public.games drop constraint if exists games_lang_check;
alter table public.games add constraint games_lang_check check (lang in ('ru', 'pl'));

create or replace function public.host_set_lang(p_code text, p_lang text) returns void
language plpgsql security definer set search_path = public, private as $$
declare g public.games; v uuid;
begin
  select id into v from public.games where code = lower(p_code);
  if v is null then raise exception 'Игра не найдена'; end if;
  g := private.lock_game(v);
  perform private.require_host(g);
  if p_lang not in ('ru', 'pl') then raise exception 'Такого языка нет'; end if;
  update public.games set lang = p_lang where id = g.id;
  perform private.touch(g.id);
end $$;

notify pgrst, 'reload schema';
