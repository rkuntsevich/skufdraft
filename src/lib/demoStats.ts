// Разбор демки CS2 (.dem или .zip с Cybershoke) прямо в браузере. Сама демка никуда не уходит:
// в базу попадают только посчитанные здесь числа.
import type { Counters, DemoMatch, DemoPlayer, RoundInfo, WeaponStat } from './statsTypes';

type Parser = Pick<typeof import('cs2parser'), 'DemoReader' | 'EntityMode'>;
type Ev = Record<string, any>;
interface P { name: string; steamId: string; teamNumber: number; damage: number; mvps: number; totalCashSpent: number }

const TICKS = 64;
const TRADE = 5 * TICKS;         // размен — убийца убит за 5 секунд
const FIRST_SHOT_GAP = 0.5 * TICKS;
const NADES = new Set(['hegrenade', 'flashbang', 'smokegrenade', 'molotov', 'incgrenade', 'decoy']);
const FIRE = new Set(['inferno', 'molotov', 'incgrenade']);

/** Имя оружия без префикса; все ножи — один «knife». */
function weaponId(raw: string) {
  const w = String(raw || '').replace(/^weapon_/, '');
  return /knife|bayonet/.test(w) ? 'knife' : FIRE.has(w) ? 'molotov' : w;
}

interface Live { t: 2 | 3; hp: number; k: number; dead?: boolean; helped?: boolean; traded?: boolean; clutch?: number }
interface Kill { a: string; v: string; vt: number; t: number; done?: boolean }
interface Round { pl: Record<string, Live>; kills: Kill[]; win: 2 | 3 | null; why: string; start: number }
interface Shot { t: number; first: boolean; hit: boolean; w: string }

