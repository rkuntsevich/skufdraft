// Демо-режим: настоящая база Postgres (PGlite) прямо в браузере, те же SQL-правила, что и на сервере.
// Остальные игроки — боты: записываются, голосуют и пикают сами. Можно войти за любого из них.
import { PGlite } from '@electric-sql/pglite';
import shimSql from '../../supabase/pglite_shim.sql?raw';
import initSql from '../../supabase/migrations/0001_init.sql?raw';
import guestsSql from '../../supabase/migrations/0003_guests.sql?raw';
import footballSql from '../../supabase/migrations/0004_football.sql?raw';
import fbDraftSql from '../../supabase/migrations/0005_football_draft.sql?raw';
import fbMatchesSql from '../../supabase/migrations/0006_football_matches.sql?raw';
import fbDuelSql from '../../supabase/migrations/0007_football_duel.sql?raw';
import langSql from '../../supabase/migrations/0008_lang.sql?raw';
import photosSql from '../../supabase/migrations/0009_photos.sql?raw';
import kickSql from '../../supabase/migrations/0010_kick_reopen.sql?raw';
import capsNowSql from '../../supabase/migrations/0011_captains_now.sql?raw';
import gamesPrivSql from '../../supabase/migrations/0012_games_private.sql?raw';
import unbanSql from '../../supabase/migrations/0013_unban.sql?raw';
import csSnakeSql from '../../supabase/migrations/0014_cs_snake_draft.sql?raw';
import demoStatsSql from '../../supabase/migrations/0015_demo_stats.sql?raw';
import seedSql from './seed.sql?raw';
import type { Backend } from '../lib/backend';
import type { GameState } from '@shared/types.ts';
import { formatMessage, type BotMessage } from '@shared/messages.ts';
import { $t } from '@shared/i18n.ts';

const DB_NAME = `draft-demo-${initSql.length + guestsSql.length + footballSql.length + fbDraftSql.length + fbMatchesSql.length + fbDuelSql.length + langSql.length + photosSql.length + kickSql.length + capsNowSql.length + gamesPrivSql.length + unbanSql.length + csSnakeSql.length + demoStatsSql.length + seedSql.length}`;
const UID_KEY = 'draft-demo-uid';
const BOTS_KEY = 'draft-demo-bots';
const TEAM_NAMES = [$t('Барсы'), $t('Без шансов'), $t('Тигры'), $t('Сова'), $t('Эко-раунд'), $t('Пятничные'), $t('Флешка'), $t('Пиксели'), $t('Дымы'), $t('Раш Б')];

export interface DemoUser { id: string; name: string; xp: number }
export interface TgLogItem { id: number; at: number; to: string; personal: boolean; linked: boolean; message: BotMessage; code: string }

type Row = Record<string, unknown>;

function ls(key: string) { try { return localStorage.getItem(key); } catch { return null; } }
function lsSet(key: string, v: string | null) {
  try { if (v === null) localStorage.removeItem(key); else localStorage.setItem(key, v); } catch { /* приватный режим */ }
}

export class DemoBackend implements Backend {
  readonly demo = true;
  private db!: PGlite;
  private currentUid: string | null = ls(UID_KEY);
  private authListeners = new Set<(uid: string | null) => void>();
  private subs = new Map<string, Set<() => void>>();
  private revs = new Map<string, number>();
  private queue: Promise<unknown> = Promise.resolve();
  private logListeners = new Set<() => void>();
  private timer: number | undefined;
  users: DemoUser[] = [];
  log: TgLogItem[] = (() => { try { return JSON.parse(sessionStorage.getItem('draft-demo-log') ?? '[]'); } catch { return []; } })();
  botsOn = ls(BOTS_KEY) !== '0';

  async init() {
    try {
      this.db = new PGlite(`idb://${DB_NAME}`);
      await this.db.waitReady;
    } catch {
      this.db = new PGlite();
      await this.db.waitReady;
    }
    const exists = await this.db.query<{ r: string | null }>(`select to_regclass('public.games')::text as r`);
    if (!exists.rows[0]?.r) {
      await this.db.exec(shimSql);
      await this.db.exec(initSql);
      await this.db.exec(guestsSql);
      await this.db.exec(footballSql);
      await this.db.exec(fbDraftSql);
      await this.db.exec(fbMatchesSql);
      await this.db.exec(fbDuelSql);
      await this.db.exec(langSql);
      await this.db.exec(photosSql);
      await this.db.exec(kickSql);
      await this.db.exec(capsNowSql);
      await this.db.exec(gamesPrivSql);
      await this.db.exec(unbanSql);
      await this.db.exec(csSnakeSql);
      await this.db.exec(demoStatsSql);
      await this.db.exec(seedSql);
    }
    await this.loadUsers();
    if (this.currentUid && !this.users.some((u) => u.id === this.currentUid)) this.currentUid = null;
    const games = await this.db.query<{ id: string; rev: number }>(`select id, rev from public.games`);
    games.rows.forEach((g) => this.revs.set(g.id, g.rev));
    this.timer = window.setInterval(() => void this.tick(), 2500);
    (window as unknown as { __draftDemo: DemoBackend }).__draftDemo = this; // для отладки из консоли
  }

