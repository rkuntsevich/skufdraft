import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { GameState, Team } from '@shared/types.ts';
import { captainOf, teamName, teamPlayers } from '@shared/domain.ts';
import { useAction } from '../../lib/session';
import { Avatar, PlayerCard } from '../../ui/kit';
import { IconPencil } from '../../ui/icons';
import { Countdown, MapPoll } from './bits';
import { $t } from '@shared/i18n.ts';

function Scoreline({ s, mine }: { s: GameState; mine?: Team | null }) {
  const turn = s.game.turn;
  const side = (t: Team) => {
    const ps = teamPlayers(s, t);
    return (
      <div className="col min0" style={{ gap: 3, alignItems: t === 'a' ? 'flex-start' : 'flex-end', textAlign: t === 'a' ? 'left' : 'right' }}>
        <span className="u nowrap" style={{ fontSize: 14, maxWidth: '100%', textTransform: 'uppercase' }}>{teamName(s, t)}{mine === t ? $t(' · ты') : ''}</span>
        <span style={{ height: 5, width: 56, background: turn === t ? 'var(--lime)' : 'var(--ink)' }} />
        <span className="xs muted b nowrap" style={{ fontWeight: 600, maxWidth: '100%' }}>{ps.map((p) => p.name).join(', ')}</span>
      </div>
    );
  };
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', alignItems: 'center', borderTop: '3px solid var(--ink)', borderBottom: '3px solid var(--ink)', padding: '8px 0' }}>
      {side('a')}
      <span className="u9" style={{ fontSize: 30, padding: '0 10px' }}>{teamPlayers(s, 'a').length}:{teamPlayers(s, 'b').length}</span>
      {side('b')}
    </div>
  );
}

/** Название своей команды — капитан меняет во время драфта и после, пока игра не закончилась. */
export function TeamNameField({ s, reload, big = true }: { s: GameState; reload: () => unknown; big?: boolean }) {
  const g = s.game;
  const my = s.me?.captain_team as 'a' | 'b' | null | undefined;
  const { run } = useAction(reload);
  const current = (my === 'a' ? g.team_a : my === 'b' ? g.team_b : null) ?? '';
  const [name, setName] = useState(current);
  useEffect(() => setName(current), [current]);
  if (!my) return null;
  function saveName() {
    if (name.trim() === current) return;
    void run('set_team_name', { p_game: g.id, p_name: name }, $t('Название сохранено'));
  }
  return (
    <form className="field" onSubmit={(e) => { e.preventDefault(); saveName(); }}>
      <label htmlFor="team" className="label">{$t('НАЗВАНИЕ ТВОЕЙ КОМАНДЫ')}</label>
      <div className="row" style={{ position: 'relative' }}>
        <input id="team" className={`input${big ? ' big' : ''}`} maxLength={20} placeholder={teamName(s, my)} value={name}
          onChange={(e) => setName(e.target.value)} onBlur={saveName} />
        <span style={{ position: 'absolute', right: 14, color: 'var(--muted)' }}><IconPencil /></span>
      </div>
    </form>
  );
}

