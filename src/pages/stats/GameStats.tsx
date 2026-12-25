// Статистика игры: «Весь вечер» или один матч (?m=N), вкладки Игроки / Дуэли / Оружие / Приколы.
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { GameState, Player } from '@shared/types.ts';
import { mapName, teamName } from '@shared/domain.ts';
import { useAction, useGame } from '../../lib/session';
import { Loading, NotFound, PlayerCard, Sheet } from '../../ui/kit';
import { IconUpload } from '../../ui/icons';
import { Bars, StatTable, type Col as TCol } from '../../ui/charts';
import { adr, enoughShots, groupWeapons, n, rating, weaponLines, weaponName, weaponPicks, type Side } from '../../lib/stats';
import { duels } from '../../lib/fun';
import type { Counters } from '../../lib/statsTypes';
import {
  VIEWS, f2, friendlyFire, int, matchTitle, mvpOf, players, records, titles,
  type EveningPlayer, type GMatch, type GameStatsData,
} from '../../lib/gameStats';
import { useGameStats } from './useGameStats';
import { Pills, RankTable, Rounds, Scope, StatsHead, dayShort } from './bits';
import { $t, plural } from '@shared/i18n.ts';

type Tab = 'players' | 'duels' | 'weapons' | 'fun';
const tabs = () => [['players', $t('Игроки')], ['duels', $t('Дуэли')], ['weapons', $t('Оружие')], ['fun', $t('Приколы')]] as const;
export const sides = () => [['all', $t('Весь')], ['t', $t('за T')], ['ct', $t('за CT')]] as const;

export function useStatsPage() {
  const { code } = useParams();
  const { state: s, reload } = useGame(code);
  const st = useGameStats(s?.game.id, s?.game.rev, !!s?.stats?.can_view);
  return { s, st, reload };
}

export function StatsGuard({ s, st, children }: { s: GameState | null | undefined; st: ReturnType<typeof useGameStats>; children: (s: GameState, d: GameStatsData) => React.ReactNode }) {
  if (s === undefined) return <Loading />;
  if (s === null) return <NotFound />;
  if (s.game.discipline !== 'cs2') return <NotFound text={$t('Статистика есть только для CS2')} />;
  if (!s.stats?.can_view) return (
    <div className="page tight">
      <StatsHead kicker={`${$t('СТАТИСТИКА ·')} ${dayShort(s)}`} back={`/g/${s.game.code}`} title={$t('ТОЛЬКО ДЛЯ СВОИХ')} />
      <p className="lede">{$t('Статистику игры видят только те, кто играл, и хост.')}</p>
      <Link to={`/g/${s.game.code}`} className="btn-plain">{$t('Назад к игре')}</Link>
    </div>
  );
  if (!st.data) return st.error ? <NotFound text={st.error} /> : <Loading />;
  if (!st.data.matches.length) return (
    <div className="page tight">
      <StatsHead kicker={`${$t('СТАТИСТИКА ·')} ${dayShort(s)}`} back={`/g/${s.game.code}`} title={$t('ПОКА ПУСТО')} />
      <p className="lede">{$t('Статистика появится, когда загрузят демку хотя бы одного матча.')}</p>
      {s.stats.can_upload && <Link to={`/g/${s.game.code}/demos`} className="btn btn-lime cta"><IconUpload size={16} /> {$t('Загрузить демки')}</Link>}
    </div>
  );
  return <>{children(s, st.data)}</>;
}

export function GameStats() {
  const { s, st, reload } = useStatsPage();
  return <StatsGuard s={s} st={st}>{(s, d) => <Inner s={s} d={d} reload={async () => { await st.reload(); await reload(); }} />}</StatsGuard>;
}

