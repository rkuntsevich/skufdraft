import { useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import type { GameState, Match, Team } from '@shared/types.ts';
import { FB_TEAMS, XP_LOSS, XP_WIN, fbTable, fmt, matchElapsed, matchWinner, mmss, posShort, teamLetters, teamPlayers } from '@shared/domain.ts';
import { useAction, useNow } from '../../lib/session';
import { IconMinus, IconPlus } from '../../ui/icons';
import { Bib } from './FootballDraft';
import { $t } from '@shared/i18n.ts';

const name = (t: Team) => FB_TEAMS[t].name;
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (iso: string) => { const d = new Date(iso); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** Время аренды: сколько осталось. Это только подсказка — запуск матча никогда не блокируется. */
function rental(s: GameState, now: number) {
  const g = s.game;
  if (!g.rental_to) return null;
  const from = g.rental_from ? new Date(g.rental_from).getTime() : now;
  const left = Math.round((new Date(g.rental_to).getTime() - Math.max(now, from)) / 60000);
  const min = g.match_min ?? 10;
  if (left <= 0) return { left, text: left === 0 ? $t('Аренда закончилась') : $t('Аренда закончилась {0} мин назад', [-left]), warn: true };
  const h = Math.floor(left / 60), m = left % 60;
  const t = h ? $t('{0} ч {1} мин', [h, pad(m)]) : $t('{0} мин', [m]);
  return { left, text: t, warn: left < min, fits: Math.floor(left / (min + 1)) };
}

const limitText = (s: GameState) => {
  const g = s.game;
  return $t('{0} мин{1}', [g.match_min ?? 10, g.match_goals ? $t(' или до {0} {1}', [g.match_goals, g.match_goals === 1 ? $t('гола') : $t('голов')]) : '']);
};

// ───────────── Маршрут хоста /g/:code/score для футбола ─────────────

export function FootballHost({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const [edit, setEdit] = useState(false);
  const key = `fb-ack-${g.id}`;
  const [ack, setAck] = useState<string | null>(() => { try { return sessionStorage.getItem(key); } catch { return null; } });
  const active = s.matches.find((m) => !m.finished);
  const last = [...s.matches].filter((m) => m.finished).sort((a, b) => b.n - a.n)[0];

  if (g.status === 'finished') return <Navigate to={`/g/${g.code}`} replace />;
  if (!['ready', 'live'].includes(g.status)) return <Navigate to={`/g/${g.code}/host`} replace />;
  if (teamLetters(s).length === 2) return <FbDuel s={s} reload={reload} host />;
  if (g.status === 'ready' || edit) return <FbSetup s={s} reload={reload} edit={edit} onDone={() => setEdit(false)} />;
  if (active) return <FbMatch s={s} reload={reload} m={active} host />;
  if (last && ack !== last.id) {
    return <FbResult s={s} reload={reload} m={last} host onNext={() => { setAck(last.id); try { sessionStorage.setItem(key, last.id); } catch { /* ignore */ } }} />;
  }
  return <FbReady s={s} reload={reload} host onSettings={() => setEdit(true)} />;
}

/** Что видят игроки, пока идут матчи. */
export function FootballLive({ s, reload }: { s: GameState; reload: () => unknown }) {
  if (teamLetters(s).length === 2) return <FbDuel s={s} reload={reload} />;
  const active = s.matches.find((m) => !m.finished);
  const last = [...s.matches].filter((m) => m.finished).sort((a, b) => b.n - a.n)[0];
  if (active) return <FbMatch s={s} reload={reload} m={active} />;
  if (last) return <FbResult s={s} reload={reload} m={last} />;
  return <FbReady s={s} reload={reload} />;
}

// ───────────── Перед играми ─────────────

function FbSetup({ s, reload, edit, onDone }: { s: GameState; reload: () => unknown; edit: boolean; onDone: () => void }) {
  const g = s.game;
  const { run, busy } = useAction(reload);
  const letters = teamLetters(s);
  const start = g.rental_from ?? g.starts_at;
  const end = g.rental_to ?? new Date(new Date(g.starts_at).getTime() + g.duration_min * 60e3).toISOString();
  const [from, setFrom] = useState(hhmm(start));
  const [to, setTo] = useState(hhmm(end));
  const [min, setMin] = useState(g.match_min ?? 10);
  const [goalsOn, setGoalsOn] = useState(g.match_goals != null || (!edit && g.count_goals));
  const [goals, setGoals] = useState(g.match_goals ?? 2);
  const [on, setOn] = useState(g.fb_on ?? (letters[0] + letters[1]));

  const base = new Date(g.starts_at);
  const at = (t: string, after?: Date) => {
    const [h, m] = t.split(':').map(Number);
    const d = new Date(base); d.setHours(h, m, 0, 0);
    if (after && d <= after) d.setDate(d.getDate() + 1);
    return d;
  };
  const fromD = at(from), toD = at(to, fromD);
  const rentalMin = Math.round((toD.getTime() - fromD.getTime()) / 60000);
  const fits = Math.max(0, Math.floor(rentalMin / (min + 1)));
  const perTeam = Math.round((fits * 2) / letters.length);

  function draw() {
    const shuffled = [...letters].sort(() => Math.random() - 0.5);
    setOn(shuffled[0] + shuffled[1]);
  }

  async function save() {
    const ok = await run('host_fb_setup', {
      p_game: g.id, p_from: fromD.toISOString(), p_to: toD.toISOString(), p_min: min,
      p_goals: goalsOn ? goals : null, p_on: edit ? null : on,
    }, edit ? $t('Сохранено') : undefined);
    if (ok === undefined) return;
    if (edit && on !== g.fb_on) await run('host_fb_set_on', { p_game: g.id, p_on: on });
    onDone();
  }

  return (
    <div className="page">
      <div className="row between" style={{ minHeight: 44 }}>
        {edit ? <button className="btn-text" onClick={onDone}>{$t('Назад')}</button> : <Link to={`/g/${g.code}/host`} className="btn-text">{$t('Панель')}</Link>}
        <span className="kicker">{$t('Настройка матча')}</span>
        <span style={{ width: 44 }} />
      </div>
      <h1 className="display d-xl">{$t('СКОЛЬКО')}<br />{$t('ИГРАЕМ?')}</h1>
      <div className="box row" style={{ gap: 12 }}>
        <span className="row" style={{ gap: 3 }}>{letters.map((t) => <Bib key={t} t={t} />)}</span>
        <span className="small"><b>{s.players.filter((p) => p.status === 'in').length} {$t('в составе →')} {letters.length} {$t('команды по')} {g.team_size}.</b> {letters.length > 2 ? $t('Победитель остаётся.') : $t('Играете друг с другом.')}</span>
      </div>

      <div className="grid2" style={{ gap: 10 }}>
        <div className="field"><label htmlFor="rf">{$t('Зал с')}</label><input id="rf" type="time" className="input" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></div>
        <div className="field"><label htmlFor="rt">{$t('до')}</label><input id="rt" type="time" className="input" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></div>
      </div>
      <span className="xs muted" style={{ marginTop: -8 }}>{rentalMin} {$t('минут · между матчами закладываем по минуте')}</span>

      <div className="col" style={{ gap: 8 }}>
        <span className="small b">{$t('Матч идёт до')}</span>
        <div className="pill-row">
          {[6, 8, 10, 12, 15].map((n) => <button key={n} className={`pill${min === n ? ' on' : ''}`} onClick={() => setMin(n)}>{n} {$t('мин')}</button>)}
        </div>
        <div className="box row" style={{ gap: 10, padding: '8px 12px' }}>
          <button role="switch" aria-checked={goalsOn} aria-label={$t('Или до голов')} onClick={() => setGoalsOn(!goalsOn)}
            style={{ width: 48, height: 28, flex: 'none', position: 'relative', borderRadius: 14, border: '2px solid var(--ink)', background: goalsOn ? 'var(--lime)' : 'var(--bg)', padding: 0 }}>
            <span style={{ position: 'absolute', top: 2, left: goalsOn ? 22 : 2, width: 20, height: 20, borderRadius: '50%', background: 'var(--ink)' }} />
          </button>
          <span className="b grow">{$t('или до')}</span>
          {[1, 2, 3].map((n) => (
            <button key={n} disabled={!goalsOn} onClick={() => setGoals(n)} aria-pressed={goals === n}
              style={{ width: 44, height: 44, borderRadius: '50%', border: '2px solid var(--ink)', fontFamily: 'var(--display)', fontWeight: 900, fontSize: 15,
                       background: goalsOn && goals === n ? 'var(--ink)' : 'transparent', color: goalsOn && goals === n ? 'var(--lime)' : 'var(--ink)', opacity: goalsOn ? 1 : 0.4 }}>{n}</button>
          ))}
          <span className="b">{$t('голов')}</span>
        </div>
        <span className="xs b" style={{ background: 'var(--lime)', alignSelf: 'flex-start', padding: '2px 8px' }}>
          {$t('До')} {min} {$t('минут')}{goalsOn ? $t(' или до {0} {1} — что раньше', [goals, goals === 1 ? $t('гола') : $t('голов')]) : ''}
        </span>
        {goalsOn && !g.count_goals && <span className="xs muted">{$t('Голы в этой игре не считаем — лимит будет напоминанием, матч остановишь сам.')}</span>}
      </div>

      <div className="dark col" style={{ gap: 10 }}>
        <span className="xs b" style={{ color: 'var(--lime)' }}>{$t('ВЫЙДЕТ ПРИМЕРНО')}</span>
        <div className="grid2" style={{ gap: 10 }}>
          <div><div className="u9" style={{ fontSize: 40, lineHeight: 1, color: 'var(--lime)' }}>{fits}</div><div className="small" style={{ color: '#E6E6E6' }}>{$t('матчей')}</div></div>
          <div><div className="u9" style={{ fontSize: 40, lineHeight: 1, color: 'var(--lime)' }}>~{perTeam}</div><div className="small" style={{ color: '#E6E6E6' }}>{$t('на каждую команду')}</div></div>
        </div>
        <span className="xs" style={{ color: '#CFCFCF' }}>{$t('Считаем по времени. Если голы будут заканчивать матчи раньше — матчей выйдет больше.')}</span>
      </div>

      <PairPicker s={s} on={on} setOn={setOn} onDraw={draw} title={edit ? $t('Следующими выходят') : $t('Первыми выходят')} />

      <button className="btn btn-lime push" disabled={busy || rentalMin <= 0} onClick={save}>{edit ? $t('Сохранить') : $t('К первому матчу')}</button>
    </div>
  );
}

function PairPicker({ s, on, setOn, onDraw, title }: { s: GameState; on: string; setOn: (v: string) => void; onDraw?: () => void; title: string }) {
  const letters = teamLetters(s);
  const a = on[0] as Team, b = on[1] as Team;
  if (letters.length === 2) {
    return (
      <div className="col" style={{ gap: 8 }}>
        <span className="small b">{title}</span>
        <div className="box row" style={{ gap: 10 }}><Bib t="a" /><b>{name('a')}</b><span className="small muted">{$t('против')}</span><Bib t="b" /><b>{name('b')}</b></div>
      </div>
    );
  }
  function tap(t: Team) {
    if (t === a || t === b) return;
    setOn(b + t);
  }
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row between"><span className="small b">{title}</span>{onDraw && <button className="btn-text" style={{ minHeight: 32 }} onClick={onDraw}>{$t('Жребий')}</button>}</div>
      <div className="pill-row">
        {letters.map((t) => {
          const sel = t === a || t === b;
          return (
            <button key={t} className={`pill${sel ? ' on' : ''}`} aria-pressed={sel} onClick={() => tap(t)} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Bib t={t} size={14} />{name(t)}
            </button>
          );
        })}
      </div>
      <span className="xs muted">{$t('Выходят')} {name(a)} {$t('и')} {name(b)}{$t('. Нажми на другую команду, чтобы поменять.')}</span>
    </div>
  );
}

// ───────────── Готовимся ─────────────

function TeamBox({ s, t, tag }: { s: GameState; t: Team; tag?: string }) {
  const c = FB_TEAMS[t];
  return (
    <div style={{ background: c.bg, color: c.fg, border: '2px solid #0E0E0E', borderRadius: 18, padding: 12, display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 }}>
      <div className="row between"><span className="u9" style={{ fontSize: 13, textTransform: 'uppercase' }}>{c.name}</span>{tag && <span className="xs bb" style={{ color: t === 'b' ? 'var(--lime)' : undefined }}>{tag}</span>}</div>
      {teamPlayers(s, t).map((p) => (
        <span key={p.id} className="row" style={{ gap: 4, fontSize: 13, fontWeight: 600, lineHeight: 1.35, minWidth: 0 }}>
          <b className="u" style={{ fontSize: 9, width: 28, flex: 'none' }}>{posShort(p.pos) ?? ''}</b>
          <span className="nowrap">{p.name}</span>
          {p.sub && <span style={{ fontSize: 10, opacity: 0.7 }}>{$t('зам.')}</span>}
        </span>
      ))}
    </div>
  );
}

function streakTag(s: GameState, t: Team) {
  const fin = [...s.matches].filter((m) => m.finished).sort((a, b) => b.n - a.n);
  let n = 0;
  for (const m of fin) { if (matchWinner(m) === t) n++; else break; }
  return n ? `${n} ${n === 1 ? $t('победа') : n < 5 ? $t('победы') : $t('побед')}` : undefined;
}

function FbReady({ s, reload, host, onSettings }: { s: GameState; reload: () => unknown; host?: boolean; onSettings?: () => void }) {
  const g = s.game;
  const now = useNow(15000);
  const { run, busy } = useAction(reload);
  const [picking, setPicking] = useState(false);
  const on = g.fb_on ?? 'ab';
  const a = on[0] as Team, b = on[1] as Team;
  const queue = (g.fb_queue ?? '').split('').filter(Boolean) as Team[];
  const n = s.matches.length + 1;
  const r = rental(s, now);

  async function finishGame() {
    if (!confirm($t('Закончить игру? Опыт за сыгранные матчи уже начислен.'))) return;
    await run('host_finish_game', { p_game: g.id }, $t('Игра окончена'));
  }

  return (
    <div className="page tight">
      <div className="row between">
        <span className="kicker">{$t('Матч')} {n} {$t('· готовимся')}</span>
        {host ? <Link to={`/g/${g.code}/host`} className="btn-text" style={{ minHeight: 32 }}>{$t('Панель')}</Link> : <span />}
      </div>
      <h1 className="display" style={{ fontSize: 34, letterSpacing: '-0.04em' }}>{$t('ВЫХОДЯТ')}<br /><span className="hl">{name(a).toUpperCase()}</span> — {name(b).toUpperCase()}</h1>
      <span className="small" style={{ color: '#2E2E2E', marginTop: -4 }}>{$t('Надевайте манишки и становитесь по местам. Таймер пойдёт, когда хост нажмёт «Начать игру».')}</span>

      <div className="grid2" style={{ gap: 8 }}>
        <TeamBox s={s} t={a} tag={streakTag(s, a) ?? (s.matches.length ? $t('остаются') : undefined)} />
        <TeamBox s={s} t={b} tag={s.matches.length ? $t('заходят') : undefined} />
      </div>

      {queue.length > 0 && (
        <div className="row" style={{ gap: 10, padding: '10px 14px', border: '2px dashed #8A8A86', borderRadius: 16, background: 'var(--white)' }}>
          <span className="row" style={{ gap: 3 }}>{queue.map((t) => <Bib key={t} t={t} />)}</span>
          <span className="small"><b>{$t('Отдыхают:')} {queue.map(name).join(', ')}.</b> {queue.length === 1 ? $t('Выйдут') : $t('Следующими выйдут')} {$t('против победителя.')}</span>
        </div>
      )}

      <div className="grid2" style={{ gap: 8 }}>
        <div className="box col" style={{ gap: 2, padding: '12px 14px' }}>
          <span className="xs b muted">{$t('МАТЧ')}</span>
          <span className="u9" style={{ fontSize: 18 }}>{g.match_min ?? 10} {$t('мин')}</span>
          <span className="xs">{g.match_goals ? $t('или до {0} {1}', [g.match_goals, g.match_goals === 1 ? $t('гола') : $t('голов')]) : $t('по времени')}</span>
        </div>
        <div className="box col" style={{ gap: 2, padding: '12px 14px', ...(r?.warn ? { border: '3px solid var(--ink)', background: 'var(--lime)' } : {}) }}>
          <span className="xs b muted" style={r?.warn ? { color: 'var(--ink)' } : undefined}>{r && r.left > 0 ? $t('ЗАЛ ЕЩЁ') : $t('ЗАЛ')}</span>
          <span className="u9" style={{ fontSize: r && r.left <= 0 ? 13 : 18 }}>{r?.text ?? '—'}</span>
          <span className="xs">{r?.warn && r.left > 0 ? $t('матч может не уложиться') : g.rental_to ? $t('до {0}', [fmt(g.rental_to, g.tz, 'time')]) : ''}</span>
        </div>
      </div>

      {s.matches.some((m) => m.finished) && <DayTable s={s} />}

      {host && (
        <div className="col push" style={{ gap: 8 }}>
          {picking && <PairPicker s={s} on={on} setOn={(v) => { setPicking(false); void run('host_fb_set_on', { p_game: g.id, p_on: v }); }} title={$t('Кто выходит')} />}
          <button className="btn btn-lime btn-big" style={{ fontSize: 20 }} disabled={busy} onClick={() => void run('host_fb_start_match', { p_game: g.id })}>{$t('▶ Начать игру')}</button>
          <div className="grid2" style={{ gap: 8 }}>
            {teamLetters(s).length > 2 ? <button className="btn-plain" onClick={() => setPicking(!picking)}>{$t('Поменять, кто выходит')}</button> : <span />}
            <button className="btn-plain" onClick={onSettings}>{$t('Настройки матча')}</button>
          </div>
          <button className="btn-text" disabled={busy} onClick={finishGame}>{$t('Закончить игру')}</button>
        </div>
      )}
      {!host && <div className="xs muted b center push" style={{ fontWeight: 600 }}>{$t('Хост запустит матч, когда команды будут готовы.')}</div>}
    </div>
  );
}

// ───────────── Идёт матч ─────────────

function FbMatch({ s, reload, m, host }: { s: GameState; reload: () => unknown; m: Match; host?: boolean }) {
  const g = s.game;
  const now = useNow(500);
  const { run, busy } = useAction(reload);
  const a = m.side_a as Team, b = m.side_b as Team;
  const total = (g.match_min ?? 10) * 60;
  const elapsed = matchElapsed(m, now);
  const left = total - elapsed;
  const paused = !!m.paused_at;
  const goals = g.count_goals;
  const limit = g.match_goals;
  const queue = (g.fb_queue ?? '').split('').filter(Boolean) as Team[];
  const finishing = useRef(false);

  // Матч заканчивается сам: по времени или когда забит лимит голов (если голы считаем).
  useEffect(() => {
    if (!host || !goals || finishing.current) return;
    const byGoals = !!limit && (m.score_a >= limit || m.score_b >= limit);
    if (left <= 0 || byGoals) {
      finishing.current = true;
      void run('host_fb_finish_match', { p_match: m.id, p_reason: byGoals ? 'goals' : 'time' });
    }
  }, [host, goals, limit, left, m.id, m.score_a, m.score_b, run]);

  function score(da: number, db: number) {
    const sa = Math.max(0, m.score_a + da), sb = Math.max(0, m.score_b + db);
    void run('host_set_score', { p_match: m.id, p_a: sa, p_b: sb });
  }
  function winner(w: 'a' | 'b' | 'draw') {
    void run('host_fb_finish_match', { p_match: m.id, p_reason: left <= 0 ? 'time' : 'manual', p_winner: w });
  }


  return (
    <div className="page tight">
      <div className="row between">
        <span className="tag"><span className="live-dot" />{paused ? $t('Пауза · ') : $t('Идёт ')}{$t('матч')} {m.n}</span>
        {host && (
          <button className="btn-plain" style={{ minHeight: 40, padding: '0 14px', fontSize: 13 }} disabled={busy} onClick={() => void run('host_fb_pause', { p_match: m.id, p_pause: !paused })}>
            {paused ? $t('▶ Дальше') : $t('❚❚ Пауза')}
          </button>
        )}
      </div>

      <div className="dark col" style={{ gap: 8, padding: '14px 18px 16px' }}>
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <span className="u9" style={{ fontSize: 64, lineHeight: 0.9, color: left <= 0 ? 'var(--white)' : 'var(--lime)', letterSpacing: '-0.03em' }}>{left >= 0 ? mmss(left) : `+${mmss(-left)}`}</span>
          <span className="xs" style={{ color: '#CFCFCF', textAlign: 'right', lineHeight: 1.35 }}>{left >= 0 ? <>{$t('осталось')}<br />{$t('из')} {mmss(total)}</> : <>{$t('время')}<br />{$t('вышло')}</>}</span>
        </div>
        <div style={{ height: 8, background: '#3A3A3A', position: 'relative' }}><span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: `${Math.min(100, (elapsed / total) * 100)}%`, background: 'var(--lime)' }} /></div>
        <span className="xs" style={{ color: '#E6E6E6' }}>{limitText(s)}{goals ? $t(' — матч закончится сам, что бы ни случилось раньше.') : $t('. Голы не считаем — когда матч закончится, отметь победителя.')}</span>
      </div>

      {goals ? (
        <div className="row" style={{ gap: 8, alignItems: 'stretch' }}>
          <ScoreSide t={a} sc={m.score_a} host={host} busy={busy} onGoal={(k) => score(k, 0)} />
          <ScoreSide t={b} sc={m.score_b} host={host} busy={busy} onGoal={(k) => score(0, k)} />
        </div>
      ) : (
        <div className="col" style={{ gap: 8 }}>
          <h2 className="display" style={{ fontSize: 26 }}>{name(a).toUpperCase()}<br />— {name(b).toUpperCase()}</h2>
          {host && left <= 0 && <div className="b small" style={{ background: 'var(--lime)', padding: '6px 10px', alignSelf: 'flex-start' }}>{$t('Время вышло — кто победил?')}</div>}
          {host && (
            <>
              <button className="btn" style={{ background: FB_TEAMS[a].bg, color: FB_TEAMS[a].fg, minHeight: 72, justifyContent: 'space-between', padding: '0 20px' }} disabled={busy} onClick={() => winner('a')}>{$t('Победили')} {name(a)}<span className="u" style={{ fontSize: 12 }}>+{XP_WIN}</span></button>
              <button className="btn" style={{ background: 'var(--white)', minHeight: 56, justifyContent: 'space-between', padding: '0 20px', fontSize: 15 }} disabled={busy} onClick={() => winner('draw')}>{$t('Ничья')}<span className="u" style={{ fontSize: 12, textTransform: 'none' }}>{teamLetters(s).length > 2 ? $t('уходит дольше стоявшая') : $t('без опыта')}</span></button>
              <button className="btn" style={{ background: FB_TEAMS[b].bg, color: FB_TEAMS[b].fg, minHeight: 72, justifyContent: 'space-between', padding: '0 20px' }} disabled={busy} onClick={() => winner('b')}>{$t('Победили')} {name(b)}<span className="u" style={{ fontSize: 12, color: b === 'b' ? 'var(--lime)' : undefined }}>+{XP_WIN}</span></button>
            </>
          )}
        </div>
      )}

      {queue.length > 0 && (
        <div className="row" style={{ gap: 10, padding: '10px 14px', border: '2px dashed #8A8A86', borderRadius: 16, background: 'var(--white)' }}>
          <Bib t={queue[0]} />
          <span className="small"><b>{$t('Ждут:')} {queue.map(name).join(', ')}.</b> {$t('Выходят против победителя. Ничья — уходит та, что дольше на поле.')}</span>
        </div>
      )}

      {host && goals && <button className="btn-plain" style={{ background: 'var(--white)' }} disabled={busy} onClick={() => void run('host_fb_finish_match', { p_match: m.id, p_reason: 'manual' })}>{$t('Завершить досрочно')}</button>}
      {s.matches.some((x) => x.finished) && <DayTable s={s} />}
    </div>
  );
}

