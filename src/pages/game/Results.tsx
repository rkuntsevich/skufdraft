import { Link } from 'react-router-dom';
import type { GameState, Team } from '@shared/types.ts';
import { FB_TEAMS, TIER_MIN, TIER_NAMES, fbTable, fmt, mapName, seriesScore, teamLetters, teamName, tierOf } from '@shared/domain.ts';
import { useToast } from '../../lib/session';
import { inviteUrl, shareOrCopy } from '../../lib/util';
import { TierDot } from '../../ui/kit';
import { MatchesBlock } from '../stats/MatchesBlock';
import { $t } from '@shared/i18n.ts';

export function Results({ s }: { s: GameState }) {
  const g = s.game;
  const toast = useToast();
  const sc = seriesScore(s);
  const winner = sc.a >= sc.b ? 'a' : 'b';
  const byId = new Map(s.players.map((p) => [p.id, p]));
  const rows = s.results
    .map((r) => ({ ...r, p: byId.get(r.user_id), before: tierOf(r.xp_before), after: tierOf(r.xp_after) }))
    .filter((r) => r.p)
    .sort((a, b) => b.delta - a.delta || b.xp_after - a.xp_after);
  const ups = rows.filter((r) => r.after > r.before);
  const downs = rows.filter((r) => r.after < r.before);
  const finished = s.matches.filter((m) => m.finished);

  return (
    <div className="page tight">
      {g.discipline === 'football' ? <FootballHead s={s} /> : (<>
      <div className="row between kicker">
        <span>{$t('ИТОГИ ·')} {fmt(g.starts_at, g.tz, 'short')}</span>
        <span className="nowrap" style={{ maxWidth: '60%' }}>{finished.map((m) => mapName(m.map).toUpperCase()).join(' · ')}</span>
      </div>

      <div className="row between" style={{ alignItems: 'flex-end' }}>
        <h1 className="display" style={{ fontSize: 32, letterSpacing: '-0.045em' }}>{$t('ПОБЕДА')}<br /><span className="hl">{teamName(s, winner).toUpperCase()}</span></h1>
        <div className="u9" style={{ fontSize: 60, lineHeight: 0.85, letterSpacing: '-0.06em' }}>{sc.a}:{sc.b}</div>
      </div>

      <div className="row wrap" style={{ gap: 6 }}>
        {finished.map((m) => {
          const aWon = m.score_a > m.score_b;
          return (
            <span key={m.id} style={{ flex: 1, minWidth: 96, padding: '6px 8px', borderRadius: 10, fontSize: 12, fontWeight: 700,
                                      border: `2px solid ${aWon === (winner === 'a') ? 'var(--ink)' : '#ABABA7'}`,
                                      background: aWon === (winner === 'a') ? 'var(--white)' : 'transparent' }}>
              {finished.length > 1 ? `${m.n} · ` : ''}{mapName(m.map)} {m.score_a}:{m.score_b}
            </span>
          );
        })}
      </div>
      </>)}

      {(ups.length > 0 || downs.length > 0) && (
        <div className="dark row" style={{ gap: 12, padding: 12, borderRadius: 18 }}>
          <div className="col" style={{ gap: 2 }}>
            <span className="u9" style={{ fontSize: 14, color: 'var(--lime)' }}>{ups.length ? $t('НОВЫЙ УРОВЕНЬ') : $t('УРОВНИ')}</span>
            <span style={{ fontSize: 13, lineHeight: 1.35, color: '#E6E6E6' }}>
              {ups.map((r) => `${r.p!.name} — ${TIER_NAMES[r.after].toLowerCase()}`).join(', ')}
              {ups.length > 0 && downs.length > 0 ? '. ' : ''}
              {downs.length > 0 && $t('{0} {1} на уровень ниже', [downs.map((r) => r.p!.name).join(', '), downs.length > 1 ? $t('опустились') : $t('опустился')])}
            </span>
          </div>
        </div>
      )}

      <div className="col" style={{ gap: 0 }}>
        {rows.map((r) => {
          const t = r.after;
          const lo = TIER_MIN[t], hi = t < 3 ? TIER_MIN[t + 1] : TIER_MIN[3] + 100;
          const prog = Math.min(100, Math.round(((r.xp_after - lo) / (hi - lo)) * 100));
          return (
            <div key={r.user_id} className="row" style={{ gap: 8, minHeight: 34, borderBottom: '1px solid var(--line)', background: r.user_id === s.me?.id ? 'var(--white)' : undefined }}>
              <TierDot tier={t} />
              <span className="b nowrap" style={{ width: 62, fontSize: 14 }}>{r.p!.name}</span>
              <span className="u" style={{ width: 42, fontSize: 12, color: r.delta >= 0 ? 'var(--ink)' : 'var(--muted)' }}>{r.delta >= 0 ? `+${r.delta}` : `−${-r.delta}`}</span>
              <span className="bar thin"><span style={{ width: `${prog}%` }} /></span>
              <span className="u9" style={{ width: 32, textAlign: 'right', fontSize: 13 }}>{r.xp_after}</span>
              <span className="xs bb" style={{ width: 14, textAlign: 'center' }}>{r.after > r.before ? '▲' : r.after < r.before ? '▼' : ''}</span>
            </div>
          );
        })}
      </div>

      <div className="grid4" style={{ gap: 4 }}>
        {TIER_NAMES.map((n, i) => (
          <span key={n} className="row xs b" style={{ gap: 4, fontSize: 10, color: '#2E2E2E' }}><TierDot tier={i} />{n} {TIER_MIN[i]}</span>
        ))}
      </div>

      <MatchesBlock s={s} />

      <div className="grid2 push" style={{ gap: 8 }}>
        <button className="btn-plain" onClick={async () => {
          const r = await shareOrCopy(inviteUrl(g.code, g.lang), $t('{0} {1}:{2} {3} — итоги нашей катки', [teamName(s, 'a'), sc.a, sc.b, teamName(s, 'b')]));
          if (r === 'copied') toast($t('Ссылка на итоги скопирована'));
        }}>{$t('Поделиться')}</button>
        <Link to="/new" className="btn btn-lime" style={{ minHeight: 48, fontSize: 13 }}>{$t('Ещё игру')}</Link>
      </div>
    </div>
  );
}

