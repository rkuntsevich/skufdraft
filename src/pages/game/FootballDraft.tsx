import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { GamePlayer, GameState, Team } from '@shared/types.ts';
import { FB_TEAMS, captainOf, posShort, teamLetters, teamPlayers } from '@shared/domain.ts';
import { useAction } from '../../lib/session';
import { calendarUrl } from '../../lib/util';
import { PlayerCard } from '../../ui/kit';
import { Countdown, GameKicker } from './bits';
import { $t } from '@shared/i18n.ts';

// Манишка — маленький значок цвета команды.
export function Bib({ t, size = 16 }: { t: Team; size?: number }) {
  const c = FB_TEAMS[t];
  return (
    <span aria-hidden="true" style={{ display: 'inline-block', width: size * 0.88, height: size, flex: 'none', borderRadius: '5px 5px 3px 3px',
      background: c.bg, border: `2px solid ${t === 'b' ? c.accent : '#0E0E0E'}` }} />
  );
}

/** Команды полосой: цвет манишки, состав с позициями, сколько набрано. */
export function FbTeamStrip({ s, highlight }: { s: GameState; highlight?: string }) {
  const g = s.game;
  const letters = teamLetters(s);
  return (
    <div style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(letters.length, 2)}, minmax(0, 1fr))`, gap: 6 }}>
      {letters.map((t) => {
        const c = FB_TEAMS[t];
        const ps = teamPlayers(s, t);
        const base = ps.filter((p) => !p.sub);
        const turn = g.status === 'draft' && g.turn === t;
        return (
          <div key={t} style={{ background: c.bg, color: c.fg, border: `${turn ? 3 : 2}px solid #0E0E0E`, borderRadius: 16, padding: turn ? 9 : 10,
                                display: 'flex', flexDirection: 'column', gap: 3, boxShadow: turn ? '0 0 0 3px var(--lime)' : 'none', minWidth: 0 }}>
            <div className="row between" style={{ gap: 6 }}>
              <span className="u9" style={{ fontSize: 12, textTransform: 'uppercase' }}>{c.name}</span>
              <span className="u" style={{ fontSize: 11 }}>{base.length}/{g.team_size}</span>
            </div>
            {ps.map((p) => (
              <span key={p.id} className="row" style={{ gap: 4, fontSize: 12, fontWeight: p.id === highlight ? 800 : 600, lineHeight: 1.3, minWidth: 0 }}>
                <b className="u" style={{ fontSize: 8, width: 24, flex: 'none' }}>{posShort(p.pos) ?? ''}</b>
                <span className="nowrap">{p.name}</span>
                {p.id === captainOf(s, t)?.id && <span style={{ fontSize: 10, opacity: 0.7 }}>{$t('(к)')}</span>}
                {p.sub && <span className="chip" style={{ fontSize: 9, padding: '0 5px', background: c.fg, color: c.bg }}>{$t('замена')}</span>}
              </span>
            ))}
            {turn && <span className="xs bb" style={{ marginTop: 2 }}>{$t('выбирает…')}</span>}
          </div>
        );
      })}
    </div>
  );
}

