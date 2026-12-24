import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useAction, useSession } from '../../lib/session';
import { Loading, NotFound, TopBar } from '../../ui/kit';
import { StatTable, f1, f2, int, pct, type Col } from '../../ui/charts';
import { accuracy, adr, clutches, hsRate, kast, multi, n, noDemo, per, rating, sideOf, withNick, type Side } from '../../lib/stats';
import type { Counters, DemoPlayer, RoundInfo } from '../../lib/statsTypes';
import { PlayerLink, RadarCard, day, useStats } from './useStats';
import { mapName } from '@shared/domain.ts';
import { $t } from '@shared/i18n.ts';

type Row = { p: DemoPlayer; c: Counters };
const num = (key: string, label: string, title: string, k = key): Col<Row> => ({ key, label, title, get: (r) => n(r.c, k) });
const col = (key: string, label: string, title: string, get: (c: Counters) => number, fmt?: (v: number) => string, low = false): Col<Row> => ({ key, label, title, get: (r) => get(r.c), fmt, low });

const VIEWS: { id: string; name: string; cols: Col<Row>[] }[] = [
  { id: 'main', name: $t('Общее'), cols: [
    col('rating', $t('Рейт.'), $t('Рейтинг HLTV 1.0: 1.00 — средний игрок'), rating, f2), num('k', 'K', $t('Убийства')), { ...num('d', 'D', $t('Смерти')), low: true }, num('a', 'A', $t('Помощь')),
    col('adr', 'ADR', $t('Средний урон за раунд'), adr), col('kast', 'KAST', $t('Раунды, где убил, помог, выжил или был разменян'), kast, pct), col('hs', 'HS%', $t('Доля убийств в голову'), hsRate, pct)] },
  { id: 'aim', name: $t('Аим'), cols: [
    col('acc', $t('Точн.'), $t('Точность стрельбы'), accuracy, pct), col('first', $t('1-й выстр.'), $t('Точность первого выстрела'), (c) => per(c, 'fh', 'fs'), pct),
    col('head', $t('В голову'), $t('Доля попаданий в голову'), (c) => per(c, 'hh', 'hit'), pct), col('hs', 'HS%', $t('Доля убийств в голову'), hsRate, pct),
    col('spk', $t('Патр./K'), $t('Патронов на одно убийство'), (c) => (n(c, 'k') ? per(c, 'sh', 'k') : Infinity), (v) => (Number.isFinite(v) ? int(v) : '—'), true)] },
  { id: 'nades', name: $t('Гранаты'), cols: [
    num('ud', $t('Урон'), $t('Урон гранатами')), num('fl', $t('Ослепил'), $t('Ослеплено врагов')), col('flt', $t('Секунд'), $t('Сколько секунд враги были слепы'), (c) => n(c, 'flt'), f1),
    num('fa', $t('Флеш-пом.'), $t('Убийства по ослеплённым тобой')), num('gr', $t('Брошено'), $t('Всего брошено гранат'))] },
  { id: 'open', name: $t('Первые'), cols: [
    num('ok', $t('Убил'), $t('Первые убийства в раунде')), { ...num('od', $t('Умер'), $t('Первые смерти в раунде')), low: true },
    col('tries', $t('Попыток'), $t('Участвовал в первой дуэли'), (c) => n(c, 'ok') + n(c, 'od')), col('succ', $t('Успех'), $t('Выигранные первые дуэли'), (c) => (n(c, 'ok') ? n(c, 'ok') / (n(c, 'ok') + n(c, 'od')) : 0), pct)] },
  { id: 'trade', name: $t('Размены'), cols: [num('tk', $t('Разменял'), $t('Отомстил за своего за 5 секунд')), num('td', $t('Разменян'), $t('За него отомстили за 5 секунд'))] },
  { id: 'clutch', name: $t('Клатчи'), cols: [
    ...[5, 4, 3, 2, 1].map((x) => num(`c${x}`, `1v${x}`, $t('Выиграно один против {0}', [x]))), num('cl', $t('Ситуаций'), $t('Остался последним')),
    col('succ', $t('Успех'), $t('Выигранные клатчи'), (c) => (n(c, 'cl') ? clutches(c) / n(c, 'cl') : 0), pct)] },
  { id: 'multi', name: $t('Мульти'), cols: [
    col('mk', $t('Всего'), $t('Раунды с двумя и более убийствами'), multi), ...[5, 4, 3, 2].map((x) => num(`m${x}`, `${x}K`, $t('Раунды с {0} убийствами', [x])))] },
];