async function parseDemo(lib: Parser, stream: ReadableStream<Uint8Array>, onBytes?: (n: number) => void): Promise<Omit<DemoMatch, 'source' | 'playedAt'>> {
  const p = new lib.DemoReader({ entities: lib.EntityMode.GAMEPLAY });
  let pl: Record<string, DemoPlayer & { dmgReal?: number }> = {};
  let R: Round | null = null;
  let rounds: (Omit<RoundInfo, 'by'> & { who: string })[] = [];
  let shots: Record<string, Shot> = {};
  let end: { teams: { t: number; name: string; score: number }[]; side: Record<string, number> } | null = null;

  const live = (x: P | null | undefined): x is P => !!x && !!x.steamId && x.steamId !== '0' && x.teamNumber > 1;
  const get = (x: P) => (pl[x.steamId] ??= { steam: x.steamId, name: x.name, team: 'a', t: {}, ct: {}, f: {}, w: {}, vs: {}, tk: {}, tb: {} });
  const inc = (o: Counters, k: string, n = 1) => { o[k] = (o[k] ?? 0) + n; };
  const side = (x: DemoPlayer, t: number) => (t === 2 ? x.t : x.ct);
  const weapon = (x: DemoPlayer, w: string): WeaponStat => (x.w[w] ??= { s: 0, h: 0, hh: 0, d: 0, k: 0, hk: 0 });
  const on = (n: string, f: (e: Ev) => void) => (p.gameEvents as unknown as { on(n: string, f: (e: Ev) => void): void }).on(n, f);

  const reset = () => { pl = {}; R = null; rounds = []; shots = {}; end = null; };
  function close() {
    if (R && R.win != null) {
      const won = Object.keys(R.pl).filter((id) => R!.pl[id].t === R!.win);
      rounds.push({ w: R.win === 2 ? 't' : 'ct', why: R.why, alive: won.filter((id) => !R!.pl[id].dead).length, who: won[0] ?? '' });
      for (const [id, q] of Object.entries(R.pl)) {
        const s = side(pl[id], q.t);
        inc(s, 'r');
        if (q.k || q.helped || !q.dead || q.traded) inc(s, 'kast');
        if (!q.dead) inc(s, 'surv');
        if (q.k > 1) inc(s, `m${Math.min(q.k, 5)}`);
        if (q.clutch) {
          inc(s, 'cl');
          if (R.win === q.t) inc(s, `c${Math.min(q.clutch, 5)}`);
        }
      }
    }
    R = null;
  }
  function begin() {
    close();
    R = { pl: {}, kills: [], win: null, why: '', start: p.currentTick };
    for (const x of p.playerControllers) if (live(x)) { get(x); R.pl[x.steamId] = { t: x.teamNumber as 2 | 3, hp: 100, k: 0 }; }
  }

  // Событие «матч начался» приходит уже после конца заморозки первого раунда (и дважды) — раунд открываем и по нему.
  on('round_announce_match_start', () => { reset(); begin(); });
  on('round_freeze_end', () => {
    if (R && R.win == null && !R.kills.length && !rounds.length) R = null;
    begin();
  });
  on('round_end', (e) => {
    if (!R || R.win != null) return;
    R.win = e.winner === 'T' || e.winner === 2 ? 2 : e.winner === 'CT' || e.winner === 3 ? 3 : null;
    R.why = String(e.reason ?? '');
  });

  on('weapon_fire', (e) => {
    const a = e.player as P, z = R && live(a) && R.pl[a.steamId];
    if (!z) return;
    const x = get(a), w = weaponId(e.weapon), s = side(x, z.t);
    if (NADES.has(w) || w === 'molotov') { inc(s, 'gr'); if (w === 'flashbang') inc(s, 'fb'); return; }
    if (w === 'knife' || w === 'c4' || w === 'taser') return;
    const prev = shots[a.steamId], now = p.currentTick, first = !prev || now - prev.t > FIRST_SHOT_GAP;
    shots[a.steamId] = { t: now, first, hit: false, w };
    inc(s, 'sh'); weapon(x, w).s++;
    if (first) inc(s, 'fs');
  });

  on('player_hurt', (e) => {
    const v = e.player as P, a = e.attackerPlayer as P, q = R && v && R.pl[v.steamId];
    if (!R || !q) return;
    const hp = Math.max(0, e.health), d = Math.max(0, q.hp - hp), w = weaponId(e.weapon);
    q.hp = hp;
    const z = a && R.pl[a.steamId];
    if (!z) { if (w === 'world' || w === 'worldspawn' || !w) inc(get(v).f, 'fall', d); return; }
    const x = get(a), s = side(x, z.t);
    if (z.t === q.t) { inc(x.f, a.steamId === v.steamId ? 'selfd' : 'td', d); return; }
    inc(s, 'dmg', d);
    if (w === 'hegrenade' || w === 'molotov') { inc(s, 'ud', d); return; }
    if (w === 'knife' || w === 'taser') return;
    // Урон от M4A1-S, USP-S и т.п. приходит под именем базового оружия — берём то, из которого стреляли.
    const last = shots[a.steamId], shot = last && p.currentTick - last.t <= 2 ? last : null, ws = weapon(x, shot?.w ?? w);
    ws.d += d;
    if (shot && !shot.hit) { // дробь и прострел двоих — всё равно одно попадание
      shot.hit = true; ws.h++; inc(s, 'hit');
      if (e.hitgroup === 1 || e.hitgroup === 'head') { ws.hh++; inc(s, 'hh'); }
      if (shot.first) inc(s, 'fh');
    }
  });

  on('player_death', (e) => {
    const v = e.player as P, a = e.attackerPlayer as P, h = e.assisterPlayer as P, now = p.currentTick, q = R && v && R.pl[v.steamId];
    if (!R || !q || q.dead) return;
    const w = weaponId(e.weapon), x = get(v), vs = side(x, q.t), sec = (now - R.start) / TICKS;
    q.dead = true;
    inc(vs, 'd');
    if (R.win == null && (x.f.fast == null || sec < x.f.fast)) x.f.fast = Math.round(sec * 10) / 10;
    const z = a && R.pl[a.steamId];
    if (z && z.t !== q.t) {
      const y = get(a), s = side(y, z.t), id = v.steamId;
      inc(s, 'k'); z.k++;
      if (e.headshot) inc(s, 'hs');
      const ws = weapon(y, w); ws.k++; if (e.headshot) ws.hk++;
      if (e.penetrated > 0) inc(y.f, 'wb');
      if (e.thrusmoke) inc(y.f, 'sm');
      if (e.attackerblind) inc(y.f, 'bk');
      if (e.noscope) inc(y.f, 'ns');
      if (w === 'knife') inc(y.f, 'kn');
      if (w === 'taser') inc(y.f, 'zs');
      if (w === 'hegrenade' || w === 'molotov') inc(y.f, 'nk');
      if (e.distance > (y.f.far ?? 0)) y.f.far = Math.round(e.distance * 10) / 10;
      y.vs[id] = (y.vs[id] ?? 0) + 1;
      if (!R.kills.length) { inc(s, 'ok'); inc(vs, 'od'); }
      for (const o of R.kills) if (o.a === id && o.vt === z.t && now - o.t <= TRADE && !o.done) {
        o.done = true; R.pl[o.v].traded = true;
        inc(s, 'tk'); inc(side(pl[o.v], z.t), 'td');
      }
      R.kills.push({ a: a.steamId, v: id, vt: q.t, t: now });
    } else if (z && a.steamId !== v.steamId) {
      const y = get(a); inc(y.f, 'tk'); y.tk[v.steamId] = (y.tk[v.steamId] ?? 0) + 1;
    } else if (w === 'planted_c4') inc(x.f, 'bomb');
    else inc(x.f, 'sui');
    const u = h && R.pl[h.steamId];
    if (u && u.t !== q.t) { u.helped = true; inc(side(get(h), u.t), 'a'); if (e.assistedflash) inc(side(get(h), u.t), 'fa'); }
    if (R.win == null) for (const t of [2, 3]) {
      const alive = Object.values(R.pl).filter((o) => o.t === t && !o.dead);
      const foes = Object.values(R.pl).filter((o) => o.t !== t && !o.dead).length;
      if (alive.length === 1 && foes && !alive[0].clutch) alive[0].clutch = foes;
    }
  });

  on('player_blind', (e) => {
    const v = e.player as P, a = e.attackerPlayer as P, q = R && v && R.pl[v.steamId], z = R && a && R.pl[a.steamId];
    if (!q || !z || q.dead || !(e.blind_duration >= 1)) return; // короче секунды — почти не ослеп
    const x = get(a), n = e.blind_duration as number;
    if (a.steamId === v.steamId) inc(x.f, 'sb', n);
    else if (z.t !== q.t) { inc(side(x, z.t), 'fl'); inc(side(x, z.t), 'flt', n); }
    else { inc(x.f, 'tbn'); inc(x.f, 'tbt', n); x.tb[v.steamId] = (x.tb[v.steamId] ?? 0) + n; }
  });
  on('bomb_planted', (e) => { const x = e.player as P; if (R && live(x)) inc(get(x).f, 'pl'); });
  on('bomb_defused', (e) => { const x = e.player as P; if (R && live(x)) inc(get(x).f, 'df'); });
  on('cs_win_panel_match', () => {
    end = { teams: p.teams.filter((t) => t.teamNumber > 1).map((t) => ({ t: t.teamNumber, name: t.clanName || '', score: t.score })), side: {} };
    for (const x of p.playerControllers) if (live(x) && pl[x.steamId]) {
      end.side[x.steamId] = x.teamNumber;
      Object.assign(pl[x.steamId], { dmgReal: x.damage, name: x.name });
      pl[x.steamId].f.mvp = x.mvps;
      pl[x.steamId].f.cash = x.totalCashSpent;
    }
  });
  if (onBytes) (p as unknown as { on(n: string, f: (b: number) => void): void }).on('progress', onBytes);

  await p.parseDemo(stream as never);
  close();
  const fin = end as { teams: { t: number; name: string; score: number }[]; side: Record<string, number> } | null;
  if (!fin || !rounds.length) throw new Error('В демке нет доигранного матча');

  const first = fin.teams.find((t) => t.t === 2)!, second = fin.teams.find((t) => t.t === 3)!;
  const players = Object.values(pl).filter((x) => fin.side[x.steam] && (x.t.r || x.ct.r)).map(({ dmgReal, ...x }) => {
    // Урон по событиям чуть больше игрового — подгоняем стороны под итог из самой игры.
    const own = (x.t.dmg ?? 0) + (x.ct.dmg ?? 0);
    if (dmgReal && own) for (const s of [x.t, x.ct]) if (s.dmg) s.dmg = Math.round(s.dmg * dmgReal / own);
    const round = (o: Counters) => { for (const k in o) o[k] = Math.round(o[k] * 10) / 10; };
    [x.t, x.ct, x.f, x.tb].forEach(round);
    return { ...x, team: fin.side[x.steam] === 2 ? 'a' as const : 'b' as const };
  });
  return {
    map: String(p.header?.map_name ?? '').replace(/^de_/, ''),
    a: { name: first.name, score: first.score }, b: { name: second.name, score: second.score },
    rounds: rounds.map(({ who, ...x }) => ({ ...x, by: fin.side[who] === 2 ? 'a' : 'b' })), players,
  };
}

