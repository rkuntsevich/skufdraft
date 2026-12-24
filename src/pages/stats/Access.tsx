import { useCallback, useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAction, useSession } from '../../lib/session';
import { Avatar, Loading, TopBar } from '../../ui/kit';
import { withNick, type StatsRole } from '../../lib/stats';
import { day } from './useStats';
import { $err, $t } from '@shared/i18n.ts';

interface Person { id: string; name: string; photo: string | null; tier: number; email: string | null; joined: string; nick: string | null; role: StatsRole }

/** Владелец решает, кто может загружать статистику. Список — все, кто хоть раз вошёл на сайт. */
export function Access() {
  const { be, uid } = useSession();
  const [list, setList] = useState<Person[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    try { setList(await be.rpc<Person[]>('get_stats_access')); setError(null); }
    catch (e) { setList(null); setError($err(e instanceof Error ? e.message : String(e))); }
  }, [be]);
  useEffect(() => { if (uid) void load(); }, [load, uid]);
  const { run, busy } = useAction(load);
  if (!uid) return <Navigate to="/login?next=/stats/access" replace />;
  if (error) return <div className="page"><TopBar back="/stats" /><p className="lede">{error}</p></div>;
  if (!list) return <Loading />;
  const find = q.trim().toLowerCase();
  const shown = list.filter((p) => `${p.name} ${p.nick ?? ''} ${p.email ?? ''}`.toLowerCase().includes(find));

  return (
    <div className="page">
      <TopBar back="/stats" title={$t('CS2 · статистика')} />
      <h1 className="display d-l">{$t('КТО МОЖЕТ ЗАГРУЖАТЬ')}</h1>
      <p className="lede small">{$t('Смотрят статистику все, кто вошёл. Здесь ты решаешь, кто ещё добавляет матчи и связывает игроков. Нет человека в списке — пусть сначала войдёт на сайт.')}</p>
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={$t('Имя, ник или почта')} aria-label={$t('Найти человека')} />
      <div className="col" style={{ gap: 0 }}>
        {shown.map((p) => {
          const name = withNick(p.name, p.nick ?? undefined);
          return (
            <div key={p.id} className="list-row tall">
              <Avatar p={p} size={40} />
              <span className="col grow min0" style={{ gap: 0 }}>
                <span className="b nowrap">{name}</span>
                <span className="xs muted nowrap">{p.email ?? $t('на сайте с {0}', [day(p.joined)])}</span>
              </span>
              {p.role === 'owner' ? <span className="chip ink">{$t('владелец')}</span> : (
                <span className="lang-switch role-switch" role="group" aria-label={$t('Права: {0}', [name])}>
                  {([[false, $t('Смотрит')], [true, $t('Загружает')]] as const).map(([on, label]) => {
                    const cur = (p.role === 'uploader') === on;
                    return <button key={label} type="button" className={cur ? 'on' : ''} aria-pressed={cur} disabled={busy} onClick={() => { if (!cur) void run('set_stats_uploader', { p_user: p.id, p_on: on }, $t('Сохранено')); }}>{label}</button>;
                  })}
                </span>
              )}
            </div>
          );
        })}
        {shown.length === 0 && <p className="small muted">{$t('Никого не нашли.')}</p>}
      </div>
    </div>
  );
}
