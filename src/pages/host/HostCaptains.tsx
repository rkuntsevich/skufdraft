import { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import type { GameState, Team } from '@shared/types.ts';
import { FB_TEAMS, footballLayout } from '@shared/domain.ts';
import { useAction } from '../../lib/session';
import { Check, TopBar } from '../../ui/kit';
import { HostGuard, useHostGame } from './HostPanel';
import { $t } from '@shared/i18n.ts';

export function HostCaptains() {
  const { state, reload } = useHostGame();
  return <HostGuard s={state}>{(s) => <Inner s={s} reload={reload} />}</HostGuard>;
}

function Inner({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const nav = useNavigate();
  const { run, busy } = useAction(reload);
  const fb = g.discipline === 'football';
  // Футбол: команд столько, сколько получится из записавшихся (если запись ещё открыта — считаем сейчас).
  const k = !fb ? 2 : g.team_count ?? footballLayout(g.count_in, g.team_min ?? 5, g.team_max ?? 5, g.max_teams ?? 2)?.teams ?? 2;
  const players = s.players.filter((p) => p.status === 'in' && !p.guest).sort((a, b) => b.captain_votes - a.captain_votes || b.xp - a.xp);
  const [sel, setSel] = useState<string[]>(players.slice(0, k).map((p) => p.id));

  if (!['signup', 'captains'].includes(g.status)) return <Navigate to={`/g/${g.code}/host`} replace />;

  const toggle = (id: string) => setSel((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= k ? [...cur.slice(1), id] : [...cur, id]));
  const byId = new Map(players.map((p) => [p.id, p]));

  async function start() {
    const ok = fb
      ? await run('host_set_captains_fb', { p_game: g.id, p_caps: sel }, $t('Драфт начался'))
      : await run('host_set_captains', { p_game: g.id, p_a: sel[0], p_b: sel[1] }, $t('Драфт начался'));
    if (ok !== undefined) nav(`/g/${g.code}`);
  }

  return (
    <div className="page tight">
      <TopBar back={`/g/${g.code}/host`} right={<span className="tag">{$t('Ты хост')}</span>} />
      <h1 className="display d-l">{$t('НАЗНАЧИТЬ')}<br />{$t('КАПИТАНОВ')}</h1>
      {g.status === 'signup' && <div className="dashed">{$t('Запись закроется — в игре останутся те')} {g.count_in}{$t(', кто уже записался.')}</div>}

      <div className="grid2">
        {Array.from({ length: k }, (_, i) => i).map((i) => {
          const p = sel[i] ? byId.get(sel[i]) : null;
          const team = (['a', 'b', 'c', 'd'] as Team[])[i];
          return (
            <div key={i} className={p ? `tier-bg-${p.tier}` : ''} style={{ minHeight: 78, borderRadius: 16, padding: '10px 12px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                                       border: p ? '3px solid var(--ink)' : '2px dashed #8A8A86', color: '#151515' }}>
              <span className="xs bb">{fb ? $t('КАПИТАН · {0}', [FB_TEAMS[team].name.toUpperCase()]) : $t('КАПИТАН {0}', [i + 1])}</span>
              <span className="u9" style={{ fontSize: 17, textTransform: 'uppercase' }}>{p?.name ?? '—'}</span>
            </div>
          );
        })}
      </div>

      <div className="col" style={{ gap: 0 }}>
        <div className="row between label" style={{ borderBottom: '3px solid var(--ink)', paddingBottom: 6 }}><span>{$t('ИГРОК')}</span><span>{$t('ОПЫТ · ГОЛОСА')}</span></div>
        {players.map((p) => {
          const on = sel.includes(p.id);
          return (
            <button key={p.id} className={`pick-row${on ? ' on-white' : ''}`} style={{ minHeight: 42 }} aria-pressed={on} onClick={() => toggle(p.id)}>
              <Check on={on} />
              <span className="grow b">{p.name}</span>
              <span className="u" style={{ fontSize: 12, width: 34, textAlign: 'right' }}>{p.xp}</span>
              <span className="xs b muted" style={{ width: 48, textAlign: 'right' }}>{p.captain_votes} {$t('гол.')}</span>
            </button>
          );
        })}
      </div>

      <div className="col push" style={{ gap: 6 }}>
        <div className="xs b muted center" style={{ fontWeight: 600 }}>{$t('Голосование игроков остановится, бот сообщит в чат.')} {fb ? $t('Первым выбирает последний капитан ({0}), дальше змейкой.', [FB_TEAMS[(['a', 'b', 'c', 'd'] as Team[])[k - 1]].name]) : $t('Первым выбирает капитан 2.')}</div>
        <button className="btn btn-lime" disabled={busy || sel.length !== k} onClick={start}>{$t('Начать драфт')}</button>
      </div>
    </div>
  );
}
