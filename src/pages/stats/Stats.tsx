import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useSession } from '../../lib/session';
import { Loading, TopBar } from '../../ui/kit';
import { Bars, StatTable, f1, f2, int, pct, type Col } from '../../ui/charts';
import { accuracy, adr, clutches, enoughShots, hsRate, kast, kd, multi, n, noDemo, per, rating, weaponLines, weaponName, weaponPicks, type Summary } from '../../lib/stats';
import { awards, duels, pairs, records } from '../../lib/fun';
import { PlayerLink, RadarCard, day, useStats } from './useStats';
import { DemoUpload } from './DemoUpload';
import { mapName } from '@shared/domain.ts';
import { $t, plural } from '@shared/i18n.ts';

const TABS = [['players', $t('Игроки')], ['matches', $t('Матчи')], ['weapons', $t('Оружие')], ['fun', $t('Приколы')]] as const;

const COLS: Record<string, Col<Summary>> = {
  rating: { key: 'rating', label: $t('Рейт.'), title: $t('Рейтинг HLTV 1.0: 1.00 — средний игрок'), get: (s) => rating(s.all), fmt: f2 },
  kd: { key: 'kd', label: 'K/D', title: $t('Убийства на смерть'), get: (s) => kd(s.all), fmt: f2 },
  adr: { key: 'adr', label: 'ADR', title: $t('Средний урон за раунд'), get: (s) => adr(s.all), fmt: int },
  kast: { key: 'kast', label: 'KAST', title: $t('Раунды, где убил, помог, выжил или был разменян'), get: (s) => kast(s.all), fmt: pct },
  hs: { key: 'hs', label: 'HS%', title: $t('Доля убийств в голову'), get: (s) => hsRate(s.all), fmt: pct },
  acc: { key: 'acc', label: $t('Точн.'), title: $t('Точность стрельбы'), get: (s) => accuracy(s.all), fmt: pct },
  win: { key: 'win', label: $t('Побед'), title: $t('Доля побед'), get: (s) => s.wins / s.games.length, fmt: pct },
  ok: { key: 'ok', label: $t('Перв.'), title: $t('Первые убийства в раунде'), get: (s) => n(s.all, 'ok') },
  mk: { key: 'mk', label: '2K+', title: $t('Раунды с двумя и более убийствами'), get: (s) => multi(s.all) },
  cl: { key: 'cl', label: '1vX', title: $t('Выигранные клатчи'), get: (s) => clutches(s.all) },
  ud: { key: 'ud', label: $t('Гран.'), title: $t('Урон гранатами за раунд'), get: (s) => per(s.all, 'ud'), fmt: (v) => v.toFixed(1) },
  games: { key: 'games', label: $t('Матчей'), title: $t('Сыграно матчей'), get: (s) => s.games.length },
};