function Inner({ s, d, reload }: { s: GameState; d: GameStatsData; reload: () => Promise<unknown> }) {
  const g = s.game;
  const [q, setQ] = useSearchParams();
  const nav = useNavigate();
  const mN = Number(q.get('m')) || null;
  const match = mN ? d.matches.find((m) => m.n === mN) ?? null : null;
  const tab = (tabs().find(([id]) => id === q.get('tab'))?.[0] ?? 'players') as Tab;
  const scope = match ? [match] : d.matches;
  const ps = useMemo(() => players(match ? [match] : d.matches, d.people), [match, d]);
  const set = (k: string, v: string | null) => { const x = new URLSearchParams(q); if (v === null) x.delete(k); else x.set(k, v); setQ(x, { replace: true }); };
  const done = s.matches.filter((m) => m.finished).length;
  const base = `/g/${g.code}`;
  const pageQ = (key: string) => `${base}/stats/p/${encodeURIComponent(key)}${match ? `?m=${match.n}` : ''}`;

  return (
    <div className="page tight">
      <StatsHead kicker={match ? `${$t('МАТЧ {0}', [match.n])} · ${dayShort(s)}` : `${$t('СТАТИСТИКА ·')} ${dayShort(s)}`}
        right={$t('ДЕМКИ {0} ИЗ {1}', [d.matches.length, done])} back={base}
        title={match ? mapName(match.map).toUpperCase() : $t('ВЕСЬ ВЕЧЕР')} score={match ? `${match.score_a}:${match.score_b}` : undefined} />
      <Scope matches={d.matches} cur={match?.n ?? null} onPick={(x) => set('m', x === null ? null : String(x))} />
      {match ? <Rounds rounds={match.rounds} teamA={teamName(s, 'a')} teamB={teamName(s, 'b')} /> : <MvpCard ps={ps} people={d.people} to={pageQ} />}

      <div className="seg-switch n4" role="group" aria-label={$t('Разделы')}>
        {tabs().map(([id, name]) => <button key={id} className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => set('tab', id === 'players' ? null : id)}>{name}</button>)}
      </div>

      {tab === 'players' && <PlayersTab s={s} ps={ps} scope={scope} match={match} to={pageQ} />}
      {tab === 'duels' && <DuelsTab ps={ps} />}
      {tab === 'weapons' && <WeaponsTab ps={ps} />}
      {tab === 'fun' && <FunTab ps={ps} scope={scope} />}

      {match && (d.canUpload || match.canDelete) && <MatchTools s={s} m={match} d={d} reload={reload} onDeleted={() => nav(`${base}/stats`, { replace: true })} />}
    </div>
  );
}

function MvpCard({ ps, people, to }: { ps: Map<string, EveningPlayer>; people: Record<string, Player>; to: (k: string) => string }) {
  const best = mvpOf(ps.values());
  if (!best) return null;
  const p = best.person ?? (best.steam.startsWith('u:') ? people[best.steam.slice(2)] : undefined);
  return (
    <Link to={to(best.steam)} className="dark row" style={{ gap: 14, padding: 14, borderRadius: 22, textDecoration: 'none', color: 'var(--white)' }}>
      {p ? <PlayerCard p={p} w={64} nameBar /> : <span className="mvp-blank" />}
      <span className="col min0" style={{ gap: 4 }}>
        <span className="win-chip" style={{ alignSelf: 'flex-start', fontSize: 11 }}>{$t('MVP ВЕЧЕРА')}</span>
        <span className="u9" style={{ fontSize: 30, lineHeight: 1 }}>{f2(rating(best.all))}</span>
        <span className="small" style={{ color: '#E6E6E6' }}>{best.name} · {$t('рейтинг · {0} убийств · {1} урона за раунд', [n(best.all, 'k'), int(adr(best.all))])}</span>
      </span>
    </Link>
  );
}

type Row = { s: EveningPlayer; c: Counters };
const tcols = (view: string): TCol<Row>[] => (VIEWS.find((v) => v.id === view) ?? VIEWS[0]).cols().map((c) => ({ ...c, get: (r: Row) => c.get(r.c) }));

