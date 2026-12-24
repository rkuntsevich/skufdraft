import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import type { GameState, Match } from '@shared/types.ts';
import { MAPS, XP_LOSS, XP_WIN, mapName, seriesScore, teamName } from '@shared/domain.ts';
import { useAction } from '../../lib/session';
import { TopBar } from '../../ui/kit';
import { IconMinus, IconPlus } from '../../ui/icons';
import { HostGuard, useHostGame } from './HostPanel';
import { FootballHost } from '../game/FootballMatch';
import { $t } from '@shared/i18n.ts';

export function Score() {
  const { state, reload } = useHostGame();
  return <HostGuard s={state}>{(s) => (s.game.discipline === 'football' ? <FootballHost s={s} reload={reload} /> : <Inner s={s} reload={reload} />)}</HostGuard>;
}

function Inner({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const nav = useNavigate();
  const { run, busy } = useAction(reload);
  const sc = seriesScore(s);
  const liveMatch = s.matches.find((m) => !m.finished);
  const voted = [...s.maps].sort((a, b) => b.votes - a.votes).map((m) => m.map);
  const played = new Set(s.matches.map((m) => m.map));
  const suggestions = voted.filter((m) => !played.has(m));
  const [picked, setNewMap] = useState<string | null>(null);
  const newMap = picked ?? suggestions[0] ?? voted[0] ?? 'mirage';

  if (!['ready', 'live', 'finished'].includes(g.status)) return <Navigate to={`/g/${g.code}/host`} replace />;
  if (g.status === 'finished') return <Navigate to={`/g/${g.code}`} replace />;

  async function finishGame() {
    if (!confirm($t('Завершить игру со счётом {0}:{1}? Все увидят итоги.', [sc.a, sc.b]))) return;
    const r = await run('host_finish_game', { p_game: g.id });
    if (r !== undefined) nav(`/g/${g.code}`);
  }

  return (
    <div className="page tight">
      <TopBar back={`/g/${g.code}`} right={g.status === 'live' ? <span className="tag"><span className="live-dot" />{$t('Идёт игра')}</span> : <span className="tag">{$t('Ты хост')}</span>} />

      <div className="dark" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto minmax(0,1fr)', alignItems: 'center', gap: 6, padding: 16 }}>
        <span className="u" style={{ fontSize: 13, textTransform: 'uppercase', overflowWrap: 'anywhere' }}>{teamName(s, 'a')}</span>
        <span className="u9" style={{ fontSize: 56, lineHeight: 1, color: 'var(--lime)', letterSpacing: '-0.04em' }}>{sc.a}:{sc.b}</span>
        <span className="u" style={{ fontSize: 13, textAlign: 'right', textTransform: 'uppercase', overflowWrap: 'anywhere' }}>{teamName(s, 'b')}</span>
      </div>

      <div className="section-title"><span>{$t('Матчи')}</span><span>{$t('сыграно')} {s.matches.filter((m) => m.finished).length}</span></div>

      <div className="col" style={{ gap: 8 }}>
        {s.matches.map((m) => <MatchCard key={m.id} s={s} m={m} run={run} busy={busy} />)}
        {!liveMatch && (
          <div className="box col" style={{ gap: 8, borderStyle: 'dashed' }}>
            <label htmlFor="map" className="b small">{$t('Следующий матч — карта')}</label>
            <div className="row" style={{ gap: 8 }}>
              <select id="map" className="input" style={{ minHeight: 48 }} value={newMap} onChange={(e) => setNewMap(e.target.value)}>
                {[...suggestions, ...MAPS.map((m) => m.id).filter((id) => !suggestions.includes(id))].map((id) => (
                  <option key={id} value={id}>{mapName(id)}{voted.indexOf(id) > -1 && (s.maps.find((x) => x.map === id)?.votes ?? 0) > 0 ? $t(' · {0} гол.', [s.maps.find((x) => x.map === id)?.votes]) : ''}{played.has(id) ? $t(' · уже играли') : ''}</option>
                ))}
              </select>
              <button className="btn-plain filled" style={{ whiteSpace: 'nowrap', flex: 'none' }} disabled={busy} onClick={async () => { await run('host_add_match', { p_game: g.id, p_map: newMap }); setNewMap(null); }}>{$t('+ Матч')}</button>
            </div>
          </div>
        )}
      </div>

      <div className="col push" style={{ gap: 6 }}>
        <div className="xs b muted center" style={{ fontWeight: 600 }}>{$t('За каждый матч: победа +')}{XP_WIN} {$t('опыта, поражение −')}{XP_LOSS}</div>
        {g.status === 'live'
          ? <button className="btn btn-ink" disabled={busy || !!liveMatch || s.matches.length === 0} onClick={finishGame}>{$t('Завершить игру')}</button>
          : <Link to={`/g/${g.code}`} className="btn-plain">{$t('Назад к командам')}</Link>}
        {liveMatch && <div className="xs muted center">{$t('Сначала заверши текущий матч')}</div>}
      </div>
    </div>
  );
}

function MatchCard({ s, m, run, busy }: { s: GameState; m: Match; run: ReturnType<typeof useAction>['run']; busy: boolean }) {
  // Идущий матч сохраняем сразу (все видят счёт вживую), правку сыгранного — по кнопке.
  const [edit, setEdit] = useState<{ a: number; b: number } | null>(null);
  const live = !m.finished || !!edit;
  const aWon = m.score_a > m.score_b;
  const cur = edit ?? { a: m.score_a, b: m.score_b };
  const setScore = (a: number, b: number) => {
    a = Math.max(0, a); b = Math.max(0, b);
    if (edit) setEdit({ a, b });
    else void run('host_set_score', { p_match: m.id, p_a: a, p_b: b });
  };

  return (
    <div className="col" style={{ gap: 8, padding: '10px 12px', border: '2px solid var(--ink)', borderRadius: 16, background: live ? 'var(--white)' : 'transparent' }}>
      <div className="row between">
        <span className="u9" style={{ fontSize: 15 }}>{String(m.n).padStart(2, '0')} · {mapName(m.map).toUpperCase()}</span>
        {m.finished && !edit
          ? <span className="chip ink">{$t('победа')} {teamName(s, aWon ? 'a' : 'b')}</span>
          : <span className="chip">{edit ? $t('правка') : $t('идёт')}</span>}
      </div>
      {live ? (
        <>
          <div className="grid2" style={{ gap: 10 }}>
            {(['a', 'b'] as const).map((t) => {
              const v = t === 'a' ? cur.a : cur.b;
              return (
                <div key={t} className="col g4">
                  <span className="xs b muted nowrap">{teamName(s, t)}</span>
                  <div className="row between" style={{ background: 'var(--bg)', borderRadius: 12, padding: 4 }}>
                    <button className="icon-btn" style={{ border: 0, background: 'var(--white)', width: 40, height: 40 }} aria-label={$t('Минус раунд: {0}', [teamName(s, t)])} disabled={busy}
                      onClick={() => (t === 'a' ? setScore(cur.a - 1, cur.b) : setScore(cur.a, cur.b - 1))}><IconMinus size={16} /></button>
                    <span className="u9" style={{ fontSize: 26 }}>{v}</span>
                    <button className="icon-btn" style={{ border: 0, background: 'var(--ink)', color: 'var(--lime)', width: 40, height: 40 }} aria-label={$t('Плюс раунд: {0}', [teamName(s, t)])} disabled={busy}
                      onClick={() => (t === 'a' ? setScore(cur.a + 1, cur.b) : setScore(cur.a, cur.b + 1))}><IconPlus size={16} /></button>
                  </div>
                </div>
              );
            })}
          </div>
          {!m.finished ? (
            <div className="row" style={{ gap: 8 }}>
              <button className="btn-plain lime grow" disabled={busy || m.score_a === m.score_b}
                onClick={() => void run('host_finish_match', { p_match: m.id })}>{m.score_a === m.score_b ? $t('Ничьей быть не может') : $t('Завершить матч')}</button>
              <button className="btn-text" disabled={busy} onClick={() => { if (confirm($t('Удалить этот матч?'))) void run('host_delete_match', { p_match: m.id }); }}>{$t('Удалить')}</button>
            </div>
          ) : (
            <div className="row" style={{ gap: 8 }}>
              <button className="btn-plain lime grow" disabled={busy || cur.a === cur.b}
                onClick={async () => { await run('host_set_score', { p_match: m.id, p_a: cur.a, p_b: cur.b }, $t('Счёт исправлен, опыт пересчитан')); setEdit(null); }}>
                {cur.a === cur.b ? $t('Ничьей быть не может') : $t('Сохранить')}
              </button>
              <button className="btn-text" onClick={() => setEdit(null)}>{$t('Отмена')}</button>
            </div>
          )}
        </>
      ) : (
        <div className="row between">
          <span className="u9" style={{ fontSize: 24 }}>{m.score_a} : {m.score_b}</span>
          <button className="btn-text" style={{ fontSize: 13 }} onClick={() => setEdit({ a: m.score_a, b: m.score_b })}>{$t('Исправить счёт')}</button>
        </div>
      )}
    </div>
  );
}
