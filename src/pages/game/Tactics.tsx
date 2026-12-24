import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import type { GamePlayer, GameState, TacticPos } from '@shared/types.ts';
import { MAPS, captainOf, fmt, mapName, teamName, teamPlayers } from '@shared/domain.ts';
import { PlayerCard } from '../../ui/kit';
import { useAction, useGame } from '../../lib/session';
import { Loading, NotFound, TopBar } from '../../ui/kit';
import { $t } from '@shared/i18n.ts';

// Футбол: схемы под размер команды (ключ — игроков в команде, в схеме — полевые без вратаря).
const FORMATIONS: Record<number, string[]> = {
  3: ['1-1', '2'], 4: ['2-1', '1-2', '1-1-1'], 5: ['2-2', '1-2-1', '2-1-1', '3-1'],
  6: ['2-2-1', '2-1-2', '3-1-1', '1-3-1'], 7: ['2-3-1', '3-2-1', '3-1-2', '2-2-2'],
  8: ['3-3-1', '3-2-2', '2-4-1'], 9: ['3-3-2', '4-3-1'], 10: ['4-3-2', '3-4-2'], 11: ['4-4-2', '4-3-3', '3-5-2'],
};
export const formationsFor = (size: number) => FORMATIONS[size] ?? [];
const POS_ORDER = { gk: 0, df: 1, mf: 2, uni: 3, fw: 4 } as Record<string, number>;

/** Расставить по схеме: вратарь у ворот, дальше по линиям; кто с какой позицией — ближе к своей линии. */
function placeByFormation(f: string, players: GamePlayer[]): TacticPos[] {
  const base = players.filter((p) => !p.sub);
  const sorted = [...base].sort((a, b) => (POS_ORDER[a.pos ?? 'uni'] ?? 3) - (POS_ORDER[b.pos ?? 'uni'] ?? 3));
  const lines = f.split('-').map(Number);
  const out: TacticPos[] = [];
  if (sorted[0]) out.push({ user: sorted[0].id, x: 0.5, y: 0.9 });
  let k = 1;
  lines.forEach((n, li) => {
    const y = lines.length === 1 ? 0.5 : 0.7 - li * (0.46 / (lines.length - 1));
    for (let j = 0; j < n && k < sorted.length; j++, k++) {
      out.push({ user: sorted[k].id, x: (j + 1) / (n + 1), y });
    }
  });
  return out;
}

function Pitch() {
  return (
    <>
      <div className="ln" style={{ left: '3%', right: '3%', top: '2.5%', bottom: '2.5%' }} />
      <div className="ln" style={{ left: '3%', right: '3%', top: '50%', height: 0, borderWidth: '2px 0 0 0' }} />
      <div className="ln" style={{ left: '38%', width: '24%', top: '41%', aspectRatio: '1 / 1', borderRadius: '50%' }} />
      <div className="ln" style={{ left: '26%', width: '48%', top: '2.5%', height: '13%', borderTop: 0 }} />
      <div className="ln" style={{ left: '26%', width: '48%', bottom: '2.5%', height: '13%', borderBottom: 0 }} />
      <div className="goal" style={{ top: 3, background: 'rgba(14,14,14,.5)' }} />
      <div className="goal" style={{ bottom: 3, background: 'var(--ink)' }} />
    </>
  );
}

function pickMaps(s: GameState) {
  const fromMatches = s.matches.map((m) => m.map);
  const voted = [...s.maps].filter((m) => m.votes > 0).sort((a, b) => b.votes - a.votes).map((m) => m.map);
  const withTactics = s.tactics.map((t) => t.map);
  const list = [...new Set([...fromMatches, ...voted.slice(0, 3), ...withTactics])];
  return list.length ? list : ['mirage', 'inferno', 'dust2'];
}

