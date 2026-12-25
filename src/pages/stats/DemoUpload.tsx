// Загрузка демок: к одному матчу (/g/:code/demos/:matchId) или все демки вечера разом (/g/:code/demos).
// Демка читается прямо в браузере, на сервер уходят только посчитанные числа.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { GamePlayer, GameState, Match, Team } from '@shared/types.ts';
import { mapName, teamName } from '@shared/domain.ts';
import { useGame, useSession, useToast } from '../../lib/session';
import { Loading, NotFound } from '../../ui/kit';
import { IconAlert, IconArrow, IconCheck, IconClose, IconUpload } from '../../ui/icons';
import type { DemoMatch } from '../../lib/statsTypes';
import { demoKey, type GameStatsData } from '../../lib/gameStats';
import { n as cnt } from '../../lib/stats';
import { $err, $t, plural } from '@shared/i18n.ts';

const MAX_BYTES = 2 * 1024 ** 3;

type ErrCode = 'notdemo' | 'nozip' | 'broken' | 'har' | 'big' | 'unfinished_demo' | 'attached' | 'dup';
const errText = (c: ErrCode, n?: number | string): { title: string; text: string } => ({
  notdemo: { title: $t('Это не демка CS2'), text: $t('Нужен файл .dem, .zip с демкой внутри или .har со страницы матча Cybershoke.') },
  nozip: { title: $t('В архиве нет демки'), text: $t('Внутри .zip не нашлось файла .dem. Скачай архив ещё раз или распакуй и загрузи .dem.') },
  broken: { title: $t('Файл повреждён'), text: $t('Демка скачалась не до конца или сломана. Скачай её ещё раз.') },
  har: { title: $t('В .har нет статистики матча'), text: $t('Открой страницу матча на Cybershoke, дождись загрузки статистики и сохрани .har ещё раз.') },
  big: { title: $t('Слишком большой файл'), text: $t('Демка должна быть меньше 2 ГБ. Если это архив с несколькими демками — загрузи их по одной.') },
  unfinished_demo: { title: $t('В демке нет доигранного матча'), text: $t('Похоже, запись оборвалась раньше конца матча. Скачай полную демку.') },
  attached: { title: $t('Эта демка была уже прикреплена к матчу номер {0}', [n]), text: $t('Загрузите другую демку.') },
  dup: { title: $t('Этот файл уже в списке'), text: $t('Это тот же файл, что и {0}. Пропустим.', [n]) },
}[c]);

class UploadError extends Error { constructor(public code: ErrCode, public arg?: number | string) { super(code); } }

/** Имя первого файла в .zip — чтобы отличить «в архиве нет демки» от «файл повреждён». */
async function zipFirstName(f: File): Promise<string | null> {
  try {
    const tail = new DataView(await f.slice(Math.max(0, f.size - 65557)).arrayBuffer());
    let e = tail.byteLength - 22;
    while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return null;
    const dir = tail.getUint32(e + 16, true);
    const cd = new DataView(await f.slice(dir, dir + 46 + 512).arrayBuffer());
    return new TextDecoder().decode(new Uint8Array(cd.buffer, 46, cd.getUint16(28, true)));
  } catch { return null; }
}

async function readOne(f: File, demoMode: boolean, onProgress: (p: number) => void): Promise<DemoMatch> {
  if (f.size > MAX_BYTES) throw new UploadError('big');
  const name = f.name.toLowerCase();
  if (demoMode && name.endsWith('.json')) {
    // Демо-режим сайта: готовая статистика матча в JSON (для проверки без настоящей демки)
    try { return JSON.parse(await f.text()) as DemoMatch; } catch { throw new UploadError('broken'); }
  }
  if (name.endsWith('.har')) {
    try { return (await import('../../lib/cybershokeStats')).parseHar(await f.text()); } catch { throw new UploadError('har'); }
  }
  const head = new Uint8Array(await f.slice(0, 8).arrayBuffer());
  const zip = head[0] === 0x50 && head[1] === 0x4b;
  const dem = String.fromCharCode(...head.slice(0, 7)) === 'PBDEMS2';
  if (!zip && !dem) throw new UploadError('notdemo');
  if (zip) {
    const inner = await zipFirstName(f);
    if (inner === null) throw new UploadError('broken');
    if (!/\.dem$/i.test(inner)) throw new UploadError('nozip');
  }
  try {
    return await (await import('../../lib/demoStats')).readDemoFile(f, onProgress);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/одна демка/.test(msg)) throw new UploadError('nozip');
    if (/доигранного/.test(msg)) throw new UploadError('unfinished_demo');
    throw new UploadError('broken');
  }
}

