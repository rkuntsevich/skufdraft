import { useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { $t } from '@shared/i18n.ts';

export const pct = (v: number) => `${Math.round(v * 100)}%`;
export const f2 = (v: number) => v.toFixed(2);
export const f1 = (v: number) => v.toFixed(1);
export const int = (v: number) => String(Math.round(v));

// ── «Роза» на тёмной карточке: игрок — лайм с заливкой, сравнение — белый пунктир ──
export function Radar({ axes, values, other, label }: { axes: string[]; values: number[]; other?: number[] | null; label: string }) {
  const R = 92, cx = 170, cy = 136;
  const at = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
    return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v] as const;
  };
  const poly = (v: number[]) => v.map((x, i) => at(i, Math.max(0.02, x / 100)).map((c) => c.toFixed(1)).join(',')).join(' ');
  return (
    <svg className="radar" viewBox="0 0 340 254" role="img"
      aria-label={`${label}: ${axes.map((a, i) => `${a} ${values[i]}${other ? ` / ${other[i]}` : ''}`).join(', ')}`}>
      {[0.25, 0.5, 0.75, 1].map((v) => <polygon key={v} points={poly(axes.map(() => v * 100))} className="grid" />)}
      {axes.map((a, i) => { const [x, y] = at(i, 1); return <line key={a} x1={cx} y1={cy} x2={x} y2={y} className="grid" />; })}
      <polygon points={poly(values)} className="main" />
      {other && <polygon points={poly(other)} className="other" />}
      {values.map((v, i) => { const [x, y] = at(i, Math.max(0.02, v / 100)); return <circle key={i} cx={x} cy={y} r={4} className="dot" />; })}
      {axes.map((a, i) => {
        const [x, y] = at(i, 1.13);
        const anchor = Math.abs(x - cx) < 5 ? 'middle' : x > cx ? 'start' : 'end';
        const dy = y < cy - 60 ? -14 : y > cy + 40 ? 12 : -4;
        return (
          <text key={a} x={x} y={y + dy} textAnchor={anchor}>
            <tspan className="v">{values[i]}</tspan>{other && <tspan className="o" dx="5">/ {other[i]}</tspan>}
            <tspan x={x} dy="14" className="n">{a}</tspan>
          </text>
        );
      })}
    </svg>
  );
}

// ── Горизонтальные полосы: одна серия — один цвет, число у конца строки ──
export interface BarItem { key: string; name: ReactNode; value: number; text: string; note?: string; me?: boolean }
export function Bars({ items }: { items: BarItem[] }) {
  const max = Math.max(...items.map((i) => i.value), 0.0001);
  return (
    <div className="col" style={{ gap: 8 }}>
      {items.map((i) => (
        <div key={i.key} className="hbar" title={i.note}>
          <span className={`nowrap small ${i.me ? 'bb' : 'b'}`}>{i.name}</span>
          <span className="track"><span className={i.me ? 'me' : ''} style={{ width: `${Math.max(1.5, (i.value / max) * 100)}%` }} /></span>
          <span className="u" style={{ fontSize: 12, textAlign: 'right' }}>{i.text}</span>
          {i.note && <span className="xs muted note">{i.note}</span>}
        </div>
      ))}
    </div>
  );
}

