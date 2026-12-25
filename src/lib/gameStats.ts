// Статистика внутри игры: матчи с демками, игроки по людям на сайте, таблицы, приколы, метрики прогресса.
// Все формулы — из stats.ts и fun.ts (код Валеры); здесь только раскладка по игре и вечеру.
import type { Player } from '@shared/types.ts';
import { mapName } from '@shared/domain.ts';
import { $t } from '@shared/i18n.ts';
import type { Counters, DemoMatch, DemoPlayer, RoundInfo } from './statsTypes';
import {
  AXES, accuracy, adr, clutches, hsRate, kast, kd, multi, n, per, radar, rating, sideOf, summarize,
  type StatMatch, type Summary,
} from './stats';

export interface GPlayer extends DemoPlayer { user: string | null }
export interface GMatch {
  id: string; n: number; map: string; score_a: number; score_b: number; playedAt: string;
  by: string | null; by_name: string | null; canDelete: boolean;
  rounds: RoundInfo[]; a: { name: string; score: number }; b: { name: string; score: number }; players: GPlayer[];
}
export interface GameStatsData { canUpload: boolean; matches: GMatch[]; people: Record<string, Player> }

/** «1 · Mirage 13:9» — одна карта за вечер может быть несколько раз, поэтому всегда с номером. */
export const matchLabel = (m: { n: number; map: string; score_a: number; score_b: number }) => `${m.n} · ${mapName(m.map)} ${m.score_a}:${m.score_b}`;
export const matchTitle = (m: { n: number; map: string }) => $t('Матч {0} · {1}', [m.n, mapName(m.map)]);

/** Игрок = человек на сайте (u:id), а кто не связан — Steam-аккаунт. У человека может быть несколько аккаунтов. */
export const keyOf = (p: { steam: string; user?: string | null }) => (p.user ? `u:${p.user}` : p.steam);

/** Матчи игры → матчи для summarize: Steam заменён на ключ человека, в том числе в дуэлях. */
export function toStatMatches(ms: GMatch[]): StatMatch[] {
  return ms.map((m) => {
    const key = new Map(m.players.map((p) => [p.steam, keyOf(p)]));
    const re = (o: Record<string, number>) => {
      const r: Record<string, number> = {};
      for (const k in o) { const kk = key.get(k) ?? k; r[kk] = (r[kk] ?? 0) + o[k]; }
      return r;
    };
    return {
      id: m.id, canDelete: m.canDelete, by: m.by_name, addedAt: m.playedAt, playedAt: m.playedAt, map: m.map,
      a: m.a, b: m.b, rounds: m.rounds,
      players: m.players.map(({ user: _u, ...p }) => ({ ...p, steam: key.get(p.steam)!, vs: re(p.vs), tk: re(p.tk), tb: re(p.tb) })),
    };
  });
}

export interface EveningPlayer extends Summary { team: 'a' | 'b' }
/** Игроки по выбранным матчам. Имя — с сайта, а если не связан — ник из игры. */
export function players(ms: GMatch[], people: Record<string, Player>): Map<string, EveningPlayer> {
  const sm = toStatMatches(ms);
  const byKey: Record<string, Player> = {};
  for (const id in people) byKey[`u:${id}`] = people[id];
  const res = summarize([...sm].reverse(), byKey) as Map<string, EveningPlayer>;
  for (const s of res.values()) {
    s.name = s.person?.name ?? s.nick;
    const a = s.games.filter((g) => g.p.team === 'a').length;
    s.team = a * 2 >= s.games.length ? 'a' : 'b';
  }
  return res;
}

export const mvpOf = (ps: Iterable<Summary>) => [...ps].sort((a, b) => rating(b.all) - rating(a.all))[0] ?? null;

// ── Таблица игроков: разделы и колонки (как у Валеры) ──
export interface Col { key: string; label: string; title: string; get: (c: Counters) => number; fmt?: (v: number) => string; low?: boolean }
export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const f2 = (v: number) => v.toFixed(2);
export const f1 = (v: number) => v.toFixed(1);
export const int = (v: number) => String(Math.round(v));
const num = (key: string, label: string, title: string, low = false): Col => ({ key, label, title, get: (c) => n(c, key), low });
const col = (key: string, label: string, title: string, get: (c: Counters) => number, fmt?: (v: number) => string, low = false): Col => ({ key, label, title, get, fmt, low });

