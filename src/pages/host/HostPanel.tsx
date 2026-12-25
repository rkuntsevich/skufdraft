import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom';
import type { GamePlayer, GameState } from '@shared/types.ts';
import { fmt, placeLabel, sportLabel } from '@shared/domain.ts';
import { useAction, useGame, useToast } from '../../lib/session';
import { copyText, inviteUrl } from '../../lib/util';
import { Avatar, LangSwitch, Loading, NotFound, Stage } from '../../ui/kit';
import { PhotoSheet } from '../../ui/PhotoSheet';
import { IconCamera, IconClose, IconPlus, IconSend } from '../../ui/icons';
import { AddGuestSheet } from './AddGuest';
import { $t } from '@shared/i18n.ts';

export function useHostGame() {
  const { code } = useParams();
  const g = useGame(code);
  return g;
}

export function HostGuard({ s, children }: { s: GameState | null | undefined; children: (s: GameState) => React.ReactNode }) {
  if (s === undefined) return <Loading />;
  if (s === null) return <NotFound />;
  if (!s.me?.is_host) return <Navigate to={`/g/${s.game.code}`} replace />;
  return <>{children(s)}</>;
}

const STAGE_INDEX: Record<string, number> = { signup: 0, captains: 1, draft: 2, ready: 3, live: 3, finished: 3, cancelled: 3 };

export function HostPanel() {
  const { state, reload } = useHostGame();
  return <HostGuard s={state}>{(s) => <Panel s={s} reload={reload} />}</HostGuard>;
}

