import { lazy, Suspense, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useSession, useToast } from '../lib/session';
import { LangSwitch, PlayerCard } from '../ui/kit';
import { PhotoSheet } from '../ui/PhotoSheet';
import { IconArrow, IconPencil } from '../ui/icons';
import { POSITIONS, SPORT_NAMES, TIER_MIN, TIER_NAMES_GEN, fmt, forSport } from '@shared/domain.ts';
import type { Position, Sport } from '@shared/types.ts';
import { tgUserLink } from '../lib/util';
import type { DemoBackend } from '../demo/demoBackend';
import { $t } from '@shared/i18n.ts';

const MyProgress = lazy(() => import('./stats/MyProgress'));

const STATUS: Record<string, string> = {
  signup: $t('запись'), captains: $t('капитаны'), draft: $t('драфт'), ready: $t('команды готовы'),
  live: $t('идёт'), finished: $t('сыграна'), cancelled: $t('отменена'),
};

export function Profile() {
  const { be, uid, profile, refreshProfile } = useSession();
  const toast = useToast();
  const nav = useNavigate();
  const [photo, setPhoto] = useState(false);
  const [editName, setEditName] = useState<string | null>(null);
  const [sport, setSport] = useState<Sport>('cs2');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  if (!uid) return <Navigate to="/login?next=/me" replace />;
  if (!profile) return <div className="page"><div className="skeleton" style={{ height: 200 }} /></div>;

  const card = forSport(profile, sport);
  const stats = sport === 'football' ? profile.stats_fb : profile.stats;
  const next = card.tier < 3 ? TIER_MIN[card.tier + 1] : null;
  const prev = TIER_MIN[card.tier];
  const progress = next ? Math.round(((card.xp - prev) / (next - prev)) * 100) : 100;
  const history = profile.history.filter((h) => (h.discipline ?? 'cs2') === sport);

  async function savePositions(v: Position[]) {
    try { await be.rpc('set_positions', { p_positions: v }); await refreshProfile(); }
    catch (e) { toast(e instanceof Error ? e.message : String(e), true); }
  }
  function togglePos(id: Position) {
    const cur = profile!.positions ?? [];
    void savePositions(cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 2 ? [cur[1], id] : [...cur, id]);
  }

  async function saveName() {
    if (editName === null) return;
    await be.rpc('update_profile', { p_name: editName });
    await refreshProfile();
    setEditName(null);
  }

  async function connectTg() {
    if (be.demo) {
      await (be as unknown as DemoBackend).linkTelegramUser();
      await refreshProfile();
      toast($t('Демо: личка подключена'));
      return;
    }
    window.open(tgUserLink(profile!.tg_token), '_blank');
  }

  return (
    <div className="page">
      <div className="row between">
        <Link to="/" className="u9" style={{ fontSize: 18, textDecoration: 'none' }}>SKUFDRAFT</Link>
        <span className="b" style={{ fontSize: 14 }}>{$t('Профиль')}</span>
      </div>

      <div className="seg-switch">
        <button className={sport === 'cs2' ? 'on' : ''} onClick={() => setSport('cs2')}>CS2</button>
        <button className={sport === 'football' ? 'on' : ''} onClick={() => setSport('football')}>{$t('Футбол')}</button>
      </div>

      <button onClick={() => setPhoto(true)} aria-label={$t('Сменить фото')} style={{ border: 0, padding: 0, background: 'none', alignSelf: 'center' }}>
        <PlayerCard key={sport} p={card} w={190} nameBar />
      </button>


      <div className="grid4" style={{ gap: 8 }}>
        {([[$t('игр'), stats.games], [$t('матчей'), stats.matches], [$t('побед'), stats.wins], sport === 'football' ? [$t('ничьих'), stats.draws ?? 0] : [$t('поражений'), stats.losses]] as const).map(([k, v]) => (
          <div key={k}><div className="u9" style={{ fontSize: 24 }}>{v}</div><div className="xs b muted" style={{ fontWeight: 600 }}>{k}</div></div>
        ))}
      </div>
      <div className="col g6">
        <div className="row between xs b"><span>{next ? $t('до {0}', [TIER_NAMES_GEN[card.tier + 1]]) : $t('высший уровень')}</span>{next && <span>{$t('ещё')} {next - card.xp}</span>}</div>
        <div className="bar"><span style={{ width: `${progress}%` }} /></div>
      </div>

      {sport === 'cs2' && <Suspense fallback={null}><MyProgress /></Suspense>}

      {profile.games.some((g) => !['finished', 'cancelled'].includes(g.status)) && (
        <div className="col" style={{ gap: 0 }}>
          <div className="section-title"><span>{$t('Ближайшие игры')}</span></div>
          {profile.games.filter((g) => !['finished', 'cancelled'].includes(g.status)).map((g) => (
            <Link key={g.code} to={`/g/${g.code}`} className="list-row tall" style={{ textDecoration: 'none' }}>
              <span className="label" style={{ width: 48 }}>{fmt(g.starts_at, tz, 'short')}</span>
              <span className="grow b">{SPORT_NAMES[g.discipline] ?? 'CS2'} · {fmt(g.starts_at, tz, 'time')}{g.is_host ? $t(' · хост') : ''}</span>
              <span className="chip soft">{STATUS[g.status]}</span>
              <IconArrow size={14} />
            </Link>
          ))}
        </div>
      )}

      <div className="col" style={{ gap: 0 }}>
        <div className="section-title"><span>{$t('История')}</span></div>
        {history.length === 0 && <div className="small muted" style={{ padding: '12px 0' }}>{$t('Пока ни одной сыгранной игры.')}</div>}
        {history.slice(0, 8).map((h) => (
          <Link key={h.code} to={`/g/${h.code}`} className="list-row tall" style={{ textDecoration: 'none' }}>
            <span className="label" style={{ width: 48 }}>{fmt(h.starts_at, tz, 'short')}</span>
            <span className="grow" style={{ fontWeight: h.won > h.lost ? 700 : 600, color: h.won > h.lost ? 'var(--ink)' : '#2E2E2E' }}>
              {h.won > h.lost ? $t('Победа') : h.won === h.lost ? $t('Ничья') : $t('Поражение')} {h.won}:{h.lost}{h.drawn ? $t(' · ничьих {0}', [h.drawn]) : ''}{h.team_name ? ` · ${h.team_name}` : ''}
            </span>
            <span className="u9" style={{ fontSize: 14, color: h.delta >= 0 ? 'var(--ink)' : 'var(--muted)' }}>{h.delta >= 0 ? `+${h.delta}` : `−${-h.delta}`}</span>
          </Link>
        ))}
      </div>

      <div className="col" style={{ gap: 0 }}>
        <div className="section-title"><span>{$t('Настройки')}</span></div>
        <div className="list-row tall">
          {editName === null ? (
            <>
              <span className="col grow" style={{ gap: 0 }}><span className="b">{$t('Имя на карточке')}</span><span className="xs muted">{profile.name}</span></span>
              <button className="icon-btn ghost" aria-label={$t('Изменить имя')} onClick={() => setEditName(profile.name)}><IconPencil /></button>
            </>
          ) : (
            <form className="row grow" onSubmit={(e) => { e.preventDefault(); void saveName(); }} style={{ padding: '6px 0' }}>
              <input className="input" style={{ minHeight: 44 }} maxLength={24} autoFocus value={editName} onChange={(e) => setEditName(e.target.value)} aria-label={$t('Имя')} />
              <button className="btn-plain filled" type="submit">OK</button>
            </form>
          )}
        </div>
        <div className="col" style={{ gap: 8, padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
          <div className="row between" style={{ alignItems: 'baseline' }}>
            <span className="b">{$t('Позиция в футболе')}</span>
            <span className="xs muted">{$t('подсказка капитанам · до двух')}</span>
          </div>
          <div className="pill-row" role="group" aria-label={$t('Позиции в футболе')}>
            {POSITIONS.map((p) => {
              const on = (profile.positions ?? []).includes(p.id);
              return <button key={p.id} className={`pill${on ? ' on' : ''}`} style={{ minHeight: 36, padding: '0 12px', fontFamily: 'var(--display)', fontSize: 11 }} aria-pressed={on} title={p.name} onClick={() => togglePos(p.id)}>{p.short}</button>;
            })}
          </div>
        </div>
        <div className="list-row tall">
          <span className="grow b">{$t('Язык сайта')}</span>
          <LangSwitch />
        </div>
        <div className="list-row tall">
          <span className="col grow" style={{ gap: 0 }}><span className="b">{$t('Фото на карточке')}</span><span className="xs muted">{$t('лучше без фона')}</span></span>
          <button className="btn-text" style={{ textDecoration: 'none' }} onClick={() => setPhoto(true)}>{(sport === 'football' ? profile.has_photo_fb : profile.has_photo) ? $t('Сменить') : $t('Загрузить')}</button>
        </div>
        <div className="list-row tall">
          <span className="col grow" style={{ gap: 0 }}><span className="b">{$t('Telegram в личку')}</span><span className="xs muted">{$t('«твой ход», «освободилось место»')}</span></span>
          {profile.tg_linked
            ? <span className="chip">{$t('подключён')}</span>
            : <button className="btn-plain lime" style={{ minHeight: 40 }} onClick={connectTg}>{$t('Подключить')}</button>}
        </div>
        <div className="list-row tall">
          <span className="grow b">{be.demo ? $t('Демо-аккаунт') : $t('Аккаунт Google')}</span>
          <button className="btn-text" onClick={async () => { await be.signOut(); nav('/'); }}>{$t('Выйти')}</button>
        </div>
      </div>

      <PhotoSheet open={photo} onClose={() => setPhoto(false)} sport={sport} />
    </div>
  );
}
