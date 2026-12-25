// Сводка по игрокам из матчей: средние, рейтинг, «роза» и лучшее/худшее оружие.
import type { Player } from '@shared/types.ts';
import { $t } from '@shared/i18n.ts';
import type { Counters, DemoMatch, DemoPlayer, WeaponStat } from './statsTypes';

export interface StatMatch extends Omit<DemoMatch, 'source'> { id: string; canDelete: boolean; by: string | null; addedAt: string }
export interface SiteUser { id: string; name: string; steam: string | null }
export type StatsRole = 'owner' | 'uploader' | null;
/** role и users — только у тех, кто может загружать; people — связанные с сайтом игроки (steam → человек) */
export interface StatsData { me: string | null; role: StatsRole; matches: StatMatch[]; people: Record<string, Player>; users: SiteUser[] | null }
export type Side = 'all' | 't' | 'ct';

export const add = (to: Counters, from: Counters) => { for (const k in from) to[k] = (to[k] ?? 0) + from[k]; return to; };
const addWeapon = (to: Record<string, WeaponStat>, id: string, x: WeaponStat) => {
  const o = (to[id] ??= { s: 0, h: 0, hh: 0, d: 0, k: 0, hk: 0 });
  for (const k in o) o[k as keyof WeaponStat] += x[k as keyof WeaponStat];
};
export const sideOf = (p: Pick<DemoPlayer, 't' | 'ct' | 'x'>, s: Side): Counters => (s === 'all' ? add(add({ ...p.t }, p.ct), p.x ?? {}) : p[s]);
export const noDemo = (m: Pick<DemoMatch, 'players'>) => m.players.some((p) => p.x);

/** Имена на сайте повторяются, поэтому рядом — ник из игры. */
export const withNick = (name: string | undefined, nick: string | undefined) =>
  (!name ? nick ?? '' : !nick || name.toLowerCase() === nick.toLowerCase() ? name : `${name} (${nick})`);

export interface Summary {
  steam: string; name: string; nick: string; person: Player | null;
  games: { m: StatMatch; p: DemoPlayer; won: boolean }[];
  wins: number; t: Counters; ct: Counters; all: Counters; f: Counters;
  w: Record<string, WeaponStat>; vs: Record<string, number>; tk: Record<string, number>; tb: Record<string, number>;
}

/** Собрать игроков по матчам (матчи — от новых к старым, имя берём из последнего). */
export function summarize(matches: StatMatch[], people: Record<string, Player>): Map<string, Summary> {
  const res = new Map<string, Summary>();
  for (const m of matches) for (const p of m.players) {
    let s = res.get(p.steam);
    if (!s) res.set(p.steam, s = { steam: p.steam, name: withNick(people[p.steam]?.name, p.name), nick: p.name, person: people[p.steam] ?? null,
                                   games: [], wins: 0, t: {}, ct: {}, all: {}, f: {}, w: {}, vs: {}, tk: {}, tb: {} });
    const won = p.team === 'a' ? m.a.score > m.b.score : m.b.score > m.a.score;
    s.games.push({ m, p, won });
    if (won) s.wins++;
    add(s.t, p.t); add(s.ct, p.ct); add(s.all, sideOf(p, 'all'));
    const { fast, far, ...sum } = p.f; // рекорды не складываем
    add(s.f, sum);
    if (fast != null) s.f.fast = Math.min(s.f.fast ?? Infinity, fast);
    if (far != null) s.f.far = Math.max(s.f.far ?? 0, far);
    add(s.vs, p.vs); add(s.tk, p.tk); add(s.tb, p.tb);
    for (const w in p.w) addWeapon(s.w, w, p.w[w]);
  }
  return res;
}

const div = (a = 0, b = 0) => (b ? a / b : 0);
export const n = (c: Counters, k: string) => c[k] ?? 0;
export const multi = (c: Counters) => n(c, 'm2') + n(c, 'm3') + n(c, 'm4') + n(c, 'm5');
export const clutches = (c: Counters) => n(c, 'c1') + n(c, 'c2') + n(c, 'c3') + n(c, 'c4') + n(c, 'c5');

/** HLTV 1.0: 1.00 — средний игрок. У Cybershoke своя закрытая формула, цифры чуть отличаются. */
export function rating(c: Counters) {
  const r = n(c, 'r');
  if (!r) return 0;
  const single = n(c, 'k') - 2 * n(c, 'm2') - 3 * n(c, 'm3') - 4 * n(c, 'm4') - 5 * n(c, 'm5');
  const mk = Math.max(0, single) + 4 * n(c, 'm2') + 9 * n(c, 'm3') + 16 * n(c, 'm4') + 25 * n(c, 'm5');
  return (n(c, 'k') / r / 0.679 + 0.7 * (r - n(c, 'd')) / r / 0.317 + mk / r / 1.277) / 2.7;
}
export const per = (c: Counters, k: string, by = 'r') => div(c[k], c[by]);
export const adr = (c: Counters) => per(c, 'dmg');
export const kd = (c: Counters) => div(c.k, Math.max(1, n(c, 'd')));
export const kast = (c: Counters) => per(c, 'kast');
export const hsRate = (c: Counters) => per(c, 'hs', 'k');
export const accuracy = (c: Counters) => per(c, 'hit', 'sh');