const PHRASES = [
  'Ну вы косые', 'Эта флешка даже меня ослепила', 'Киты не покупаете?', 'Хорошо Б забрали', 'Считаем, сколько раз вы стреляли в стену',
  'Ищем, кто опять бежал с ножом на AWP', 'Пересматриваем эко-раунд, где все купили Deagle', 'Кто-то снова прыгнул в окно на Mirage',
  'Перематываем, пока кто-то стоит AFK на спавне', 'Ищем тиммейта, который весь раунд сидел в кустах', 'Записываем, кто кинул молотов себе под ноги',
  'Подсчитываем «я его прострелил!»', 'Секунду, тут 1 против 5… а нет, проиграл', 'Проверяем, кто купил броню без шлема', 'Тише, идёт дефьюз',
];
function usePhrase(on: boolean) {
  const [p, setP] = useState<string | null>(null);
  useEffect(() => {
    if (!on) { setP(null); return; }
    const t = window.setInterval(() => setP((cur) => {
      let next = cur;
      while (next === cur) next = PHRASES[Math.floor(Math.random() * PHRASES.length)];
      return next;
    }), 2800);
    return () => window.clearInterval(t);
  }, [on]);
  return p ? $t(p) : $t('Читаем демку…');
}

// ── «Кто есть кто»: догадка по нику ──
const LAT: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ы: 'y', э: 'e', ю: 'yu', я: 'ya', ь: '', ъ: '' };
const norm = (s: string) => s.toLowerCase().split('').map((c) => LAT[c] ?? c).join('').replace(/[^a-z0-9]/g, '').replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e');
function guess(nick: string, roster: GamePlayer[]): string | undefined {
  const a = norm(nick);
  if (a.length < 2) return undefined;
  const hits = roster.filter((p) => { const b = norm(p.name); return b.length >= 2 && (a.includes(b.slice(0, Math.max(3, Math.min(b.length, 4)))) || b.includes(a)); });
  return hits.length === 1 ? hits[0].id : undefined;
}

interface Item { id: number; file: File; status: 'wait' | 'read' | 'done' | 'err'; part: number; demo?: DemoMatch; err?: { code: ErrCode; arg?: number | string } }
type Step = 'pick' | 'read' | 'found' | 'map' | 'other' | 'who' | 'score' | 'review' | 'rematch';
type Who = Record<string, string | null | undefined>; // steam → человек; null — не из состава; undefined — не выбран

export function DemoUpload() {
  const { code, matchId } = useParams();
  const { state: s, reload } = useGame(code);
  if (s === undefined) return <Loading />;
  if (s === null) return <NotFound />;
  if (s.game.discipline !== 'cs2') return <NotFound text={$t('Статистика есть только для CS2')} />;
  if (!s.stats?.can_upload) return <Problem s={s} code="rights" />;
  const m = matchId ? s.matches.find((x) => x.id === matchId) : undefined;
  if (matchId && !m) return <NotFound text={$t('Матч не найден')} />;
  if (m && !m.finished) return <Problem s={s} code="unfinished" />;
  return <Flow key={matchId ?? 'all'} s={s} target0={m ?? null} reload={reload} />;
}

function Problem({ s, code }: { s: GameState; code: 'rights' | 'unfinished' }) {
  const t = code === 'rights'
    ? { title: $t('Нет прав на загрузку'), text: $t('Загружать демки могут хост и те, кому он разрешил в панели хоста.') }
    : { title: $t('Сначала заверши матч'), text: $t('Статистику можно добавить, когда у матча записан счёт и он окончен.') };
  return <Shade s={s}><Dialog><Alert title={t.title} text={t.text} /><Link to={`/g/${s.game.code}`} className="btn-plain">{$t('Назад к игре')}</Link></Dialog></Shade>;
}