export const VIEWS: { id: string; name: () => string; hint: () => string; cols: () => Col[] }[] = [
  { id: 'main', name: () => $t('Общее'), hint: () => $t('Рейтинг (1.00 — средний игрок), убийства, смерти, помощь, урон за раунд (ADR), KAST — доля раундов, где игрок убил, помог, выжил или за него отомстили, HS — убийства в голову.'), cols: () => [
    col('rating', $t('Рейт.'), $t('Рейтинг HLTV 1.0: 1.00 — средний игрок'), rating, f2), num('k', 'K', $t('Убийства')), num('d', 'D', $t('Смерти'), true), num('a', 'A', $t('Помощь')),
    col('adr', 'ADR', $t('Средний урон за раунд'), adr), col('kast', 'KAST', $t('Раунды, где убил, помог, выжил или был разменян'), kast, pct), col('hs', 'HS', $t('Доля убийств в голову'), hsRate, pct)] },
  { id: 'aim', name: () => $t('Аим'), hint: () => $t('Точность стрельбы, точность первого выстрела, доля попаданий в голову и сколько патронов уходит на одно убийство.'), cols: () => [
    col('acc', $t('Точн.'), $t('Точность стрельбы'), accuracy, pct), col('first', $t('1-й выстр.'), $t('Точность первого выстрела'), (c) => per(c, 'fh', 'fs'), pct),
    col('head', $t('В голову'), $t('Доля попаданий в голову'), (c) => per(c, 'hh', 'hit'), pct),
    col('spk', $t('Патр./K'), $t('Патронов на одно убийство'), (c) => (n(c, 'k') ? per(c, 'sh', 'k') : Infinity), (v) => (Number.isFinite(v) ? int(v) : '—'), true)] },
  { id: 'nades', name: () => $t('Гранаты'), hint: () => $t('Урон гранатами, сколько врагов ослепил и на сколько секунд, флеш-помощь — убийства по ослеплённым тобой, сколько гранат брошено.'), cols: () => [
    num('ud', $t('Урон'), $t('Урон гранатами')), num('fl', $t('Ослепил'), $t('Ослеплено врагов')), col('flt', $t('Секунд'), $t('Сколько секунд враги были слепы'), (c) => n(c, 'flt'), f1),
    num('fa', $t('Флеш-пом.'), $t('Убийства по ослеплённым тобой')), num('gr', $t('Брошено'), $t('Всего брошено гранат'))] },
  { id: 'open', name: () => $t('Первая дуэль'), hint: () => $t('Кто открывает раунд: первое убийство в раунде или первая смерть. Попыток — сколько раз игрок участвовал в первой дуэли, успех — сколько из них выиграл.'), cols: () => [
    num('ok', $t('Убил'), $t('Первые убийства в раунде')), num('od', $t('Умер'), $t('Первые смерти в раунде'), true),
    col('tries', $t('Попыток'), $t('Участвовал в первой дуэли'), (c) => n(c, 'ok') + n(c, 'od')),
    col('succ', $t('Успех'), $t('Выигранные первые дуэли'), (c) => (n(c, 'ok') ? n(c, 'ok') / (n(c, 'ok') + n(c, 'od')) : 0), pct)] },
  { id: 'trade', name: () => $t('Размены'), hint: () => $t('Разменял — отомстил за своего в течение 5 секунд. Разменян — за него отомстили в течение 5 секунд.'), cols: () => [num('tk', $t('Разменял'), $t('Отомстил за своего за 5 секунд')), num('td', $t('Разменян'), $t('За него отомстили за 5 секунд'))] },
  { id: 'clutch', name: () => $t('Клатчи'), hint: () => $t('Клатч — игрок остался последним в команде. 1v2 — выиграл раунд один против двоих, и так далее.'), cols: () => [
    ...[5, 4, 3, 2, 1].map((x) => num(`c${x}`, `1v${x}`, $t('Выиграно один против {0}', [x]))), num('cl', $t('Ситуаций'), $t('Остался последним')),
    col('succ', $t('Успех'), $t('Выигранные клатчи'), (c) => (n(c, 'cl') ? clutches(c) / n(c, 'cl') : 0), pct)] },
  { id: 'multi', name: () => $t('Мульти'), hint: () => $t('Раунды, где игрок сделал 2, 3, 4 или 5 убийств (5K — эйс).'), cols: () => [
    col('mk', $t('Всего'), $t('Раунды с двумя и более убийствами'), multi), ...[5, 4, 3, 2].map((x) => num(`m${x}`, `${x}K`, $t('Раунды с {0} убийствами', [x])))] },
];

