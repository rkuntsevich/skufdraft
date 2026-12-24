-- CS2: честный порядок пиков 1-2-2-2-1 (B→AA→BB→AA→B) вместо строгой очереди B→A→B→A.
--   • раньше первый капитан в каждой паре выбирал раньше соперника, и последний реальный выбор тоже был за ним;
--   • теперь каждый круг разворачивается («змейка»): при 5×5 у одного пики 1, 4, 5, 8, у другого 2, 3, 6, 7;
--   • при неполном составе (4×4, нечётное число) последний выбор всё равно за вторым капитаном.
-- Футбол работает как раньше. Выполняется после 0001–0013.

create or replace function private.turn(g public.games) returns text language plpgsql stable as $$
declare na int; nb int; pool int; first text := coalesce(g.first_pick, 'b');
begin
  if g.discipline = 'football' then return private.fb_turn(g); end if;
  if g.status <> 'draft' then return null; end if;
  select count(*) filter (where team = 'a'), count(*) filter (where team = 'b'), count(*) filter (where team is null)
    into na, nb, pool
    from public.participants where game_id = g.id and status = 'in';
  if na <> nb then return case when na < nb then 'a' else 'b' end; end if;
  -- Поровну — начинается новый круг; капитан уже в команде, поэтому в первом круге na = 1.
  if na = 1 or (na % 2 = 1 and pool > 2) then return first; end if;
  return case first when 'a' then 'b' else 'a' end;
end $$;

revoke all on all functions in schema private from public;

notify pgrst, 'reload schema';