// ── «Роза»: пять осей 0–100, как у Cybershoke. Границы шкал постоянные, поэтому оценки сравнимы между матчами.
export const AXES = [
  { id: 'aim', name: () => $t('Аим'), hint: () => $t('точность, первый выстрел, хедшоты') },
  { id: 'eco', name: () => $t('Экономика'), hint: () => $t('урон на потраченные деньги') },
  { id: 'pos', name: () => $t('Позиция'), hint: () => $t('выживание, KAST, редко умирает первым') },
  { id: 'util', name: () => $t('Гранаты'), hint: () => $t('урон гранатами и ослеплённые враги') },
  { id: 'imp', name: () => $t('Импакт'), hint: () => $t('урон, первые убийства, мультикиллы') },
] as const;
const scale = (v: number, lo: number, hi: number) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
export function radar(c: Counters, f: Counters): number[] {
  const mean = (...v: number[]) => Math.round(100 * v.reduce((a, b) => a + b, 0) / v.length);
  return [
    // первых выстрелов нет в матчах без демки — тогда считаем без них
    mean(scale(accuracy(c), 0.12, 0.34), ...(c.fs ? [scale(per(c, 'fh', 'fs'), 0.08, 0.42)] : []), scale(hsRate(c), 0.2, 0.7)),
    mean(scale(div(c.dmg, n(f, 'cash') / 1000), 15, 45)),
    mean(scale(per(c, 'surv'), 0.15, 0.55), scale(kast(c), 0.5, 0.9), scale(-per(c, 'od'), -0.2, -0.02)),
    mean(scale(per(c, 'ud'), 0, 7), scale(per(c, 'fl'), 0, 0.5)),
    mean(scale(adr(c), 40, 110), scale(per(c, 'ok'), 0, 0.2), scale(multi(c) / Math.max(1, n(c, 'r')), 0.03, 0.3)),
  ];
}

// ── Оружие ──
const NAMES: Record<string, string> = {
  ak47: 'AK-47', m4a1_silencer: 'M4A1-S', m4a1: 'M4A4', awp: 'AWP', ssg08: 'SSG 08', galilar: 'Galil AR', famas: 'FAMAS', aug: 'AUG', sg556: 'SG 553',
  scar20: 'SCAR-20', g3sg1: 'G3SG1', usp_silencer: 'USP-S', hkp2000: 'P2000', usp_p2000: 'USP-S / P2000', glock: 'Glock-18', deagle: 'Desert Eagle', revolver: 'R8', p250: 'P250',
  cz75a: 'CZ75', fiveseven: 'Five-SeveN', tec9: 'Tec-9', elite: 'Dual Berettas', mp9: 'MP9', mac10: 'MAC-10', mp7: 'MP7', mp5sd: 'MP5-SD', ump45: 'UMP-45',
  p90: 'P90', bizon: 'PP-Bizon', nova: 'Nova', xm1014: 'XM1014', mag7: 'MAG-7', sawedoff: 'Sawed-Off', m249: 'M249', negev: 'Negev', taser: 'Zeus',
};
export const weaponName = (id: string) => NAMES[id]
  ?? ({ knife: $t('Нож'), hegrenade: $t('Граната'), molotov: $t('Молотов') } as Record<string, string>)[id] ?? id;
const SNIPERS = new Set(['awp', 'ssg08', 'scar20', 'g3sg1']);

export interface WeaponLine extends WeaponStat { id: string; vsAvg: number }
/** Оружие игрока. vsAvg — урон за выстрел относительно среднего по всей компании с этим же оружием (1 — как все). */
export function weaponLines(w: Record<string, WeaponStat>, group: Record<string, WeaponStat>): WeaponLine[] {
  return Object.entries(w).map(([id, x]) => ({ ...x, id, vsAvg: div(div(x.d, x.s), div(group[id]?.d, group[id]?.s)) }))
    .sort((a, b) => b.k - a.k || b.d - a.d);
}
export function groupWeapons(all: Iterable<Summary>) {
  const res: Record<string, WeaponStat> = {};
  for (const s of all) for (const w in s.w) addWeapon(res, w, s.w[w]);
  return res;
}
/** Меньше выстрелов — случайность, а не навык. */
export const enoughShots = (l: { id: string; s: number }) => l.s >= (SNIPERS.has(l.id) ? 20 : 100);
export function weaponPicks(lines: WeaponLine[]) {
  const fair = lines.filter(enoughShots).sort((a, b) => b.vsAvg - a.vsAvg);
  return { fav: lines.find((l) => l.k > 0) ?? null, best: fair.length > 1 ? fair[0] : null, worst: fair.length > 1 ? fair[fair.length - 1] : null };
}

/** Короткое прозвище по стилю игры. */
export function role(w: Record<string, WeaponStat>, c: Counters, f: Counters): string {
  const r = radar(c, f), top = r.indexOf(Math.max(...r));
  if (r[top] < 45) return $t('В поиске себя');
  if (div(w.awp?.k, c.k) > 0.25) return $t('Снайпер');
  if (per(c, 'ok') > 0.13 && per(c, 'ok') > per(c, 'od')) return $t('Агрессивный энтри');
  return [$t('Меткий стрелок'), $t('Экономист'), $t('Надёжная опора'), $t('Гренадёр'), $t('Машина урона')][top];
}