export function Stats() {
  const { uid } = useSession();
  const [q, setQ] = useSearchParams();
  const st = useStats();
  const tab = TABS.find(([id]) => id === q.get('tab'))?.[0] ?? 'players';
  if (!uid) return <Navigate to="/login?next=/stats" replace />;
  if (!st.data) return st.error ? <div className="page"><TopBar back="/" /><p className="lede">{st.error}</p></div> : <Loading />;
  const list = [...st.players.values()].sort((a, b) => rating(b.all) - rating(a.all));
  const count = st.data.matches.length;

  return (
    <div className="page wide">
      <TopBar back="/" title={$t('CS2 · статистика')} />
      <h1 className="display d-xl">{count ? <>{count} <span className="hl">{plural(count, 'МАТЧ', 'МАТЧА', 'МАТЧЕЙ')}</span></> : $t('СТАТИСТИКА')}</h1>
      {count === 0 && <p className="lede">{st.data.role ? $t('Загрузи демки с Cybershoke — сайт сам посчитает рейтинг, дуэли, оружие и всё смешное. Демки остаются на твоём компьютере.') : $t('Матчей пока нет.')}</p>}
      {count > 0 && (
        <div className="seg-switch n4" role="group" aria-label={$t('Разделы')}>
          {TABS.map(([id, name]) => <button key={id} className={tab === id ? 'on' : ''} aria-pressed={tab === id} onClick={() => setQ({ tab: id }, { replace: true })}>{name}</button>)}
        </div>
      )}
      {count > 0 && tab === 'players' && <Players list={list} me={st.data.me} />}
      {count > 0 && tab === 'weapons' && <Weapons list={list} st={st} />}
      {count > 0 && tab === 'fun' && <Fun st={st} />}
      {(count === 0 || tab === 'matches') && (
        <>
          {st.data.role && <DemoUpload onDone={() => { setQ({ tab: 'matches' }, { replace: true }); return st.reload(); }} />}
          {st.data.role === 'owner' && <Link to="/stats/access" className="btn-plain">{$t('Кто может загружать')}</Link>}
          <div className="col" style={{ gap: 0 }}>
            {st.data.matches.map((m) => (
              <Link key={m.id} to={`/stats/m/${m.id}`} className="list-row tall" style={{ textDecoration: 'none' }}>
                <span className="label" style={{ width: 56 }}>{day(m.playedAt)}</span>
                <span className="col grow min0" style={{ gap: 0 }}>
                  <span className="b">{mapName(m.map)}{noDemo(m) && <span className="xs muted"> · {$t('без демки')}</span>}</span>
                  <span className="xs muted nowrap">{m.a.name} — {m.b.name}</span>
                </span>
                <span className="u9" style={{ fontSize: 18 }}>{m.a.score}:{m.b.score}</span>
              </Link>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function Players({ list, me }: { list: Summary[]; me: string | null }) {
  const [who, setWho] = useState(list.some((s) => s.steam === me) ? me! : list[0].steam);
  const [vs, setVs] = useState(list[0].steam);
  const cur = list.find((s) => s.steam === who) ?? list[0];
  const c = COLS;
  return (
    <>
      <StatTable head={$t('Игрок')} rows={list} id={(s) => s.steam} isMe={(s) => s.steam === me} name={(s) => <PlayerLink s={s} />}
        cols={[c.rating, c.kd, c.adr, c.kast, c.hs, c.acc, c.win, c.ok, c.mk, c.cl, c.ud, c.games]} />
      <div className="pill-scroll" role="group" aria-label={$t('Игрок')}>
        {list.map((s) => <button key={s.steam} className={`pill${s.steam === cur.steam ? ' on' : ''}`} aria-pressed={s.steam === cur.steam} onClick={() => setWho(s.steam)}>{s.name}</button>)}
      </div>
      <div className="cols">
        <RadarCard s={cur} others={list} vs={vs} onVs={setVs} />
        <div className="col" style={{ gap: 12 }}>
          <div className="section-title"><span>{$t('Урон за раунд')}</span><span>ADR</span></div>
          <Bars items={[...list].sort((a, b) => adr(b.all) - adr(a.all)).map((s) => ({ key: s.steam, name: <PlayerLink s={s} />, value: adr(s.all), text: int(adr(s.all)), me: s.steam === cur.steam }))} />
          <Link to={`/stats/p/${cur.steam}`} className="btn-plain">{$t('Вся статистика: {0}', [cur.name])}</Link>
        </div>
      </div>
    </>
  );
}

function Weapons({ list, st }: { list: Summary[]; st: ReturnType<typeof useStats> }) {
  const lines = weaponLines(st.weapons, st.weapons).filter((w) => w.k > 0);
  const hands = lines.map((w) => {
    const rows = list.map((s) => ({ s, l: weaponLines(s.w, st.weapons).find((x) => x.id === w.id) })).filter((x) => x.l && enoughShots(x.l)).sort((a, b) => b.l!.vsAvg - a.l!.vsAvg);
    return { w, rows };
  }).filter((h) => h.rows.length > 1).slice(0, 10);
  return (
    <>
      <div className="cols">
        <div className="col" style={{ gap: 12 }}>
          <div className="section-title"><span>{$t('Чем убивают')}</span><span>{$t('убийств')}</span></div>
          <Bars items={lines.slice(0, 12).map((w) => ({ key: w.id, name: weaponName(w.id), value: w.k, text: String(w.k) }))} />
        </div>
        <div className="col" style={{ gap: 0 }}>
          <div className="section-title"><span>{$t('В чьих руках')}</span><span className="xs">{$t('урон за выстрел к среднему')}</span></div>
          {hands.map(({ w, rows }) => (
            <div key={w.id} className="list-row tall" style={{ alignItems: 'center' }}>
              <span className="b" style={{ width: 92, flex: 'none' }}>{weaponName(w.id)}</span>
              <span className="col grow min0" style={{ gap: 0 }}>
                <span className="small nowrap">▲ <PlayerLink s={rows[0].s} /> <b>{diff(rows[0].l!.vsAvg)}</b></span>
                <span className="small muted nowrap">▼ <PlayerLink s={rows[rows.length - 1].s} /> {diff(rows[rows.length - 1].l!.vsAvg)}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="section-title"><span>{$t('Любимое, лучшее, худшее')}</span></div>
      <div className="stat-scroll" tabIndex={0} role="region" aria-label={$t('Таблица, листается вбок')}>
        <table className="stat-table weapons">
          <thead><tr><th scope="col">{$t('Игрок')}</th><th scope="col">{$t('Любимое')}</th><th scope="col">{$t('Лучшее')}</th><th scope="col">{$t('Худшее')}</th></tr></thead>
          <tbody>{list.map((s) => {
            const p = weaponPicks(weaponLines(s.w, st.weapons));
            return (
              <tr key={s.steam} className={s.steam === st.data?.me ? 'me' : ''}><th scope="row"><PlayerLink s={s} /></th>
                <td>{p.fav ? `${weaponName(p.fav.id)} · ${p.fav.k}` : '—'}</td>
                <td>{p.best ? `${weaponName(p.best.id)} · ${diff(p.best.vsAvg)}` : '—'}</td>
                <td>{p.worst ? `${weaponName(p.worst.id)} · ${diff(p.worst.vsAvg)}` : '—'}</td></tr>
            );
          })}</tbody>
        </table>
      </div>
      <p className="xs muted" style={{ margin: 0 }}>{$t('Лучшее и худшее — по урону за выстрел в сравнении со всей компанией с тем же оружием. Считаем от 100 выстрелов, для снайперских винтовок — от 20.')}</p>
    </>
  );
}
export const diff = (v: number) => { const p = Math.round((v - 1) * 100); return `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p)}%`; };

function Fun({ st }: { st: ReturnType<typeof useStats> }) {
  const all = duels(st.players), list = [...st.players.values()];
  const main = all.slice(0, 6);
  const nightmare = all.filter((d) => d.ab + d.ba >= 15).sort((x, y) => y.ab / (y.ab + y.ba) - x.ab / (x.ab + x.ba))[0];
  const top = (key: string) => list.filter((s) => n(s.f, key) >= 1).sort((a, b) => n(b.f, key) - n(a.f, key)).slice(0, 5);
  const avg = (s: Summary, key: string, unit = '') => $t('{0} за матч', [`${f1(n(s.f, key) / s.games.length)}${unit}`]);
  const killed = pairs(st.players, 'tk'), blinded = pairs(st.players, 'tb').slice(0, 3);
  const sec = (v: number) => $t('{0} с', [Math.round(v)]);
  return (
    <div className="cols">
      <div className="col" style={{ gap: 20 }}>
        <section className="col" style={{ gap: 12 }}>
          <div className="section-title"><span>{$t('Главные дуэли')}</span><span>{$t('кто кого')}</span></div>
          {main.map((d) => (
            <div key={d.a.steam + d.b.steam} className="col g4">
              <div className="row between small b"><span className="nowrap"><PlayerLink s={d.a} /></span><span className="u9" style={{ flex: 'none', fontSize: 15 }}>{d.ab} : {d.ba}</span><span className="nowrap" style={{ textAlign: 'right' }}><PlayerLink s={d.b} /></span></div>
              <div className="split" aria-hidden="true"><span style={{ flex: d.ab }} /><span style={{ flex: d.ba }} /></div>
            </div>
          ))}
          {nightmare && (
            <div className="dark col" style={{ gap: 4, padding: 14 }}>
              <span className="u9" style={{ color: 'var(--lime)', fontSize: 14 }}>{$t('ЛИЧНЫЙ КОШМАР')}</span>
              <span className="small">{$t('{0} — ночной кошмар для {1}: {2} : {3} по убийствам', [nightmare.a.name, nightmare.b.name, nightmare.ab, nightmare.ba])}</span>
            </div>
          )}
        </section>

        <section className="col" style={{ gap: 14 }}>
          <div className="section-title"><span>{$t('Огонь по своим')}</span></div>
          <span className="b small">{$t('Урон по своим')}</span>
          <Bars items={top('td').map((s) => ({ key: s.steam, name: <PlayerLink s={s} />, value: n(s.f, 'td'), text: int(n(s.f, 'td')), note: avg(s, 'td') }))} />
          <span className="b small">{$t('Ослепил своих')}</span>
          <Bars items={top('tbt').map((s) => ({ key: s.steam, name: <PlayerLink s={s} />, value: n(s.f, 'tbt'), text: sec(n(s.f, 'tbt')), note: `${$t('{0} раз', [n(s.f, 'tbn')])} · ${avg(s, 'tbt', ` ${$t('с')}`)}` }))} />
          <span className="b small">{$t('Ослепил сам себя')}</span>
          <Bars items={top('sb').map((s) => ({ key: s.steam, name: <PlayerLink s={s} />, value: n(s.f, 'sb'), text: sec(n(s.f, 'sb')) }))} />
          {blinded.length > 0 && (
            <div className="col" style={{ gap: 0 }}>
              <span className="b small">{$t('Кто кому светит в глаза')}</span>
              {blinded.map((p) => <div key={p.from.steam + p.to!.steam} className="list-row small"><span className="grow nowrap"><PlayerLink s={p.from} /> → <PlayerLink s={p.to!} /></span><span className="u">{sec(p.v)}</span></div>)}
            </div>
          )}
          <div className="col" style={{ gap: 0 }}>
            <span className="b small">{$t('Убил своего')}</span>
            {killed.length === 0 && <span className="small muted">{$t('Никто никого. Подозрительно.')}</span>}
            {killed.map((p) => <div key={p.from.steam + p.to!.steam} className="list-row small"><span className="grow nowrap"><PlayerLink s={p.from} /> → <PlayerLink s={p.to!} /></span><span className="u">{p.v}</span></div>)}
          </div>
        </section>
      </div>

      <div className="col" style={{ gap: 20 }}>
        <section className="col" style={{ gap: 0 }}>
          <div className="section-title"><span>{$t('Рекорды')}</span></div>
          {records(st.players).map((r) => (
            <Link key={r.id} to={`/stats/m/${r.m.id}`} className="list-row tall" style={{ textDecoration: 'none' }}>
              <span className="col grow min0" style={{ gap: 0 }}><span className="b">{r.title}</span><span className="xs muted nowrap">{r.who.name} · {mapName(r.m.map)}, {day(r.m.playedAt)}</span></span>
              <span className="u" style={{ fontSize: 13, textAlign: 'right', maxWidth: 130 }}>{r.value}</span>
            </Link>
          ))}
        </section>
        <section className="col" style={{ gap: 12 }}>
          <div className="section-title"><span>{$t('Звания')}</span><span className="xs">{$t('в среднем за матч, от 3 матчей')}</span></div>
          <div className="grid2" style={{ gap: 8 }}>
            {awards(st.players).map((a) => (
              <div key={a.id} className="box col g4" style={{ padding: 12, borderRadius: 16 }}>
                <span className="u" style={{ fontSize: 12, lineHeight: 1.2 }}>{a.title}</span>
                <span className="b" style={{ overflowWrap: 'anywhere' }}><span className="hl"><PlayerLink s={a.who} /></span></span>
                <span className="xs muted" style={{ marginTop: 'auto' }}>{a.note}: <b>{a.value}</b></span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
