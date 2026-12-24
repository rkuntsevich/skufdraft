import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { GameState, Position } from '@shared/types.ts';
import { POSITIONS, fmt, footballLayout, layoutLabel, modeLabel, placeLabel } from '@shared/domain.ts';
import { useAction, useSession, useToast } from '../../lib/session';
import { calendarUrl, inviteUrl, shareOrCopy } from '../../lib/util';
import { Fan, LangSwitch, PlayerCard, Segments } from '../../ui/kit';
import { PhotoSheet } from '../../ui/PhotoSheet';
import { GameKicker, HostChip, PlacePoll } from './bits';
import { $t } from '@shared/i18n.ts';
import { IconUnlock } from '../../ui/icons';

function Hero({ s }: { s: GameState }) {
  const g = s.game;
  return (
    <>
      <div className="row between kicker">
        <span className="row" style={{ gap: 8 }}><span>SKUFDRAFT / {g.code.toUpperCase()}</span><LangSwitch /></span>
        {s.me?.is_host ? <HostChip code={g.code} /> : <span className="tag">{$t('Хост')} {s.host.name}</span>}
      </div>
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        {g.discipline === 'football'
          ? <h1 className="display d-hero" style={{ fontSize: 'clamp(64px, 24vw, 92px)', lineHeight: 0.82 }}>{$t('ФУТ')}<br />{$t('БОЛ')}</h1>
          : <h1 className="display d-hero">CS2</h1>}
        <div className="u" style={{ textAlign: 'right', fontSize: 15, lineHeight: 1.25, paddingBottom: 4 }}>
          {fmt(g.starts_at, g.tz, 'weekday').toUpperCase()} {fmt(g.starts_at, g.tz, 'short')}<br />
          {fmt(g.starts_at, g.tz, 'time')}<br />{modeLabel(g)}
        </div>
      </div>
      <hr className="rule" />
    </>
  );
}

// Футбол: сейчас и дальше — как соберутся команды при текущем числе записавшихся.
export function fbNow(s: GameState) {
  const g = s.game;
  if (g.discipline !== 'football') return null;
  const min = g.team_min ?? 5, max = g.team_max ?? 5, teams = g.max_teams ?? 2;
  const now = footballLayout(g.count_in, min, max, teams);
  let nextAt: number | null = null;
  for (let n = g.count_in + 1; n <= g.max_players; n++) {
    const l = footballLayout(n, min, max, teams);
    if (l && l.subs === 0 && (!now || l.size !== now.size || l.teams !== now.teams)) { nextAt = n; break; }
  }
  const next = nextAt ? footballLayout(nextAt, min, max, teams) : null;
  return { now: layoutLabel(now), need: now ? 0 : min * 2 - g.count_in,
           next: next && nextAt ? { label: layoutLabel(next), more: nextAt - g.count_in } : null };
}