function Flow({ s, target0, reload }: { s: GameState; target0: Match | null; reload: () => unknown }) {
  const g = s.game;
  const { be } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const bulk = !target0;
  const [target, setTarget] = useState<Match | null>(target0);
  const [step, setStep] = useState<Step>('pick');
  const [items, setItems] = useState<Item[]>([]);
  const [links, setLinks] = useState<{ links: Record<string, string>; known: number } | null>(null);
  const [who, setWho] = useState<Who>({});
  const [marks, setMarks] = useState<Record<string, 'known' | 'guess'>>({});
  const [fixMap, setFixMap] = useState(false);
  const [scores, setScores] = useState<Record<number, 'demo' | 'keep'>>({});
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const cancelled = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const back = `/g/${g.code}`;
  const roster = s.players.filter((p) => p.status === 'in' && p.team);
  const teamOf = (uid: string | null | undefined): Team | null => (uid ? roster.find((p) => p.id === uid)?.team ?? null : null);
  const phrase = usePhrase(step === 'read');

  // Уже прикреплённые демки этой игры — чтобы сразу сказать «эта демка уже у матча N».
  const [attached, setAttached] = useState<Map<string, number>>(new Map());
  useEffect(() => {
    if (!s.stats?.can_view) return;
    be.rpc<GameStatsData>('get_game_stats', { p_game: g.id })
      .then((d) => setAttached(new Map(d.matches.filter((m) => m.id !== target?.id).map((m) => [demoKey(m), m.n]))))
      .catch(() => undefined);
  }, [be, g.id, s.stats?.can_view, target?.id]);

  const ok = items.filter((i) => i.status === 'done' && i.demo);
  const demos = ok.map((i) => i.demo!);

  async function pick(files: File[]) {
    if (!files.length) return;
    cancelled.current = false;
    const start = items.length ? Math.max(...items.map((i) => i.id)) + 1 : 0;
    const add: Item[] = (bulk ? files : files.slice(0, 1)).map((file, i) => ({ id: start + i, file, status: 'wait', part: 0 }));
    const all = bulk ? [...items, ...add] : add;
    setItems(all);
    setStep('read');
    const keys = new Map<string, string>();
    for (const it of all) if (it.status === 'done' && it.demo) keys.set(demoKey(it.demo), it.file.name);
    for (const it of add) {
      if (cancelled.current) return;
      const upd = (p: Partial<Item>) => setItems((l) => l.map((x) => (x.id === it.id ? { ...x, ...p } : x)));
      upd({ status: 'read' });
      try {
        const d = await readOne(it.file, be.demo, (part) => upd({ part }));
        const k = demoKey(d);
        if (attached.has(k)) throw new UploadError('attached', attached.get(k));
        if (keys.has(k)) throw new UploadError('dup', keys.get(k));
        keys.set(k, it.file.name);
        upd({ status: 'done', demo: d, part: 1 });
        it.status = 'done'; it.demo = d;
      } catch (e) {
        const err = e instanceof UploadError ? { code: e.code, arg: e.arg } : { code: 'broken' as ErrCode };
        upd({ status: 'err', err });
        it.status = 'err'; it.err = err;
      }
    }
    if (cancelled.current) return;
    if (bulk) { setStep('found'); return; }
    const one = add[0];
    if (one.status !== 'done') return; // ошибка показана на экране чтения
    afterRead([one.demo!]);
  }

  function afterRead(ds: DemoMatch[], t = target) {
    if (!bulk && t && ds[0].map !== t.map && !fixMap) { setStep('map'); return; }
    void loadLinks(ds);
  }

  async function loadLinks(ds: DemoMatch[]) {
    const steams = [...new Set(ds.flatMap((d) => d.players.map((p) => p.steam)))];
    let l = { links: {} as Record<string, string>, known: 0 };
    try { l = await be.rpc('get_steam_links', { p_game: g.id, p_steams: steams }); } catch { /* без подсказок */ }
    setLinks(l);
    const w: Who = {}; const mk: Record<string, 'known' | 'guess'> = {};
    const nick = new Map(ds.flatMap((d) => d.players.map((p) => [p.steam, p.name] as const)));
    for (const st of steams) {
      if (l.links[st] && roster.some((p) => p.id === l.links[st])) { w[st] = l.links[st]; mk[st] = 'known'; continue; }
      const gu = guess(nick.get(st) ?? '', roster);
      if (gu) { w[st] = gu; mk[st] = 'guess'; }
    }
    setWho(w); setMarks(mk);
    setStep(l.known > 0 && Object.keys(l.links).length === 0 ? 'other' : 'who');
  }

  // Какая команда демки — команда A игры (как на сервере): по отмеченным игрокам.
  const orient = (d: DemoMatch) => {
    let agree = 0, disagree = 0;
    for (const p of d.players) { const t = teamOf(who[p.steam]); if (t) { if (t === p.team) agree++; else disagree++; } }
    const flip = disagree > agree;
    return { known: agree + disagree > 0, flip, a: flip ? d.b.score : d.a.score, b: flip ? d.a.score : d.b.score };
  };

  // Пачка: какие демки к каким матчам. Матч хоста с той же картой и без демки — к нему, остальные — новые.
  const plan = useMemo(() => {
    const free = s.matches.filter((m) => m.finished && !s.stats?.demos.some((d) => d.match_id === m.id)).sort((a, b) => a.n - b.n);
    let next = Math.max(0, ...s.matches.map((m) => m.n));
    return ok.slice().sort((x, y) => (x.demo!.playedAt < y.demo!.playedAt ? -1 : 1)).map((it) => {
      const d = it.demo!;
      const i = free.findIndex((m) => m.map === d.map);
      const m = i >= 0 ? free.splice(i, 1)[0] : null;
      return { it, d, m, n: m ? m.n : ++next, o: orient(d) };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, who, s.matches, s.stats]);

  async function save() {
    const p_map: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(who)) p_map[k] = v ?? null;
    const p_items = bulk
      ? plan.map((x) => ({ match: x.m?.id ?? null, demo: x.d, score: x.m ? scores[x.it.id] : undefined }))
      : [{ match: target!.id, demo: demos[0], map: fixMap ? 'fix' : undefined, score: scores[ok[0].id] }];
    setBusy(true);
    try {
      const r = await be.rpc<{ match: string; n: number }[]>('attach_demos', { p_game: g.id, p_items, p_map });
      toast(bulk ? $t('Матчи и статистика сохранены') : $t('Статистика сохранена'));
      await reload();
      nav(bulk ? `${back}/stats` : `${back}/stats?m=${r[0]?.n ?? target!.n}`, { replace: true });
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    } finally { setBusy(false); }
  }

  function afterWho() {
    if (bulk) { setStep('review'); return; }
    const o = orient(demos[0]);
    if (target && (o.a !== target.score_a || o.b !== target.score_b) && !scores[ok[0].id]) { setStep('score'); return; }
    void save();
  }

  const fileInput = (
    <input ref={input} type="file" hidden multiple={bulk} accept={`.dem,.zip,.har${be.demo ? ',.json' : ''}`}
      onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ''; void pick(f); }} />
  );

  // ── Экраны ──
  if (step === 'pick') return (
    <Shade s={s}>
      <Panel title={bulk ? <>{$t('ДЕМКИ')}<br />{$t('ВЕЧЕРА')}</> : <>{$t('СТАТИСТИКА')}<br />{$t('МАТЧА')}</>} onClose={() => nav(back)}>
        {fileInput}
        {target && <MatchCard m={target} />}
        <button className={`drop${over ? ' over' : ''}`} onClick={() => input.current?.click()}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); void pick([...e.dataTransfer.files]); }}>
          <IconUpload size={26} />
          <span className="u9" style={{ fontSize: 15 }}>{bulk ? $t('ВЫБРАТЬ ФАЙЛЫ') : $t('ВЫБРАТЬ ФАЙЛ')}</span>
          <span className="small b">{over ? $t('Отпускай') : bulk ? $t('или перетащи их сюда') : $t('или перетащи его сюда')}</span>
          <span className="small muted">{bulk ? $t('.dem, .zip или .har с Cybershoke · можно сколько угодно файлов') : $t('.dem, .zip с демкой или .har со страницы матча Cybershoke')}</span>
        </button>
        <div className="col g4">
          <span className="b small">{$t('Где взять демку')}</span>
          <span className="small" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{$t('Открой страницу матча на сервере, где играли, и скачай запись (Demo / GOTV). Если демки уже нет — на Cybershoke сохрани страницу матча как .har (F12 → Network → Export HAR).')}</span>
          <span className="small muted" style={{ lineHeight: 1.45 }}>{$t('Файл читается прямо в браузере. На сайт уходят только цифры статистики.')}</span>
        </div>
        <div className="push" />
        <Link to={back} className="btn-plain" style={{ alignSelf: 'flex-start' }}>{$t('Отмена')}</Link>
      </Panel>
    </Shade>
  );

  if (step === 'read') {
    const cur = items.find((i) => i.status === 'read');
    const failed = !bulk && items[0]?.status === 'err' ? items[0] : null;
    return (
      <Shade s={s}>
        <Panel title={bulk ? <>{$t('ДЕМКИ')}<br />{$t('ВЕЧЕРА')}</> : undefined} kicker={target ? `${$t('Матч {0} · {1}', [target.n, mapName(target.map)])}`.toUpperCase() : undefined}
          onClose={bulk ? () => { cancelled.current = true; nav(back); } : undefined}>
          {failed ? (
            <>
              <Alert {...errText(failed.err!.code, failed.err!.arg)} />
              <button className="btn btn-lime cta" onClick={() => input.current?.click()}>{$t('Выбрать другой файл')}</button>
              {fileInput}
            </>
          ) : (
            <>
              {!bulk && <div className="push" />}
              <h2 className="display" aria-live="polite" style={{ fontSize: bulk ? 22 : 30, lineHeight: 1.05, letterSpacing: '-0.04em', margin: 0 }}>{phrase.toUpperCase()}</h2>
              {bulk ? <FileList items={items} /> : cur && (
                <div className="col" style={{ gap: 8 }}>
                  <div className="row between small b"><span className="nowrap">{cur.file.name} · {mb(cur.file.size)}</span><span className="u">{Math.round(cur.part * 100)}%</span></div>
                  <div className="bar big"><span style={{ width: `${Math.max(2, cur.part * 100)}%` }} /></div>
                </div>
              )}
              <div className="push" />
              <span className="xs muted center">{$t('Не закрывай страницу, пока читаем')}</span>
            </>
          )}
          <button className="btn-plain" onClick={() => { cancelled.current = true; nav(back); }}>{failed ? $t('Отмена') : $t('Отменить')}</button>
        </Panel>
      </Shade>
    );
  }

  if (step === 'found') return (
    <div className="page tight">
      {fileInput}
      <span className="kicker">{$t('ДЕМКИ ВЕЧЕРА')}</span>
      <h1 className="display" style={{ fontSize: 34, letterSpacing: '-0.045em' }}>
        {ok.length ? <>{$t('НАШЛИ')}<br />{ok.length} {plural(ok.length, 'МАТЧ', 'МАТЧА', 'МАТЧЕЙ')}</> : $t('НИЧЕГО НЕ НАШЛИ')}
      </h1>
      <span className="small" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{$t('Счёт пока по сторонам демки. Кто какая команда — поймём, когда отметишь игроков.')}</span>
      <div className="col" style={{ gap: 0 }}>
        {items.map((it) => it.status === 'done' ? (
          <div key={it.id} className="list-row tall" style={{ gap: 10 }}>
            <span className="ok-dot"><IconCheck size={12} /></span>
            <span className="col grow min0" style={{ gap: 0 }}>
              <span className="u" style={{ fontSize: 15 }}>{mapName(it.demo!.map)}</span>
              <span className="xs muted">{$t('{0} игроков · {1} раундов', [it.demo!.players.length, it.demo!.rounds.length])}{sameMap(ok, it) ? ` · ${$t('вторая игра на карте')}` : ''}</span>
            </span>
            <span className="u9" style={{ fontSize: 18 }}>{it.demo!.a.score}:{it.demo!.b.score}</span>
          </div>
        ) : (
          <div key={it.id} className="list-row tall" style={{ gap: 10 }}>
            <span className="err-dot"><IconAlert size={12} /></span>
            <span className="col grow min0" style={{ gap: 0 }}>
              <span className="b small nowrap">{it.file.name}</span>
              <span className="xs" style={{ color: '#2E2E2E' }}>{it.err ? `${errText(it.err.code, it.err.arg).title}. ${errText(it.err.code, it.err.arg).text}` : ''}</span>
            </span>
          </div>
        ))}
      </div>
      <button className="add-row" onClick={() => input.current?.click()}>{$t('+ добавить ещё файл')}</button>
      <div className="col push" style={{ gap: 6 }}>
        <button className="btn btn-lime cta" disabled={!ok.length} onClick={() => void loadLinks(demos)}>{$t('Дальше: кто есть кто')}</button>
        <span className="xs muted center">{$t('Отмечаешь один раз — для всех демок сразу')}</span>
        <Link to={back} className="btn-text center">{$t('Отмена')}</Link>
      </div>
    </div>
  );

  if (step === 'map' && target) {
    const dm = demos[0].map;
    return (
      <Shade s={s}>
        <Dialog>
          <Alert title={$t('В демке {0}, а матч {1} — {2}', [mapName(dm), target.n, mapName(target.map)])} text={$t('Либо при записи счёта перепутали карту, либо выбран не тот матч.')} big />
          <button className="btn btn-lime cta" onClick={() => { setFixMap(true); void loadLinks(demos); }}>{$t('Это {0} — исправить карту матча', [mapName(dm)])}</button>
          <button className="btn-plain" onClick={() => setStep('rematch')}>{$t('Я выбрал не тот матч')}</button>
          <span className="xs muted" style={{ lineHeight: 1.45 }}>{$t('Файл уже прочитан: если выберешь другой матч, ждать заново не придётся.')}</span>
          <Link to={back} className="btn-text center">{$t('Отменить загрузку')}</Link>
        </Dialog>
      </Shade>
    );
  }

  if (step === 'rematch') {
    const list = s.matches.filter((m) => m.finished && m.id !== target?.id).sort((a, b) => a.n - b.n);
    return (
      <Shade s={s}>
        <Panel title={<>{$t('КАКОЙ')}<br />{$t('ЭТО МАТЧ?')}</>} onClose={() => nav(back)}>
          <span className="small muted">{$t('В демке {0} {1}:{2}', [mapName(demos[0].map), demos[0].a.score, demos[0].b.score])}</span>
          <div className="col" style={{ gap: 8 }}>
            {list.map((m) => (
              <button key={m.id} className="match-pick" onClick={() => { setTarget(m); setFixMap(false); afterRead(demos, m); }}>
                <MatchCard m={m} note={s.stats?.demos.some((d) => d.match_id === m.id) ? $t('демка будет заменена') : undefined} />
              </button>
            ))}
            {list.length === 0 && <span className="small muted">{$t('Других оконченных матчей нет.')}</span>}
          </div>
          <div className="push" />
          <Link to={back} className="btn-plain" style={{ alignSelf: 'flex-start' }}>{$t('Отмена')}</Link>
        </Panel>
      </Shade>
    );
  }

  if (step === 'other') return (
    <Shade s={s}>
      <Dialog>
        <Alert title={$t('Похоже, это демка другой игры')} text={$t('В демке {0} {1}, которых мы знаем по прошлым играм, и никого из них нет в этом составе.', [links?.known ?? 0, plural(links?.known ?? 0, 'игрок', 'игрока', 'игроков')])} />
        <div className="grid2" style={{ gap: 8 }}>
          <button className="btn btn-ink cta" style={{ color: 'var(--white)', fontSize: 13 }} onClick={() => setStep('who')}>{$t('Всё равно загрузить')}</button>
          <button className="btn-plain" onClick={() => { setItems([]); setStep('pick'); }}>{$t('Другой файл')}</button>
        </div>
      </Dialog>
    </Shade>
  );

  if (step === 'who') return <WhoIsWho s={s} demos={demos} target={target} who={who} setWho={setWho} marks={marks} roster={roster} busy={busy} onSave={afterWho} bulk={bulk} />;

  if (step === 'score' && target) {
    const o = orient(demos[0]);
    return (
      <Shade s={s}>
        <Dialog>
          <Alert title={$t('Счёт не совпадает')} big />
          <div className="grid2" style={{ gap: 8 }}>
            <div className="score-box on"><span className="label">{$t('В ДЕМКЕ')}</span><span className="u9" style={{ fontSize: 28 }}>{o.a}:{o.b}</span></div>
            <div className="score-box"><span className="label">{$t('ЗАПИСАНО')}</span><span className="u9" style={{ fontSize: 28 }}>{target.score_a}:{target.score_b}</span></div>
          </div>
          <span className="small" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{$t('Исправить счёт матча {0} · {1} по демке? Опыт игроков пересчитается.', [target.n, mapName(fixMap ? demos[0].map : target.map)])}</span>
          <button className="btn btn-lime cta" disabled={busy || o.a === o.b} onClick={() => { setScores({ [ok[0].id]: 'demo' }); setTimeout(() => void saveWith('demo'), 0); }}>{$t('Исправить по демке на {0}:{1}', [o.a, o.b])}</button>
          <button className="btn-plain" disabled={busy} onClick={() => { setScores({ [ok[0].id]: 'keep' }); setTimeout(() => void saveWith('keep'), 0); }}>{$t('Оставить {0}:{1}', [target.score_a, target.score_b])}</button>
        </Dialog>
      </Shade>
    );
  }

  if (step === 'review') return (
    <div className="page tight">
      <span className="kicker">{$t('ДЕМКИ ВЕЧЕРА')}</span>
      <h1 className="display" style={{ fontSize: 34, letterSpacing: '-0.045em' }}>{$t('ПРОВЕРЬ')}<br />{$t('МАТЧИ')}</h1>
      <span className="small" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{$t('Команды определили по составу: кто за какую команду играл в демке.')}</span>
      <div className="col" style={{ gap: 10 }}>
        {plan.map((x) => {
          const diff = x.m && (x.m.score_a !== x.o.a || x.m.score_b !== x.o.b);
          return (
            <div key={x.it.id} className="box col" style={{ gap: 8, padding: '12px 14px', borderRadius: 18, borderColor: x.o.known ? undefined : '#C0392B' }}>
              <div className="row between xs b"><span>{$t('МАТЧ {0} · {1}', [x.n, mapName(x.d.map)])}</span><span>{x.m ? $t('к матчу {0}', [x.m.n]) : $t('новый матч')}</span></div>
              <div className="row between">
                <span className="u" style={{ fontSize: 13, textTransform: 'uppercase', width: 96 }}>{teamName(s, 'a')}</span>
                <span className="u9" style={{ fontSize: 26 }}>{x.o.a}:{x.o.b}</span>
                <span className="u" style={{ fontSize: 13, textTransform: 'uppercase', width: 96, textAlign: 'right' }}>{teamName(s, 'b')}</span>
              </div>
              {!x.o.known && <span className="xs b" style={{ color: '#C0392B' }}>{$t('Не отмечен никто из состава — вернись и отметь игроков.')}</span>}
              {x.o.known && x.o.a === x.o.b && !x.m && <span className="xs b" style={{ color: '#C0392B' }}>{$t('В демке ничья — такой матч не создать.')}</span>}
              {diff && (
                <div className="col g4">
                  <span className="xs b">{$t('Записано {0}:{1}. Счёт не совпадает.', [x.m!.score_a, x.m!.score_b])}</span>
                  <div className="row" style={{ gap: 6 }}>
                    <button className={`pill${scores[x.it.id] === 'demo' ? ' on' : ''}`} aria-pressed={scores[x.it.id] === 'demo'} onClick={() => setScores((v) => ({ ...v, [x.it.id]: 'demo' }))}>{$t('Исправить по демке')}</button>
                    <button className={`pill${scores[x.it.id] === 'keep' ? ' on' : ''}`} aria-pressed={scores[x.it.id] === 'keep'} onClick={() => setScores((v) => ({ ...v, [x.it.id]: 'keep' }))}>{$t('Оставить {0}:{1}', [x.m!.score_a, x.m!.score_b])}</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {plan.some((x) => x.m) && (
        <div className="alert white row" style={{ gap: 10, alignItems: 'flex-start' }}>
          <span className="err-dot"><IconAlert size={12} /></span>
          <span className="small" style={{ lineHeight: 1.45 }}>{$t('Если матч с этой картой уже записан вручную, демка прикрепится к нему.')}</span>
        </div>
      )}
      <div className="col push" style={{ gap: 6 }}>
        <button className="btn btn-lime cta" disabled={busy || plan.some((x) => !x.o.known || (!x.m && x.o.a === x.o.b) || (x.m && (x.m.score_a !== x.o.a || x.m.score_b !== x.o.b) && !scores[x.it.id]))}
          onClick={() => void save()}>{busy ? $t('Сохраняем…') : $t('Сохранить матчи и статистику')}</button>
        <span className="xs muted center">{$t('Опыт игроков начислится по этим матчам, как при обычном вводе счёта')}</span>
        <button className="btn-text center" onClick={() => setStep('who')}>{$t('Назад к игрокам')}</button>
      </div>
    </div>
  );

  return <Loading />;

  async function saveWith(score: 'demo' | 'keep') {
    const p_map: Record<string, string | null> = {};
    for (const [k, v] of Object.entries(who)) p_map[k] = v ?? null;
    setBusy(true);
    try {
      const r = await be.rpc<{ match: string; n: number }[]>('attach_demos', { p_game: g.id, p_map,
        p_items: [{ match: target!.id, demo: demos[0], map: fixMap ? 'fix' : undefined, score }] });
      toast(score === 'demo' ? $t('Счёт исправлен, опыт пересчитан') : $t('Статистика сохранена'));
      await reload();
      nav(`${back}/stats?m=${r[0]?.n ?? target!.n}`, { replace: true });
    } catch (e) { toast($err(e instanceof Error ? e.message : String(e)), true); } finally { setBusy(false); }
  }
}

const mb = (b: number) => `${Math.round(b / 1024 / 1024)} ${$t('МБ')}`;
const sameMap = (ok: Item[], it: Item) => ok.filter((x) => x.demo!.map === it.demo!.map).indexOf(it) > 0;

function FileList({ items }: { items: Item[] }) {
  return (
    <div className="col" style={{ gap: 0 }}>
      {items.map((it) => (
        <div key={it.id} className="col" style={{ gap: 6, padding: '10px 0', borderBottom: '1px solid var(--line)' }}>
          <div className="row between" style={{ gap: 8 }}>
            <span className="col min0" style={{ gap: 0 }}>
              <span className="b small nowrap">{it.file.name}</span>
              <span className="xs muted">{mb(it.file.size)} · {it.status === 'done' ? `${mapName(it.demo!.map)} · ${it.demo!.a.score}:${it.demo!.b.score}`
                : it.status === 'read' ? `${Math.round(it.part * 100)}%` : it.status === 'err' ? errText(it.err!.code, it.err!.arg).title : $t('в очереди')}</span>
            </span>
            {it.status === 'done' ? <span className="ok-dot"><IconCheck size={12} /></span>
              : it.status === 'err' ? <span className="err-dot"><IconAlert size={12} /></span>
              : it.status === 'read' ? <span className="u" style={{ fontSize: 13 }}>{Math.round(it.part * 100)}%</span>
              : <span className="xs muted">{$t('ждёт')}</span>}
          </div>
          {it.status === 'read' && <div className="bar"><span style={{ width: `${Math.max(2, it.part * 100)}%` }} /></div>}
        </div>
      ))}
    </div>
  );
}

function WhoIsWho({ s, demos, target, who, setWho, marks, roster, busy, onSave, bulk }: {
  s: GameState; demos: DemoMatch[]; target: Match | null; who: Who; setWho: (w: Who) => void; marks: Record<string, 'known' | 'guess'>;
  roster: GamePlayer[]; busy: boolean; onSave: () => void; bulk: boolean;
}) {
  const rows = useMemo(() => {
    const r = new Map<string, { steam: string; nick: string; k: number; d: number }>();
    for (const d of demos) for (const p of d.players) {
      const x = r.get(p.steam) ?? { steam: p.steam, nick: p.name, k: 0, d: 0 };
      const all = [p.t, p.ct, p.x ?? {}];
      x.k += all.reduce((a, c) => a + cnt(c, 'k'), 0); x.d += all.reduce((a, c) => a + cnt(c, 'd'), 0);
      r.set(p.steam, x);
    }
    return [...r.values()].sort((a, b) => b.k - a.k);
  }, [demos]);
  const known = rows.filter((r) => who[r.steam] && marks[r.steam] === 'known').length;
  const check = rows.filter((r) => who[r.steam] && marks[r.steam] === 'guess').length;
  const none = rows.filter((r) => who[r.steam] === undefined).length;
  const used = (id: string, steam: string) => demos.some((d) => d.players.some((p) => p.steam === steam) && d.players.some((p) => p.steam !== steam && who[p.steam] === id));

  return (
    <div className="page tight">
      <span className="kicker">{target ? `${$t('Матч {0} · {1}', [target.n, mapName(target.map)])} · ${target.score_a}:${target.score_b}`.toUpperCase() : $t('ДЕМКИ ВЕЧЕРА · {0}', [demos.length])}</span>
      <h1 className="display" style={{ fontSize: 34, letterSpacing: '-0.045em' }}>{$t('КТО ЕСТЬ КТО')}</h1>
      <span className="small" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{$t('Слева ники из демки, справа — кто это из состава. Связку запоминаем: в следующих играх подставим сами.')}</span>
      <div className="row wrap" style={{ gap: 6 }}>
        <span className="chip ink">{$t('{0} из {1} узнали', [known, rows.length])}</span>
        {check > 0 && <span className="chip" style={{ background: 'var(--lime)' }}>{$t('{0} проверь', [check])}</span>}
        {none > 0 && <span className="chip" style={{ border: '2px solid var(--ink)' }}>{$t('{0} не выбран', [none])}</span>}
      </div>
      <div className="col" style={{ gap: 0 }}>
        {rows.map((r) => {
          const v = who[r.steam];
          const mark = v ? marks[r.steam] : undefined;
          return (
            <div key={r.steam} className="row" style={{ gap: 8, minHeight: 58, borderBottom: '1px solid var(--line)' }}>
              <span className="col grow min0" style={{ gap: 2 }}>
                <span className="b nowrap">{r.nick}</span>
                <span className="xs muted row" style={{ gap: 4 }}>{r.k}–{r.d}{mark === 'known' && <b style={{ color: 'var(--ink)' }}> · {$t('запомнили')}</b>}{mark === 'guess' && <span className="chip" style={{ background: 'var(--lime)', fontSize: 10, padding: '1px 6px' }}>{$t('проверь')}</span>}</span>
              </span>
              <IconArrow size={14} style={{ color: '#8A8A8A', flex: 'none' }} />
              <select aria-label={$t('Кто это: {0}', [r.nick])} className={`who-select${v === undefined ? ' empty' : v === null ? ' none' : ''}`} value={v === undefined ? '' : v === null ? '-' : v}
                onChange={(e) => { const x = e.target.value; setWho({ ...who, [r.steam]: x === '' ? undefined : x === '-' ? null : x }); }}>
                <option value="">{$t('выбери игрока')}</option>
                {roster.map((p) => <option key={p.id} value={p.id} disabled={used(p.id, r.steam)}>{p.name}{p.team ? ` · ${teamName(s, p.team)}` : ''}</option>)}
                <option value="-">{$t('не из состава')}</option>
              </select>
            </div>
          );
        })}
      </div>
      <span className="xs muted" style={{ lineHeight: 1.45 }}>{$t('«Не из состава» — человек без аккаунта на сайте. Покажем по нику и не свяжем ни с кем.')}</span>
      <div className="col push" style={{ gap: 6 }}>
        <button className="btn btn-lime cta" disabled={busy || !rows.some((r) => who[r.steam])} onClick={onSave}>
          {busy ? $t('Сохраняем…') : bulk ? $t('Дальше: проверить матчи') : $t('Сохранить статистику')}
        </button>
        <span className="xs muted center">{$t('Связки можно поправить позже на странице матча.')}</span>
      </div>
    </div>
  );
}

/** Экран «по ту сторону»: затемнённая игра сверху, как на макетах. */
function Shade({ s, children }: { s: GameState; children: ReactNode }) {
  return (
    <div className="upl-shade">
      <div className="upl-bg" aria-hidden="true">{teamName(s, 'a').toUpperCase()}<br />× {teamName(s, 'b').toUpperCase()}</div>
      {children}
    </div>
  );
}
function Panel({ title, kicker, onClose, children }: { title?: ReactNode; kicker?: string; onClose?: () => void; children: ReactNode }) {
  return (
    <div className="upl-panel" role="dialog" aria-modal="true">
      {kicker && <span className="kicker">{kicker}</span>}
      {title && (
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <h1 className="display" style={{ fontSize: 28, lineHeight: 0.95, letterSpacing: '-0.05em', margin: 0 }}>{title}</h1>
          {onClose && <button className="icon-btn" aria-label={$t('Закрыть')} onClick={onClose}><IconClose size={16} /></button>}
        </div>
      )}
      {children}
    </div>
  );
}
function Dialog({ children }: { children: ReactNode }) {
  return <div className="upl-dialog" role="alertdialog" aria-modal="true">{children}</div>;
}
function Alert({ title, text, big }: { title: string; text?: string; big?: boolean }) {
  return (
    <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
      <span className="alert-ico" style={big ? { width: 44, height: 44 } : undefined}><IconAlert size={big ? 20 : 15} /></span>
      <span className="col" style={{ gap: 6 }}>
        <span className="u9" style={{ fontSize: big ? 17 : 14, lineHeight: 1.15, textTransform: 'uppercase' }}>{title}</span>
        {text && <span className="small" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{text}</span>}
      </span>
    </div>
  );
}
function MatchCard({ m, note }: { m: Match; note?: string }) {
  return (
    <div className="row between" style={{ padding: '12px 14px', border: '3px solid var(--ink)', borderRadius: 16, background: 'var(--white)', gap: 10 }}>
      <span className="col" style={{ gap: 0, textAlign: 'left' }}>
        <span className="xs b">{$t('МАТЧ {0}', [m.n])}</span>
        <span className="u" style={{ fontSize: 15 }}>{mapName(m.map)}</span>
        {note && <span className="xs muted">{note}</span>}
      </span>
      <span className="u9" style={{ fontSize: 26 }}>{m.score_a}:{m.score_b}</span>
    </div>
  );
}
