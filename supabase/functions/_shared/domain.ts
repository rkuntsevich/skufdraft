// Справочники и форматирование. Общие для сайта и Telegram-бота.
import type { Game, GameState, Match, Player, Position, Sport, Team } from './types.ts';
import { $t, locale, plural, tlist } from './i18n.ts';
export { plural };

export const MAPS: { id: string; name: string }[] = [
  { id: 'mirage', name: 'Mirage' },
  { id: 'inferno', name: 'Inferno' },
  { id: 'dust2', name: 'Dust II' },
  { id: 'ancient', name: 'Ancient' },
  { id: 'nuke', name: 'Nuke' },
  { id: 'anubis', name: 'Anubis' },
  { id: 'train', name: 'Train' },
  { id: 'overpass', name: 'Overpass' },
  { id: 'vertigo', name: 'Vertigo' },
];
export const mapName = (id: string) => MAPS.find((m) => m.id === id)?.name ?? id;

export const TIER_NAMES = tlist(['Бронза', 'Серебро', 'Золото', 'Платина']);
export const TIER_NAMES_GEN = tlist(['бронзы', 'серебра', 'золота', 'платины']);
export const TIER_MIN = [0, 10, 40, 100];
export const XP_WIN = 10;
export const XP_LOSS = 7;
export const tierOf = (xp: number) => (xp >= 100 ? 3 : xp >= 40 ? 2 : xp >= 10 ? 1 : 0);

