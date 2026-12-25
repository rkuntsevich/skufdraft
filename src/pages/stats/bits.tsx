import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import type { GameState } from '@shared/types.ts';
import { fmt } from '@shared/domain.ts';
import type { RoundInfo } from '../../lib/statsTypes';
import { matchLabel, type GMatch, type Rank } from '../../lib/gameStats';
import { IconBack } from '../../ui/icons';
import { $t } from '@shared/i18n.ts';

export const dayShort = (s: GameState) => fmt(s.game.starts_at, s.game.tz, 'short').toUpperCase();

/** Заголовок экранов статистики: кикер, стрелка назад и большой заголовок. */
export function StatsHead({ kicker, right, back, title, score }: { kicker: string; right?: ReactNode; back: string; title: ReactNode; score?: string }) {
  return (
    <>
      <div className="row between kicker"><span>{kicker}</span>{right && <span>{right}</span>}</div>
      <div className="row" style={{ gap: 10, alignItems: 'center' }}>
        <Link to={back} className="icon-btn" aria-label={$t('Назад')} style={{ flex: 'none' }}><IconBack /></Link>
        <h1 className="display grow min0" style={{ fontSize: 30, letterSpacing: '-0.045em', margin: 0, overflowWrap: 'anywhere' }}>{title}</h1>
        {score && <span className="u9" style={{ fontSize: 40, lineHeight: 1, letterSpacing: '-0.05em', flex: 'none' }}>{score}</span>}
      </div>
    </>
  );
}

/** «Весь вечер / 1 · Mirage 13:9 / …» */
export function Scope({ matches, cur, onPick }: { matches: GMatch[]; cur: number | null; onPick: (n: number | null) => void }) {
  return (
    <div className="row wrap" style={{ gap: 6 }} role="group" aria-label={$t('Матч')}>
      <button className={`scope${cur === null ? ' on' : ''}`} aria-pressed={cur === null} onClick={() => onPick(null)}>{$t('Весь вечер')}</button>
      {matches.map((m) => (
        <button key={m.id} className={`scope${cur === m.n ? ' on' : ''}`} aria-pressed={cur === m.n} onClick={() => onPick(m.n)}>{matchLabel(m)}</button>
      ))}
    </div>
  );
}

/** Таблица номинации: все игроки, у кого есть значение; первое место — «ПОБЕДИТЕЛЬ». */
export function RankTable({ r }: { r: Rank }) {
  return (
    <section className="col" style={{ gap: 0 }}>
      <div className="row between rank-head">
        <span className="u9" style={{ fontSize: 13 }}>{r.title.toUpperCase()}</span>
        <span className="xs muted" style={{ textAlign: 'right', maxWidth: '55%' }}>{r.note}</span>
      </div>
      {r.rows.length === 0 && <div className="small muted" style={{ padding: '8px 0' }}>{$t('Никто. Подозрительно.')}</div>}
      {r.rows.map((x, i) => (
        <div key={x.key} className={`rank-row${i === 0 ? ' win' : ''}`}>
          <span className="u9" style={{ width: 18, fontSize: 13 }}>{i + 1}</span>
          <span className="col grow min0" style={{ gap: 0 }}>
            <span className="row" style={{ gap: 6 }}><span className="b nowrap">{x.name}</span>{i === 0 && <span className="win-chip">{$t('ПОБЕДИТЕЛЬ')}</span>}</span>
            {x.sub && <span className="xs muted nowrap">{x.sub}</span>}
          </span>
          <span className="u" style={{ fontSize: 14, textAlign: 'right', flex: 'none' }}>{x.value}</span>
        </div>
      ))}
    </section>
  );
}

const WHY: Record<string, string> = { 1: 'Б', 7: 'Д', 12: 'В' };
/** Ход раундов: цвет — какая сторона выиграла (T / CT), буква — чем закончился. */
export function Rounds({ rounds, teamA, teamB }: { rounds: RoundInfo[]; teamA: string; teamB: string }) {
  const why = (r: RoundInfo) => ({ 1: $t('взрыв бомбы'), 7: $t('бомба обезврежена'), 8: $t('все террористы убиты'), 9: $t('весь спецназ убит'), 12: $t('время вышло') } as Record<string, string>)[r.why] ?? '';
  return (
    <div className="col" style={{ gap: 8 }}>
      <div className="section-title"><span>{$t('Ход раундов')}</span><span>{rounds.length > 12 ? $t('перерыв после 12-го') : ''}</span></div>
      <div className="rounds2">
        {rounds.map((r, i) => {
          const text = $t('Раунд {0}: {1} ({2}), {3}, выжило {4}', [i + 1, r.by === 'a' ? teamA : teamB, r.w.toUpperCase(), why(r), r.alive]);
          return <span key={i} className={`${r.w}${i === 12 ? ' half' : ''}`} title={text} role="img" aria-label={text}>{WHY[r.why] ?? ''}</span>;
        })}
      </div>
      <div className="row wrap xs b" style={{ gap: '4px 12px', color: '#2E2E2E' }}>
        <span className="row" style={{ gap: 4 }}><span className="rk t" />{$t('выиграли T')}</span>
        <span className="row" style={{ gap: 4 }}><span className="rk ct" />{$t('выиграли CT')}</span>
        <span><b>Б</b> {$t('взрыв бомбы')}</span><span><b>Д</b> {$t('бомба обезврежена')}</span><span><b>В</b> {$t('время вышло')}</span>
        <span className="muted">{$t('пусто — все убиты')}</span>
      </div>
    </div>
  );
}

export function Pills<T extends string>({ items, cur, onPick, label }: { items: readonly (readonly [T, string])[]; cur: T; onPick: (v: T) => void; label: string }) {
  return (
    <div className="row wrap" style={{ gap: 6 }} role="group" aria-label={label}>
      {items.map(([id, name]) => <button key={id} className={`scope sm${cur === id ? ' on' : ''}`} aria-pressed={cur === id} onClick={() => onPick(id)}>{name}</button>)}
    </div>
  );
}
