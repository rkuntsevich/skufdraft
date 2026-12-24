import { Link } from 'react-router-dom';
import { useSession } from '../lib/session';
import { Fan, LangSwitch } from '../ui/kit';
import { IconArrow } from '../ui/icons';
import { SPORT_NAMES, fmt } from '@shared/domain.ts';
import type { Player } from '@shared/types.ts';
import { $t } from '@shared/i18n.ts';

const SAMPLE: Player[] = [
  { id: '1', name: $t('Женя'), photo: '/home/reg1.webp', has_photo: true, xp: 6, tier: 0 },
  { id: '2', name: $t('Саша'), photo: '/home/reg2.webp', has_photo: true, xp: 31, tier: 1 },
  { id: '3', name: $t('Дима'), photo: '/home/reg3.webp', has_photo: true, xp: 86, tier: 2 },
  { id: '4', name: $t('Рома'), photo: '/home/reg4.webp', has_photo: true, xp: 132, tier: 3 },
];

const STATUS: Record<string, string> = {
  signup: $t('запись'), captains: $t('выборы капитанов'), draft: $t('драфт'), ready: $t('команды готовы'),
  live: $t('идёт игра'), finished: $t('сыграна'), cancelled: $t('отменена'),
};

export function Home() {
  const { uid, profile } = useSession();
  const upcoming = (profile?.games ?? []).filter((g) => !['finished', 'cancelled'].includes(g.status));
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return (
    <div className="page">
      <div className="row between">
        <span className="u9" style={{ fontSize: 18, letterSpacing: '-0.02em' }}>SKUFDRAFT</span>
        <span className="row" style={{ gap: 12 }}>
          <LangSwitch />
          {uid ? <Link to="/me" className="b" style={{ fontSize: 14 }}>{$t('Профиль')}</Link>
               : <Link to="/login?next=/me" className="b" style={{ fontSize: 14 }}>{$t('Войти')}</Link>}
        </span>
      </div>

      <h1 className="display" style={{ fontSize: 'clamp(30px, 10.2vw, 46px)', letterSpacing: '-0.05em', lineHeight: 0.92 }}>
        {$t('СОБЕРИ')}<br />{$t('КАТКУ')}<br /><span className="hl" style={{ whiteSpace: 'nowrap' }}>{$t('С ДРУЗЬЯМИ')}</span>
      </h1>

      <p className="lede" style={{ fontSize: 16 }}>
        {$t('Одна ссылка в чат — и дальше всё само: запись, выбор клуба, выборы капитанов, драфт, тактика и счёт.')}
      </p>

      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <Fan players={SAMPLE} cardW={104} height={180} />
      </div>

      <Link to={uid ? '/new' : '/login?next=/new'} className="btn btn-lime btn-big">
        {$t('Захостить игру')} <IconArrow size={22} />
      </Link>

      {uid && <Link to="/stats" className="btn-plain">{$t('Статистика матчей CS2')}</Link>}

      {upcoming.length > 0 && (
        <div className="col" style={{ gap: 0 }}>
          <div className="section-title"><span>{$t('Мои игры')}</span></div>
          {upcoming.map((g) => (
            <Link key={g.code} to={`/g/${g.code}`} className="list-row tall" style={{ textDecoration: 'none' }}>
              <span className="u" style={{ fontSize: 13, width: 70 }}>{fmt(g.starts_at, tz, 'short')}</span>
              <span className="col g4 grow min0" style={{ gap: 0 }}>
                <span className="b">{SPORT_NAMES[g.discipline] ?? 'CS2'} · {fmt(g.starts_at, tz, 'time')}{g.is_host ? $t(' · ты хост') : ''}</span>
                <span className="xs muted nowrap">{STATUS[g.status]} · {g.count_in}/{g.max_players}{g.place ? ` · ${g.place}` : ''}</span>
              </span>
              <IconArrow size={16} />
            </Link>
          ))}
        </div>
      )}

      <div className="grid4 push" style={{ borderTop: '3px solid var(--ink)', paddingTop: 10 }}>
        {[$t('Запись\nпо ссылке'), $t('Выборы\nкапитанов'), $t('Драфт\nи тактика'), $t('Счёт\nи опыт')].map((t, i) => (
          <div key={t} className="col g4">
            <span className="u9" style={{ fontSize: 13 }}>0{i + 1}</span>
            <span className="xs b" style={{ whiteSpace: 'pre-line', lineHeight: 1.25 }}>{t}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