export function fmt(iso: string | null | undefined, tz: string, kind: 'date' | 'time' | 'datetime' | 'short' | 'weekday') {
  if (!iso) return '';
  const d = new Date(iso);
  const o: Intl.DateTimeFormatOptions = { timeZone: tz };
  if (kind === 'time') Object.assign(o, { hour: '2-digit', minute: '2-digit' });
  if (kind === 'date') Object.assign(o, { weekday: 'short', day: 'numeric', month: 'long' });
  if (kind === 'datetime') Object.assign(o, { weekday: 'short', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  if (kind === 'short') Object.assign(o, { day: '2-digit', month: '2-digit' });
  if (kind === 'weekday') Object.assign(o, { weekday: 'short' });
  return new Intl.DateTimeFormat(locale(), o).format(d);
}

export const SPORT_NAMES: Record<Sport, string> = { cs2: 'CS2', get football() { return $t('Футбол'); } };
export const sportLabel = (g: Pick<Game, 'discipline'>) => SPORT_NAMES[g.discipline] ?? 'CS2';

const pos = (id: Position, short: string, name: string) => ({ id, get short() { return $t(short); }, get name() { return $t(name); } });
export const POSITIONS: { id: Position; short: string; name: string }[] = [
  pos('gk', 'ВРТ', 'вратарь'),
  pos('df', 'ЗАЩ', 'защита'),
  pos('mf', 'ПЗ', 'центр'),
  pos('fw', 'НАП', 'атака'),
  pos('uni', 'ПОХ', 'универсал'),
];
export const posShort = (p: Position | null | undefined) => POSITIONS.find((x) => x.id === p)?.short ?? null;

const x = (size: number, teams: number) => Array(teams).fill(size).join('×');

/** Как соберутся футбольные команды из n игроков: больше команд — лучше, остаток — замены. */
export function footballLayout(n: number, min: number, max: number, maxTeams: number) {
  const teams = Math.min(maxTeams, Math.floor(n / min));
  if (teams < 2) return null;
  const size = Math.min(max, Math.floor(n / teams));
  return { teams, size, subs: n - teams * size };
}

export function layoutLabel(l: { teams: number; size: number; subs: number } | null) {
  if (!l) return null;
  const subs = l.subs ? ` +${l.subs} ${plural(l.subs, 'замена', 'замены', 'замен')}` : '';
  return `${x(l.size, l.teams)}${subs}`;
}

export function modeLabel(g: Pick<Game, 'mode' | 'discipline' | 'team_min' | 'team_max' | 'max_teams' | 'flex'>) {
  if (g.discipline === 'football') {
    const min = g.team_min ?? 5, max = g.team_max ?? 5, teams = g.max_teams ?? 2;
    return g.flex && min !== max ? $t('от {0}×{1} до {2}×{3}', [min, min, max, max]) : x(max, teams);
  }
  return g.mode === '2x2' ? '2×2' : '5×5';
}

/** Карточка в игре: в футболе — футбольный опыт, уровень и позиция, в CS2 позиция не показывается. */
export function forSport<T extends Player>(p: T, sport: Sport): T {
  return sport === 'football'
    ? { ...p, xp: p.xp_fb ?? 0, tier: p.tier_fb ?? 0, photo: p.photo_fb ?? p.photo, has_photo: !!(p.has_photo_fb || p.has_photo) }
    : { ...p, pos: null };
}

export function endTime(g: Pick<Game, 'starts_at' | 'duration_min'>) {
  return new Date(new Date(g.starts_at).getTime() + g.duration_min * 60e3).toISOString();
}

/** Футбол: команды называются по цвету манишек. */
const fbTeam = (name: string, gen: string, bg: string, fg: string, accent: string) =>
  ({ get name() { return $t(name); }, get gen() { return $t(gen); }, bg, fg, accent });
export const FB_TEAMS: Record<Team, { name: string; gen: string; bg: string; fg: string; accent: string }> = {
  a: fbTeam('Лайм', 'Лайма', '#C8F031', '#0E0E0E', '#0E0E0E'),
  b: fbTeam('Чёрные', 'Чёрных', '#0E0E0E', '#FFFFFF', '#C8F031'),
  c: fbTeam('Белые', 'Белых', '#FFFFFF', '#0E0E0E', '#0E0E0E'),
  d: fbTeam('Оранжевые', 'Оранжевых', '#FF8A3D', '#0E0E0E', '#0E0E0E'),
};

export function teamLetters(s: GameState): Team[] {
  if (s.game.discipline !== 'football') return ['a', 'b'];
  return (['a', 'b', 'c', 'd'] as Team[]).slice(0, s.game.team_count ?? 2);
}

export function captainOf(s: GameState, t: Team) {
  const g = s.game;
  const id = { a: g.captain_a, b: g.captain_b, c: g.captain_c, d: g.captain_d }[t];
  return s.players.find((p) => p.id === id) ?? null;
}

export function teamName(s: GameState, t: Team) {
  if (s.game.discipline === 'football') return FB_TEAMS[t].name;
  const custom = t === 'a' ? s.game.team_a : s.game.team_b;
  if (custom) return custom;
  const c = captainOf(s, t);
  return c ? $t('Команда {0}', [c.name]) : t === 'a' ? $t('Команда A') : $t('Команда B');
}

export function teamPlayers(s: GameState, t: Team) {
  return s.players
    .filter((p) => p.team === t && p.status === 'in')
    .sort((x, y) => (x.pick_no ?? 0) - (y.pick_no ?? 0));
}

export function seriesScore(s: GameState) {
  let a = 0, b = 0;
  for (const m of s.matches) if (m.finished) m.score_a > m.score_b ? a++ : b++;
  return { a, b };
}

export function placeLabel(g: Game) {
  if (g.place_text) return g.place_text;
  if (g.place_mode === 'vote') return g.place_status === 'tie' ? $t('Место выбирает хост') : $t('Место — голосуем');
  return '';
}


// ───────────── Футбол: матчи вечера ─────────────

/** Секунд прошло в матче (без пауз). */
export function matchElapsed(m: Match, now: number) {
  if (!m.started_at) return 0;
  const end = m.finished ? new Date(m.finished_at ?? now).getTime() : m.paused_at ? new Date(m.paused_at).getTime() : now;
  return Math.max(0, Math.floor((end - new Date(m.started_at).getTime()) / 1000) - (m.paused_sec ?? 0));
}

export const mmss = (sec: number) => `${String(Math.floor(Math.max(0, sec) / 60)).padStart(2, '0')}:${String(Math.max(0, sec) % 60).padStart(2, '0')}`;

/** Победитель матча — команда (буква) или null при ничьей. */
export function matchWinner(m: Match): Team | null {
  if (m.score_a === m.score_b) return null;
  return (m.score_a > m.score_b ? m.side_a : m.side_b) ?? null;
}

/** Таблица вечера: игры, победы, ничьи, поражения, голы. */
export function fbTable(s: GameState) {
  const rows = teamLetters(s).map((t) => ({ t, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0 }));
  const by = new Map(rows.map((r) => [r.t, r]));
  for (const m of s.matches) {
    if (!m.finished || !m.side_a || !m.side_b) continue;
    const a = by.get(m.side_a), b = by.get(m.side_b);
    if (!a || !b) continue;
    a.p++; b.p++; a.gf += m.score_a; a.ga += m.score_b; b.gf += m.score_b; b.ga += m.score_a;
    if (m.score_a > m.score_b) { a.w++; b.l++; } else if (m.score_b > m.score_a) { b.w++; a.l++; } else { a.d++; b.d++; }
  }
  return rows.sort((x, y) => y.w - x.w || y.d - x.d || (y.gf - y.ga) - (x.gf - x.ga));
}