// ── Приколы: каждая номинация — таблица всех игроков, у кого есть значение ──
export interface RankRow { key: string; name: string; value: string; sub?: string }
export interface Rank { id: string; title: string; note: string; rows: RankRow[] }

type P = EveningPlayer;
const rankBy = (list: P[], v: (s: P) => number, show: (s: P) => string, opt: { low?: boolean; ok?: (s: P) => boolean; sub?: (s: P) => string } = {}) =>
  list.filter((s) => (opt.ok ? opt.ok(s) : true) && Number.isFinite(v(s)))
    .sort((a, b) => (opt.low ? v(a) - v(b) : v(b) - v(a)))
    .map((s) => ({ key: s.steam, name: s.name, value: show(s), sub: opt.sub?.(s) }));

/** Огонь по своим — как в fun.ts: урон, ослепил своих, ослепил себя, кто кому светит, убил своего. */
export function friendlyFire(ps: Map<string, P>): Rank[] {
  const list = [...ps.values()];
  const sec = (v: number) => $t('{0} с', [Math.round(v)]);
  const avg = (s: P, k: string, unit = '') => $t('{0} за матч', [`${f1(n(s.f, k) / s.games.length)}${unit}`]);
  const pairs = (key: 'tk' | 'tb', show: (v: number) => string): RankRow[] => list.flatMap((from) => Object.entries(from[key])
    .map(([to, v]) => ({ from, to: ps.get(to), v }))).filter((x) => x.to && x.v > 0).sort((a, b) => b.v - a.v)
    .map((x) => ({ key: x.from.steam + x.to!.steam, name: `${x.from.name} → ${x.to!.name}`, value: show(x.v) }));
  return [
    { id: 'td', title: $t('Урон по своим'), note: $t('за вечер'), rows: rankBy(list, (s) => n(s.f, 'td'), (s) => int(n(s.f, 'td')), { ok: (s) => n(s.f, 'td') >= 1, sub: (s) => avg(s, 'td') }) },
    { id: 'tb', title: $t('Ослепил своих'), note: $t('секунд'), rows: rankBy(list, (s) => n(s.f, 'tbt'), (s) => sec(n(s.f, 'tbt')), { ok: (s) => n(s.f, 'tbt') >= 1, sub: (s) => $t('{0} раз', [n(s.f, 'tbn')]) }) },
    { id: 'sb', title: $t('Ослепил сам себя'), note: $t('секунд'), rows: rankBy(list, (s) => n(s.f, 'sb'), (s) => sec(n(s.f, 'sb')), { ok: (s) => n(s.f, 'sb') >= 1 }) },
    { id: 'tbp', title: $t('Кто кому светит в глаза'), note: $t('секунд'), rows: pairs('tb', sec) },
    { id: 'tkp', title: $t('Убил своего'), note: $t('раз'), rows: pairs('tk', (v) => String(v)) },
  ];
}