// Позиции в футболе: до двух, это подсказка капитанам. Сохраняются в профиле.
export function PositionPicker({ value, onChange, disabled }: { value: Position[]; onChange: (v: Position[]) => void; disabled?: boolean }) {
  function toggle(id: Position) {
    if (value.includes(id)) onChange(value.filter((x) => x !== id));
    else onChange(value.length >= 2 ? [value[1], id] : [...value, id]);
  }
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="row between" style={{ alignItems: 'baseline' }}>
        <span className="small b">{$t('Где играешь?')}</span>
        <span className="xs muted">{$t('подсказка капитанам · до двух')}</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, minmax(0, 1fr))', gap: 5 }} role="group" aria-label={$t('Позиции')}>
        {POSITIONS.map((p) => {
          const on = value.includes(p.id);
          return (
            <button key={p.id} type="button" aria-pressed={on} disabled={disabled} onClick={() => toggle(p.id)}
              style={{ minHeight: 58, borderRadius: 16, border: '2px solid var(--ink)', background: on ? 'var(--ink)' : 'transparent',
                       color: on ? 'var(--lime)' : 'var(--ink)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 0 }}>
              <span className="u9" style={{ fontSize: 13 }}>{p.short}</span>
              <span style={{ fontSize: 10, fontWeight: 600 }}>{p.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Invite({ s, reload }: { s: GameState; reload: () => unknown }) {
  const { uid, profile, be, refreshProfile } = useSession();
  const nav = useNavigate();
  const { run, busy } = useAction(reload);
  const g = s.game;
  const inPlayers = s.players.filter((p) => p.status === 'in');
  const full = g.status !== 'signup' || g.count_in >= g.max_players;
  const canWait = full && g.waitlist;
  const closed = full && !g.waitlist;
  const fb = fbNow(s);
  const [pos, setPos] = useState<Position[] | null>(null);
  const positions = pos ?? profile?.positions ?? [];

  async function join() {
    if (!uid) { nav(`/login?next=/g/${g.code}`); return; }
    if (fb && pos && pos.join() !== (profile?.positions ?? []).join()) {
      try { await be.rpc('set_positions', { p_positions: pos }); void refreshProfile(); } catch { /* позиция не критична */ }
    }
    void run('join_game', { p_game: g.id });
  }

  return (
    <div className="page">
      <Hero s={s} />
      {s.me?.unbanned && (
        <div className="row unban-note">
          <span className="unban-ico"><IconUnlock size={16} /></span>
          <span className="col" style={{ gap: 2 }}>
            <span className="u" style={{ fontSize: 14 }}>{$t('ЗАПИСЬ СНОВА ОТКРЫТА')}</span>
            <span style={{ fontSize: 13, lineHeight: 1.4 }}>{$t('{0} разрешил тебе записаться на эту игру ещё раз.', [s.host.name])}</span>
          </span>
        </div>
      )}
      <div className="row between" style={{ alignItems: 'flex-start', minHeight: 150 }}>
        <Fan players={[...inPlayers].sort((a, b) => b.xp - a.xp)} cardW={92} height={150} />
        <div style={{ textAlign: 'right' }}>
          <div className="u9" style={{ fontSize: 48, lineHeight: 1 }}>{g.count_in}<span style={{ fontSize: 22, color: 'var(--muted-2)' }}>/{g.max_players}</span></div>
          <div className="small b muted" style={{ fontWeight: 600 }}>{full ? $t('состав набран') : $t('уже в составе')}</div>
        </div>
      </div>

      {fb && (
        <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginTop: -6 }}>
          {fb.now
            ? <span className="u9 nowrap" style={{ background: 'var(--ink)', color: 'var(--lime)', padding: '3px 9px', fontSize: 13 }}>{$t('Сейчас')} {fb.now}</span>
            : <span className="small b">{$t('До игры нужно ещё')} {fb.need}</span>}
          {fb.next && <span className="small muted b" style={{ fontWeight: 600 }}>{$t('до')} {fb.next.label} {$t('— ещё')} {fb.next.more}</span>}
        </div>
      )}

      {fb && !closed && uid && <PositionPicker value={positions} onChange={setPos} disabled={busy} />}

      {closed
        ? <div className="dark center b">{$t('Мест нет — состав набран')}</div>
        : <button className="btn btn-lime btn-big" style={{ fontSize: canWait ? 16 : 24 }} disabled={busy} onClick={join}>
            {canWait ? $t('В лист ожидания') : $t('Я иду')}
          </button>}

      {g.place_mode === 'vote' ? <PlacePoll s={s} reload={reload} readOnly /> : (
        <div className="col" style={{ gap: 0 }}>
          <div className="section-title"><span>{$t('Место')}</span></div>
          <div className="list-row tall"><span className="b grow" style={{ fontSize: 16 }}>{g.place_text}</span>{g.place_hint && <span className="small muted">{g.place_hint}</span>}</div>
        </div>
      )}
      {g.place_mode === 'vote' && g.place_status === 'open' && <div className="xs muted" style={{ marginTop: -8 }}>{$t('Проголосовать за клуб можно после записи.')}</div>}

      <div className="grid2 push" style={{ gap: 8 }}>
        <a href={calendarUrl(s)} target="_blank" rel="noreferrer" className="btn-plain">{$t('В календарь')}</a>
        <Link to="/" className="btn-plain">{$t('Что это?')}</Link>
      </div>
    </div>
  );
}

export function Joined({ s, reload }: { s: GameState; reload: () => unknown }) {
  const { profile } = useSession();
  const toast = useToast();
  const { run, busy } = useAction(reload);
  const [photo, setPhoto] = useState(false);
  const g = s.game;
  const me = s.players.find((p) => p.id === s.me?.id);
  const myPlaces = s.place_options.filter((o) => s.me?.place_votes.includes(o.id)).map((o) => o.name);
  const left = g.max_players - g.count_in;
  const needVote = g.place_mode === 'vote' && g.place_status === 'open' && myPlaces.length === 0;
  const inPlayers = s.players.filter((p) => p.status === 'in');
  const waiting = s.players.filter((p) => p.status === 'wait');
  const myGuests = s.players.filter((p) => p.guest && p.plus_of === s.me?.id && p.status !== 'out');
  const guestsIn = inPlayers.filter((p) => p.guest);
  const nameOf = new Map(s.players.map((p) => [p.id, p.name]));
  const fbInfo = fbNow(s);

  async function share() {
    const what = g.discipline === 'football' ? $t('футбол') : $t('катку CS2');
    const r = await shareOrCopy(inviteUrl(g.code, g.lang), $t('Собираем {0} — {1}, {2}. Записывайся:', [what, fmt(g.starts_at, g.tz, 'date'), fmt(g.starts_at, g.tz, 'time')]));
    if (r === 'copied') toast($t('Приглашение скопировано'));
  }

  return (
    <div className="page">
      <GameKicker s={s} right={s.me?.is_host ? undefined : (
        <button className="btn-text" style={{ minHeight: 32, fontSize: 13 }} disabled={busy}
          onClick={() => { if (confirm($t('Точно не пойдёшь? Место освободится.'))) void run('leave_game', { p_game: g.id }); }}>{$t('Не смогу')}</button>
      )} />

      <div className="row" style={{ gap: 16 }}>
        {me && (
          <button onClick={() => setPhoto(true)} style={{ border: 0, padding: 0, background: 'none' }} aria-label={$t('Фото для карточки')}>
            <PlayerCard p={me} w={124} nameBar />
          </button>
        )}
        <div className="col" style={{ gap: 8 }}>
          <div className="display" style={{ fontSize: 34, letterSpacing: '-0.05em' }}>{$t('ТЫ')}<br /><span className="hl">{$t('В ДЕЛЕ')}</span></div>
          {g.place_mode === 'vote'
            ? <div className="small" style={{ color: '#2E2E2E' }}>{myPlaces.length ? $t('Голос за клуб: {0}', [myPlaces.join(', ')]) : $t('Осталось выбрать клуб ↓')}</div>
            : <div className="small" style={{ color: '#2E2E2E' }}>{placeLabel(g)}</div>}
          {myGuests.length > 0 && <div className="small b">{$t('С тобой:')} {myGuests.map((p) => p.name).join(', ')} (+1)</div>}
          {!(profile?.has_photo || (s.game.discipline === 'football' && profile?.has_photo_fb)) && <button className="btn-text" style={{ alignSelf: 'flex-start', padding: 0, minHeight: 28, fontSize: 13 }} onClick={() => setPhoto(true)}>{$t('+ Фото для афиши')}</button>}
        </div>
      </div>

      {needVote && <PlacePoll s={s} reload={reload} />}

      <div className="dark col" style={{ gap: 12 }}>
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <span className="u9" style={{ fontSize: 54, lineHeight: 1, color: 'var(--lime)' }}>{g.count_in}<span style={{ fontSize: 24, color: '#9A9A9A' }}>/{g.max_players}</span></span>
          <span className="small muted b" style={{ textAlign: 'right', fontWeight: 600 }}>{left > 0 ? <>{$t('ждём ещё')}<br />{left}</> : $t('все в сборе')}</span>
        </div>
        <Segments total={g.max_players} done={g.count_in} />
        {fbInfo ? (
          <div style={{ fontSize: 14, lineHeight: 1.45, color: '#E6E6E6' }}>
            {fbInfo.now ? <>{$t('Сейчас играем')} <b style={{ color: 'var(--lime)' }}>{fbInfo.now}</b>{fbInfo.next ? $t(', до {0} — ещё {1}', [fbInfo.next.label, fbInfo.next.more]) : ''}. </> : <>{$t('До игры нужно ещё')} {fbInfo.need}. </>}
            {$t('Запись закроется, когда наберётся')} {g.max_players}{$t(', за 2 часа до игры или когда хост закроет её сам.')}
          </div>
        ) : (
          <div style={{ fontSize: 14, lineHeight: 1.45, color: '#E6E6E6' }}>
            {$t('Как только наберётся')} {g.max_players} {$t('человек, начнутся')} <b style={{ color: '#fff' }}>{$t('выборы капитанов')}</b>{$t('. Мы пришлём уведомление — заходи и голосуй.')}
          </div>
        )}
      </div>

      <div className="col" style={{ gap: 10 }}>
        <div className="section-title"><span>{$t('В составе')}</span><span>{g.count_in} {$t('из')} {g.max_players}</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10, justifyItems: 'center' }}>
          {inPlayers.map((p) => (
            <PlayerCard key={p.id} p={p} w={78} nameBar ring={p.id === s.me?.id} />
          ))}
          {Array.from({ length: Math.max(0, g.max_players - inPlayers.length) }, (_, i) => (
            <div key={`empty-${i}`} aria-hidden="true"
              style={{ width: 78, height: 107, borderRadius: 14, border: '2px dashed #ABABA7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#8A8A86', fontFamily: 'var(--display)', fontWeight: 900, fontSize: 18 }}>?</div>
          ))}
        </div>
        {guestsIn.length > 0 && (
          <div className="row xs muted" style={{ gap: 8 }}>
            <span className="chip guest" style={{ fontFamily: 'var(--display)', fontSize: 9, padding: '1px 5px', borderRadius: 5 }}>+1</span>
            <span>{$t('гость — его записал хост')}{guestsIn.some((p) => p.plus_of) ? ': ' + guestsIn.filter((p) => p.plus_of && nameOf.get(p.plus_of)).map((p) => $t('{0} (привёл {1})', [p.name, nameOf.get(p.plus_of!)])).join(', ') : ''}</span>
          </div>
        )}
        {waiting.length > 0 && (
          <div className="small muted">{$t('Лист ожидания:')} {waiting.map((p) => p.name).join(', ')}</div>
        )}
      </div>

      {!needVote && g.place_mode === 'vote' && <PlacePoll s={s} reload={reload} />}

      <div className="col" style={{ gap: 0 }}>
        {[[$t('Запись'), $t('сейчас')], [$t('Выборы капитанов'), fbInfo ? $t('когда закроется запись') : $t('при {0}/{1}', [g.max_players, g.max_players])], [$t('Драфт команд'), ''], [$t('Игра · {0} {1}', [fmt(g.starts_at, g.tz, 'weekday'), fmt(g.starts_at, g.tz, 'time')]), '']].map(([t, n], i) => (
          <div key={t} className="list-row" style={{ color: i ? 'var(--muted)' : 'var(--ink)' }}>
            <span style={{ width: 26, height: 26, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'var(--display)', fontWeight: 900, fontSize: 11, ...(i ? { border: '2px solid #8A8A86' } : { background: 'var(--ink)', color: 'var(--lime)' }) }}>{i + 1}</span>
            <span className="grow" style={{ fontSize: 15, fontWeight: i ? 600 : 700 }}>{t}</span>
            {n && (i ? <span className="xs b">{n}</span> : <span className="chip">{n}</span>)}
          </div>
        ))}
      </div>

      <div className="grid2 push" style={{ gap: 8 }}>
        <button className="btn-plain lime" onClick={share}>{$t('Позвать друга')}</button>
        <a href={calendarUrl(s)} target="_blank" rel="noreferrer" className="btn-plain">{$t('В календарь')}</a>
      </div>
      <PhotoSheet open={photo} onClose={() => setPhoto(false)} onDone={reload} sport={s.game.discipline} />
    </div>
  );
}

export function Waitlist({ s, reload }: { s: GameState; reload: () => unknown }) {
  const { run, busy } = useAction(reload);
  const g = s.game;
  const queue = s.players.filter((p) => p.status === 'wait');
  return (
    <div className="page">
      <GameKicker s={s} right={<span className="kicker">{$t('ХОСТ')} {s.host.name.toUpperCase()}</span>} />
      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <h1 className="display d-xl">{$t('СОСТАВ')}<br />{$t('НАБРАН')}</h1>
        <div className="u9" style={{ fontSize: 28, color: 'var(--muted-2)', paddingBottom: 4 }}>{g.count_in}/{g.max_players}</div>
      </div>
      <div className="dark col" style={{ gap: 12 }}>
        <span className="xs b" style={{ color: 'var(--lime)' }}>{$t('ЛИСТ ОЖИДАНИЯ')}</span>
        <div className="row" style={{ alignItems: 'baseline', gap: 10 }}>
          <span className="u9" style={{ fontSize: 72, lineHeight: 0.9, color: 'var(--lime)' }}>№{s.me?.wait_pos ?? '?'}</span>
          <span className="small muted">{$t('в очереди')}</span>
        </div>
        <span style={{ fontSize: 14, lineHeight: 1.45, color: '#E6E6E6' }}>
          {$t('Если кто-то отпишется до драфта, ты займёшь его место автоматически. После драфта хост может поставить тебя на замену. Сообщим в Telegram.')}
        </span>
      </div>
      <div className="col" style={{ gap: 0 }}>
        <div className="section-title"><span>{$t('Очередь')}</span></div>
        {queue.map((p, i) => (
          <div key={p.id} className="list-row tall">
            <span className="u9" style={{ width: 28, fontSize: 13 }}>{String(i + 1).padStart(2, '0')}</span>
            <span className="grow" style={{ fontSize: 15, fontWeight: p.id === s.me?.id ? 800 : 600 }}>{p.name}{p.id === s.me?.id ? $t(' (ты)') : ''}</span>
            <span className="u" style={{ fontSize: 12 }}>{p.xp} XP</span>
          </div>
        ))}
      </div>
      <div className="grid2 push" style={{ gap: 8 }}>
        <button className="btn-plain" disabled={busy} onClick={() => void run('leave_game', { p_game: g.id })}>{$t('Выйти из очереди')}</button>
        <a href={calendarUrl(s)} target="_blank" rel="noreferrer" className="btn-plain lime">{$t('В календарь')}</a>
      </div>
    </div>
  );
}

export function Cancelled({ s }: { s: GameState }) {
  const g = s.game;
  return (
    <div className="page" style={{ gap: 18 }}>
      <div className="row between kicker"><span>SKUFDRAFT / {g.code.toUpperCase()}</span><span>{$t('ХОСТ')} {s.host.name.toUpperCase()}</span></div>
      <div style={{ position: 'relative', height: 150 }}>
        <div className="display d-hero" style={{ color: '#A9A9A5', ...(g.discipline === 'football' ? { fontSize: 'clamp(56px, 20vw, 84px)' } : {}) }}>{g.discipline === 'football' ? $t('ФУТБОЛ') : 'CS2'}</div>
        <div style={{ position: 'absolute', left: 0, top: 42, width: 250, height: 6, background: 'var(--ink)', transform: 'rotate(-8deg)' }} />
        <div className="u9" style={{ position: 'absolute', right: 0, top: 56, transform: 'rotate(-6deg)', padding: '8px 14px', border: '4px solid var(--ink)', background: 'var(--lime)', fontSize: 22 }}>{$t('ОТМЕНЕНА')}</div>
      </div>
      <div className="b" style={{ fontSize: 16 }}>{$t('Игра')} {fmt(g.starts_at, g.tz, 'date')}{$t(', в')} {fmt(g.starts_at, g.tz, 'time')} {$t('не состоится.')}</div>
      {g.cancel_reason && (
        <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
          <span className="avatar" style={{ width: 40, height: 40, background: 'var(--ink)', color: 'var(--lime)', fontSize: 12 }}>{s.host.name.slice(0, 2).toUpperCase()}</span>
          <div className="box col" style={{ gap: 4, borderRadius: '4px 18px 18px 18px', padding: '12px 14px' }}>
            <span className="xs bb">{s.host.name}{$t(', хост')}</span>
            <span style={{ fontSize: 15 }}>{g.cancel_reason}</span>
          </div>
        </div>
      )}
      <div className="col" style={{ borderTop: '3px solid var(--ink)', paddingTop: 12 }}>
        <div className="steps-num"><span>—</span><span style={{ fontSize: 14 }}>{$t('Опыт за эту игру не начисляется и не снимается')}</span></div>
        <div className="steps-num"><span>—</span><span style={{ fontSize: 14 }}>{$t('Если добавлял игру в календарь — удали событие вручную')}</span></div>
      </div>
      <div className="grid2 push" style={{ gap: 8 }}>
        <Link to="/me" className="btn-plain">{$t('Мои игры')}</Link>
        <Link to="/new" className="btn-plain lime">{$t('Создать игру')}</Link>
      </div>
    </div>
  );
}

export function Kicked({ s }: { s: GameState }) {
  return (
    <div className="page">
      <GameKicker s={s} />
      <h1 className="display d-xl">{$t('ТЕБЯ НЕТ')}<br />{$t('В СОСТАВЕ')}</h1>
      <p className="lede">{$t('Хост исключил тебя из этой игры. Если это ошибка — напиши')} {s.host.name}.</p>
      <Link to="/" className="btn btn-ink push">{$t('На главную')}</Link>
    </div>
  );
}

