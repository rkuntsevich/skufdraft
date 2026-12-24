import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useSession } from '../../lib/session';
import { Loading, NotFound, PlayerCard, TopBar } from '../../ui/kit';
import { Bars, Trend, f1, f2, int, pct } from '../../ui/charts';
import { accuracy, adr, clutches, hsRate, kast, kd, multi, n, noDemo, per, rating, sideOf, weaponLines, weaponName, weaponPicks, type Summary } from '../../lib/stats';
import { rivals } from '../../lib/fun';
import { PlayerLink, RadarCard, day, useStats } from './useStats';
import { diff } from './Stats';
import { LinkPlayer } from './DemoUpload';
import { mapName } from '@shared/domain.ts';
import { $t } from '@shared/i18n.ts';

const Kpi = ({ items }: { items: [string, string][] }) => (
  <div className="grid4" style={{ gap: '12px 8px' }}>
    {items.map(([k, v]) => <div key={k} className="min0"><div className="u9" style={{ fontSize: 20 }}>{v}</div><div className="xs b muted" style={{ fontWeight: 600 }}>{k}</div></div>)}
  </div>
);
const mainKpi = (s: Summary): [string, string][] => [
  [$t('рейтинг'), f2(rating(s.all))], ['K/D', f2(kd(s.all))], ['ADR', int(adr(s.all))], ['KAST', pct(kast(s.all))],
  ['HS', pct(hsRate(s.all))], [$t('точность'), pct(accuracy(s.all))], [$t('побед'), pct(s.wins / s.games.length)], [$t('матчей'), String(s.games.length)],
];

