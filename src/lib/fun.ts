// Вкладка «Приколы»: дуэли, огонь по своим, рекорды и шуточные звания.
import { $t } from '@shared/i18n.ts';
import { accuracy, clutches, n, per, rating, sideOf, type StatMatch, type Summary } from './stats';

export interface Duel { a: Summary; b: Summary; ab: number; ba: number }
export function duels(players: Map<string, Summary>): Duel[] {
  const list = [...players.values()], res: Duel[] = [];
  list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
    const ab = a.vs[b.steam] ?? 0, ba = b.vs[a.steam] ?? 0;
    if (ab + ba) res.push(ab >= ba ? { a, b, ab, ba } : { a: b, b: a, ab: ba, ba: ab });
  }));
  return res.sort((x, y) => y.ab + y.ba - x.ab - x.ba);
}
/** Кого игрок чаще всего убивает и кто чаще всего убивает его. */
export function rivals(s: Summary, players: Map<string, Summary>) {
  const rows = [...players.values()].filter((o) => o !== s).map((o) => ({ o, k: s.vs[o.steam] ?? 0, d: o.vs[s.steam] ?? 0 })).filter((r) => r.k + r.d);
  return rows.sort((x, y) => y.k + y.d - x.k - x.d);
}

/** Пары «кто → кому»: убил своего или ослепил своего. */
export function pairs(players: Map<string, Summary>, key: 'tk' | 'tb') {
  return [...players.values()].flatMap((from) => Object.entries(from[key]).map(([to, v]) => ({ from, to: players.get(to), v })))
    .filter((x) => x.to).sort((a, b) => b.v - a.v);
}

export interface FunRecord { id: string; title: string; who: Summary; value: string; m: StatMatch }
export function records(players: Map<string, Summary>): FunRecord[] {
  const games = [...players.values()].flatMap((s) => s.games.map((g) => ({ s, ...g, c: sideOf(g.p, 'all') })));
  const top = (id: string, title: string, v: (g: (typeof games)[number]) => number | undefined, show: (v: number) => string, low = false): FunRecord[] => {
    let best: (typeof games)[number] | null = null, bv = 0;
    for (const g of games) { const x = v(g); if (x != null && (!best || (low ? x < bv : x > bv))) { best = g; bv = x; } }
    return best && (low || bv > 0) ? [{ id, title, who: best.s, value: show(bv), m: best.m }] : [];
  };
  const full = (g: (typeof games)[number]) => n(g.c, 'r') >= 12;
  return [
    ...top('fast', $t('Самая быстрая смерть'), (g) => g.p.f.fast, (v) => $t('{0} с от начала раунда', [v]), true),
    ...top('far', $t('Самый дальний выстрел'), (g) => g.p.f.far, (v) => $t('{0} м', [Math.round(v)])),
    ...top('best', $t('Матч жизни'), (g) => (full(g) ? rating(g.c) : undefined), (v) => $t('рейтинг {0}', [v.toFixed(2)])),
    ...top('worst', $t('Лучше бы не заходил'), (g) => (full(g) ? rating(g.c) : undefined), (v) => $t('рейтинг {0}', [v.toFixed(2)]), true),
    ...top('kills', $t('Больше всего убийств за матч'), (g) => g.c.k, (v) => String(v)),
    ...top('deaths', $t('Больше всего смертей за матч'), (g) => g.c.d, (v) => String(v)),
  ];
}

export interface Award { id: string; title: string; note: string; who: Summary; value: string }
/** Звания: у кого показатель выше в среднем за матч (или раунд). Нужно хотя бы 3 матча. */
export function awards(players: Map<string, Summary>): Award[] {
  const list = [...players.values()].filter((s) => s.games.length >= 3);
  const res: Award[] = [];
  const give = (id: string, title: string, note: string, v: (s: Summary) => number, show: (s: Summary) => string, ok: (s: Summary) => boolean = () => true) => {
    const best = list.filter((s) => ok(s) && Number.isFinite(v(s))).sort((a, b) => v(b) - v(a))[0];
    if (best && v(best) !== 0) res.push({ id, title, note, who: best, value: show(best) });
  };
  const total = (id: string, title: string, note: string, key: string) => give(id, title, note, (s) => n(s.f, key) / s.games.length, (s) => String(Math.round(n(s.f, key))));
  give('od', $t('Первый на тот свет'), $t('чаще всех умирает первым в раунде'), (s) => per(s.all, 'od'), (s) => $t('{0}% раундов', [Math.round(per(s.all, 'od') * 100)]));
  give('spray', $t('Поливатель'), $t('больше всех патронов на одно убийство'), (s) => per(s.all, 'sh', 'k'), (s) => $t('{0} патр.', [Math.round(per(s.all, 'sh', 'k'))]));
  give('blindaim', $t('Имперский штурмовик'), $t('самая низкая точность'), (s) => -accuracy(s.all), (s) => `${Math.round(accuracy(s.all) * 100)}%`);
  give('clutch', $t('Человек-клатч'), $t('лучший процент раундов «один против всех»'), (s) => clutches(s.all) / n(s.all, 'cl'), (s) => $t('{0} из {1}', [clutches(s.all), n(s.all, 'cl')]), (s) => n(s.all, 'cl') >= 8);
  give('choke', $t('Почти затащил'), $t('чаще всех проигрывает клатчи'), (s) => 1 - clutches(s.all) / n(s.all, 'cl'), (s) => $t('{0} из {1}', [n(s.all, 'cl') - clutches(s.all), n(s.all, 'cl')]), (s) => n(s.all, 'cl') >= 8);
  give('nades', $t('Склад боеприпасов'), $t('больше всех гранат за раунд'), (s) => per(s.all, 'gr'), (s) => per(s.all, 'gr').toFixed(1));
  give('nonades', $t('Гранаты? Не слышал'), $t('меньше всех гранат за раунд'), (s) => -Math.max(0.01, per(s.all, 'gr')), (s) => per(s.all, 'gr').toFixed(1));
  give('waste', $t('Инвестор года'), $t('меньше всех урона на 1000 $'), (s) => -n(s.all, 'dmg') / n(s.f, 'cash'), (s) => $t('{0} урона', [Math.round((n(s.all, 'dmg') / n(s.f, 'cash')) * 1000)]), (s) => n(s.f, 'cash') > 0);
  total('wb', $t('Рентген'), $t('убийства сквозь стены'), 'wb');
  total('sm', $t('Видит сквозь дым'), $t('убийства через смок'), 'sm');
  total('kn', $t('Мясник'), $t('убийства ножом'), 'kn');
  total('zs', $t('Электрик'), $t('убийства из Zeus'), 'zs');
  total('bk', $t('Стреляет на слух'), $t('убийства вслепую'), 'bk');
  total('ns', $t('Прицел для слабаков'), $t('убийства из снайперки без зума'), 'ns');
  total('nk', $t('Пиротехник'), $t('убийства гранатами и огнём'), 'nk');
  total('bomb', $t('Не успел отбежать'), $t('смерти от взрыва бомбы'), 'bomb');
  total('fall', $t('Лестницы для слабаков'), $t('урон от падений'), 'fall');
  total('df', $t('Сапёр'), $t('обезвреженные бомбы'), 'df');
  return res;
}