function PlayersTab({ s, ps, scope, match, to }: { s: GameState; ps: Map<string, EveningPlayer>; scope: GMatch[]; match: GMatch | null; to: (k: string) => string }) {
  const [view, setView] = useState('main');
  const [side, setSide] = useState<Side>('all');
  const list = [...ps.values()].sort((a, b) => rating(b.all) - rating(a.all));
  const partial = scope.some((m) => m.players.some((p) => p.x));
  const rows: Row[] = list.map((x) => ({ s: x, c: side === 'all' ? x.all : x[side] }));
  const cols = tcols(view).filter((c) => !partial || c.key !== 'first');
  const rounds = scope.reduce((a, m) => a + m.rounds.length, 0);
  const name = (r: Row) => <Link to={to(r.s.steam)} style={{ textDecoration: 'none' }}>{r.s.name}</Link>;
  const vName = (VIEWS.find((v) => v.id === view) ?? VIEWS[0]).name().toUpperCase();
  const order = match ? (match.score_a >= match.score_b ? (['a', 'b'] as const) : (['b', 'a'] as const)) : null;
  return (
    <>
      <Pills label={$t('Разделы таблицы')} items={VIEWS.map((v) => [v.id, v.name()] as const)} cur={view} onPick={setView} />
      <span className="xs" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{(VIEWS.find((v) => v.id === view) ?? VIEWS[0]).hint()}</span>
      {partial ? <span className="xs muted">{$t('Статистика из .har с Cybershoke: в нём нет разбивки по сторонам, выстрелов по оружию и того, кто кого ослепил.')}</span>
        : <Pills label={$t('Сторона')} items={sides()} cur={side} onPick={setSide} />}
      {order ? order.map((t) => (
        <div key={t} className="col" style={{ gap: 8 }}>
          <div className="section-title"><span>{teamName(s, t)} · {t === 'a' ? match!.score_a : match!.score_b}</span><span>{(VIEWS.find((v) => v.id === view) ?? VIEWS[0]).name().toLowerCase()}</span></div>
          <StatTable key={t + view + side} cols={cols} rows={rows.filter((r) => r.s.team === t)} bestOf={rows} id={(r) => r.s.steam} head={$t('Игрок')} name={name} isMe={(r) => r.s.steam === `u:${s.me?.id}`} />
        </div>
      )) : (
        <div className="col" style={{ gap: 8 }}>
          <div className="section-title"><span>{vName}</span><span>{scope.length} {plural(scope.length, 'карта', 'карты', 'карт')} · {rounds} {plural(rounds, 'раунд', 'раунда', 'раундов')}</span></div>
          <StatTable key={view + side} cols={cols} rows={rows} id={(r) => r.s.steam} head={$t('Игрок')} name={name} isMe={(r) => r.s.steam === `u:${s.me?.id}`} />
        </div>
      )}
      <span className="xs muted">{$t('Нажми на игрока — его страница за вечер.')}</span>
    </>
  );
}

