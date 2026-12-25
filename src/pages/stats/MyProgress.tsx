// «Мой прогресс» в профиле (CS2): любая метрика статистики по вечерам. Видит только сам игрок.
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../lib/session';
import { Sheet } from '../../ui/kit';
import { IconArrow } from '../../ui/icons';
import { METRICS, QUICK, eveningSummary, type ProgressGame } from '../../lib/gameStats';
import { $t, plural } from '@shared/i18n.ts';

export default function MyProgress() {
  const { be, uid } = useSession();
  const [games, setGames] = useState<ProgressGame[] | null>(null);
  const [metric, setMetric] = useState('rating');
  const [all, setAll] = useState(false);
  const [on, setOn] = useState<number | null>(null);
  useEffect(() => { if (uid) be.rpc<ProgressGame[]>('get_my_progress').then(setGames).catch(() => setGames([])); }, [be, uid]);
  const points = useMemo(() => (games ?? []).map((g) => ({ g, s: eveningSummary(g) })), [games]);
  if (!games) return <div className="skeleton" style={{ height: 120 }} />;

  const m = METRICS.find((x) => x.id === metric) ?? METRICS[0];
  const vals = points.map((p) => m.get(p.s)).map((v) => (Number.isFinite(v) ? v : 0));
  const last = vals[vals.length - 1] ?? 0;
  const delta = vals.length > 1 ? last - vals[0] : 0;
  const quick = QUICK.map((id) => METRICS.find((x) => x.id === id)!).filter(Boolean);
  if (!quick.some((q) => q.id === m.id)) quick.push(m);

  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="section-title"><span>{$t('Мой прогресс')}</span><span className="win-chip" style={{ fontSize: 10 }}>{$t('ВИДИШЬ ТОЛЬКО ТЫ')}</span></div>
      {points.length === 0 ? (
        <span className="small muted" style={{ lineHeight: 1.45 }}>{$t('Появится после первой игры, где загрузят демку и отметят тебя в «Кто есть кто».')}</span>
      ) : (
        <>
          <div className="row wrap" style={{ gap: 6 }} role="group" aria-label={$t('Метрика')}>
            {quick.map((q) => <button key={q.id} className={`scope sm${q.id === m.id ? ' on' : ''}`} aria-pressed={q.id === m.id} onClick={() => setMetric(q.id)}>{q.name()}</button>)}
            <button className="scope sm dashed" onClick={() => setAll(true)}>{$t('все метрики')} <IconArrow size={12} /></button>
          </div>
          <div className="box col" style={{ gap: 6, padding: 16, borderRadius: 20 }}>
            <div className="row between" style={{ alignItems: 'baseline' }}>
              <span className="u9" style={{ fontSize: 34, lineHeight: 1 }}>{m.fmt(on !== null ? vals[on] : last)}</span>
              {vals.length > 1 && <span className="b small">{delta >= 0 ? '+' : '−'}{m.fmt(Math.abs(delta))} {$t('за {0} {1}', [vals.length, plural(vals.length, 'игру', 'игры', 'игр')])}</span>}
            </div>
            <span className="xs muted">{m.name()} · {$t('точка — один вечер, нажми, чтобы открыть игру')}</span>
            <Chart vals={vals} labels={points.map((p) => new Date(p.g.starts_at).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' }))}
              links={points.map((p) => `/g/${p.g.code}/stats`)} on={on} setOn={setOn} fmt={m.fmt} />
          </div>
        </>
      )}
      <Sheet open={all} onClose={() => setAll(false)} title={$t('Метрика')}>
        <div className="col" style={{ gap: 12 }}>
          {[...new Set(METRICS.map((x) => x.group()))].map((grp) => (
            <div key={grp} className="col" style={{ gap: 6 }}>
              <span className="u9" style={{ fontSize: 13 }}>{grp.toUpperCase()}</span>
              <div className="row wrap" style={{ gap: 6 }}>
                {METRICS.filter((x) => x.group() === grp).map((x) => (
                  <button key={x.id} className={`scope sm${x.id === m.id ? ' on' : ''}`} aria-pressed={x.id === m.id} onClick={() => { setMetric(x.id); setAll(false); }}>{x.name()}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </Sheet>
    </div>
  );
}

function Chart({ vals, labels, links, on, setOn, fmt }: { vals: number[]; labels: string[]; links: string[]; on: number | null; setOn: (i: number | null) => void; fmt: (v: number) => string }) {
  const W = 320, H = 150, L = 8, R = 8, T = 14, B = 26;
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || Math.abs(hi) || 1;
  const x = (i: number) => (vals.length < 2 ? W / 2 : L + (i * (W - L - R)) / (vals.length - 1));
  const y = (v: number) => T + (1 - (v - lo + span * 0.1) / (span * 1.2)) * (H - T - B);
  const step = Math.max(1, Math.ceil(vals.length / 8));
  return (
    <svg className="progress-chart" viewBox={`0 0 ${W} ${H}`} onMouseLeave={() => setOn(null)}>
      {[0.25, 0.5, 0.75].map((f) => <line key={f} x1={L} x2={W - R} y1={T + f * (H - T - B)} y2={T + f * (H - T - B)} className="grid" />)}
      <polyline points={vals.map((v, i) => `${x(i)},${y(v)}`).join(' ')} className="line" />
      {vals.map((v, i) => (
        <Link key={i} to={links[i]} aria-label={`${labels[i]}: ${fmt(v)}`} onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}>
          <rect x={x(i) - 14} y={0} width={28} height={H} fill="transparent" />
          <circle cx={x(i)} cy={y(v)} r={i === vals.length - 1 || on === i ? 6 : 4.5} className={i === vals.length - 1 ? 'last' : ''} />
        </Link>
      ))}
      {labels.map((l, i) => (i % step === 0 || i === labels.length - 1) && <text key={i} x={x(i)} y={H - 6} textAnchor="middle">{l}</text>)}
    </svg>
  );
}
