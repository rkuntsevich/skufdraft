import { Link } from 'react-router-dom';
import type { GameState, Team } from '@shared/types.ts';
import { MAPS, fmt, modeLabel, placeLabel, sportLabel, teamName, teamPlayers } from '@shared/domain.ts';
import { useAction, useNow } from '../../lib/session';
import { timeLeft } from '../../lib/util';
import { Check, Radio, TierDot } from '../../ui/kit';
import { $t } from '@shared/i18n.ts';

export function GameKicker({ s, right }: { s: GameState; right?: React.ReactNode }) {
  const g = s.game;
  return (
    <div className="row between" style={{ minHeight: 32 }}>
      <Link to="/" className="kicker" style={{ textDecoration: 'none' }}>
        {sportLabel(g)} · {fmt(g.starts_at, g.tz, 'short')} · {fmt(g.starts_at, g.tz, 'time')}
      </Link>
      {right ?? (s.me?.is_host ? <HostChip code={g.code} /> : null)}
    </div>
  );
}

export const HostChip = ({ code }: { code: string }) => (
  <Link to={`/g/${code}/host`} className="tag" style={{ textDecoration: 'none' }}>{$t('Ты хост · панель')}</Link>
);

export function Countdown({ to, prefix }: { to: string | null; prefix?: string }) {
  const now = useNow(1000);
  if (!to) return null;
  return <span className="tag lime" style={{ fontSize: 12 }}>{prefix}{timeLeft(to, now)}</span>;
}

export function PlacePoll({ s, reload, readOnly }: { s: GameState; reload: () => unknown; readOnly?: boolean }) {
  const g = s.game;
  const { run, busy } = useAction(reload);
  if (g.place_mode !== 'vote') return null;
  const mine = new Set(s.me?.place_votes ?? []);
  const max = Math.max(1, ...s.place_options.map((o) => o.votes));
  const open = g.place_status === 'open' && !readOnly;

  function toggle(id: string) {
    let next: string[];
    if (g.place_multi) next = mine.has(id) ? [...mine].filter((x) => x !== id) : [...mine, id];
    else next = mine.has(id) ? [] : [id];
    void run('vote_place', { p_game: g.id, p_options: next });
  }

  return (
    <div className="col" style={{ gap: 0 }}>
      <div className="section-title">
        <span>{$t('Клуб')}</span>
        <span>{g.place_status === 'decided' ? $t('решено') : g.place_status === 'tie' ? $t('ничья — решает хост')
          : $t('{0}до {1} {2}', [g.place_multi ? $t('можно несколько · ') : '', fmt(g.place_deadline, g.tz, 'weekday'), fmt(g.place_deadline, g.tz, 'time')])}</span>
      </div>
      {s.place_options.map((o) => {
        const on = mine.has(o.id);
        const chosen = g.place_status === 'decided' && g.place_text === o.name;
        return (
          <button key={o.id} className={`pick-row${chosen ? ' on' : ''}`} disabled={!open || busy} aria-pressed={on} onClick={() => toggle(o.id)}>
            {open && (g.place_multi ? <Check on={on} /> : <Radio on={on} />)}
            <span className="grow b" style={{ fontSize: 16 }}>{o.name}</span>
            <span className="bar" style={{ maxWidth: 70, flex: '0 0 70px' }}><span style={{ width: `${(o.votes / max) * 100}%` }} /></span>
            <span className="u" style={{ width: 22, textAlign: 'right', fontSize: 14 }}>{o.votes}</span>
          </button>
        );
      })}
    </div>
  );
}