// ── Рейтинг по матчам: линия, порог 1.00, подсказка по наведению и с клавиатуры ──
export interface TrendPoint { id: string; value: number; title: string; won: boolean }
export function Trend({ points }: { points: TrendPoint[] }) {
  const [on, setOn] = useState<number | null>(null);
  const W = 420, H = 150, L = 30, Rr = 40, T = 12, B = 14;
  const top = Math.max(2, Math.ceil(Math.max(...points.map((p) => p.value))));
  const x = (i: number) => (points.length < 2 ? (L + W - Rr) / 2 : L + (i * (W - L - Rr)) / (points.length - 1));
  const y = (v: number) => T + (1 - v / top) * (H - T - B);
  const cur = points[on ?? points.length - 1];
  return (
    <div className="col g6">
      <div className="row between xs" aria-live="polite"><span className="muted nowrap">{cur.title}</span>
        <span className="u" style={{ flex: 'none' }}>{f2(cur.value)} · {cur.won ? $t('победа') : $t('поражение')}</span></div>
      <svg className="trend" viewBox={`0 0 ${W} ${H}`} onMouseLeave={() => setOn(null)}>
        {[0, top].map((v) => <g key={v}><line x1={L} x2={W - Rr} y1={y(v)} y2={y(v)} className="grid" /><text x={L - 6} y={y(v) + 4} textAnchor="end">{v.toFixed(1)}</text></g>)}
        <line x1={L} x2={W - Rr} y1={y(1)} y2={y(1)} className="ref" /><text x={W - Rr + 5} y={y(1) + 4}>1.00</text>
        <polyline points={points.map((p, i) => `${x(i)},${y(p.value)}`).join(' ')} className="line" />
        {points.map((p, i) => (
          <Link key={p.id} to={`/stats/m/${p.id}`} aria-label={`${p.title}: ${f2(p.value)}, ${p.won ? $t('победа') : $t('поражение')}`}
            onMouseEnter={() => setOn(i)} onFocus={() => setOn(i)} onBlur={() => setOn(null)}>
            <rect x={x(i) - 12} y={0} width={24} height={H} fill="transparent" />
            <circle cx={x(i)} cy={y(p.value)} r={on === i ? 6.5 : 4.5} className={p.won ? 'won' : 'lost'} />
          </Link>
        ))}
      </svg>
      <div className="row xs muted" style={{ gap: 12 }}><span className="key won" />{$t('победа')}<span className="key lost" />{$t('поражение')}</div>
    </div>
  );
}

// ── Таблица: сортировка по клику на заголовок, лучшее значение — на лайме ──
export interface Col<T> { key: string; label: string; title: string; get: (r: T) => number; fmt?: (v: number) => string; low?: boolean }
export function StatTable<T>({ cols, rows, name, id, head, isMe, bestOf }: {
  cols: Col<T>[]; rows: T[]; name: (r: T) => ReactNode; id: (r: T) => string; head: ReactNode; isMe?: (r: T) => boolean; bestOf?: T[];
}) {
  const [sort, setSort] = useState<{ key: string; flip: boolean }>({ key: '', flip: false });
  const col = cols.find((c) => c.key === sort.key) ?? cols[0];
  const sorted = useMemo(() => {
    const dir = (col.low ? 1 : -1) * (sort.flip && col.key === sort.key ? -1 : 1);
    return [...rows].sort((a, b) => dir * (col.get(a) - col.get(b)));
  }, [rows, col, sort]);
  const best = cols.map((c) => { const v = (bestOf ?? rows).map(c.get); const m = c.low ? Math.min(...v) : Math.max(...v); return m > 0 || c.low ? m : NaN; });
  return (
    <div className="stat-scroll" tabIndex={0} role="region" aria-label={$t('Таблица, листается вбок')}>
      <table className="stat-table">
        <thead><tr>
          <th scope="col">{head}</th>
          {cols.map((c) => (
            <th key={c.key} scope="col" aria-sort={c === col ? ((c.low ? 1 : 0) !== (sort.flip && sort.key === c.key ? 1 : 0) ? 'ascending' : 'descending') : undefined}>
              <button title={c.title} className={c === col ? 'on' : ''} onClick={() => setSort({ key: c.key, flip: c === col ? !sort.flip : false })}>{c.label}</button>
            </th>
          ))}
        </tr></thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={id(r)} className={isMe?.(r) ? 'me' : ''}>
              <th scope="row">{name(r)}</th>
              {cols.map((c, i) => { const v = c.get(r); const f = c.fmt ?? int; return <td key={c.key}><span className={Number.isFinite(best[i]) && f(v) === f(best[i]) ? 'best' : ''}>{f(v)}</span></td>; })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
