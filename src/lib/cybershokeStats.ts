// Матч без демки: статистика со страницы матча Cybershoke, которую игрок сам сохранил из браузера
// (F12 → Network → Export HAR). Берём только числа матча, остальное содержимое файла никуда не уходит.
import type { Counters, DemoMatch, DemoPlayer, RoundInfo } from './statsTypes';

type Any = Record<string, any>;
const TRADE = 5; // секунд, как в demoStats
// Cybershoke не различает M4A4 и M4A1-S (у нас почти все играют с глушителем), а USP-S часто называет P2000.
const WEAPONS: Record<string, string> = {
  'AK-47': 'ak47', M4A1: 'm4a1_silencer', 'M4A1-S': 'm4a1_silencer', M4A4: 'm4a1', AWP: 'awp', 'SSG 08': 'ssg08', 'Galil AR': 'galilar', FAMAS: 'famas',
  AUG: 'aug', 'SG 553': 'sg556', 'SCAR-20': 'scar20', G3SG1: 'g3sg1', 'USP-S': 'usp_silencer', P2000: 'usp_p2000', 'Glock-18': 'glock',
  'Desert Eagle': 'deagle', 'R8 Revolver': 'revolver', P250: 'p250', 'CZ75-Auto': 'cz75a', 'Five-SeveN': 'fiveseven', 'Tec-9': 'tec9',
  'Dual Berettas': 'elite', MP9: 'mp9', 'MAC-10': 'mac10', MP7: 'mp7', 'MP5-SD': 'mp5sd', 'UMP-45': 'ump45', P90: 'p90', 'PP-Bizon': 'bizon',
  Nova: 'nova', XM1014: 'xm1014', 'MAG-7': 'mag7', 'Sawed-Off': 'sawedoff', M249: 'm249', Negev: 'negev', Knife: 'knife', 'Zeus x27': 'taser',
  'HE Grenade': 'hegrenade', Molotov: 'molotov', 'Incendiary Grenade': 'molotov',
};
const T_WON = new Set(['1', '9']); // взрыв бомбы, спецназ убит; остальные причины — победа CT
const sec = (t: string) => t.split(':').reduce((a, b) => a * 60 + Number(b), 0);
const inc = (o: Counters, k: string, n = 1) => { if (n) o[k] = Math.round(((o[k] ?? 0) + n) * 10) / 10; };

export function parseHar(text: string): DemoMatch {
  let entries: Any[] = [];
  try { entries = JSON.parse(text).log.entries; } catch { /* не HAR */ }
  // shortcut: один матч на файл и одна карта (bo1); для bo3 понадобится перебрать maps
  const e = [...entries].reverse().find((x) => /^https:\/\/cybershoke\.net\/.*\/lobbys\/info$/.test(x?.request?.url ?? '') && x.response?.content?.text);
  let d: Any | null = null;
  try {
    const c = e?.response.content;
    d = c && JSON.parse(c.encoding === 'base64' ? new TextDecoder().decode(Uint8Array.from(atob(c.text), (x) => x.charCodeAt(0))) : c.text).data;
  } catch { /* обрезанный ответ */ }
  if (!d?.match_more_stats?.maps?.['1']?.stats?.rounds?.timeline || !d.match_stats?.base) throw new Error('В файле нет статистики матча Cybershoke');
  return convert(d);
}