export function MapPoll({ s, reload }: { s: GameState; reload: () => unknown }) {
  const { run, busy } = useAction(reload);
  const g = s.game;
  const canVote = s.me?.status === 'in' && ['captains', 'draft', 'ready'].includes(g.status);
  const mine = new Set(s.me?.map_votes ?? []);
  const sorted = [...s.maps].sort((a, b) => b.votes - a.votes || MAPS.findIndex((m) => m.id === a.map) - MAPS.findIndex((m) => m.id === b.map));
  const max = Math.max(1, ...sorted.map((m) => m.votes));
  const list = canVote ? sorted : sorted.filter((m) => m.votes > 0);

  function toggle(id: string) {
    const next = mine.has(id) ? [...mine].filter((x) => x !== id) : [...mine, id];
    if (next.length > 3) return;
    void run('vote_maps', { p_game: g.id, p_maps: next });
  }

  return (
    <div className="col" style={{ gap: 0 }}>
      <div className="section-title"><span>{$t('Карты')}</span><span>{canVote ? $t('выбрано {0} из 3', [mine.size]) : $t('голоса игроков')}</span></div>
      <div className="grid3" style={{ gap: 6, paddingTop: 8 }}>
        {list.map((m) => {
          const on = mine.has(m.map);
          return (
            <button key={m.map} disabled={!canVote || busy || (!on && mine.size >= 3)} aria-pressed={on} onClick={() => toggle(m.map)}
              style={{ position: 'relative', minHeight: 58, padding: '8px 10px', borderRadius: 12, textAlign: 'left', overflow: 'hidden',
                       border: on ? '3px solid var(--ink)' : '2px solid var(--line)', background: on ? 'var(--lime)' : 'var(--white)', color: 'var(--ink)',
                       display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 4 }}>
              <span className="u9" style={{ fontSize: 12, textTransform: 'uppercase', letterSpacing: '-0.01em' }}>{MAPS.find((x) => x.id === m.map)?.name}</span>
              <span className="row" style={{ gap: 6 }}>
                <span className="bar thin" style={{ background: 'rgba(14,14,14,.1)' }}><span style={{ width: `${(m.votes / max) * 100}%` }} /></span>
                <span className="u" style={{ fontSize: 12 }}>{m.votes}</span>
              </span>
            </button>
          );
        })}
      </div>
      {list.length === 0 && <div className="small muted" style={{ padding: '10px 0' }}>{$t('Пока никто не голосовал.')}</div>}
    </div>
  );
}

export function TeamColumns({ s, highlight }: { s: GameState; highlight?: string }) {
  return (
    <div className="grid2" style={{ gap: 16 }}>
      {(['a', 'b'] as Team[]).map((t) => {
        const ps = teamPlayers(s, t);
        const dropped = s.players.filter((p) => p.team === t && p.status === 'out');
        const sum = ps.reduce((a, p) => a + p.xp, 0);
        return (
          <div key={t} className="col" style={{ gap: 0 }}>
            <div className="row between" style={{ alignItems: 'baseline', marginBottom: 2 }}>
              <span className="u nowrap" style={{ fontSize: 11, textTransform: 'uppercase' }}>{teamName(s, t)}</span>
              <span className="xs b muted">{sum} XP</span>
            </div>
            {ps.map((p) => {
              const cap = p.id === (t === 'a' ? s.game.captain_a : s.game.captain_b);
              return (
                <div key={p.id} className="row" style={{ gap: 7, minHeight: 30, borderBottom: '1px solid var(--line)', background: p.id === highlight ? 'var(--lime)' : undefined }}>
                  <TierDot tier={p.tier} />
                  <span className="u" style={{ fontSize: 11, width: 28 }}>{p.xp}</span>
                  <span className="grow nowrap b" style={{ fontSize: 14, fontWeight: 600 }}>{p.name}{cap ? $t(' (к)') : ''}</span>
                </div>
              );
            })}
            {dropped.map((p) => (
              <div key={p.id} className="row" style={{ gap: 7, minHeight: 30, borderBottom: '1px solid var(--line)' }}>
                <span className="xs b" style={{ color: 'var(--danger)' }}>{$t('выбыл')}</span>
                <span className="grow nowrap" style={{ fontSize: 14, textDecoration: 'line-through', color: 'var(--muted)' }}>{p.name}</span>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

export function GameFacts({ s }: { s: GameState }) {
  const g = s.game;
  return (
    <div className="row wrap" style={{ gap: 6 }}>
      <span className="tag outline">{modeLabel(g)}</span>
      <span className="tag outline">{fmt(g.starts_at, g.tz, 'date')} · {fmt(g.starts_at, g.tz, 'time')}</span>
      {placeLabel(g) && <span className="tag outline" style={{ maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis' }}>{placeLabel(g)}</span>}
    </div>
  );
}