  private async loadUsers() {
    const r = await this.db.query<DemoUser>(`select id, name, xp from public.profiles order by created_at, name`);
    this.users = r.rows;
  }

  // Все обращения к базе по очереди: PGlite однопоточный, а «кто я» задаётся настройкой сессии.
  private run<T>(job: () => Promise<T>): Promise<T> {
    const p = this.queue.then(job, job);
    this.queue = p.catch(() => undefined);
    return p;
  }

  private async callAs<T>(uid: string | null, fn: string, args: Record<string, unknown> = {}): Promise<T> {
    await this.db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
    const keys = Object.keys(args);
    const sql = `select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
    try {
      const res = await this.db.query<{ r: T }>(sql, keys.map((k) => args[k]));
      return res.rows[0]?.r as T;
    } catch (e) {
      throw new Error(e instanceof Error ? e.message : String(e));
    }
  }

  // ── Backend ──

  uid() { return this.currentUid; }

  onAuthChange(cb: (uid: string | null) => void) {
    this.authListeners.add(cb);
    return () => void this.authListeners.delete(cb);
  }

  async signIn() { this.switchUser(this.users[0]?.id ?? null); }
  async signOut() { this.switchUser(null); }

  switchUser(uid: string | null) {
    this.currentUid = uid;
    lsSet(UID_KEY, uid);
    this.authListeners.forEach((cb) => cb(uid));
    this.subs.forEach((set) => set.forEach((cb) => cb()));
  }

  rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    return this.run(async () => {
      const r = await this.callAs<T>(this.currentUid, fn, args);
      if (!fn.startsWith('get_')) await this.afterChange();
      return r;
    });
  }

  subscribe(gameId: string, cb: () => void) {
    if (!this.subs.has(gameId)) this.subs.set(gameId, new Set());
    this.subs.get(gameId)!.add(cb);
    return () => void this.subs.get(gameId)?.delete(cb);
  }

  async uploadPhoto(blob: Blob) {
    return await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result));
      fr.onerror = () => reject(new Error($t('Не удалось прочитать файл')));
      fr.readAsDataURL(blob);
    });
  }

  // ── Демо-пульт ──

  onLog(cb: () => void) {
    this.logListeners.add(cb);
    return () => void this.logListeners.delete(cb);
  }

  setBots(on: boolean) {
    this.botsOn = on;
    lsSet(BOTS_KEY, on ? '1' : '0');
  }

  // Новый бот, когда готовые закончились: сколько угодно игроков для проверки больших игр.
  private async createBot(): Promise<DemoUser> {
    const names = [$t('Гоша'), $t('Лёша'), $t('Стас'), $t('Вова'), $t('Никита'), $t('Егор'), $t('Денис'), $t('Антон'), $t('Тёма'), $t('Глеб'), $t('Кирилл'), $t('Юра'),
      $t('Марк'), $t('Лёва'), $t('Федя'), $t('Боря'), $t('Тимур'), $t('Слава'), $t('Гена'), $t('Петя'), $t('Ваня'), $t('Сеня'), $t('Даня'), $t('Рустам')];
    const n = this.users.length - 12;
    const name = names[n % names.length] + (n >= names.length ? ` ${Math.floor(n / names.length) + 1}` : '');
    const r = await this.db.query<{ id: string }>(
      `insert into auth.users (email, raw_user_meta_data) values ($1, jsonb_build_object('full_name', $2::text)) returning id`,
      [`bot${Date.now()}${n}@example.com`, name]);
    await this.loadUsers();
    return this.users.find((u) => u.id === r.rows[0].id)!;
  }

  fillWithBots(gameId: string) {
    return this.run(async () => {
      const s = await this.state(gameId);
      if (!s) return;
      const taken = new Set(s.players.filter((p) => p.status !== 'out').map((p) => p.id));
      const free = this.users.filter((u) => !taken.has(u.id) && u.id !== this.currentUid);
      let need = s.game.max_players - s.game.count_in + (s.game.waitlist ? 1 : 0);
      for (const u of free) {
        if (need <= 0) break;
        try { await this.callAs(u.id, 'join_game', { p_game: gameId }); need--; } catch { /* исключён и т. п. */ }
      }
      while (need > 0) {
        const u = await this.createBot();
        await this.callAs(u.id, 'join_game', { p_game: gameId });
        need--;
      }
      await this.afterChange();
    });
  }

  addOneBot(gameId: string) {
    return this.run(async () => {
      const s = await this.state(gameId);
      if (!s) return;
      const taken = new Set(s.players.filter((p) => p.status !== 'out').map((p) => p.id));
      const u = this.users.find((x) => !taken.has(x.id) && x.id !== this.currentUid) ?? await this.createBot();
      await this.callAs(u.id, 'join_game', { p_game: gameId });
      await this.afterChange();
    });
  }

  // Промотать дедлайны текущего этапа, чтобы сработали автоматические решения.
  fastForward(gameId: string) {
    return this.run(async () => {
      await this.db.query(
        `update public.games set
           place_deadline   = case when place_status = 'open' then now() - interval '1 second' else place_deadline end,
           captain_deadline = case when status = 'captains' then now() - interval '1 second' else captain_deadline end,
           draft_deadline   = case when status = 'draft' then now() - interval '1 second' else draft_deadline end
         where id = $1`, [gameId]);
      await this.db.exec(`select private.tick()`);
      await this.afterChange();
    });
  }

  linkTelegram(gameId: string) {
    return this.run(async () => {
      await this.db.query(`update private.game_secrets set tg_chat_id = 1 where game_id = $1`, [gameId]);
      await this.db.query(`update public.games set tg_chat_title = '${$t('Пятничная катка').replace(/'/g, "''")}', rev = rev + 1 where id = $1`, [gameId]);
      const s = await this.state(gameId);
      const m = s && formatMessage('linked', {}, s, location.origin);
      if (m && s) this.pushLog({ to: $t('Пятничная катка'), personal: false, linked: true, message: m, code: s.game.code });
      await this.afterChange();
    });
  }

  linkTelegramUser() {
    return this.run(async () => {
      if (!this.currentUid) return;
      await this.db.query(`update public.profiles set tg_chat_id = 2 where id = $1`, [this.currentUid]);
    });
  }

  async reset() {
    window.clearInterval(this.timer);
    lsSet(UID_KEY, null);
    try { await this.db.close(); } catch { /* ignore */ }
    await new Promise<void>((resolve) => {
      const req = indexedDB.deleteDatabase(`/pglite/${DB_NAME}`);
      req.onsuccess = req.onerror = req.onblocked = () => resolve();
    });
    location.href = '/';
  }

  // ── Внутреннее ──

  private async state(gameId: string): Promise<GameState | null> {
    const r = await this.db.query<{ code: string }>(`select code from public.games where id = $1`, [gameId]);
    if (!r.rows[0]) return null;
    return await this.callAs<GameState>(null, 'get_game', { p_code: r.rows[0].code });
  }

  private pushLog(item: Omit<TgLogItem, 'id' | 'at'>) {
    this.log = [{ ...item, id: Date.now() + Math.random(), at: Date.now() }, ...this.log].slice(0, 60);
    try { sessionStorage.setItem('draft-demo-log', JSON.stringify(this.log)); } catch { /* ignore */ }
    this.logListeners.forEach((cb) => cb());
  }

  private async afterChange() {
    await this.flushNotifications();
    const games = await this.db.query<{ id: string; rev: number }>(`select id, rev from public.games`);
    for (const g of games.rows) {
      if (this.revs.get(g.id) !== g.rev) {
        this.revs.set(g.id, g.rev);
        this.subs.get(g.id)?.forEach((cb) => setTimeout(cb, 0));
      }
    }
  }

  private async flushNotifications() {
    const r = await this.db.query<Row>(
      `select n.id, n.kind, n.payload, n.user_id, g.id game_id, g.code, g.tg_chat_title, pr.name user_name,
              s.tg_chat_id is not null linked, pr.tg_chat_id is not null user_linked
         from public.notifications n
         join public.games g on g.id = n.game_id
         left join private.game_secrets s on s.game_id = g.id
         left join public.profiles pr on pr.id = n.user_id
        where n.sent_at is null order by n.id`);
    if (!r.rows.length) return;
    const states = new Map<string, GameState | null>();
    for (const n of r.rows) {
      const code = String(n.code);
      if (!states.has(code)) states.set(code, await this.callAs<GameState>(null, 'get_game', { p_code: code }));
      const s = states.get(code);
      const m = s && formatMessage(String(n.kind), (n.payload as Record<string, unknown>) ?? {}, s, location.origin);
      if (m) {
        const personal = !!n.user_id;
        this.pushLog({
          to: personal ? String(n.user_name) : String(n.tg_chat_title ?? $t('чат игры')),
          personal,
          linked: personal ? !!n.user_linked : !!n.linked,
          message: m,
          code,
        });
      }
      await this.db.query(`update public.notifications set sent_at = now() where id = $1`, [n.id]);
    }
  }

  private tick() {
    return this.run(async () => {
      await this.db.exec(`select private.tick()`);
      if (this.botsOn) await this.botStep();
      await this.afterChange();
    }).catch((e) => console.warn('demo tick', e));
  }

  // Боты делают по одному-два действия за тик, чтобы было видно, как всё происходит.
  private async botStep() {
    const me = this.currentUid;
    const games = await this.db.query<{ id: string; code: string }>(
      `select id, code from public.games where status not in ('finished', 'cancelled') order by created_at desc limit 5`);
    let budget = 2;
    const pickRandom = <T,>(arr: T[]) => arr[Math.floor(Math.random() * arr.length)];

    for (const row of games.rows) {
      if (budget <= 0) return;
      try { budget = await this.botGame(row, budget, me, pickRandom); } catch (e) { console.warn('demo bot', e); }
    }
  }

  private async botGame({ id, code }: { id: string; code: string }, budget: number, me: string | null,
                         pickRandom: <T>(arr: T[]) => T): Promise<number> {
    {
      const s = await this.callAs<GameState>(null, 'get_game', { p_code: code });
      const g = s.game;
      const bots = s.players.filter((p) => p.status === 'in' && p.id !== me);
      const fb = g.discipline === 'football';

      if (g.place_mode === 'vote' && g.place_status === 'open' && s.place_options.length) {
        const voted = new Set((await this.db.query<{ user_id: string }>(
          `select distinct user_id from public.place_votes where game_id = $1`, [id])).rows.map((r) => r.user_id));
        const bot = bots.find((b) => !voted.has(b.id));
        if (bot) {
          const opts = [...s.place_options].sort(() => Math.random() - 0.5);
          const n = g.place_multi && Math.random() < 0.4 ? 2 : 1;
          await this.callAs(bot.id, 'vote_place', { p_game: id, p_options: opts.slice(0, n).map((o) => o.id) });
          budget--;
          return budget;
        }
      }

      if (g.status === 'captains' && !g.captain_tie) {
        const bot = bots.find((b) => !b.voted_captains);
        if (bot) {
          const pool = s.players.filter((p) => p.status === 'in' && p.id !== bot.id).sort((a, b) => b.xp - a.xp).slice(0, 4);
          const first = pickRandom(pool);
          const second = pickRandom(pool.filter((p) => p.id !== first.id));
          await this.callAs(bot.id, 'vote_captains', { p_game: id, p_candidates: [first.id, second?.id].filter(Boolean) });
          budget--;
          return budget;
        }
      }

      if (g.status === 'draft' && g.turn) {
        const caps: Record<string, string | null | undefined> = { a: g.captain_a, b: g.captain_b, c: g.captain_c, d: g.captain_d };
        const cap = caps[g.turn];
        const xpOf = (p: GameState['players'][number]) => (fb ? p.xp_fb ?? 0 : p.xp);
        if (cap && cap !== me) {
          const pool = s.players.filter((p) => p.status === 'in' && !p.team).sort((a, b) => xpOf(b) - xpOf(a));
          const target = Math.random() < 0.75 ? pool[0] : pickRandom(pool.slice(0, 3));
          if (target) {
            await this.callAs(cap, 'draft_pick', { p_game: id, p_user: target.id });
            budget--;
            return budget;
          }
        }
      }

      if (!fb && ['draft', 'ready'].includes(g.status)) {
        for (const t of ['a', 'b'] as const) {
          const cap = t === 'a' ? g.captain_a : g.captain_b;
          const name = t === 'a' ? g.team_a : g.team_b;
          if (cap && cap !== me && !name) {
            const used = [g.team_a, g.team_b];
            await this.callAs(cap, 'set_team_name', { p_game: id, p_name: pickRandom(TEAM_NAMES.filter((x) => !used.includes(x))) });
            budget--;
          }
        }
      }

      if (!fb && ['captains', 'draft', 'ready'].includes(g.status)) {
        const voted = new Set((await this.db.query<{ user_id: string }>(
          `select distinct user_id from public.map_votes where game_id = $1`, [id])).rows.map((r) => r.user_id));
        const bot = bots.find((b) => !voted.has(b.id));
        if (bot && Math.random() < 0.6) {
          const fav = ['mirage', 'inferno', 'dust2', 'ancient', 'nuke', 'anubis'];
          const maps = [...fav].sort(() => Math.random() - 0.5).slice(0, 1 + Math.floor(Math.random() * 3));
          await this.callAs(bot.id, 'vote_maps', { p_game: id, p_maps: maps });
          budget--;
        }
      }
    }
    return budget;
  }
}
