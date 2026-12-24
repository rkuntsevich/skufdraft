import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { GameState } from '@shared/types.ts';
import { useAction } from '../../lib/session';
import { PlayerCard, Segments } from '../../ui/kit';
import { IconCheck } from '../../ui/icons';
import { Countdown, GameKicker, MapPoll } from './bits';
import { $t } from '@shared/i18n.ts';

export function CaptainVote({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const { run, busy } = useAction(reload);
  const mine = s.me?.captain_votes ?? [];
  const [sel, setSel] = useState<string[]>(mine);
  const [editing, setEditing] = useState(mine.length === 0);
  useEffect(() => { setSel(s.me?.captain_votes ?? []); }, [s.me?.captain_votes?.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const fb = g.discipline === 'football';
  const k = fb ? g.team_count ?? 2 : 2;
  const players = s.players.filter((p) => p.status === 'in' && !p.guest);
  const guests = s.players.filter((p) => p.status === 'in' && p.guest);
  const voted = players.filter((p) => p.voted_captains).length;

  if (g.captain_tie) {
    return (
      <div className="page">
        <GameKicker s={s} />
        <h1 className="display d-xl">{$t('НИЧЬЯ')}<br />{$t('НА ВЫБОРАХ')}</h1>
        <p className="lede">{$t('Голоса и уровни карточек у кандидатов равны. Капитанов назначит хост —')} {s.host.name}.</p>
        {s.me?.is_host && <Link to={`/g/${g.code}/host/captains`} className="btn btn-lime">{$t('Назначить капитанов')}</Link>}
        {!fb && <MapPoll s={s} reload={reload} />}
      </div>
    );
  }

  function toggle(id: string) {
    setSel((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= k ? [...cur.slice(1), id] : [...cur, id]));
  }

  async function submit() {
    await run('vote_captains', { p_game: g.id, p_candidates: sel }, $t('Голос учтён'));
    setEditing(false);
  }

  const isHost = !!s.me?.is_host;
  const notVoted = players.filter((p) => !p.voted_captains);
  const myNames = players.filter((p) => mine.includes(p.id)).map((p) => p.name);
  const selNames = players.filter((p) => sel.includes(p.id)).map((p) => p.name);
  const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} ${$t('и')} ${xs[xs.length - 1]}` : xs.join(''));

  function finishNow() {
    if (confirm($t('Подвести итоги сейчас? Проголосовали {0} из {1}. Если голоса разделятся поровну, капитанов назначишь ты.', [voted, players.length]))) {
      void run('host_finish_captains', { p_game: g.id }, $t('Итоги подведены'));
    }
  }

  return (
    <div className="page tight">
      <GameKicker s={s} />
      <div className="col" style={{ gap: 8, alignItems: 'flex-start' }}>
        <Countdown to={g.captain_deadline} prefix={$t('Итоги через ')} />
        <h1 className="display d-l">{$t('ВЫБОРЫ')}<br />{$t('КАПИТАНОВ')}</h1>
        <p className="lede" style={{ fontSize: 14 }}>
          {fb
            ? <>{$t('Играем')} {k} {$t('командами по')} {g.team_size}{$t('. Отметь до')} {k} {$t('игроков —')} {k} {$t('с наибольшим числом голосов станут капитанами. При равенстве выше тот, у кого выше уровень футбольной карточки.')}</>
            : <>{$t('Отметь двоих. Двое с наибольшим числом голосов будут собирать команды. При равенстве голосов выше тот, у кого выше уровень карточки.')}</>}
        </p>
      </div>

      <div className="dark col" style={{ gap: 12 }}>
        <div className="row between" style={{ alignItems: 'baseline' }}>
          <span className="u9" style={{ fontSize: 44, lineHeight: 1, color: 'var(--lime)' }}>{voted}<span style={{ fontSize: 20, color: '#9A9A9A' }}>/{players.length}</span></span>
          <span className="small muted" style={{ fontWeight: 600 }}>{$t('проголосовали')}</span>
        </div>
        <Segments total={players.length} done={voted} />
        {!editing && (
          <div className="col" style={{ gap: 6, alignItems: 'flex-start' }}>
            <span className="tag lime">{$t('Голос принят')}</span>
            <span style={{ fontSize: 14, lineHeight: 1.45, color: '#E6E6E6' }}>
              {$t('Ты за')} <b style={{ color: 'var(--white)' }}>{andList(myNames)}</b>. {$t('Итоги — когда проголосуют все или по таймеру. Голос можно поменять до итогов.')}
            </span>
          </div>
        )}
        {editing && !isHost && (
          <span style={{ fontSize: 14, lineHeight: 1.45, color: '#E6E6E6' }}>{$t('Итоги — когда проголосуют все или по таймеру.')}</span>
        )}
        {isHost && (
          <>
            <div className="col" style={{ gap: 6, alignItems: 'flex-start' }}>
              <span className="tag lime">{$t('Ты хост')}</span>
              <span style={{ fontSize: 13, lineHeight: 1.45, color: '#E6E6E6' }}>
                {notVoted.length ? <>{$t('Ещё не голосовали:')} {notVoted.map((p) => p.name).join(', ')}</> : $t('Проголосовали все.')}
              </span>
            </div>
            <div className="col" style={{ gap: 8 }}>
              <Link to={`/g/${g.code}/host/captains`} className="btn-plain lime full" style={{ borderColor: 'var(--lime)' }}>{$t('Назначить капитанов')}</Link>
              <button type="button" className="btn-plain full" style={{ borderColor: 'var(--white)', color: 'var(--white)' }}
                disabled={busy || voted === 0} onClick={finishNow}>{$t('Итоги сейчас')}</button>
            </div>
          </>
        )}
      </div>

      <div className="section-title"><span>{$t('Кандидаты')} {players.length}</span></div>

      <div className="grid3" style={{ gap: 12 }}>
        {players.map((p) => {
          const on = sel.includes(p.id);
          return (
            <button key={p.id} className={`vote-card${on ? ' on' : ''}`} aria-pressed={on} aria-label={$t('Голос за {0}', [p.name])}
              disabled={!editing} onClick={() => toggle(p.id)}>
              <PlayerCard p={p} w={104} h={118} style={{ width: '100%', boxShadow: 'none', borderRadius: 12 }} showTier={false} />
              <span className="chip soft" style={{ position: 'absolute', right: 6, top: 6, zIndex: 3, background: 'rgba(255,255,255,.8)', padding: '2px 6px' }}>{p.captain_votes}</span>
              {on && <span className="vote-badge"><IconCheck size={12} /></span>}
            </button>
          );
        })}
      </div>

      {guests.length > 0 && (
        <div className="xs muted">{guests.map((p) => p.name).join(', ')} — {guests.length > 1 ? $t('гости') : $t('гость')} {$t('(+1): не голосуют и не могут быть капитанами, но попадут в драфт.')}</div>
      )}

      {!editing && !fb && <MapPoll s={s} reload={reload} />}

      <div className="vote-bar">
        {editing ? (
          <>
            <div className="row between small b"><span>{$t('Выбрано')} {sel.length} {$t('из')} {k}</span><span className="muted" style={{ fontWeight: 600 }}>{selNames.join(', ')}</span></div>
            <button className="btn btn-lime btn-big full" disabled={busy || sel.length === 0} onClick={submit}>{$t('Проголосовать')}</button>
          </>
        ) : (
          <>
            <div className="row between small b"><span>{notVoted.length ? $t('Ждём ещё: {0}', [notVoted.length]) : $t('Проголосовали все')}</span><span className="muted" style={{ fontWeight: 600 }}>{myNames.join(', ')}</span></div>
            <button className="btn btn-big full" onClick={() => setEditing(true)}>{$t('Изменить голос')}</button>
          </>
        )}
      </div>

    </div>
  );
}