const WHY: Record<string, [string, string]> = {
  1: ['✹', $t('взрыв бомбы')], 7: ['✂', $t('бомба обезврежена')], 8: ['☠', $t('все террористы убиты')], 9: ['☠', $t('весь спецназ убит')], 12: ['⏱', $t('время вышло')],
};

export function MatchStats() {
  const { id } = useParams();
  const { uid } = useSession();
  const nav = useNavigate();
  const st = useStats();
  const { run, busy } = useAction(st.reload);
  const [side, setSide] = useState<Side>('all');
  const [view, setView] = useState('main');
  const [who, setWho] = useState<string | null>(null);
  const [vs, setVs] = useState('');
  if (!uid) return <Navigate to={`/login?next=/stats/m/${id}`} replace />;
  if (!st.data) return <Loading />;
  const m = st.data.matches.find((x) => x.id === id);
  if (!m) return <NotFound text={$t('Такого матча нет')} />;

  const name = (p: DemoPlayer) => withNick(st.data!.people[p.steam]?.name, p.name);
  const rows: Row[] = m.players.map((p) => ({ p, c: sideOf(p, side) }));
  const full = m.players.map((p) => ({ steam: p.steam, name: name(p), all: sideOf(p, 'all'), f: p.f, w: p.w })).sort((a, b) => rating(b.all) - rating(a.all));
  const winner = m.a.score > m.b.score ? 'a' : 'b';
  const mvp = full.find((x) => m.players.find((p) => p.steam === x.steam)!.team === winner)!;
  const cur = full.find((x) => x.steam === (who ?? mvp.steam)) ?? mvp;
  const partial = noDemo(m);
  const cols = VIEWS.find((v) => v.id === view)!.cols.filter((c) => !partial || c.key !== 'first');
  const order = winner === 'a' ? (['a', 'b'] as const) : (['b', 'a'] as const);
  const A = m.players.filter((p) => p.team === 'a'), B = m.players.filter((p) => p.team === 'b');

  return (
    <div className="page wide">
      <TopBar back="/stats?tab=matches" title={`${mapName(m.map)} · ${day(m.playedAt)}`} />
      <div className="dark" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', alignItems: 'center', gap: 8 }}>
        <span className="u" style={{ fontSize: 13, overflowWrap: 'anywhere' }}>{m.a.name}</span>
        <span className="u9" style={{ fontSize: 44, lineHeight: 1, color: 'var(--lime)', letterSpacing: '-0.04em' }}>{m.a.score}:{m.b.score}</span>
        <span className="u" style={{ fontSize: 13, textAlign: 'right', overflowWrap: 'anywhere' }}>{m.b.name}</span>
      </div>

      <Rounds rounds={m.rounds} a={m.a.name} b={m.b.name} />

      {partial ? <p className="xs muted" style={{ margin: 0 }}>{$t('Матч без демки: нет разбивки по сторонам, выстрелов по оружию и кто кого ослепил.')}</p> : <div className="seg-switch n3" role="group" aria-label={$t('Сторона')}>
        {([['all', $t('Весь матч')], ['t', 'T'], ['ct', 'CT']] as const).map(([k, l]) => <button key={k} className={side === k ? 'on' : ''} aria-pressed={side === k} onClick={() => setSide(k)}>{l}</button>)}
      </div>}
      <div className="pill-scroll" role="group" aria-label={$t('Показатели')}>
        {VIEWS.map((v) => <button key={v.id} className={`pill${view === v.id ? ' on' : ''}`} aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.name}</button>)}
      </div>
      <div className="cols" style={{ gap: 16 }}>
        {order.map((t) => (
          <StatTable key={t + view} cols={cols} rows={rows.filter((r) => r.p.team === t)} bestOf={rows} id={(r) => r.p.steam} isMe={(r) => r.p.steam === st.data!.me}
            head={m[t].name.replace(/^team_/, '')} name={(r) => <><PlayerLink s={{ steam: r.p.steam, name: name(r.p) }} />{r.p.steam === mvp.steam && <span className="chip ink" style={{ marginLeft: 6, fontSize: 9, padding: '1px 5px' }}>MVP</span>}</>} />
        ))}
      </div>

      <div className="pill-scroll" role="group" aria-label={$t('Игрок')}>
        {full.map((s) => <button key={s.steam} className={`pill${s === cur ? ' on' : ''}`} aria-pressed={s === cur} onClick={() => setWho(s.steam)}>{s.name}</button>)}
      </div>
      <div className="cols">
        <RadarCard s={cur} others={full} vs={vs} onVs={setVs} />
        <div className="col" style={{ gap: 12 }}>
          <div className="section-title"><span>{$t('Кто кого')}</span><span className="xs">{$t('убил : умер')}</span></div>
          <div className="stat-scroll" tabIndex={0} role="region" aria-label={$t('Таблица, листается вбок')}>
            <table className="stat-table duels">
              <thead><tr><th scope="col" />{B.map((b) => <th key={b.steam} scope="col" title={name(b)}>{name(b)}</th>)}</tr></thead>
              <tbody>{A.map((a) => (
                <tr key={a.steam}><th scope="row">{name(a)}</th>
                  {B.map((b) => { const x = a.vs[b.steam] ?? 0, y = b.vs[a.steam] ?? 0; return <td key={b.steam}><span className={x > y ? 'best' : ''} style={{ marginRight: 0 }}>{x}:{y}</span></td>; })}</tr>
              ))}</tbody>
            </table>
          </div>
          <span className="xs muted">{m.by ? $t('Загрузил(а) {0}, {1}', [m.by, day(m.addedAt)]) : $t('Загружено {0}', [day(m.addedAt)])}</span>
          {m.canDelete && <button className="btn-text" style={{ alignSelf: 'flex-start' }} disabled={busy} onClick={async () => {
            if (!confirm($t('Удалить статистику этого матча у всех?'))) return;
            if ((await run('delete_demo', { p_demo: m.id }, $t('Статистика удалена'))) !== undefined) nav('/stats?tab=matches', { replace: true });
          }}>{$t('Удалить статистику матча')}</button>}
        </div>
      </div>
    </div>
  );
}

function Rounds({ rounds, a, b }: { rounds: RoundInfo[]; a: string; b: string }) {
  return (
    <div className="col g6">
      <div className="rounds">
        {rounds.map((r, i) => {
          const [icon, why] = WHY[r.why] ?? ['•', ''];
          const text = $t('Раунд {0}: {1} ({2}), {3}, выжило {4}', [i + 1, r.by === 'a' ? a : b, r.w.toUpperCase(), why, r.alive]);
          return <span key={i} className={`${r.by}${i === 12 ? ' half' : ''}`} title={text} role="img" aria-label={text}><span>{icon}</span><span>{i + 1}</span></span>;
        })}
      </div>
      <div className="row xs muted" style={{ gap: 12 }}><span className="row g4 nowrap"><span className="key won" />{a}</span><span className="row g4 nowrap"><span className="key" style={{ background: 'var(--ink)' }} />{b}</span></div>
    </div>
  );
}
