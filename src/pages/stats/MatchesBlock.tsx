import { Link } from 'react-router-dom';
import type { GameState } from '@shared/types.ts';
import { mapName } from '@shared/domain.ts';
import { IconArrow, IconUpload } from '../../ui/icons';
import { rating } from '../../lib/stats';
import { f2, mvpOf, players } from '../../lib/gameStats';
import { useGameStats } from './useGameStats';
import { $t, plural } from '@shared/i18n.ts';

/** «Матчи вечера»: на итогах и на экране команд идущей игры. Только CS2, только состав и хост. */
export function MatchesBlock({ s }: { s: GameState }) {
  const g = s.game;
  const st = s.stats;
  if (g.discipline !== 'cs2' || !st || !(st.can_view || st.can_upload)) return null;
  const base = `/g/${g.code}`;
  const done = s.matches.filter((m) => m.finished).sort((a, b) => a.n - b.n);
  const demo = new Map(st.demos.map((d) => [d.match_id, d]));
  const withDemo = done.filter((m) => demo.has(m.id)).length;

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="section-title">
        <span>{$t('Матчи вечера')}</span>
        <span>{done.length ? $t('демки: {0} из {1}', [withDemo, done.length]) : $t('пока ни одного')}</span>
      </div>

      {done.length === 0 ? (
        st.can_upload && (
          <>
            <div className="box col" style={{ gap: 10, padding: 16, borderRadius: 18 }}>
              <span className="u9" style={{ fontSize: 15 }}>{$t('СЫГРАЛИ? ЗАГРУЗИ ДЕМКИ')}</span>
              <span className="small" style={{ lineHeight: 1.45, color: '#2E2E2E' }}>{$t('Выбери все демки вечера сразу. Мы сами создадим матчи: карту, счёт и победителя возьмём из демок, после того как ты отметишь, кто есть кто.')}</span>
              <Link to={`${base}/demos`} className="btn btn-lime cta" style={{ minHeight: 52, fontSize: 14 }}><IconUpload size={16} /> {$t('Загрузить демки')}</Link>
            </div>
            {s.me?.is_host && <Link to={`${base}/score`} className="btn-plain">{$t('Ввести счёт вручную')}</Link>}
            <span className="xs muted center" style={{ lineHeight: 1.45 }}>{$t('Демок нет — веди счёт по картам как раньше. Демку можно прикрепить к матчу и потом.')}</span>
          </>
        )
      ) : (
        <>
          {st.can_upload && <Link to={`${base}/demos`} className="btn btn-lime cta" style={{ minHeight: 52, fontSize: 14 }}><IconUpload size={16} /> {$t('Загрузить все демки разом')}</Link>}
          <div className="col" style={{ gap: 0 }}>
            {done.map((m) => {
              const d = demo.get(m.id);
              return (
                <div key={m.id} className="row" style={{ gap: 10, minHeight: 60, borderBottom: '1px solid var(--line)' }}>
                  <span className="u9" style={{ width: 54, fontSize: 16, flex: 'none' }}>{m.score_a}:{m.score_b}</span>
                  <span className="col grow min0" style={{ gap: 0, lineHeight: 1.25 }}>
                    <span className="b nowrap" style={{ fontSize: 15 }}>{$t('Матч {0} · {1}', [m.n, mapName(m.map)])}</span>
                    <span className="xs muted nowrap">{d ? (d.by_name ? $t('демка загружена · {0}', [d.by_name]) : $t('демка загружена')) : $t('демки нет')}</span>
                  </span>
                  {d && st.can_view && <Link to={`${base}/stats?m=${m.n}`} className="btn-plain filled" style={{ minHeight: 40, padding: '0 14px', fontSize: 13 }}>{$t('Статистика')}</Link>}
                  {!d && st.can_upload && <Link to={`${base}/demos/${m.id}`} className="btn-plain lime" style={{ minHeight: 40, padding: '0 12px', fontSize: 13, gap: 6 }}><IconUpload size={14} /> {$t('Загрузить')}</Link>}
                </div>
              );
            })}
          </div>
          {withDemo > 0 && st.can_view && <Mvp s={s} />}
          <span className="xs muted" style={{ lineHeight: 1.45 }}>{$t('Загружать демки могут хост и те, кому он разрешил в панели хоста. Смотреть статистику — все, кто играл.')}</span>
          {s.me?.is_host && <Link to={`${base}/host#demos`} className="btn-plain">{$t('Кто ещё может загружать демки')}</Link>}
        </>
      )}
    </div>
  );
}

function Mvp({ s }: { s: GameState }) {
  const { data } = useGameStats(s.game.id, s.game.rev);
  if (!data || !data.matches.length) return <div className="skeleton" style={{ height: 76, borderRadius: 18 }} />;
  const best = mvpOf(players(data.matches, data.people).values());
  if (!best) return null;
  return (
    <Link to={`/g/${s.game.code}/stats`} className="box row" style={{ gap: 12, padding: '12px 14px', borderRadius: 18, textDecoration: 'none', color: 'var(--ink)' }}>
      <span className="chip" style={{ background: 'var(--lime)', border: '2px solid var(--ink)', fontWeight: 900, flex: 'none' }}>MVP</span>
      <span className="col grow min0" style={{ gap: 0, lineHeight: 1.25 }}>
        <span className="b nowrap">{best.name} · {f2(rating(best.all))}</span>
        <span className="xs muted">{data.matches.length <= 2
          ? $t('по загруженным демкам: {0}', [data.matches.map((m) => `${m.n} · ${mapName(m.map)}`).join(', ')])
          : $t('по загруженным демкам: {0} {1}', [data.matches.length, plural(data.matches.length, 'матч', 'матча', 'матчей')])}</span>
      </span>
      <span className="b small row nowrap" style={{ gap: 4, flex: 'none' }}>{$t('Вся статистика')} <IconArrow size={14} /></span>
    </Link>
  );
}