export function Tactics() {
  const { code } = useParams();
  const { state: s, reload } = useGame(code);
  if (s === undefined) return <Loading />;
  if (s === null) return <NotFound />;
  const team = s.me?.status === 'in' ? s.me.team : null;
  if (!team) return <Navigate to={`/g/${s.game.code}`} replace />;
  return <TacticsInner s={s} reload={reload} />;
}

function TacticsInner({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const team = s.me!.team!;
  const fb = g.discipline === 'football';
  const editor = s.me!.captain_team === team && ['draft', 'ready', 'live'].includes(g.status);
  const players = teamPlayers(s, team);
  const maps = useMemo(() => (fb ? ['football'] : pickMaps(s)), [s, fb]);
  const [map, setMap] = useState(maps[0]);
  const [side, setSide] = useState<'ct' | 't' | 'fb'>(fb ? 'fb' : 'ct');
  const saved = s.tactics.find((t) => t.map === map && t.side === side);
  const [positions, setPositions] = useState<TacticPos[]>(saved?.data.positions ?? []);
  const forms = fb ? formationsFor(g.team_size ?? players.filter((p) => !p.sub).length) : [];
  const [formation, setFormation] = useState<string | null>(saved?.data.formation ?? null);
  const [dirty, setDirty] = useState(false);
  const [active, setActive] = useState<string | null>(editor ? players[0]?.id ?? null : null);
  const [more, setMore] = useState(false);
  const { run, busy } = useAction(reload);
  const board = useRef<HTMLDivElement>(null);

  // При смене карты/стороны или если сохранили с другого устройства — подтягиваем сохранённое.
  useEffect(() => {
    if (!dirty) { setPositions(saved?.data.positions ?? []); setFormation(saved?.data.formation ?? null); }
  }, [map, side, saved?.updated_at]); // eslint-disable-line react-hooks/exhaustive-deps

  function applyFormation(f: string) {
    setFormation(f);
    setPositions(placeByFormation(f, players));
    setDirty(true);
  }

  function switchTo(nextMap: string, nextSide: 'ct' | 't' | 'fb') {
    if (dirty && !confirm($t('Изменения не сохранены. Переключиться без сохранения?'))) return;
    setDirty(false);
    setMap(nextMap);
    setSide(nextSide);
    const t = s.tactics.find((x) => x.map === nextMap && x.side === nextSide);
    setPositions(t?.data.positions ?? []);
  }

  function place(e: React.MouseEvent<HTMLDivElement>) {
    if (!editor || !active || !board.current) return;
    const r = board.current.getBoundingClientRect();
    const x = Math.min(0.98, Math.max(0.02, (e.clientX - r.left) / r.width));
    const y = Math.min(0.98, Math.max(0.02, (e.clientY - r.top) / r.height));
    setPositions((cur) => [...cur.filter((p) => p.user !== active), { user: active, x, y, note: cur.find((p) => p.user === active)?.note ?? '' }]);
    setDirty(true);
    const nextFree = players.find((p) => p.id !== active && !positions.some((q) => q.user === p.id));
    if (nextFree) setActive(nextFree.id);
  }

  function setNote(user: string, note: string) {
    setPositions((cur) => cur.map((p) => (p.user === user ? { ...p, note } : p)));
    setDirty(true);
  }

  function remove(user: string) {
    setPositions((cur) => cur.filter((p) => p.user !== user));
    setDirty(true);
  }

  async function save() {
    await run('save_tactics', { p_game: g.id, p_map: map, p_side: side, p_data: fb ? { positions, formation } : { positions } }, $t('Команда видит расстановку'));
    setDirty(false);
  }

  const byId = new Map(players.map((p) => [p.id, p]));
  const mine = positions.find((p) => p.user === s.me!.id);
  const captain = captainOf(s, team);
  const activePos = positions.find((p) => p.user === active);

  return (
    <div className="page tight">
      <TopBar back={`/g/${g.code}`} title={$t('{0} · тактика', [teamName(s, team)])} />

      {fb ? (
        <>
          <h1 className="display" style={{ fontSize: 32, letterSpacing: '-0.05em' }}>{$t('СХЕМА')}{formation && <> <span className="hl">{formation.replace(/-/g, '–')}</span></>}</h1>
          {editor && forms.length > 0 && (
            <div className="pill-row">
              {forms.map((f) => (
                <button key={f} className={`pill${formation === f ? ' on' : ''}`} style={{ fontFamily: 'var(--display)', fontSize: 13 }} onClick={() => applyFormation(f)}>{f.replace(/-/g, '–')}</button>
              ))}
            </div>
          )}
        </>
      ) : (<>
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <h1 className="display" style={{ fontSize: 32, letterSpacing: '-0.05em' }}>{side.toUpperCase()} / {mapName(map).toUpperCase()}</h1>
        <div className="seg-switch" style={{ gridTemplateColumns: 'repeat(2, 48px)', padding: 3 }}>
          <button className={side === 'ct' ? 'on' : ''} style={{ minHeight: 32, fontFamily: 'var(--display)', fontSize: 11 }} onClick={() => switchTo(map, 'ct')}>CT</button>
          <button className={side === 't' ? 'on' : ''} style={{ minHeight: 32, fontFamily: 'var(--display)', fontSize: 11 }} onClick={() => switchTo(map, 't')}>T</button>
        </div>
      </div>

      <div className="row wrap" style={{ gap: 6 }}>
        {maps.map((m) => (
          <button key={m} className="btn-plain" style={{ minHeight: 36, padding: '0 12px', fontFamily: 'var(--display)', fontSize: 11, ...(m === map ? { background: 'var(--ink)', color: 'var(--lime)' } : {}) }}
            onClick={() => switchTo(m, side)}>{mapName(m).toUpperCase()}</button>
        ))}
        {editor && (more ? (
          <select className="btn-plain" style={{ minHeight: 36, padding: '0 10px', fontSize: 12 }} aria-label={$t('Другая карта')} value=""
            onChange={(e) => { if (e.target.value) { switchTo(e.target.value, side); setMore(false); } }}>
            <option value="">{$t('Карта…')}</option>
            {MAPS.filter((m) => !maps.includes(m.id)).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        ) : <button className="btn-plain" style={{ minHeight: 36, padding: '0 12px', fontSize: 12, borderStyle: 'dashed' }} onClick={() => setMore(true)}>{$t('+ карта')}</button>)}
      </div>
      </>)}

      <div ref={board} className={`board${fb ? ' pitch' : ''}`} onClick={place} role={editor ? 'application' : 'img'}
        aria-label={editor ? (fb ? $t('Поле: нажми, чтобы поставить выбранного игрока') : $t('Карта: нажми, чтобы поставить выбранного игрока')) : (fb ? $t('Расстановка на поле') : $t('Расстановка на {0}', [mapName(map)]))}>
        {fb ? <Pitch /> : <img className="radar" src={`/maps/${map}.webp`} alt="" draggable={false} />}
        {positions.map((p) => {
          const pl = byId.get(p.user);
          if (!pl) return null;
          const me = p.user === s.me!.id;
          return (
            <div key={p.user} className={`tcard${p.user === active ? ' active' : ''}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
              <PlayerCard p={me && !editor ? { ...pl, name: $t('Ты') } : pl} w={50} ring={me} />
            </div>
          );
        })}
        {editor && active && !activePos && <div className="hint">{$t('Нажми на карту — поставим')} {byId.get(active)?.name}</div>}
        {!editor && positions.length === 0 && <div className="hint">{fb ? $t('Капитан ещё не расставил команду') : $t('Капитан ещё не расставил команду на этой карте')}</div>}
      </div>

      {editor ? (
        <>
          <div className="col" style={{ gap: 8 }}>
            <div className="label">{fb ? $t('ВЫБЕРИ СХЕМУ ИЛИ ИГРОКА, ПОТОМ ТОЧКУ НА ПОЛЕ') : $t('ВЫБЕРИ ИГРОКА, ПОТОМ ТОЧКУ НА КАРТЕ')}</div>
            <div className="row wrap" style={{ gap: 6 }}>
              {players.map((p) => {
                const on = p.id === active;
                const placed = positions.some((q) => q.user === p.id);
                return (
                  <button key={p.id} aria-pressed={on} onClick={() => setActive(p.id)} className="btn-plain"
                    style={{ flex: fb ? '1 1 22%' : 1, minHeight: 48, padding: 0, fontSize: 13, position: 'relative', borderStyle: p.sub ? 'dashed' : 'solid',
                             background: on ? 'var(--ink)' : 'var(--white)', color: on ? 'var(--lime)' : 'var(--ink)' }}>
                    <span className="nowrap" style={{ padding: '0 4px' }}>{p.name}</span>
                    {placed && !on && <span style={{ position: 'absolute', top: -4, right: -2, width: 12, height: 12, borderRadius: '50%', background: 'var(--lime)', border: '2px solid var(--ink)' }} />}
                  </button>
                );
              })}
            </div>
          </div>
          {activePos && (
            <div className="row" style={{ gap: 8 }}>
              <input className="input" style={{ minHeight: 48 }} placeholder={fb ? $t('Задача для {0}: «не уходит из защиты»', [byId.get(active!)?.name]) : $t('Задача для {0}: «держит длинный»', [byId.get(active!)?.name])} maxLength={80}
                value={activePos.note ?? ''} onChange={(e) => setNote(active!, e.target.value)} aria-label={$t('Задача игрока')} />
              <button className="btn-text" onClick={() => remove(active!)}>{$t('Убрать')}</button>
            </div>
          )}
          <div className="grid2 push" style={{ gridTemplateColumns: 'auto minmax(0,1fr)', gap: 8, position: 'sticky', bottom: 12 }}>
            <Link to={`/g/${g.code}`} className="btn-plain" style={{ background: 'var(--bg)' }}>{$t('Назад')}</Link>
            <button className="btn btn-lime" style={{ fontSize: 13 }} disabled={busy || !dirty} onClick={save}>{dirty ? $t('Показать команде') : $t('Сохранено')}</button>
          </div>
        </>
      ) : (
        <>
          <div className="dark col" style={{ gap: 4, padding: '12px 14px', borderRadius: 16 }}>
            <span className="xs b" style={{ color: 'var(--lime)' }}>{$t('ТВОЯ ПОЗИЦИЯ')}</span>
            <span style={{ fontSize: 15, color: '#E6E6E6', lineHeight: 1.4 }}>
              {mine ? (mine.note || (fb ? $t('Место на поле, без пояснений — уточни у капитана.') : $t('Точка на карте, без пояснений — уточни у капитана.'))) : (fb ? $t('Тебе пока не назначили место на поле.') : $t('На этой карте тебе пока не назначили точку.'))}
            </span>
          </div>
          <div className="col" style={{ gap: 0 }}>
            {positions.filter((p) => p.note && p.user !== s.me!.id).map((p) => (
              <div key={p.user} className="list-row" style={{ minHeight: 36 }}>
                <span className="b" style={{ width: 64, fontSize: 14 }}>{byId.get(p.user)?.name}</span>
                <span className="small nowrap grow" style={{ color: '#3A3A3A' }}>{p.note}</span>
              </div>
            ))}
          </div>
          <div className="xs b muted center push" style={{ fontWeight: 600 }}>
            {saved ? $t('Обновлено {0} · ', [fmt(saved.updated_at, g.tz, 'datetime')]) : ''}{$t('расставляет')} {captain?.name} {$t('· соперники не видят')}
          </div>
        </>
      )}
    </div>
  );
}