/** Счёт одной команды с кнопками «гол» / «минус гол» для хоста. */
function ScoreSide({ t, sc, host, busy, onGoal, note }: { t: Team; sc: number; host?: boolean; busy: boolean; onGoal: (k: 1 | -1) => void; note?: string }) {
  const c = FB_TEAMS[t];
  return (
    <div className="col" style={{ flex: 1, alignItems: 'center', gap: 8, borderRadius: 18, padding: '12px 8px', background: c.bg, color: c.fg, border: '2px solid #0E0E0E', minWidth: 0 }}>
      <span className="u9" style={{ fontSize: 13, textTransform: 'uppercase' }}>{c.name}</span>
      <span className="u9" style={{ fontSize: 72, lineHeight: 0.9, color: t === 'b' ? 'var(--lime)' : undefined }}>{sc}</span>
      {host && (
        <div className="row" style={{ gap: 8 }}>
          <button aria-label={$t('Минус гол: {0}', [c.name])} disabled={busy || sc === 0} onClick={() => onGoal(-1)}
            style={{ width: 48, height: 48, borderRadius: '50%', border: `2px solid ${c.fg}`, background: 'transparent', color: c.fg, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><IconMinus size={18} /></button>
          <button aria-label={$t('Гол: {0}', [c.name])} disabled={busy} onClick={() => onGoal(1)}
            style={{ width: 48, height: 48, borderRadius: '50%', border: 0, background: t === 'b' ? 'var(--lime)' : 'var(--ink)', color: t === 'b' ? 'var(--ink)' : 'var(--lime)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}><IconPlus size={18} /></button>
        </div>
      )}
      {note && <span className="xs bb" style={{ color: t === 'b' ? 'var(--lime)' : undefined }}>{note}</span>}
    </div>
  );
}

const hms = (sec: number) => {
  const v = Math.max(0, Math.floor(sec));
  const h = Math.floor(v / 3600);
  return h ? `${h}:${pad(Math.floor((v % 3600) / 60))}:${pad(v % 60)}` : mmss(v);
};
const xpWord = (n: number) => $t('+{0} опыта', [n]);

// ───────────── Две команды: одна игра на всё время, опыт по голам ─────────────

function FbDuel({ s, reload, host }: { s: GameState; reload: () => unknown; host?: boolean }) {
  const g = s.game;
  const now = useNow(1000);
  const { run, busy } = useAction(reload);
  const active = s.matches.find((m) => !m.finished);
  const endIso = g.rental_to ?? new Date(new Date(g.starts_at).getTime() + g.duration_min * 60e3).toISOString();
  const leftSec = Math.round((new Date(endIso).getTime() - Math.max(now, new Date(g.rental_from ?? g.starts_at).getTime())) / 1000);
  const played = s.matches.filter((m) => m.finished);
  const goalsOf = (t: Team) => played.reduce((n, m) => n + (m.side_a === t ? m.score_a : m.side_b === t ? m.score_b : 0), 0);

  async function finish() {
    if (!confirm($t('Закончить игру? Каждый получит столько опыта, сколько голов забила его команда.'))) return;
    if (active) {
      const ok = await run('host_fb_finish_match', { p_match: active.id, p_reason: 'manual' });
      if (ok === undefined) return;
    }
    await run('host_finish_game', { p_game: g.id }, $t('Игра окончена'));
  }
  function score(da: number, db: number) {
    if (!active) return;
    void run('host_set_score', { p_match: active.id, p_a: Math.max(0, active.score_a + da), p_b: Math.max(0, active.score_b + db) });
  }

  if (!active) {
    return (
      <div className="page tight">
        <div className="row between">
          <span className="kicker">{$t('Игра · 2 команды')}</span>
          {host ? <Link to={`/g/${g.code}/host`} className="btn-text" style={{ minHeight: 32 }}>{$t('Панель')}</Link> : <span />}
        </div>
        <h1 className="display" style={{ fontSize: 34, letterSpacing: '-0.04em' }}>{$t('ВЫХОДЯТ')}<br /><span className="hl">{name('a').toUpperCase()}</span> — {name('b').toUpperCase()}</h1>
        <span className="small" style={{ color: '#2E2E2E', marginTop: -4 }}>{$t('Играете всё время — до')} {fmt(endIso, g.tz, 'time')}{$t('. Надевайте манишки, таймер пойдёт, когда хост нажмёт «Начать игру».')}</span>
        <div className="grid2" style={{ gap: 8 }}>
          <TeamBox s={s} t="a" />
          <TeamBox s={s} t="b" />
        </div>
        <div className="dark col" style={{ gap: 6 }}>
          <span className="xs b" style={{ color: 'var(--lime)' }}>{$t('ОПЫТ ПО ГОЛАМ')}</span>
          <span className="small" style={{ color: '#E6E6E6' }}>{$t('Сколько голов забьёт команда — столько опыта получит каждый её игрок. Даже если проиграет: забили 8 — у каждого +8.')}</span>
        </div>
        {host ? (
          <div className="col push" style={{ gap: 8 }}>
            <button className="btn btn-lime btn-big" style={{ fontSize: 20 }} disabled={busy} onClick={() => void run('host_fb_start_match', { p_game: g.id })}>{$t('▶ Начать игру')}</button>
            {g.status === 'live' && <button className="btn-text" disabled={busy} onClick={finish}>{$t('Закончить игру')}</button>}
          </div>
        ) : <div className="xs muted b center push" style={{ fontWeight: 600 }}>{$t('Хост запустит игру, когда все будут готовы.')}</div>}
      </div>
    );
  }

  const elapsed = matchElapsed(active, now);
  const paused = !!active.paused_at;
  const ga = goalsOf('a') + (active.side_a === 'a' ? active.score_a : active.score_b);
  const gb = goalsOf('b') + (active.side_a === 'b' ? active.score_a : active.score_b);
  const sa = active.side_a as Team, sb = active.side_b as Team;
  const over = leftSec <= 0;

  return (
    <div className="page tight">
      <div className="row between">
        <span className="tag"><span className="live-dot" />{paused ? $t('Пауза') : $t('Идёт игра')}</span>
        {host && (
          <button className="btn-plain" style={{ minHeight: 40, padding: '0 14px', fontSize: 13 }} disabled={busy} onClick={() => void run('host_fb_pause', { p_match: active.id, p_pause: !paused })}>
            {paused ? $t('▶ Дальше') : $t('❚❚ Пауза')}
          </button>
        )}
      </div>

      <div className="dark col" style={{ gap: 8, padding: '14px 18px 16px' }}>
        <div className="row between" style={{ alignItems: 'flex-end' }}>
          <span className="u9" style={{ fontSize: 56, lineHeight: 0.9, color: 'var(--lime)', letterSpacing: '-0.03em' }}>{hms(elapsed)}</span>
          <span className="xs" style={{ color: '#CFCFCF', textAlign: 'right', lineHeight: 1.35 }}>{over ? <>{$t('время')}<br />{$t('вышло')}</> : <>{$t('до конца')}<br />{hms(leftSec)}</>}</span>
        </div>
        <span className="xs" style={{ color: '#E6E6E6' }}>{over ? $t('Время игры вышло — можно доиграть и нажать «Закончить игру».') : $t('Играете до {0}. Опыт — по голам своей команды.', [fmt(endIso, g.tz, 'time')])}</span>
      </div>

      <div className="row" style={{ gap: 8, alignItems: 'stretch' }}>
        <ScoreSide t={sa} sc={active.score_a} host={host} busy={busy} onGoal={(k) => score(k, 0)} note={xpWord(sa === 'a' ? ga : gb)} />
        <ScoreSide t={sb} sc={active.score_b} host={host} busy={busy} onGoal={(k) => score(0, k)} note={xpWord(sb === 'a' ? ga : gb)} />
      </div>
      <span className="xs muted center" style={{ fontWeight: 600 }}>{$t('Под счётом — сколько опыта получит каждый игрок команды')}</span>

      {host && <button className="btn btn-ink push" style={{ color: 'var(--white)' }} disabled={busy} onClick={finish}>{$t('Закончить игру')}</button>}
    </div>
  );
}

// ───────────── Итог матча ─────────────

function FbResult({ s, reload, m, host, onNext }: { s: GameState; reload: () => unknown; m: Match; host?: boolean; onNext?: () => void }) {
  const g = s.game;
  const now = useNow(15000);
  const { run, busy } = useAction(reload);
  const a = m.side_a as Team, b = m.side_b as Team;
  const w = matchWinner(m);
  const l = w ? (w === a ? b : a) : null;
  const multi = teamLetters(s).length > 2;
  const on = g.fb_on ?? 'ab';
  const stays = on[0] as Team, enters = on[1] as Team;
  const queue = (g.fb_queue ?? '').split('').filter(Boolean) as Team[];
  const leaves = queue[queue.length - 1];
  const r = rental(s, now);
  const reason = m.end_reason === 'goals' ? $t('{0}-й гол · {1}', [g.match_goals ?? '', mmss(matchElapsed(m, now))]) : m.end_reason === 'time' ? $t('время вышло') : $t('досрочно');
  const wins = (t: Team) => s.matches.filter((x) => x.finished && matchWinner(x) === t).length;
  const draws = s.matches.filter((x) => x.finished && !matchWinner(x)).length;
  const c = w ? FB_TEAMS[w] : null;

  async function finishGame() {
    if (!confirm($t('Закончить игру? Опыт за сыгранные матчи уже начислен.'))) return;
    await run('host_finish_game', { p_game: g.id }, $t('Игра окончена'));
  }
  async function undo() {
    if (!confirm($t('Отменить результат этого матча? Опыт пересчитается, очередь вернётся.'))) return;
    await run('host_fb_undo_last', { p_game: g.id }, $t('Результат отменён'));
  }

  return (
    <div className="page tight">
      <div className="row between">
        <span className="tag">{$t('Матч')} {m.n} {$t('окончен')}</span>
        <span className="xs bb" style={{ padding: '3px 8px', border: '2px solid var(--ink)' }}>{reason}</span>
      </div>

      <div className="col" style={{ gap: 6, padding: 18, borderRadius: 24, border: '3px solid var(--ink)', background: c ? c.bg : 'var(--white)', color: c ? c.fg : 'var(--ink)' }}>
        <span className="xs bb" style={{ color: w === 'b' ? 'var(--lime)' : undefined }}>{w ? $t('ПОБЕДА') : $t('НИЧЬЯ')}</span>
        <h1 className="display" style={{ fontSize: 40 }}>{w ? name(w).toUpperCase() : `${name(a).toUpperCase()} — ${name(b).toUpperCase()}`}</h1>
        {g.count_goals ? (
          <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
            <span className="u9" style={{ fontSize: 52, lineHeight: 1, color: w === 'b' ? 'var(--lime)' : undefined }}>{w === b ? `${m.score_b} : ${m.score_a}` : `${m.score_a} : ${m.score_b}`}</span>
            {w && l && <span className="small b">{$t('против')} {FB_TEAMS[l].gen}</span>}
          </div>
        ) : w && l ? <span className="small b">{$t('против')} {FB_TEAMS[l].gen}</span> : null}
        <span className="small b">{w && l ? `+${XP_WIN} ${FB_TEAMS[w].gen} · −${XP_LOSS} ${FB_TEAMS[l].gen}` : $t('Опыта за ничью нет')}</span>
      </div>

      {multi ? (
        <div className="col" style={{ gap: 8 }}>
          <div className="row" style={{ gap: 12, minHeight: 60, padding: '0 16px', borderRadius: 18, border: '2px solid var(--ink)', background: 'var(--white)' }}>
            <span className="u9" style={{ fontSize: 11, width: 82 }}>{$t('ОСТАЁТСЯ')}</span><Bib t={stays} size={20} /><span className="u9 grow" style={{ fontSize: 19 }}>{name(stays)}</span>
          </div>
          {leaves && (
            <div className="row" style={{ gap: 12, minHeight: 60, padding: '0 16px', borderRadius: 18, border: '2px solid #ABABA7', color: 'var(--muted)' }}>
              <span className="u9" style={{ fontSize: 11, width: 82 }}>{$t('УХОДИТ')}</span><Bib t={leaves} size={20} /><span className="u9 grow" style={{ fontSize: 19 }}>{name(leaves)}</span>
            </div>
          )}
          <div className="row" style={{ gap: 12, minHeight: 60, padding: '0 16px', borderRadius: 18, background: 'var(--ink)', color: 'var(--white)' }}>
            <span className="u9" style={{ fontSize: 11, width: 82, color: 'var(--lime)' }}>{$t('ЗАХОДИТ')}</span><Bib t={enters} size={20} /><span className="u9 grow" style={{ fontSize: 19 }}>{name(enters)}</span>
          </div>
        </div>
      ) : (
        <div className="box col" style={{ gap: 6, border: '2px solid var(--ink)' }}>
          <span className="xs b muted">{$t('СЧЁТ ПО МАТЧАМ')}{draws ? $t(' · ничьих {0}', [draws]) : ''}</span>
          <div className="row between">
            <span className="b row" style={{ gap: 6 }}><Bib t="a" />{name('a')}</span>
            <span className="u9" style={{ fontSize: 28 }}>{wins('a')} — {wins('b')}</span>
            <span className="b row" style={{ gap: 6 }}>{name('b')}<Bib t="b" /></span>
          </div>
        </div>
      )}

      {r && (
        <div className="col" style={{ gap: 8, padding: '16px 18px', borderRadius: 24, border: '3px solid var(--ink)', background: multi ? 'var(--white)' : 'var(--lime)' }}>
          <span className="xs bb">{r.left > 0 ? $t('ДО КОНЦА АРЕНДЫ') : $t('АРЕНДА')}</span>
          <div className="row between" style={{ alignItems: 'flex-end' }}>
            <span className="u9" style={{ fontSize: r.left > 0 ? 40 : 20, lineHeight: 0.95 }}>{r.text}</span>
            <span className="small b" style={{ textAlign: 'right' }}>
              {r.left <= 0 ? $t('можно играть дальше') : r.warn ? $t('на полный матч уже не хватает') : $t('хватит на {0} {1}', [r.fits, r.fits === 1 ? $t('матч') : r.fits! < 5 ? $t('матча') : $t('матчей')])}
            </span>
          </div>
        </div>
      )}

      {multi && <DayTable s={s} />}

      {host ? (
        <div className="col push" style={{ gap: 8 }}>
          <button className="btn btn-lime btn-big" style={{ fontSize: 18 }} disabled={busy} onClick={onNext}>{$t('К матчу')} {m.n + 1}</button>
          <div className="grid2" style={{ gap: 8 }}>
            <button className="btn-plain" disabled={busy} onClick={undo}>{$t('Отменить результат')}</button>
            <button className="btn-plain" disabled={busy} onClick={finishGame}>{$t('Закончить игру')}</button>
          </div>
        </div>
      ) : (
        <div className="small push" style={{ color: '#2E2E2E' }}>{$t('Следующими выходят')} <b>{name(stays)}</b> {$t('и')} <b>{name(enters)}</b>{$t('. Хост запустит матч, когда будут готовы.')}</div>
      )}
    </div>
  );
}

function DayTable({ s }: { s: GameState }) {
  const rows = fbTable(s);
  const played = s.matches.filter((m) => m.finished).length;
  const goals = s.game.count_goals;
  return (
    <div className="col" style={{ gap: 0 }}>
      <div className="section-title"><span>{$t('Таблица дня')}</span><span>{played} {played === 1 ? $t('матч') : played < 5 ? $t('матча') : $t('матчей')}</span></div>
      <div className="row xs b muted" style={{ minHeight: 30, borderBottom: '1px solid var(--line)' }}>
        <span className="grow">{$t('КОМАНДА')}</span>
        {[$t('И'), $t('В'), $t('Н'), $t('П'), ...(goals ? [$t('ГОЛЫ')] : [])].map((h) => <span key={h} style={{ width: h === $t('ГОЛЫ') ? 44 : 26, textAlign: 'center' }}>{h}</span>)}
      </div>
      {rows.map((r) => (
        <div key={r.t} className="row" style={{ minHeight: 38, borderBottom: '1px solid var(--line)', fontSize: 13 }}>
          <span className="grow b row" style={{ gap: 6 }}><Bib t={r.t} size={14} />{name(r.t)}</span>
          <span style={{ width: 26, textAlign: 'center' }}>{r.p}</span>
          <span className="u" style={{ width: 26, textAlign: 'center' }}>{r.w}</span>
          <span style={{ width: 26, textAlign: 'center' }}>{r.d}</span>
          <span style={{ width: 26, textAlign: 'center' }}>{r.l}</span>
          {goals && <span style={{ width: 44, textAlign: 'center' }}>{r.gf}:{r.ga}</span>}
        </div>
      ))}
    </div>
  );
}