export function DraftCaptain({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const my = s.me!.captain_team!;
  const { run, busy } = useAction(reload);

  const pool = s.players.filter((p) => p.status === 'in' && !p.team).sort((a, b) => b.xp - a.xp);
  const myTurn = g.turn === my;
  const totalPicks = s.players.filter((p) => p.status === 'in').length - 2;
  const done = s.players.filter((p) => p.status === 'in' && p.team && p.pick_no).length;
  const opp = captainOf(s, my === 'a' ? 'b' : 'a');

  return (
    <div className="page tight">
      <div className="row between">
        <span className="tag">{$t('Ты капитан')}</span>
        <Countdown to={g.draft_deadline} prefix={$t('ДРАФТ · ')} />
      </div>

      <TeamNameField s={s} reload={reload} />

      <Scoreline s={s} mine={my} />

      <div className="row between" style={{ alignItems: 'baseline' }}>
        <span className="u" style={{ fontSize: 15 }}>{myTurn ? $t('Твой пик · {0} из {1}', [done + 1, totalPicks]) : $t('Выбирает {0}…', [opp?.name ?? $t('соперник')])}</span>
        {!myTurn && <span className="xs muted b">{$t('напишем, когда твой ход')}</span>}
      </div>

      <div className="grid2" style={{ gap: 10 }}>
        {pool.map((p) => (
          <button key={p.id} disabled={!myTurn || busy} aria-label={$t('Забрать {0}', [p.name])}
            onClick={() => void run('draft_pick', { p_game: g.id, p_user: p.id })}
            className={`tier-bg-${p.tier}`}
            style={{ minHeight: 96, border: 0, borderRadius: 14, padding: 10, display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left',
                     color: '#151515', boxShadow: '0 3px 8px rgba(0,0,0,.10)', opacity: myTurn ? 1 : 0.6 }}>
            <Avatar p={p} size={44} />
            <span className="col min0" style={{ gap: 2 }}>
              <span className="u9" style={{ fontSize: 22, lineHeight: 1 }}>{p.xp}</span>
              <span className="u nowrap" style={{ fontSize: 12, textTransform: 'uppercase' }}>{p.name}</span>
              <span style={{ fontSize: 10, fontWeight: 700, letterSpacing: '.04em' }}>{[$t('БРОНЗА'), $t('СЕРЕБРО'), $t('ЗОЛОТО'), $t('ПЛАТИНА')][p.tier]}</span>
            </span>
          </button>
        ))}
      </div>

      <div className="push" />
      <MapPoll s={s} reload={reload} />
      {s.me?.is_host && <Link to={`/g/${g.code}/host`} className="btn-plain">{$t('Панель хоста')}</Link>}
    </div>
  );
}

export function DraftViewer({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const me = s.players.find((p) => p.id === s.me?.id)!;
  const picking = captainOf(s, g.turn ?? 'b');
  const pool = s.players.filter((p) => p.status === 'in' && !p.team).sort((a, b) => b.xp - a.xp);
  const slots = Math.ceil(s.players.filter((p) => p.status === 'in').length / 2);

  return (
    <div className="page tight">
      <div className="row between">
        <span className="tag"><span className="live-dot" />{$t('Идёт драфт')}</span>
        <Countdown to={g.draft_deadline} />
      </div>

      <div className="row" style={{ gap: 14 }}>
        <PlayerCard p={me} w={84} nameBar ring />
        <div className="col" style={{ gap: 6 }}>
          <div className="display" style={{ fontSize: 26, letterSpacing: '-0.04em' }}>
            {me.team ? <>{$t('ТЕБЯ')}<br />{$t('ЗАБРАЛИ')}</> : <>{$t('ТЫ ЕЩЁ')}<br />{$t('В ПУЛЕ')}</>}
          </div>
          <div style={{ fontSize: 14, lineHeight: 1.4, color: '#2E2E2E' }}>
            {me.team
              ? <>{$t('Ты в команде')} <b>{teamName(s, me.team)}</b>{$t('. Ждём, пока доберут остальных.')}</>
              : <>{$t('Сейчас выбирает')} <b>{picking?.name}</b>{$t('. Мы напишем в Telegram, когда тебя заберут.')}</>}
          </div>
        </div>
      </div>

      <div className="grid2" style={{ gap: 12, borderTop: '3px solid var(--ink)', paddingTop: 10 }}>
        {(['a', 'b'] as Team[]).map((t) => {
          const ps = teamPlayers(s, t);
          const cap = t === 'a' ? g.captain_a : g.captain_b;
          return (
            <div key={t} className="col" style={{ gap: 6 }}>
              <div className="row between" style={{ alignItems: 'baseline' }}>
                <span className="u nowrap" style={{ fontSize: 12, textTransform: 'uppercase' }}>{teamName(s, t)}</span>
                <span className="xs b muted">{ps.length}/{slots}</span>
              </div>
              {Array.from({ length: slots }, (_, i) => {
                const p = ps[i];
                if (p) return (
                  <div key={i} className="row" style={{ minHeight: 36, borderRadius: 10, background: p.id === me.id ? 'var(--lime)' : 'var(--white)', padding: '0 10px', fontSize: 14, fontWeight: 700 }}>
                    <span className="nowrap">{p.name}</span>{p.id === cap && <span className="xs muted">{$t('(к)')}</span>}
                  </div>
                );
                if (i === ps.length && g.turn === t) return (
                  <div key={i} className="row" style={{ minHeight: 36, borderRadius: 10, border: '3px solid var(--ink)', background: 'var(--lime)', padding: '0 10px', fontSize: 12, fontWeight: 800 }}>{$t('выбирает…')}</div>
                );
                return <div key={i} style={{ minHeight: 36, borderRadius: 10, border: '2px dashed #ABABA7' }} />;
              })}
            </div>
          );
        })}
      </div>

      {pool.length > 0 && (
        <div className="col" style={{ gap: 8 }}>
          <div className="section-title"><span>{$t('Ещё не выбраны')}</span></div>
          <div className="row wrap" style={{ gap: 6 }}>
            {pool.map((p) => (
              <span key={p.id} className="chip" style={{ padding: '6px 12px', borderRadius: 16, fontSize: 13, background: p.id === me.id ? 'var(--ink)' : 'var(--white)', color: p.id === me.id ? 'var(--lime)' : 'var(--ink)' }}>
                {p.name} · {p.xp}{p.id === me.id ? $t(' (ты)') : ''}
              </span>
            ))}
          </div>
        </div>
      )}

      <MapPoll s={s} reload={reload} />
      <div className="xs muted b center push" style={{ fontWeight: 600 }}>{$t('Не успеют до дедлайна — сработает автопик по опыту.')}</div>
      {s.me?.is_host && <Link to={`/g/${g.code}/host`} className="btn-plain">{$t('Панель хоста')}</Link>}
    </div>
  );
}