export function PlayerStats() {
  const { steam } = useParams();
  const { uid } = useSession();
  const st = useStats();
  const [vs, setVs] = useState('');
  if (!uid) return <Navigate to={`/login?next=/stats/p/${steam}`} replace />;
  if (!st.data) return <Loading />;
  const s = st.players.get(steam ?? '');
  if (!s) return <NotFound text={$t('Такого игрока нет')} />;

  const lines = weaponLines(s.w, st.weapons), pick = weaponPicks(lines);
  const foes = rivals(s, st.players);
  const maps = Object.entries(s.games.reduce<Record<string, { n: number; w: number; c: Summary['all'][] }>>((o, g) => {
    const x = (o[g.m.map] ??= { n: 0, w: 0, c: [] }); x.n++; if (g.won) x.w++; x.c.push(sideOf(g.p, 'all')); return o;
  }, {})).map(([id, x]) => ({ id, ...x, r: x.c.reduce((a, c) => a + rating(c), 0) / x.n })).sort((a, b) => b.n - a.n);
  const c = s.all;
  const sides = [['T', s.t], ['CT', s.ct]] as const;
  const extra: [string, string][] = [
    [$t('первых убийств'), String(n(c, 'ok'))], [$t('первых смертей'), String(n(c, 'od'))], [$t('раундов 2K+'), String(multi(c))], [$t('эйсы'), String(n(c, 'm5'))],
    [$t('клатчей'), `${clutches(c)}/${n(c, 'cl')}`], [$t('разменов'), String(n(c, 'tk'))], [$t('урон гран./р.'), f1(per(c, 'ud'))], [$t('ослепил'), String(n(c, 'fl'))],
  ];

  return (
    <div className="page wide">
      <TopBar back="/stats" title={$t('CS2 · статистика')} />
      <div className="row" style={{ gap: 14 }}>
        {s.person && <PlayerCard p={s.person} w={84} />}
        <h1 className="display d-l min0" style={{ overflowWrap: 'anywhere' }}>{s.name}</h1>
      </div>
      {st.data.users && <LinkPlayer steam={s.steam} users={st.data.users} players={st.players} reload={st.reload} />}
      <div className="cols">
        <div className="col" style={{ gap: 16 }}>
          <RadarCard s={s} others={[...st.players.values()]} vs={vs} onVs={setVs} />
          <Kpi items={mainKpi(s)} />
        </div>
        <div className="col" style={{ gap: 20 }}>
          <section className="col" style={{ gap: 10 }}>
            <div className="section-title"><span>{$t('Рейтинг по матчам')}</span></div>
            <Trend points={[...s.games].reverse().map((g) => ({ id: g.m.id, value: rating(sideOf(g.p, 'all')), won: g.won, title: `${day(g.m.playedAt)} · ${mapName(g.m.map)} · ${g.p.team === 'a' ? `${g.m.a.score}:${g.m.b.score}` : `${g.m.b.score}:${g.m.a.score}`}` }))} />
          </section>
          {(s.t.r || s.ct.r) && <section className="col" style={{ gap: 10 }}>
            <div className="section-title"><span>{$t('Стороны')}</span>{s.games.some((g) => noDemo(g.m)) && <span className="xs">{$t('только матчи с демкой')}</span>}</div>
            <table className="stat-table plain"><thead><tr><th scope="col" />{[$t('Рейт.'), 'K/D', 'ADR', 'KAST', $t('Точн.')].map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>{sides.map(([l, x]) => <tr key={l}><th scope="row">{l}</th><td>{f2(rating(x))}</td><td>{f2(kd(x))}</td><td>{int(adr(x))}</td><td>{pct(kast(x))}</td><td>{pct(accuracy(x))}</td></tr>)}</tbody></table>
          </section>}
          <Kpi items={extra} />
        </div>
      </div>
      <div className="cols">
        <section className="col" style={{ gap: 12 }}>
          <div className="section-title"><span>{$t('Оружие')}</span><span>{$t('убийств')}</span></div>
          <div className="grid3" style={{ gap: 8 }}>
            {([[$t('Любимое'), pick.fav, pick.fav && String(pick.fav.k)], [$t('Лучшее'), pick.best, pick.best && diff(pick.best.vsAvg)], [$t('Худшее'), pick.worst, pick.worst && diff(pick.worst.vsAvg)]] as const).map(([t, w, v]) => (
              <div key={t} className="box col g4" style={{ padding: 10, borderRadius: 14 }}><span className="xs muted b">{t}</span><span className="u" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>{w ? weaponName(w.id) : '—'}</span><span className="xs b">{v ?? ''}</span></div>
            ))}
          </div>
          <Bars items={lines.filter((w) => w.k > 0).slice(0, 8).map((w) => ({ key: w.id, name: weaponName(w.id), value: w.k, text: String(w.k), note: w.s ? `${$t('точность')} ${pct(w.h / w.s)} · HS ${pct(w.hk / w.k)}` : undefined }))} />
        </section>
        <div className="col" style={{ gap: 20 }}>
          <section className="col" style={{ gap: 0 }}>
            <div className="section-title"><span>{$t('Соперники')}</span><span>{$t('убил : умер')}</span></div>
            {foes.slice(0, 8).map((r) => (
              <div key={r.o.steam} className="col g4" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
                <div className="row between small b"><span className="nowrap"><PlayerLink s={r.o} /></span><span className="u">{r.k} : {r.d}</span></div>
                <div className="split" aria-hidden="true"><span style={{ flex: r.k }} /><span style={{ flex: r.d }} /></div>
              </div>
            ))}
          </section>
          <section className="col" style={{ gap: 0 }}>
            <div className="section-title"><span>{$t('Карты')}</span><span>{$t('рейтинг')}</span></div>
            {maps.map((x) => <div key={x.id} className="list-row"><span className="b grow">{mapName(x.id)}</span><span className="small muted">{$t('побед {0} из {1}', [x.w, x.n])}</span><span className="u" style={{ width: 48, textAlign: 'right' }}>{f2(x.r)}</span></div>)}
          </section>
        </div>
      </div>
    </div>
  );
}

/** Блок CS2 на странице «Профиль». */
export function ProfileStats() {
  const st = useStats();
  const [vs, setVs] = useState('');
  if (!st.data) return st.error ? null : <div className="skeleton" style={{ height: 200 }} />;
  const s = st.data.me ? st.players.get(st.data.me) : undefined;
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="section-title"><span>{$t('Моя статистика')}</span></div>
      {s ? (
        <>
          <RadarCard s={s} others={[...st.players.values()]} vs={vs} onVs={setVs} />
          <Kpi items={mainKpi(s)} />
          <Link to={`/stats/p/${s.steam}`} className="btn-plain">{$t('Подробнее: оружие, соперники, карты')}</Link>
        </>
      ) : (
        <>
          <span className="small muted">{$t('Появится, когда тебя свяжут с игроком из статистики.')}</span>
          <Link to="/stats" className="btn-plain">{$t('Статистика матчей CS2')}</Link>
        </>
      )}
      {st.data.role === 'owner' && <Link to="/stats/access" className="btn-plain">{$t('Кто может загружать')}</Link>}
    </div>
  );
}