function FootballHead({ s }: { s: GameState }) {
  const g = s.game;
  const table = fbTable(s);
  const top = table[0];
  const tie = table.length > 1 && table[1].w === top.w && table[1].d === top.d;
  const fin = s.matches.filter((m) => m.finished);
  const duel = teamLetters(s).length === 2;
  if (duel) {
    const ga = table.find((r) => r.t === 'a')?.gf ?? 0, gb = table.find((r) => r.t === 'b')?.gf ?? 0;
    const w: Team | null = ga === gb ? null : ga > gb ? 'a' : 'b';
    return (
      <>
        <div className="row between kicker"><span>{$t('ИТОГИ · ФУТБОЛ ·')} {fmt(g.starts_at, g.tz, 'short')}</span><span>{$t('2 команды')}</span></div>
        <h1 className="display" style={{ fontSize: 32, letterSpacing: '-0.045em' }}>
          {w ? <>{$t('ПОБЕДА')}<br /><span className="hl">{FB_TEAMS[w].name.toUpperCase()}</span></> : <>{$t('НИЧЬЯ')}<br /><span className="hl">{ga} : {gb}</span></>}
        </h1>
        <div className="col" style={{ gap: 0 }}>
          {(['a', 'b'] as Team[]).map((t) => {
            const n = t === 'a' ? ga : gb;
            return (
              <div key={t} className="row" style={{ minHeight: 44, borderBottom: '1px solid var(--line)', gap: 8 }}>
                <span style={{ width: 14, height: 16, borderRadius: '4px 4px 3px 3px', border: '2px solid var(--ink)', background: FB_TEAMS[t].bg }} />
                <span className="b grow">{FB_TEAMS[t].name}</span>
                <span className="u9" style={{ fontSize: 20 }}>{n}</span>
                <span className="small b" style={{ width: 92, textAlign: 'right' }}>+{n} {$t('каждому')}</span>
              </div>
            );
          })}
        </div>
        <span className="xs muted" style={{ fontWeight: 600 }}>{$t('Опыт — по голам: сколько забила команда, столько получил каждый её игрок.')}</span>
      </>
    );
  }
  return (
    <>
      <div className="row between kicker"><span>{$t('ИТОГИ · ФУТБОЛ ·')} {fmt(g.starts_at, g.tz, 'short')}</span><span>{fin.length} {fin.length % 10 === 1 && fin.length % 100 !== 11 ? $t('матч') : [2,3,4].includes(fin.length % 10) && ![12,13,14].includes(fin.length % 100) ? $t('матча') : $t('матчей')}</span></div>
      <h1 className="display" style={{ fontSize: 32, letterSpacing: '-0.045em' }}>
        {tie ? <>{$t('РАВНЫЙ')}<br /><span className="hl">{$t('ВЕЧЕР')}</span></> : <>{$t('ЛУЧШИЕ')}<br /><span className="hl">{FB_TEAMS[top.t].name.toUpperCase()}</span></>}
      </h1>
      <div className="col" style={{ gap: 0 }}>
        {table.map((r) => (
          <div key={r.t} className="row" style={{ minHeight: 40, borderBottom: '1px solid var(--line)', gap: 8 }}>
            <span style={{ width: 14, height: 16, borderRadius: '4px 4px 3px 3px', border: '2px solid var(--ink)', background: FB_TEAMS[r.t].bg }} />
            <span className="b grow">{FB_TEAMS[r.t].name}</span>
            <span className="small b">{r.w} {$t('В ·')} {r.d} {$t('Н ·')} {r.l} {$t('П')}{g.count_goals ? ` · ${r.gf}:${r.ga}` : ''}</span>
          </div>
        ))}
      </div>
    </>
  );
}
