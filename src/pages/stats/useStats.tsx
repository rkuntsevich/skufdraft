import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSession } from '../../lib/session';
import { Radar } from '../../ui/charts';
import { AXES, groupWeapons, radar, role, summarize, type StatsData, type Summary } from '../../lib/stats';
import { $err, $t, locale } from '@shared/i18n.ts';

let cache: { uid: string; data: StatsData } | null = null;

export function useStats() {
  const { be, uid } = useSession();
  const [data, setData] = useState<StatsData | null>(cache && cache.uid === uid ? cache.data : null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!uid) return;
    try {
      const d = await be.rpc<StatsData>('get_stats');
      cache = { uid, data: d };
      setData(d); setError(null);
    } catch (e) { setError($err(e instanceof Error ? e.message : String(e))); }
  }, [be, uid]);
  useEffect(() => { setData(cache && cache.uid === uid ? cache.data : null); void reload(); }, [reload, uid]);

  const calc = useMemo(() => {
    const players = data ? summarize(data.matches, data.people) : new Map<string, Summary>();
    return { players, weapons: groupWeapons(players.values()) };
  }, [data]);
  return { data, error, reload, ...calc };
}

export const day = (iso: string) => new Date(iso).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });

export const PlayerLink = ({ s }: { s: Pick<Summary, 'steam' | 'name'> }) => <Link to={`/stats/p/${s.steam}`} style={{ textDecoration: 'none' }}>{s.name}</Link>;

/** «Роза» с прозвищем. С кем сравнить — выбирается из списка. */
export function RadarCard({ s, others, vs, onVs }: { s: Pick<Summary, 'steam' | 'name' | 'all' | 'f' | 'w'>; others: Pick<Summary, 'steam' | 'name' | 'all' | 'f'>[]; vs: string; onVs: (steam: string) => void }) {
  const o = others.find((x) => x.steam === vs && x.steam !== s.steam);
  return (
    <div className="dark col" style={{ gap: 8, padding: 16 }}>
      <div className="col" style={{ gap: 2 }}>
        <span className="u9" style={{ fontSize: 20, overflowWrap: 'anywhere' }}>{s.name}</span>
        <span className="u" style={{ fontSize: 12, color: 'var(--lime)', textTransform: 'uppercase' }}>{role(s.w, s.all, s.f)}</span>
      </div>
      <Radar label={o ? `${s.name} / ${o.name}` : s.name} axes={AXES.map((a) => a.name())} values={radar(s.all, s.f)} other={o && radar(o.all, o.f)} />
      <label className="row small" style={{ gap: 8 }}>
        <span className="key dashed-key" />{$t('Сравнить с')}
        <select className="input dark-select" value={o ? vs : ''} onChange={(e) => onVs(e.target.value)}>
          <option value="">{$t('ни с кем')}</option>
          {others.filter((x) => x.steam !== s.steam).map((x) => <option key={x.steam} value={x.steam}>{x.name}</option>)}
        </select>
      </label>
      <details className="xs muted">
        <summary>{$t('Как считается')}</summary>
        {AXES.map((a) => <div key={a.id}><b>{a.name()}</b> — {a.hint()}</div>)}
      </details>
    </div>
  );
}