function convert(d: Any): DemoMatch {
  const S = d.match_more_stats.maps['1'].stats, base = d.match_stats.base;
  // Ножевой раунд Cybershoke считает первым раундом матча, игра — нет.
  const played = base.team_2.score + base.team_3.score, knife = S.rounds.timeline.length - played;
  if (knife !== 0 && knife !== 1) throw new Error('Счёт в файле не сходится с раундами');
  const timeline: Any[] = S.rounds.timeline.slice(knife);

  const team = teams(S);
  const pl: Record<string, DemoPlayer & { x: Counters }> = {};
  const own: Record<string, number> = {}; // раунды с KAST без учёта помощи
  for (const id in S.players) pl[id] = { steam: id, name: S.players[id].name, team: team[id], t: {}, ct: {}, x: {}, f: {}, w: {}, vs: {}, tk: {}, tb: {} };

  const rounds = timeline.map((r): RoundInfo => {
    const by = r.winner === 'team_2' ? 'a' as const : 'b' as const;
    const live: Record<string, { k: number; dead?: boolean; traded?: boolean; clutch?: number }> = {};
    for (const id in pl) live[id] = { k: 0 };
    const kills: { a: string; v: string; at: number; done?: boolean }[] = [];
    for (const k of r.kills) {
      const a = k.killer?.id as string | undefined, v = k.victim?.id as string, at = k.tick / (S.tick_rate || 64);
      if (!live[v] || live[v].dead) continue;
      live[v].dead = true;
      const fast = sec(k.time) - sec(r.start_time);
      pl[v].f.fast = Math.min(pl[v].f.fast ?? Infinity, fast);
      if (a && live[a] && team[a] !== team[v]) {
        const p = pl[a], id = WEAPONS[k.weapon] ?? String(k.weapon).toLowerCase().replace(/[^a-z0-9]/g, '');
        const w = (p.w[id] ??= { s: 0, h: 0, hh: 0, d: 0, k: 0, hk: 0 });
        live[a].k++; w.k++; if (k.hs) w.hk++;
        p.vs[v] = (p.vs[v] ?? 0) + 1;
        if (id === 'knife') inc(p.f, 'kn');
        if (id === 'taser') inc(p.f, 'zs');
        if (id === 'hegrenade' || id === 'molotov') inc(p.f, 'nk');
        if (!kills.length) { inc(p.x, 'ok'); inc(pl[v].x, 'od'); }
        for (const o of kills) if (o.a === v && !o.done && at - o.at <= TRADE) { o.done = true; live[o.v].traded = true; inc(p.x, 'tk'); inc(pl[o.v].x, 'td'); }
        kills.push({ a, v, at });
      } else if (a && live[a] && a !== v) { inc(pl[a].f, 'tk'); pl[a].tk[v] = (pl[a].tk[v] ?? 0) + 1; }
      for (const t of ['a', 'b']) {
        const alive = Object.keys(live).filter((id) => team[id] === t && !live[id].dead), foes = Object.keys(live).filter((id) => team[id] !== t && !live[id].dead).length;
        if (alive.length === 1 && foes && !live[alive[0]].clutch) live[alive[0]].clutch = foes;
      }
    }
    for (const id in live) {
      const q = live[id], x = pl[id].x;
      if (q.k || !q.dead || q.traded) own[id] = (own[id] ?? 0) + 1;
      if (q.k > 1) inc(x, `m${Math.min(q.k, 5)}`);
      if (q.clutch) { inc(x, 'cl'); if (by === team[id]) inc(x, `c${Math.min(q.clutch, 5)}`); }
    }
    return { w: T_WON.has(String(r.reason)) ? 't' : 'ct', by, why: String(r.reason), alive: Object.keys(live).filter((id) => team[id] === by && !live[id].dead).length };
  });

  const board: Any[] = [...S.scoreboard.team_2.list, ...S.scoreboard.team_3.list];
  for (const s of S.analytics.list as Any[]) {
    const p = pl[s.id], x = p.x, l = d.players[s.id]?.match_stats?.live ?? { kills: s.k, deaths: s.d, assists: s.a, headshots: s.hs_kills };
    const r = Math.max(1, Math.min(played, S.players[s.id].rounds_played - knife));
    const add = (o: Counters, v: Counters) => { for (const k in v) inc(o, k, v[k] ?? 0); };
    add(x, { r, k: l.kills, d: l.deaths, a: l.assists, hs: l.headshots, dmg: s.total_damage, surv: Math.max(0, r - l.deaths),
             kast: Math.min(r, Math.max(own[s.id] ?? 0, Math.round(s.kast / 100 * (r + knife)) - knifeKast(S, s.id, knife))),
             sh: s.shots_fired, hit: s.hits, hh: parseInt(s.hg_head, 10) || 0, fl: s.enemies_flashed, flt: s.blind_time, fa: s.flash_assists,
             ud: s.utility_damage, gr: s.thrown, fb: s.flashes });
    add(p.f, { td: s.team_damage, tbn: s.team_flashed, tbt: s.team_blind_time, sb: s.self_blind_time, wb: s.wallbang_kills, sm: s.smoke_kills, bk: s.blind_kills,
               ns: board.find((b) => b.id === s.id)?.ns, pl: s.plants, df: s.defuses, mvp: s.mvp,
               cash: s.damage_per_k ? Math.round(s.total_damage / s.damage_per_k * 1000) : 0 });
  }
  return {
    source: `cybershoke:${d.id_lobby}`, playedAt: new Date(d.match_stats.unixtime_start * 1000).toISOString(), map: String(d.match_settings.map_name).replace(/^de_/, ''),
    a: { name: S.teams.team_2.name, score: base.team_2.score }, b: { name: S.teams.team_3.name, score: base.team_3.score },
    rounds, players: Object.values(pl),
  };
}

/** Кто за кого играл. Перешедшего до начала игрока Cybershoke может оставить в старой команде — видно по тому, кого он убивал. */
function teams(S: Any): Record<string, 'a' | 'b'> {
  const res: Record<string, 'a' | 'b'> = {};
  for (const id in S.players) res[id] = S.players[id].team === 'team_2' ? 'a' : 'b';
  const fights = (S.rounds.timeline as Any[]).flatMap((r) => r.kills as Any[]).map((k) => [k.killer?.id, k.victim?.id]).filter(([a, v]) => a !== v && res[a] && res[v]);
  // По одному, начиная с самого явного: иначе из-за него «чужим» покажется и его соперник.
  for (const _ of Object.keys(res)) {
    const own = (id: string) => fights.filter((x) => x.includes(id)).reduce((n, [a, v]) => n + (res[a] === res[v] ? 1 : -1), 0);
    const [id, n] = Object.keys(res).map((x) => [x, own(x)] as const).sort((x, y) => y[1] - x[1])[0];
    if (n <= 0) break;
    res[id] = res[id] === 'a' ? 'b' : 'a';
  }
  return res;
}

/** Засчитан ли игроку KAST в ножевом раунде: убил или выжил. */
function knifeKast(S: Any, id: string, knife: number) {
  if (!knife) return 0;
  const kills: Any[] = S.rounds.timeline[0].kills;
  return kills.some((k) => k.killer?.id === id) || !kills.some((k) => k.victim?.id === id) ? 1 : 0;
}