function Panel({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const nav = useNavigate();
  const toast = useToast();
  const { run, busy } = useAction(reload);
  const inPlayers = s.players.filter((p) => p.status === 'in');
  const waiting = s.players.filter((p) => p.status === 'wait');
  const dropped = s.players.filter((p) => p.status === 'out' && p.team);
  const base = `/g/${g.code}`;
  const [adding, setAdding] = useState(false);
  const [photoFor, setPhotoFor] = useState<GamePlayer | null>(null);
  const football = g.discipline === 'football';
  const minPlayers = football ? (g.team_min ?? 5) * 2 : 2;
  const nameOf = new Map(s.players.map((p) => [p.id, p.name]));
  const canAddGuest = !['live', 'finished', 'cancelled'].includes(g.status);
  const { hash } = useLocation();
  useEffect(() => { if (hash === '#demos') document.getElementById('demos')?.scrollIntoView({ block: 'start' }); }, [hash]);

  // После закрытия записи (до первого матча) исключение откатывает игру: капитаны и составы сбрасываются.
  const rollback = ['captains', 'draft', 'ready'].includes(g.status) || (g.status === 'live' && s.matches.length === 0);
  function kick(id: string, name: string, guest?: boolean) {
    const inSquad = s.players.find((p) => p.id === id)?.status === 'in';
    const warn = rollback && inSquad
      ? '\n\n' + (s.players.some((p) => p.status === 'wait')
        ? $t('Капитаны и команды сбросятся: первый из листа ожидания займёт место, и выборы капитанов начнутся заново.')
        : $t('Капитаны и команды сбросятся, игра вернётся в запись. Когда снова наберётся полный состав, выборы капитанов начнутся заново.'))
      : '';
    if (guest) {
      if (confirm($t('Убрать {0} из состава? Добавить снова можно в любой момент.', [name]) + warn)) void run('host_kick', { p_game: g.id, p_user: id }, $t('{0} убран из состава', [name]));
      return;
    }
    if (confirm($t('Исключить {0} из игры? Записаться снова он сможет, только если ты снимешь запрет.', [name]) + warn)) void run('host_kick', { p_game: g.id, p_user: id }, $t('{0} исключён', [name]));
  }

  async function cancel() {
    const reason = prompt($t('Почему отменяем? Игроки увидят это сообщение (можно оставить пустым).'));
    if (reason === null) return;
    await run('host_cancel', { p_game: g.id, p_reason: reason });
    nav(base);
  }

  return (
    <div className="page tight">
      <div className="row between">
        <span className="tag">{$t('Ты хост')}</span>
        <Link to={base} className="b" style={{ fontSize: 13 }}>{$t('Как видят игроки')}</Link>
      </div>

      <h1 className="display" style={{ fontSize: 30, letterSpacing: '-0.04em' }}>
        {sportLabel(g)} · {fmt(g.starts_at, g.tz, 'weekday').toUpperCase()} {fmt(g.starts_at, g.tz, 'short')}<br />{fmt(g.starts_at, g.tz, 'time')}
      </h1>

      {g.status === 'cancelled'
        ? <div className="dark b">{$t('Игра отменена')}</div>
        : <Stage steps={[$t('Запись'), $t('Капитаны'), $t('Драфт'), $t('Игра')]} current={STAGE_INDEX[g.status]} />}

      {g.place_status === 'tie' && (
        <Link to={`${base}/host/place`} className="alert">
          <span className="u9" style={{ fontSize: 20 }}>!</span>
          <span className="col grow" style={{ gap: 0 }}><span className="bb small">{$t('Ничья за клуб')}</span><span className="xs b" style={{ fontWeight: 600 }}>{$t('Голосование закрыто — выбери место')}</span></span>
          <span className="small bb">{$t('Решить →')}</span>
        </Link>
      )}
      {g.captain_tie && (
        <Link to={`${base}/host/captains`} className="alert">
          <span className="u9" style={{ fontSize: 20 }}>!</span>
          <span className="col grow" style={{ gap: 0 }}><span className="bb small">{$t('Ничья за капитанов')}</span><span className="xs b" style={{ fontWeight: 600 }}>{$t('Голоса и уровни равны — назначь сам')}</span></span>
          <span className="small bb">{$t('Решить →')}</span>
        </Link>
      )}
      {dropped.length > 0 && (
        <Link to={`${base}/host/replace`} className="alert">
          <span className="u9" style={{ fontSize: 20 }}>!</span>
          <span className="col grow" style={{ gap: 0 }}><span className="bb small">{dropped.map((p) => p.name).join(', ')} {dropped.length > 1 ? $t('выбыли') : $t('выбыл')}</span><span className="xs b" style={{ fontWeight: 600 }}>{$t('Замена или новый драфт')}</span></span>
          <span className="small bb">{$t('Решить →')}</span>
        </Link>
      )}

      <Link to={`${base}/host/telegram`} className="alert white">
        {g.tg_linked ? <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#2E9E4E', flex: 'none' }} /> : <IconSend size={18} />}
        <span className="col grow" style={{ gap: 0 }}>
          <span className="b small" style={{ fontSize: 14 }}>{g.tg_linked ? `Telegram: «${g.tg_chat_title}»` : $t('Подключить Telegram-чат')}</span>
          <span className="xs muted">{g.tg_linked ? $t('бот пишет в чат') : $t('бот сам позовёт голосовать и напомнит')}</span>
        </span>
        <span className="small b">{g.tg_linked ? $t('Настроить') : '→'}</span>
      </Link>

      <div className="row between" style={{ gap: 12 }}>
        <span className="col" style={{ gap: 0 }}>
          <span className="b small" style={{ fontSize: 14 }}>{$t('Язык игры')}</span>
          <span className="xs muted">{$t('на нём пишет бот и открывается ссылка')}</span>
        </span>
        <LangSwitch value={g.lang ?? 'ru'} disabled={busy} onChange={(l) => void run('host_set_lang', { p_code: g.code, p_lang: l })} />
      </div>

      <div className="row between box" style={{ padding: '4px 4px 4px 16px', borderRadius: 26 }}>
        <span className="small b nowrap">{inviteUrl(g.code, g.lang).replace(/^https?:\/\//, '')}</span>
        <button className="btn-plain filled" style={{ minHeight: 40 }} onClick={async () => { await copyText(inviteUrl(g.code, g.lang)); toast($t('Ссылка скопирована')); }}>{$t('Копировать')}</button>
      </div>

      <div className="col" style={{ gap: 0 }}>
        <div className="section-title">
          <span>{$t('Игроки')} {g.count_in}/{g.max_players}</span>
          <span>{g.place_mode === 'vote' && g.place_status === 'open' ? <Link to={`${base}/host/place`}>{$t('место: голосуют')}</Link> : placeLabel(g)}</span>
        </div>
        <span className="xs muted" style={{ padding: '6px 0 2px', fontWeight: 600 }}>{$t('Нажми на фото игрока — поставишь ему картинку на карточку')}</span>
        {inPlayers.map((p) => (
          <div key={p.id} className={`list-row${p.guest ? ' guest-row' : ''}`} style={{ minHeight: p.guest ? 48 : 40 }}>
            <button className="photo-btn" aria-label={$t('Фото на карточке: {0}', [p.name])} onClick={() => setPhotoFor(p)}>
              <Avatar p={p} size={32} />
              <span className="cam"><IconCamera size={10} /></span>
            </button>
            {p.guest ? (
              <span className="col grow" style={{ gap: 0, lineHeight: 1.2 }}>
                <span className="row" style={{ gap: 6, fontWeight: 600 }}>{p.name} <span className="chip guest">{$t('ГОСТЬ')}</span>{p.id === g.captain_a || p.id === g.captain_b ? $t(' · капитан') : ''}</span>
                {p.plus_of && nameOf.get(p.plus_of) && <span className="xs muted">{$t('привёл')} {nameOf.get(p.plus_of)}</span>}
              </span>
            ) : (
              <span className="grow b" style={{ fontWeight: 600 }}>{p.name}{p.id === g.host_id ? $t(' (ты)') : ''}{p.id === g.captain_a || p.id === g.captain_b ? $t(' · капитан') : ''}</span>
            )}
            <span className="u" style={{ fontSize: 12, width: 34, textAlign: 'right' }}>{p.xp}</span>
            {p.id !== g.host_id && !['finished', 'cancelled'].includes(g.status)
              ? <button className="icon-btn ghost" style={{ width: 36, height: 36 }} aria-label={`${p.guest ? $t('Убрать') : $t('Исключить')} ${p.name}`} disabled={busy} onClick={() => kick(p.id, p.name, p.guest)}><IconClose size={15} /></button>
              : <span style={{ width: 36 }} />}
          </div>
        ))}
        {waiting.length > 0 && <div className="label" style={{ padding: '10px 0 2px' }}>{$t('ЛИСТ ОЖИДАНИЯ')}</div>}
        {waiting.map((p, i) => (
          <div key={p.id} className="list-row" style={{ minHeight: 40 }}>
            <span className="u9" style={{ fontSize: 12, width: 12 }}>{i + 1}</span>
            <span className="grow" style={{ fontWeight: 600 }}>{p.name}{p.guest && <span className="xs muted"> {$t('· гость')}{p.plus_of && nameOf.get(p.plus_of) ? $t(', привёл {0}', [nameOf.get(p.plus_of)]) : ''}</span>}</span>
            <span className="u" style={{ fontSize: 12, width: 34, textAlign: 'right' }}>{p.xp}</span>
            <button className="icon-btn ghost" style={{ width: 36, height: 36 }} aria-label={$t('Исключить {0}', [p.name])} disabled={busy} onClick={() => kick(p.id, p.name, p.guest)}><IconClose size={15} /></button>
          </div>
        ))}
        {(s.banned?.length ?? 0) > 0 && !['finished', 'cancelled'].includes(g.status) && (
          <>
            <div className="row between" style={{ padding: '14px 0 2px', alignItems: 'baseline' }}>
              <span className="label">{$t('ИСКЛЮЧЁННЫЕ')} · {s.banned!.length}</span>
              <span className="xs muted" style={{ fontWeight: 600 }}>{$t('не могут записаться')}</span>
            </div>
            {s.banned!.map((p) => (
              <div key={p.id} className="list-row" style={{ minHeight: 52 }}>
                <span style={{ opacity: 0.5, filter: 'grayscale(1)', display: 'flex' }}><Avatar p={p} size={32} /></span>
                <span className="col grow" style={{ gap: 0, lineHeight: 1.25 }}>
                  <span className="muted" style={{ fontWeight: 600 }}>{p.name}</span>
                  {p.kicked_at && <span className="xs muted">{kickedWhen(p.kicked_at, g.tz)}</span>}
                </span>
                <button className="btn-plain" style={{ minHeight: 36, padding: '0 14px', fontSize: 13, fontWeight: 800 }} disabled={busy}
                  onClick={() => void run('host_unban', { p_game: g.id, p_user: p.id }, $t('{0} снова может записаться', [p.name]))}>
                  {$t('Вернуть')}
                </button>
              </div>
            ))}
            <span className="xs muted" style={{ paddingTop: 8, lineHeight: 1.4 }}>{$t('«Вернуть» снимает запрет: игрок снова сможет записаться по ссылке. В состав сам он не попадёт.')}</span>
          </>
        )}
        {canAddGuest && (
          <>
            <button className="add-row" style={{ marginTop: 10 }} onClick={() => setAdding(true)}><IconPlus size={16} /> {$t('Добавить игрока')}</button>
            <span className="xs muted center" style={{ paddingTop: 6 }}>{$t('для тех, кто не может записаться сам')}</span>
          </>
        )}
      </div>
      {!football && g.status !== 'cancelled' && (
        <div id="demos" className="col" style={{ gap: 0, scrollMarginTop: 12 }}>
          <div className="section-title"><span>{$t('Демки матчей')}</span><span>{$t('загружают: {0}', [1 + (s.stats?.uploaders.length ?? 0)])}</span></div>
          <span className="small" style={{ padding: '8px 0 4px', lineHeight: 1.45, color: '#2E2E2E' }}>{$t('Кто, кроме тебя, может загружать демки и сопоставлять игроков в этой игре.')}</span>
          <div className="list-row" style={{ minHeight: 48 }}>
            <span className="grow b" style={{ fontWeight: 600 }}>{s.host.name}{$t(' (ты)')}</span>
            <span className="xs b muted">{$t('всегда')}</span>
          </div>
          {inPlayers.filter((p) => p.id !== g.host_id && !p.guest).map((p) => {
            const on = !!s.stats?.uploaders.includes(p.id);
            return (
              <button key={p.id} type="button" className="list-row" role="switch" aria-checked={on} disabled={busy} style={{ minHeight: 48, width: '100%', background: 'none', border: 0, borderBottom: '1px solid var(--line)', padding: 0, textAlign: 'left', cursor: 'pointer' }}
                onClick={() => void run('host_set_stat_uploader', { p_game: g.id, p_user: p.id, p_on: !on })}>
                <span className="grow b" style={{ fontWeight: 600 }}>{p.name}</span>
                <span className={`toggle${on ? ' on' : ''}`} aria-hidden="true" />
              </button>
            );
          })}
          <span className="xs muted" style={{ paddingTop: 8, lineHeight: 1.4 }}>{$t('Право только на эту игру. Удалить или заменить демку может тот, кто её загрузил, и ты.')}</span>
        </div>
      )}

      <AddGuestSheet s={s} open={adding} onClose={() => setAdding(false)} onDone={reload} />
      <PhotoSheet open={!!photoFor} onClose={() => setPhotoFor(null)} onDone={reload} sport={g.discipline}
        target={photoFor ? { s, p: photoFor } : undefined} />

      {g.status !== 'cancelled' && g.status !== 'finished' && (
        <div className="col push" style={{ gap: 8 }}>
          {g.status === 'signup' && (
            <div className="grid2" style={{ gap: 8 }}>
              <button className="btn-plain" style={{ background: 'var(--white)' }} disabled={busy || g.count_in < minPlayers}
                onClick={() => { if (confirm($t('Закрыть запись с {0} игроками и начать выборы капитанов?', [g.count_in]))) void run('host_close_signup', { p_game: g.id }); }}>{$t('Закрыть запись')}</button>
              {g.count_in >= minPlayers
                ? <Link to={`${base}/host/captains`} className="btn-plain filled">{$t('Назначить капитанов')}</Link>
                : <span className="btn-plain" style={{ opacity: 0.5 }}>{$t('Нужно')} {minPlayers}</span>}
            </div>
          )}
          {g.status === 'captains' && <Link to={`${base}/host/captains`} className="btn-plain filled">{$t('Назначить капитанов')}</Link>}
          {g.status === 'draft' && <Link to={base} className="btn-plain filled">{$t('Смотреть драфт')}</Link>}
          {!football && (g.status === 'ready' || g.status === 'live') && <Link to={`/g/${g.code}/score`} className="btn btn-lime">{g.status === 'live' ? $t('Вести счёт') : $t('Начать игру')}</Link>}
          {football && (g.status === 'ready' || g.status === 'live') && (
            <Link to={`/g/${g.code}/score`} className="btn btn-lime">{(g.team_count ?? 2) === 2 ? (g.status === 'live' ? $t('Вести игру') : $t('К игре')) : g.status === 'live' ? $t('Вести матчи') : $t('Настройка матча')}</Link>
          )}
          {g.status === 'ready' && (
            <button className="btn-text" disabled={busy} onClick={() => { if (confirm($t('Распустить команды и провести драфт заново?'))) void run('host_redraft', { p_game: g.id }); }}>{$t('Перезапустить драфт')}</button>
          )}
          {g.status !== 'live' && <button className="btn-text" onClick={cancel}>{$t('Отменить игру')}</button>}
        </div>
      )}
    </div>
  );
}

/** «исключён сегодня в 18:40» / «вчера в 22:15» / «27.12 в 18:40» — по часовому поясу игры */
function kickedWhen(iso: string, tz: string) {
  const day = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(d);
  const d = new Date(iso);
  const time = fmt(iso, tz, 'time');
  if (day(d) === day(new Date())) return $t('исключён сегодня в {0}', [time]);
  if (day(d) === day(new Date(Date.now() - 864e5))) return $t('исключён вчера в {0}', [time]);
  return $t('исключён {0} в {1}', [fmt(iso, tz, 'short'), time]);
}