function DuelsTab({ ps }: { ps: Map<string, EveningPlayer> }) {
  const all = duels(ps) as { a: EveningPlayer; b: EveningPlayer; ab: number; ba: number }[];
  const main = all.slice(0, 6);
  const nightmare = all.filter((x) => x.ab + x.ba >= 6 && x.ab > x.ba).sort((x, y) => y.ab / (y.ab + y.ba) - x.ab / (x.ab + x.ba) || y.ab - x.ab)[0];
  const A = [...ps.values()].filter((x) => x.team === 'a'), B = [...ps.values()].filter((x) => x.team === 'b');
  return (
    <>
      <div className="section-title"><span>{$t('Главные дуэли')}</span><span>{$t('кто кого')}</span></div>
      {main.length === 0 && <span className="small muted">{$t('Дуэлей пока нет.')}</span>}
      {main.map((x) => (
        <div key={x.a.steam + x.b.steam} className="col g4">
          <div className="row between b"><span className="nowrap">{x.a.name}</span><span className="u9" style={{ flex: 'none', fontSize: 15 }}>{x.ab} : {x.ba}</span><span className="nowrap" style={{ textAlign: 'right' }}>{x.b.name}</span></div>
          <div className="split" aria-hidden="true"><span style={{ flex: x.ab || 0.001 }} /><span style={{ flex: x.ba || 0.001 }} /></div>
        </div>
      ))}
      {nightmare && (
        <div className="dark col" style={{ gap: 4, padding: 14 }}>
          <span className="u9" style={{ color: 'var(--lime)', fontSize: 14 }}>{$t('ЛИЧНЫЙ КОШМАР')}</span>
          <span className="small">{$t('{0} — ночной кошмар для {1}: {2} : {3} по убийствам', [nightmare.a.name, nightmare.b.name, nightmare.ab, nightmare.ba])}</span>
        </div>
      )}
      {A.length > 0 && B.length > 0 && (
        <>
          <div className="section-title"><span>{$t('Кто кого')}</span><span>{$t('убил : умер')}</span></div>
          <div className="stat-scroll" tabIndex={0} role="region" aria-label={$t('Таблица, листается вбок')}>
            <table className="stat-table duels">
              <thead><tr><th scope="col" />{B.map((b) => <th key={b.steam} scope="col" title={b.name}>{b.name}</th>)}</tr></thead>
              <tbody>{A.map((a) => (
                <tr key={a.steam}><th scope="row">{a.name}</th>
                  {B.map((b) => { const x = a.vs[b.steam] ?? 0, y = b.vs[a.steam] ?? 0; return <td key={b.steam}><span className={`duel-cell${x > y ? ' w' : x === y ? ' t' : ''}`}>{x}:{y}</span></td>; })}</tr>
              ))}</tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export const diff = (v: number) => { const p = Math.round((v - 1) * 100); return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)}%`; };

function WeaponsTab({ ps }: { ps: Map<string, EveningPlayer> }) {
  const list = [...ps.values()].sort((a, b) => rating(b.all) - rating(a.all));
  const group = groupWeapons(list);
  const lines = weaponLines(group, group).filter((w) => w.k > 0);
  const hands = lines.map((w) => {
    const rows = list.map((s) => ({ s, l: weaponLines(s.w, group).find((x) => x.id === w.id) })).filter((x) => x.l && enoughShots(x.l)).sort((a, b) => b.l!.vsAvg - a.l!.vsAvg);
    return { w, rows };
  }).filter((h) => h.rows.length > 1).slice(0, 10);
  return (
    <>
      <div className="section-title"><span>{$t('Чем убивают')}</span><span>{$t('убийства')}</span></div>
      <Bars items={lines.slice(0, 12).map((w) => ({ key: w.id, name: weaponName(w.id), value: w.k, text: String(w.k) }))} />
      <div className="section-title"><span>{$t('В чьих руках')}</span><span>{$t('урон за выстрел к среднему')}</span></div>
      {hands.length === 0 && <span className="small muted">{$t('Мало выстрелов, чтобы сравнивать.')}</span>}
      {hands.map(({ w, rows }) => (
        <div key={w.id} className="col" style={{ gap: 2, padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
          <span className="u" style={{ fontSize: 14 }}>{weaponName(w.id)}</span>
          <span className="small">{$t('лучше всех:')} <b>{rows[0].s.name}</b> {diff(rows[0].l!.vsAvg)} · {$t('хуже всех:')} <b>{rows[rows.length - 1].s.name}</b> {diff(rows[rows.length - 1].l!.vsAvg)}</span>
        </div>
      ))}
      <div className="section-title"><span>{$t('Любимое, лучшее, худшее')}</span></div>
      <div className="stat-scroll" tabIndex={0} role="region" aria-label={$t('Таблица, листается вбок')}>
        <table className="stat-table weapons">
          <thead><tr><th scope="col">{$t('Игрок')}</th><th scope="col">{$t('Любимое')}</th><th scope="col">{$t('Лучшее')}</th><th scope="col">{$t('Худшее')}</th></tr></thead>
          <tbody>{list.map((s) => {
            const p = weaponPicks(weaponLines(s.w, group));
            return (
              <tr key={s.steam}><th scope="row">{s.name}</th>
                <td><b>{p.fav ? weaponName(p.fav.id) : '—'}</b></td>
                <td>{p.best ? `${weaponName(p.best.id)} ${diff(p.best.vsAvg)}` : '—'}</td>
                <td>{p.worst ? `${weaponName(p.worst.id)} ${diff(p.worst.vsAvg)}` : '—'}</td></tr>
            );
          })}</tbody>
        </table>
      </div>
      <p className="xs muted" style={{ margin: 0 }}>{$t('Лучшее и худшее — по урону за выстрел в сравнении со всей компанией с тем же оружием. Считаем от 100 выстрелов, для снайперских винтовок — от 20.')}</p>
    </>
  );
}

function FunTab({ ps, scope }: { ps: Map<string, EveningPlayer>; scope: GMatch[] }) {
  return (
    <>
      <div className="section-title"><span>{$t('Огонь по своим')}</span></div>
      {friendlyFire(ps).map((r) => <RankTable key={r.id} r={r} />)}
      <div className="section-title"><span>{$t('Рекорды')}</span></div>
      {records(ps, scope).map((r) => <RankTable key={r.id} r={r} />)}
      <div className="section-title"><span>{$t('Звания')}</span><span>{$t('в среднем за матч')}</span></div>
      {titles(ps).map((r) => <RankTable key={r.id} r={r} />)}
    </>
  );
}

function MatchTools({ s, m, d, reload, onDeleted }: { s: GameState; m: GMatch; d: GameStatsData; reload: () => Promise<unknown>; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const { run, busy } = useAction(reload);
  return (
    <div className="col" style={{ gap: 8, borderTop: '3px solid var(--ink)', paddingTop: 12 }}>
      <span className="xs muted">{m.by_name ? $t('Демку загрузил(а) {0}', [m.by_name]) : $t('Демка загружена')} · {matchTitle(m)}</span>
      <div className="row wrap" style={{ gap: 8 }}>
        {d.canUpload && <button className="btn-plain" onClick={() => setOpen(true)}>{$t('Кто есть кто')}</button>}
        {m.canDelete && <Link to={`/g/${s.game.code}/demos/${m.id}`} className="btn-plain">{$t('Заменить демку')}</Link>}
        {m.canDelete && <button className="btn-text" disabled={busy} onClick={async () => {
          if (!confirm($t('Удалить демку матча {0}? Счёт и опыт не изменятся.', [m.n]))) return;
          if ((await run('delete_match_demo', { p_match: m.id }, $t('Демка удалена'))) !== undefined) onDeleted();
        }}>{$t('Удалить демку')}</button>}
      </div>
      {open && <Mapping s={s} m={m} reload={reload} onClose={() => setOpen(false)} />}
    </div>
  );
}

function Mapping({ s, m, reload, onClose }: { s: GameState; m: GMatch; reload: () => Promise<unknown>; onClose: () => void }) {
  const roster = s.players.filter((p) => p.status === 'in' && p.team);
  const [who, setWho] = useState<Record<string, string | null>>(Object.fromEntries(m.players.map((p) => [p.steam, p.user])));
  const { run, busy } = useAction(reload);
  return (
    <Sheet open onClose={onClose} title={$t('Кто есть кто')}>
      <div className="col" style={{ gap: 0 }}>
        {m.players.map((p) => (
          <div key={p.steam} className="row" style={{ gap: 8, minHeight: 52, borderBottom: '1px solid var(--line)' }}>
            <span className="b grow nowrap">{p.name}</span>
            <select aria-label={$t('Кто это: {0}', [p.name])} className={`who-select${who[p.steam] ? '' : ' none'}`} value={who[p.steam] ?? '-'}
              onChange={(e) => setWho({ ...who, [p.steam]: e.target.value === '-' ? null : e.target.value })}>
              {roster.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              <option value="-">{$t('не из состава')}</option>
            </select>
          </div>
        ))}
      </div>
      <button className="btn btn-lime cta" style={{ marginTop: 12 }} disabled={busy} onClick={async () => {
        if ((await run('set_demo_mapping', { p_match: m.id, p_map: who }, $t('Сохранено'))) !== undefined) onClose();
      }}>{$t('Сохранить')}</button>
    </Sheet>
  );
}