export function FootballDraft({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const { run, busy } = useAction(reload);
  const my = s.me?.captain_team ?? null;
  const turn = g.turn as Team | null;
  const myTurn = !!my && turn === my;
  const me = s.players.find((p) => p.id === s.me?.id) as GamePlayer | undefined;
  const pool = s.players.filter((p) => p.status === 'in' && !p.team).sort((a, b) => b.xp - a.xp);
  const [sel, setSel] = useState<string | null>(null);
  const picked = s.players.filter((p) => p.status === 'in' && p.team && p.pick_no).length;
  const total = (g.team_count ?? 2) * ((g.team_size ?? 5) - 1);
  const picking = turn ? FB_TEAMS[turn] : null;
  const subs = s.players.filter((p) => p.status === 'in').length - (g.team_count ?? 2) * (g.team_size ?? 5);
  const chosen = pool.find((p) => p.id === sel) ?? null;

  async function pick() {
    if (!chosen) return;
    await run('draft_pick', { p_game: g.id, p_user: chosen.id });
    setSel(null);
  }

  return (
    <div className="page tight">
      <GameKicker s={s} right={<Countdown to={g.draft_deadline} prefix={$t('ДРАФТ · ')} />} />

      <div className="dark row" style={{ gap: 12, padding: '14px 16px' }}>
        {turn && <Bib t={turn} size={30} />}
        <span className="col grow" style={{ gap: 0 }}>
          <span className="xs b" style={{ color: 'var(--lime)' }}>
            {myTurn ? $t('ТВОЙ ХОД') : $t('ПИК {0} ИЗ {1}', [Math.min(picked + 1, total), total])}
          </span>
          <span className="u9" style={{ fontSize: 20, textTransform: 'uppercase' }}>{picking ? $t('Выбирают {0}', [picking.name]) : $t('Драфт')}</span>
        </span>
        {!myTurn && turn && <span className="xs" style={{ color: '#CFCFCF', textAlign: 'right' }}>{$t('капитан')}<br />{captainOf(s, turn)?.name}</span>}
      </div>

      <FbTeamStrip s={s} highlight={s.me?.id} />

      <div className="dashed small">
        <b>{s.players.filter((p) => p.status === 'in').length} {$t('в составе →')} {g.team_count} {$t('команды по')} {g.team_size}{subs > 0 ? ` +${subs} ${subs === 1 ? $t('замена') : $t('замены')}` : ''}.</b>{' '}
        {$t('Позиции на карточках — просто подсказка, бери кого хочешь.')}
        {subs > 0 && $t(' Когда основы набраны, оставшиеся уйдут заменами — начиная с команды, которая выбирала последней.')}
      </div>

      {!my && me && (
        <div className="small" style={{ color: '#2E2E2E' }}>
          {me.team ? <>{$t('Тебя забрали:')} <b>{FB_TEAMS[me.team].name}</b>{me.sub ? $t(' (замена)') : ''}{$t('. Ждём остальных.')}</> : <>{$t('Ты ещё в пуле. Напишем в Telegram, когда тебя заберут.')}</>}
        </div>
      )}

      <div className="col" style={{ gap: 10 }}>
        <div className="section-title"><span>{$t('В пуле')}</span><span>{pool.length}</span></div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
          {pool.map((p) => {
            const on = sel === p.id;
            return (
              <button key={p.id} className={`vote-card${on ? ' on' : ''}`} aria-pressed={on} disabled={!myTurn || busy}
                aria-label={$t('Выбрать {0}', [p.name])} onClick={() => setSel(on ? null : p.id)} style={{ opacity: myTurn || p.id === me?.id ? 1 : 0.85 }}>
                <PlayerCard p={p} w={104} h={132} ring={p.id === me?.id} style={{ width: '100%', boxShadow: 'none', borderRadius: 12 }} />
              </button>
            );
          })}
        </div>
      </div>

      {myTurn && (
        <div className="col push" style={{ gap: 8, position: 'sticky', bottom: 12 }}>
          <button className="btn btn-lime" disabled={busy || !chosen} onClick={pick}>{chosen ? $t('Забрать {0}', [chosen.name]) : $t('Выбери игрока')}</button>
        </div>
      )}
      {!myTurn && <div className="xs muted b center push" style={{ fontWeight: 600 }}>{$t('Не успеют до дедлайна — сайт доберёт сам по футбольному опыту.')}</div>}
      {s.me?.is_host && <Link to={`/g/${g.code}/host`} className="btn-plain">{$t('Панель хоста')}</Link>}
    </div>
  );
}

/** Составы готовы. Матчи для футбола появятся в следующем обновлении. */
export function FootballTeams({ s }: { s: GameState }) {
  const g = s.game;
  const onTeam = !!s.me?.team && s.me.status === 'in';
  const letters = teamLetters(s);
  return (
    <div className="page tight">
      <GameKicker s={s} />
      <h1 className="display" style={{ fontSize: 'clamp(28px, 9vw, 36px)', letterSpacing: '-0.045em' }}>
        {letters.map((t, i) => <span key={t}>{i > 0 && <span style={{ color: '#8A8A8A' }}> × </span>}{FB_TEAMS[t].name.toUpperCase()}</span>)}
      </h1>
      {letters.map((t) => {
        const ps = teamPlayers(s, t);
        const c = FB_TEAMS[t];
        return (
          <div key={t} className="col" style={{ gap: 8 }}>
            <div className="section-title"><span className="row" style={{ gap: 8 }}><Bib t={t} />{c.name}</span><span>{ps.filter((p) => !p.sub).length} + {ps.filter((p) => p.sub).length} {$t('зам.')}</span></div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 8, justifyItems: 'center' }}>
              {ps.map((p) => (
                <div key={p.id} className="col" style={{ gap: 3, alignItems: 'center' }}>
                  <PlayerCard p={p} w={76} ring={p.id === s.me?.id} />
                  <span className="xs b" style={{ minHeight: 14 }}>{p.id === captainOf(s, t)?.id ? $t('капитан') : p.sub ? $t('замена') : ''}</span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
      <div className="dashed small">{letters.length === 2
        ? (s.me?.is_host ? $t('Две команды играют всё время игры. Когда все на месте — жми «К игре» и запускай. Опыт — по голам: сколько забила команда, столько получит каждый её игрок.') : $t('Играете всё время игры. Опыт — по голам: сколько забьёт твоя команда, столько получишь. Таймер и счёт будут видны здесь.'))
        : (s.me?.is_host ? $t('Когда все на месте — открой «Настройку матча»: аренда зала, длительность матча, кто выходит первым.') : $t('Скоро хост начнёт матчи. Таймер и счёт будут видны здесь.'))}</div>
      {s.me?.is_host && <Link to={`/g/${g.code}/score`} className="btn btn-lime">{letters.length === 2 ? $t('К игре') : $t('Настройка матча')}</Link>}
      <div className="grid2 push" style={{ gap: 8 }}>
        {onTeam
          ? <Link to={`/g/${g.code}/tactics`} className="btn btn-ink" style={{ fontSize: 13, color: 'var(--white)' }}>{s.me?.is_captain ? $t('Тактика') : $t('Моя позиция')}</Link>
          : <span />}
        <a href={calendarUrl(s)} target="_blank" rel="noreferrer" className="btn-plain">{$t('В календарь')}</a>
      </div>
    </div>
  );
}