/** Поток .dem из файла: сам .dem или единственный файл внутри .zip (без распаковки на диск). */
async function openDemo(file: File): Promise<{ stream: ReadableStream<Uint8Array>; size: number; source: string; playedAt: string }> {
  const id = file.name.match(/(\d{5,})/)?.[1];
  const source = id ? `cybershoke:${id}` : `file:${file.name.replace(/\.(zip|dem)$/i, '')}:${file.size}`;
  if (!/\.zip$/i.test(file.name)) return { stream: file.stream(), size: file.size, source, playedAt: new Date(file.lastModified).toISOString() };
  const view = async (a: number, b: number) => new DataView(await file.slice(a, b).arrayBuffer());
  const tail = await view(Math.max(0, file.size - 65557), file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('Не получилось открыть архив');
  const dir = tail.getUint32(e + 16, true);
  const cd = await view(dir, dir + tail.getUint32(e + 12, true));
  const method = cd.getUint16(10, true), size = cd.getUint32(20, true), off = cd.getUint32(42, true);
  // shortcut: читаем только первый файл архива и только обычный zip до 4 ГБ — так их отдаёт Cybershoke
  if (tail.getUint16(e + 10, true) !== 1 || (method !== 8 && method !== 0) || size === 0xffffffff) throw new Error('В архиве должна быть одна демка');
  const lh = await view(off, off + 30);
  const s = off + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
  const t = cd.getUint16(12, true), d = cd.getUint16(14, true);
  const at = new Date(1980 + (d >> 9), ((d >> 5) & 15) - 1, d & 31, t >> 11, (t >> 5) & 63);
  const raw = file.slice(s, s + size).stream();
  return { stream: method ? raw.pipeThrough(new DecompressionStream('deflate-raw') as never) : raw, size: cd.getUint32(24, true), source, playedAt: at.toISOString() };
}

export async function readDemoFile(file: File, onProgress?: (part: number) => void): Promise<DemoMatch> {
  const [lib, d] = await Promise.all([import('cs2parser/browser'), openDemo(file)]);
  const m = await parseDemo(lib as unknown as Parser, d.stream, onProgress && ((n) => onProgress(Math.min(1, n / d.size))));
  return { ...m, source: d.source, playedAt: d.playedAt };
}
