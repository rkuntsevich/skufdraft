import { Link } from 'react-router-dom';
import type { GameState } from '@shared/types.ts';
import { mapName, placeLabel, seriesScore, teamName } from '@shared/domain.ts';
import { calendarUrl } from '../../lib/util';
import { GameKicker, MapPoll, TeamColumns } from './bits';
import { TeamNameField } from './Draft';
import { MatchesBlock } from '../stats/MatchesBlock';
import { $t } from '@shared/i18n.ts';

export function Teams({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const live = g.status === 'live';
  const sc = seriesScore(s);
  const onTeam = !!s.me?.team && s.me.status === 'in';

  return (
    <div className="page tight">
      <GameKicker s={s} right={s.me?.is_host ? undefined : <span className="kicker nowrap" style={{ maxWidth: '45%' }}>{placeLabel(g)}</span>} />

      <h1 className="display" style={{ fontSize: 'clamp(28px, 9vw, 36px)', letterSpacing: '-0.045em' }}>
        {teamName(s, 'a').toUpperCase()}<br /><span style={{ color: '#8A8A8A' }}>×</span> {teamName(s, 'b').toUpperCase()}
      </h1>

      {s.me?.is_captain && s.me.status === 'in' && <TeamNameField s={s} reload={reload} big={false} />}

      {live && (
        <div className="dark col" style={{ gap: 10 }}>
          <div className="row between">
            <span className="tag lime"><span className="live-dot" />{$t('Идёт игра')}</span>
            <span className="u9" style={{ fontSize: 40, color: 'var(--lime)', lineHeight: 1 }}>{sc.a}:{sc.b}</span>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {s.matches.map((m) => (
              <span key={m.id} className="chip" style={{ background: m.finished ? 'var(--white)' : 'var(--lime)', color: 'var(--ink)' }}>
                {s.matches.length > 1 ? `${m.n} · ` : ''}{mapName(m.map)} {m.score_a}:{m.score_b}{m.finished ? '' : $t(' · идёт')}
              </span>
            ))}
          </div>
        </div>
      )}

      <div style={{ borderTop: '3px solid var(--ink)', paddingTop: 8 }}>
        <TeamColumns s={s} highlight={s.me?.id} />
      </div>

      {!live && <MapPoll s={s} reload={reload} />}

      {(live || s.stats?.can_upload) && <MatchesBlock s={s} />}

      <div className="col push" style={{ gap: 8 }}>
        <div className="grid2" style={{ gap: 8 }}>
          <Link to={`/g/${g.code}/poster`} className="btn btn-lime" style={{ fontSize: 14, minHeight: 56 }}>{$t('Афиша')}</Link>
          {onTeam
            ? <Link to={`/g/${g.code}/tactics`} className="btn btn-ink" style={{ fontSize: 13, padding: '0 10px', color: 'var(--white)' }}>{s.me?.is_captain ? $t('Тактика') : $t('Моя позиция')}</Link>
            : <a href={calendarUrl(s)} target="_blank" rel="noreferrer" className="btn" style={{ fontSize: 14 }}>{$t('Календарь')}</a>}
        </div>
        {onTeam && <a href={calendarUrl(s)} target="_blank" rel="noreferrer" className="btn-plain">{$t('Добавить в Google Календарь')}</a>}
        {s.me?.is_host && <Link to={`/g/${g.code}/score`} className="btn-plain filled">{live ? $t('Вести счёт') : $t('Начать игру и вести счёт')}</Link>}
      </div>
    </div>
  );
}