/** Рекорды — как records() в fun.ts, но строка на каждого игрока: его лучший матч. */
export function records(ps: Map<string, P>, ms: GMatch[]): Rank[] {
  const byId = new Map(ms.map((m) => [m.id, m]));
  const list = [...ps.values()];
  const top = (id: string, title: string, note: string, v: (g: P['games'][number], c: Counters) => number | undefined, show: (v: number) => string, low = false): Rank => {
    const rows = list.map((s) => {
      let best: { v: number; m: string } | null = null;
      for (const g of s.games) {
        const x = v(g, sideOf(g.p, 'all'));
        if (x != null && Number.isFinite(x) && (!best || (low ? x < best.v : x > best.v))) best = { v: x, m: g.m.id };
      }
      return best && (low || best.v > 0) ? { s, ...best } : null;
    }).filter((x): x is NonNullable<typeof x> => !!x).sort((a, b) => (low ? a.v - b.v : b.v - a.v));
    return { id, title, note, rows: rows.map((r) => ({ key: r.s.steam, name: r.s.name, value: show(r.v), sub: byId.get(r.m) ? matchTitle(byId.get(r.m)!) : undefined })) };
  };
  const full = (c: Counters) => n(c, 'r') >= 12;
  return [
    top('fast', $t('Самая быстрая смерть'), $t('от начала раунда'), (g) => g.p.f.fast, (v) => $t('{0} с', [v]), true),
    top('far', $t('Самый дальний выстрел'), $t('метры'), (g) => g.p.f.far, (v) => $t('{0} м', [Math.round(v)])),
    top('best', $t('Матч жизни'), $t('рейтинг за матч'), (_g, c) => (full(c) ? rating(c) : undefined), f2),
    top('worst', $t('Лучше бы не заходил'), $t('худший рейтинг за матч'), (_g, c) => (full(c) ? rating(c) : undefined), f2, true),
    top('kills', $t('Больше всего убийств за матч'), $t('убийства'), (_g, c) => c.k, (v) => String(v)),
    top('deaths', $t('Больше всего смертей за матч'), $t('смерти'), (_g, c) => c.d, (v) => String(v)),
  ];
}

/** Звания — формулы awards() из fun.ts; за вечер без порога «от 3 матчей», клатчи — от одной ситуации. */
export const TITLES: { id: string; title: () => string; note: () => string; v: (s: Summary) => number; show: (s: Summary) => string; ok?: (s: Summary) => boolean }[] = (() => {
  const total = (id: string, title: () => string, note: () => string, key: string) =>
    ({ id, title, note, v: (s: Summary) => n(s.f, key) / s.games.length, show: (s: Summary) => String(Math.round(n(s.f, key))), ok: (s: Summary) => n(s.f, key) > 0 });
  return [
    { id: 'od', title: () => $t('Первый на тот свет'), note: () => $t('чаще всех умирает первым в раунде'), v: (s) => per(s.all, 'od'), show: (s) => $t('{0}% раундов', [Math.round(per(s.all, 'od') * 100)]), ok: (s) => n(s.all, 'od') > 0 },
    { id: 'spray', title: () => $t('Поливатель'), note: () => $t('больше всех патронов на одно убийство'), v: (s) => per(s.all, 'sh', 'k'), show: (s) => $t('{0} патр.', [Math.round(per(s.all, 'sh', 'k'))]), ok: (s) => n(s.all, 'k') > 0 && n(s.all, 'sh') > 0 },
    { id: 'blindaim', title: () => $t('Имперский штурмовик'), note: () => $t('самая низкая точность'), v: (s) => -accuracy(s.all), show: (s) => pct(accuracy(s.all)), ok: (s) => n(s.all, 'sh') > 0 },
    { id: 'clutch', title: () => $t('Человек-клатч'), note: () => $t('лучший процент раундов «один против всех»'), v: (s) => clutches(s.all) / n(s.all, 'cl'), show: (s) => $t('{0} из {1}', [clutches(s.all), n(s.all, 'cl')]), ok: (s) => n(s.all, 'cl') > 0 },
    { id: 'choke', title: () => $t('Почти затащил'), note: () => $t('чаще всех проигрывает клатчи'), v: (s) => 1 - clutches(s.all) / n(s.all, 'cl'), show: (s) => $t('{0} из {1}', [n(s.all, 'cl') - clutches(s.all), n(s.all, 'cl')]), ok: (s) => n(s.all, 'cl') > 0 },
    { id: 'nades', title: () => $t('Склад боеприпасов'), note: () => $t('больше всех гранат за раунд'), v: (s) => per(s.all, 'gr'), show: (s) => f1(per(s.all, 'gr')) },
    { id: 'nonades', title: () => $t('Гранаты? Не слышал'), note: () => $t('меньше всех гранат за раунд'), v: (s) => -Math.max(0.01, per(s.all, 'gr')), show: (s) => f1(per(s.all, 'gr')) },
    { id: 'waste', title: () => $t('Инвестор года'), note: () => $t('меньше всех урона на 1000 $'), v: (s) => -n(s.all, 'dmg') / n(s.f, 'cash'), show: (s) => $t('{0} урона', [Math.round((n(s.all, 'dmg') / n(s.f, 'cash')) * 1000)]), ok: (s) => n(s.f, 'cash') > 0 },
    total('wb', () => $t('Рентген'), () => $t('убийства сквозь стены'), 'wb'),
    total('sm', () => $t('Видит сквозь дым'), () => $t('убийства через смок'), 'sm'),
    total('kn', () => $t('Мясник'), () => $t('убийства ножом'), 'kn'),
    total('zs', () => $t('Электрик'), () => $t('убийства из Zeus'), 'zs'),
    total('bk', () => $t('Стреляет на слух'), () => $t('убийства вслепую'), 'bk'),
    total('ns', () => $t('Прицел для слабаков'), () => $t('убийства из снайперки без зума'), 'ns'),
    total('nk', () => $t('Пиротехник'), () => $t('убийства гранатами и огнём'), 'nk'),
    total('bomb', () => $t('Не успел отбежать'), () => $t('смерти от взрыва бомбы'), 'bomb'),
    total('fall', () => $t('Лестницы для слабаков'), () => $t('урон от падений'), 'fall'),
    total('df', () => $t('Сапёр'), () => $t('обезвреженные бомбы'), 'df'),
  ];
})();

