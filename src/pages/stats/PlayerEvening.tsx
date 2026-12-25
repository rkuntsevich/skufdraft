// Игрок за вечер (или за один матч): роза, ключевые цифры, рейтинг по матчам, стороны, оружие, соперники, карты.
import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import type { GameState } from '@shared/types.ts';
import { mapName } from '@shared/domain.ts';
import { NotFound, PlayerCard } from '../../ui/kit';
import { Bars, Radar } from '../../ui/charts';
import {
  AXES, accuracy, adr, clutches, groupWeapons, kast, kd, multi, n, per, radar, rating, role, weaponLines, weaponName, weaponPicks,
} from '../../lib/stats';
import { rivals } from '../../lib/fun';
import { f1, f2, int, matchTitle, pct, players, type EveningPlayer, type GameStatsData } from '../../lib/gameStats';
import { StatsGuard, diff, useStatsPage } from './GameStats';
import { Scope, StatsHead } from './bits';
import { $t, plural } from '@shared/i18n.ts';

export function PlayerEvening() {
  const { s, st } = useStatsPage();
  return <StatsGuard s={s} st={st}>{(s, d) => <Inner s={s} d={d} />}</StatsGuard>;
}

function Inner({ s, d }: { s: GameState; d: GameStatsData }) {
  const { key = '' } = useParams();
  const [q, setQ] = useSearchParams();
  const mN = Number(q.get('m')) || null;
  const match = mN ? d.matches.find((m) => m.n === mN) ?? null : null;
  const ps = useMemo(() => players(match ? [match] : d.matches, d.people), [match, d]);
  const [vs, setVs] = useState('');
  const me = ps.get(key);
  const base = `/g/${s.game.code}`;
  if (!me) return <NotFound text={$t('В этом матче такого игрока нет')} />;
  const others = [...ps.values()].filter((x) => x.steam !== me.steam);
  const o = others.find((x) => x.steam === vs);
  const group = groupWeapons(ps.values());
  const lines = weaponLines(me.w, group), pick = weaponPicks(lines);
  const foes = rivals(me, ps);
  const c = me.all;
  const games = [...me.games].sort((a, b) => (d.matches.find((m) => m.id === a.m.id)?.n ?? 0) - (d.matches.find((m) => m.id === b.m.id)?.n ?? 0));
  const byId = new Map(d.matches.map((m) => [m.id, m]));
  const maps = Object.entries(me.games.reduce<Record<string, { n: number; w: number; r: number }>>((acc, g) => {
    const x = (acc[g.m.map] ??= { n: 0, w: 0, r: 0 }); x.n++; if (g.won) x.w++; x.r += rating(sum(g.p)); return acc;
  }, {})).map(([id, x]) => ({ id, ...x, r: x.r / x.n })).sort((a, b) => b.r - a.r);
  const kpi: [string, string][] = [
    [$t('первых убийств'), String(n(c, 'ok'))], [$t('первых смертей'), String(n(c, 'od'))], [$t('раундов 2K+'), String(multi(c))], [$t('эйсы'), String(n(c, 'm5'))],
    [$t('клатчей'), `${clutches(c)}/${n(c, 'cl')}`], [$t('разменов'), String(n(c, 'tk'))], [$t('урон гран./р.'), f1(per(c, 'ud'))], [$t('ослепил'), String(n(c, 'fl'))],
  ];
  const sides = [['T', me.t], ['CT', me.ct]] as const;

  return (
    <div className="page tight">
      <StatsHead kicker={match ? `${$t('ИГРОК ·')} ${matchTitle(match).toUpperCase()}` : `${$t('ИГРОК · ВЕЧЕР')} ${new Date(s.game.starts_at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })}`}
        back={`${base}/stats${match ? `?m=${match.n}` : ''}`} title={me.name.toUpperCase()} />
      <Scope matches={d.matches.filter((m) => me.games.some((g) => g.m.id === m.id) || match?.id === m.id)} cur={match?.n ?? null}
        onPick={(x) => { const p = new URLSearchParams(q); if (x === null) p.delete('m'); else p.set('m', String(x)); setQ(p, { replace: true }); }} />

      <div className="row" style={{ gap: 14 }}>
        {me.person ? <PlayerCard p={me.person} w={84} nameBar /> : <span className="mvp-blank" style={{ width: 84, height: 115 }} />}
        <span className="col min0" style={{ gap: 4 }}>
          <span className="win-chip" style={{ alignSelf: 'flex-start' }}>{role(me.w, c, me.f).toUpperCase()}</span>
          <span className="u9" style={{ fontSize: 40, lineHeight: 1 }}>{f2(rating(c))}</span>
          <span className="small muted">{$t('рейтинг · {0} точность · {1} побед из {2}', [pct(accuracy(c)), me.wins, me.games.length])}</span>
        </span>
      </div>

      <div className="dark col" style={{ gap: 8, padding: 16 }}>
        <div className="row between"><span className="u9" style={{ fontSize: 13, color: 'var(--lime)' }}>{$t('РОЗА')}</span><span className="xs" style={{ color: '#CFCFCF' }}>{$t('пунктир — с кем сравниваешь')}</span></div>
        <Radar label={o ? `${me.name} / ${o.name}` : me.name} axes={AXES.map((a) => a.name())} values={radar(c, me.f)} other={o && radar(o.all, o.f)} />
        <label className="row small" style={{ gap: 8 }}>
          <span className="key dashed-key" />{$t('Сравнить с')}
          <select className="input dark-select" value={o ? vs : ''} onChange={(e) => setVs(e.target.value)}>
            <option value="">{$t('ни с кем')}</option>
            {others.map((x) => <option key={x.steam} value={x.steam}>{x.name}</option>)}
          </select>
        </label>
        <details className="xs" style={{ color: '#CFCFCF' }}>
          <summary>{$t('Как считается')}</summary>
          {AXES.map((a) => <div key={a.id}><b>{a.name()}</b> — {a.hint()}</div>)}
        </details>
      </div>

      <div className="grid4" style={{ gap: '12px 8px' }}>
        {kpi.map(([k, v]) => <div key={k} className="min0"><div className="u9" style={{ fontSize: 20 }}>{v}</div><div className="xs b muted" style={{ fontWeight: 600 }}>{k}</div></div>)}
      </div>

      {games.length > 1 && (
        <section className="col" style={{ gap: 10 }}>
          <div className="section-title"><span>{$t('Рейтинг по матчам')}</span></div>
          <Bars items={games.map((g) => { const m = byId.get(g.m.id)!; return { key: g.m.id, name: <Link to={`${base}/stats?m=${m.n}`} style={{ textDecoration: 'none' }}>{`${m.n} · ${mapName(m.map)}`}</Link>, value: rating(sum(g.p)), text: f2(rating(sum(g.p))) }; })} />
        </section>
      )}

      {(n(me.t, 'r') > 0 || n(me.ct, 'r') > 0) && (
        <section className="col" style={{ gap: 10 }}>
          <div className="section-title"><span>{$t('Стороны')}</span>{me.games.some((g) => g.p.x) && <span>{$t('только матчи с демкой')}</span>}</div>
          <div className="stat-scroll"><table className="stat-table plain"><thead><tr><th scope="col">{$t('Сторона')}</th>{[$t('Рейт.'), 'K/D', 'ADR', 'KAST', $t('Точн.')].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{sides.map(([l, x]) => <tr key={l}><th scope="row">{$t('за {0}', [l])}</th><td>{f2(rating(x))}</td><td>{f2(kd(x))}</td><td>{int(adr(x))}</td><td>{pct(kast(x))}</td><td>{pct(accuracy(x))}</td></tr>)}</tbody></table></div>
        </section>
      )}

      <section className="col" style={{ gap: 12 }}>
        <div className="section-title"><span>{$t('Оружие')}</span><span>{$t('убийства')}</span></div>
        <div className="grid3" style={{ gap: 8 }}>
          {([[$t('Любимое'), pick.fav, pick.fav && $t('{0} убийств', [pick.fav.k])], [$t('Лучшее'), pick.best, pick.best && $t('{0} к среднему', [diff(pick.best.vsAvg)])], [$t('Худшее'), pick.worst, pick.worst && $t('{0} к среднему', [diff(pick.worst.vsAvg)])]] as const).map(([t, w, v]) => (
            <div key={t} className="box col g4" style={{ padding: 10, borderRadius: 14 }}><span className="xs muted b">{t.toUpperCase()}</span><span className="u" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{w ? weaponName(w.id) : '—'}</span><span className="xs b">{v ?? ''}</span></div>
          ))}
        </div>
        <div className="stat-scroll"><table className="stat-table plain"><thead><tr><th scope="col">{$t('Оружие')}</th><th scope="col">{$t('Убийств')}</th><th scope="col">HS%</th><th scope="col">{$t('Точн.')}</th></tr></thead>
          <tbody>{lines.filter((w) => w.k > 0).slice(0, 10).map((w) => <tr key={w.id}><th scope="row">{weaponName(w.id)}</th><td>{w.k}</td><td>{pct(w.k ? w.hk / w.k : 0)}</td><td>{w.s ? pct(w.h / w.s) : '—'}</td></tr>)}</tbody></table></div>
      </section>

      <section className="col" style={{ gap: 0 }}>
        <div className="section-title"><span>{$t('Соперники')}</span><span>{$t('убил : умер')}</span></div>
        {foes.length === 0 && <span className="small muted" style={{ paddingTop: 8 }}>{$t('Дуэлей пока нет.')}</span>}
        {foes.slice(0, 8).map((r) => (
          <div key={r.o.steam} className="col g4" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
            <div className="row between small b"><span className="nowrap">{(r.o as EveningPlayer).name}</span><span className="u">{r.k} : {r.d}</span></div>
            <div className="split" aria-hidden="true"><span style={{ flex: r.k || 0.001 }} /><span style={{ flex: r.d || 0.001 }} /></div>
          </div>
        ))}
      </section>

      <section className="col" style={{ gap: 0 }}>
        <div className="section-title"><span>{$t('Карты')}</span><span>{$t('рейтинг')}</span></div>
        {maps.map((x) => <div key={x.id} className="list-row"><span className="b grow">{mapName(x.id)} · {x.n} {plural(x.n, 'матч', 'матча', 'матчей')}</span><span className="small muted">{$t('побед {0} из {1}', [x.w, x.n])}</span><span className="u" style={{ width: 48, textAlign: 'right' }}>{f2(x.r)}</span></div>)}
      </section>
    </div>
  );
}

const sum = (p: { t: Record<string, number>; ct: Record<string, number>; x?: Record<string, number> }) => {
  const r: Record<string, number> = {};
  for (const o of [p.t, p.ct, p.x ?? {}]) for (const k in o) r[k] = (r[k] ?? 0) + o[k];
  return r;
};