export function titles(ps: Map<string, P>): Rank[] {
  const list = [...ps.values()];
  return TITLES.map((t) => ({ id: t.id, title: t.title(), note: t.note(), rows: rankBy(list, t.v, t.show, { ok: t.ok }) }));
}

// ── «Мой прогресс»: все метрики, точка — один вечер ──
export interface Metric { id: string; group: () => string; name: () => string; get: (s: Summary) => number; fmt: (v: number) => string; low?: boolean }
const perMatch = (k: string, src: 'all' | 'f' = 'all') => (s: Summary) => n(s[src], k) / Math.max(1, s.games.length);
const m = (id: string, group: () => string, name: () => string, get: (s: Summary) => number, fmt: (v: number) => string = f1, low = false): Metric => ({ id, group, name, get, fmt, low });
const G = {
  main: () => $t('Общее'), aim: () => $t('Аим'), nades: () => $t('Гранаты'), open: () => $t('Первая дуэль'),
  tc: () => $t('Размены и клатчи'), rose: () => $t('Роза'), ff: () => $t('Огонь по своим'), titles: () => $t('Звания'),
};
export const METRICS: Metric[] = [
  m('rating', G.main, () => $t('Рейтинг'), (s) => rating(s.all), f2),
  m('k', G.main, () => $t('Убийства'), perMatch('k')),
  m('d', G.main, () => $t('Смерти'), perMatch('d'), f1, true),
  m('a', G.main, () => $t('Помощь'), perMatch('a')),
  m('kd', G.main, () => 'K/D', (s) => kd(s.all), f2),
  m('adr', G.main, () => 'ADR', (s) => adr(s.all), int),
  m('kast', G.main, () => 'KAST', (s) => kast(s.all), pct),
  m('hs', G.main, () => 'HS %', (s) => hsRate(s.all), pct),
  m('win', G.main, () => $t('Доля побед'), (s) => s.wins / Math.max(1, s.games.length), pct),
  m('acc', G.aim, () => $t('Точность'), (s) => accuracy(s.all), pct),
  m('first', G.aim, () => $t('1-й выстрел'), (s) => per(s.all, 'fh', 'fs'), pct),
  m('head', G.aim, () => $t('В голову (попадания)'), (s) => per(s.all, 'hh', 'hit'), pct),
  m('spk', G.aim, () => $t('Патронов на убийство'), (s) => per(s.all, 'sh', 'k'), int, true),
  m('ud', G.nades, () => $t('Урон гранатами'), (s) => per(s.all, 'ud')),
  m('fl', G.nades, () => $t('Ослепил врагов'), perMatch('fl')),
  m('flt', G.nades, () => $t('Секунд слепоты'), perMatch('flt')),
  m('fa', G.nades, () => $t('Флеш-помощь'), perMatch('fa')),
  m('gr', G.nades, () => $t('Брошено гранат'), (s) => per(s.all, 'gr')),
  m('ok', G.open, () => $t('Первые убийства'), perMatch('ok')),
  m('od', G.open, () => $t('Первые смерти'), perMatch('od'), f1, true),
  m('tries', G.open, () => $t('Попыток первой дуэли'), (s) => (n(s.all, 'ok') + n(s.all, 'od')) / Math.max(1, s.games.length)),
  m('succ', G.open, () => $t('Выиграно первых дуэлей'), (s) => (n(s.all, 'ok') ? n(s.all, 'ok') / (n(s.all, 'ok') + n(s.all, 'od')) : 0), pct),
  m('tk', G.tc, () => $t('Разменял'), perMatch('tk')),
  m('td', G.tc, () => $t('Разменян'), perMatch('td')),
  m('cl', G.tc, () => $t('Клатч-ситуаций'), perMatch('cl')),
  m('clw', G.tc, () => $t('Выиграно клатчей'), (s) => clutches(s.all) / Math.max(1, s.games.length)),
  m('mk', G.tc, () => $t('Раунды 2K+'), (s) => multi(s.all) / Math.max(1, s.games.length)),
  m('ace', G.tc, () => $t('Эйсы'), (s) => n(s.all, 'm5'), int),
  ...AXES.map((a, i) => m(`rose_${a.id}`, G.rose, a.name, (s) => radar(s.all, s.f)[i], int)),
  m('fftd', G.ff, () => $t('Урон по своим'), perMatch('td', 'f'), int, true),
  m('fftb', G.ff, () => $t('Ослепил своих'), perMatch('tbt', 'f'), f1, true),
  m('ffsb', G.ff, () => $t('Ослепил сам себя'), perMatch('sb', 'f'), f1, true),
  ...TITLES.map((t) => m(`t_${t.id}`, G.titles, t.title, (s) => Math.abs(t.v(s)) || 0, f2)),
];
/** Быстрые кнопки над графиком. */
export const QUICK = ['rating', 'kd', 'adr', 'kast', 'hs', 'clw', 'fftd'];

export interface ProgressGame { code: string; starts_at: string; tz: string; matches: { id: string; n: number; map: string; score_a: number; score_b: number; won: boolean; p: DemoPlayer }[] }
/** Сводка игрока за один вечер — из своих строк демок. */
export function eveningSummary(g: ProgressGame): Summary {
  const ms: StatMatch[] = g.matches.map((x) => ({
    id: x.id, canDelete: false, by: null, addedAt: g.starts_at, playedAt: g.starts_at, map: x.map, rounds: [],
    a: { name: '', score: x.score_a }, b: { name: '', score: x.score_b }, players: [{ ...x.p, steam: 'me' }],
  }));
  return summarize(ms, {}).get('me')!;
}

// ── Отпечаток демки (как private.demo_hash): та же демка — тот же отпечаток ──
const sum = (p: Pick<DemoPlayer, 't' | 'ct' | 'x'>, k: string) => n(p.t, k) + n(p.ct, k) + n(p.x ?? {}, k);
export function demoKey(d: Pick<DemoMatch, 'map' | 'rounds' | 'players'> & { a: { score: number }; b: { score: number } }) {
  return [d.map, Math.min(d.a.score, d.b.score), Math.max(d.a.score, d.b.score),
    d.rounds.map((r) => `${r.w}${r.why}${r.alive}`).join(','),
    [...d.players].sort((x, y) => (x.steam < y.steam ? -1 : 1)).map((p) => `${p.steam}:${sum(p, 'k')}:${sum(p, 'd')}:${sum(p, 'dmg')}`).join(',')].join('|');
}
