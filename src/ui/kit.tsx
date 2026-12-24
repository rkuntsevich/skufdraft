import { useEffect, type CSSProperties, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { Player } from '@shared/types.ts';
import { TIER_NAMES, posShort } from '@shared/domain.ts';
import { initials, isPhotoCutout } from '../lib/util';
import { IconBack, IconCheck, IconClose } from './icons';
import { $t, LANGS, getLang, type Lang } from '@shared/i18n.ts';
import { switchLang } from '../lib/lang';

// ── Карточка игрока как в FUT: опыт, уровень, портрет, имя ──
export function PlayerCard({
  p, w = 92, h, nameBar = false, ring = false, style,
}: { p: Player; w?: number; h?: number; nameBar?: boolean; ring?: boolean; style?: CSSProperties; showTier?: boolean }) {
  const height = h ?? Math.round(w * 1.37);
  const xpSize = w < 64 ? 12 : Math.max(14, Math.round(w * 0.22));
  const mini = w < 64; // фишка на тактике: только опыт, фото и имя
  const pos = mini ? null : posShort(p.pos);
  const cut = p.has_photo && !!p.photo && isPhotoCutout(p.photo);
  // Имя — на плашке тёмного оттенка цвета карточки (вариант «E»); у карточек покрупнее плашка чуть больше.
  const pill = mini ? 7 : nameBar ? Math.max(8, Math.round(w * 0.09)) : Math.max(8, Math.round(w * 0.085));
  return (
    <div className={`pcard tier-bg-${p.tier}${ring ? ' ring' : ''}`}
      style={{ width: w, height, '--cw': `${w}px`, '--ch': `${height}px`, ...style } as CSSProperties}>
      <span className="xp" data-t={p.xp} style={{ fontSize: xpSize, '--ox': '9px', '--oy': '7px' } as CSSProperties}>{p.xp}</span>
      {pos && <span className="ps" data-t={pos} style={{ top: Math.round(7 + xpSize * 1.05), fontSize: Math.max(7, Math.round(w * 0.075)), '--ox': '9px', '--oy': `${Math.round(7 + xpSize * 1.05)}px` } as CSSProperties}>{pos}</span>}
      {p.guest && <span className="gb" style={{ fontSize: Math.max(8, Math.round(w * 0.1)) }} title={$t('Гость')}>+1</span>}
      {p.photo ? (
        <div className={`portrait${cut ? ' cut' : ''}`}>
          <img src={p.photo} alt="" className={cut ? 'cutout' : ''} loading="lazy" />
        </div>
      ) : (
        <span className="initials" style={{ width: w * 0.42, height: w * 0.42, fontSize: Math.max(mini ? 8 : 10, w * 0.13), top: mini ? '52%' : undefined }}>
          {initials(p.name)}
        </span>
      )}
      <span className="shade" />
      <span className="nm" style={{ fontSize: pill, bottom: Math.max(4, Math.round(w * 0.06)), padding: mini ? '1px 5px' : `${Math.round(pill * 0.35)}px ${Math.round(pill * 1.05)}px`, maxWidth: mini ? '94%' : undefined }}>
        {p.name}
      </span>
    </div>
  );
}

export function Avatar({ p, size = 32 }: { p: Pick<Player, 'name' | 'photo' | 'tier'>; size?: number }) {
  return (
    <span className={`avatar tier-bg-${p.tier}`} style={{ width: size, height: size, fontSize: Math.max(9, size * 0.32) }}>
      {p.photo ? <img src={p.photo} alt="" loading="lazy" /> : initials(p.name)}
    </span>
  );
}

export const TierDot = ({ tier }: { tier: number }) => <span className={`tier-dot t${tier}`} aria-label={TIER_NAMES[tier]} />;

export function Fan({ players, cardW = 92, height = 150, max = 4 }: { players: Player[]; cardW?: number; height?: number; max?: number }) {
  const list = players.slice(0, max);
  const step = Math.min(cardW * 0.5, 46);
  const rots = [-8, -2, 5, 11, 15];
  return (
    <div className="fan" style={{ height, width: cardW + step * Math.max(0, list.length - 1) }} aria-hidden="true">
      {list.map((p, i) => (
        <PlayerCard key={p.id} p={p} w={cardW} style={{ left: i * step, top: [14, 4, 10, 20, 26][i], transform: `rotate(${rots[i]}deg)` }} />
      ))}
    </div>
  );
}

export function TopBar({ back, title, right }: { back?: string | boolean; title?: ReactNode; right?: ReactNode }) {
  const nav = useNavigate();
  return (
    <div className="row between" style={{ minHeight: 44 }}>
      {back ? (
        typeof back === 'string'
          ? <Link to={back} className="icon-btn" aria-label={$t('Назад')}><IconBack /></Link>
          : <button className="icon-btn" aria-label={$t('Назад')} onClick={() => nav(-1)}><IconBack /></button>
      ) : <span style={{ width: 44 }} />}
      {title && <span className="kicker center nowrap" style={{ flex: 1 }}>{title}</span>}
      {right ?? <span style={{ width: 44 }} />}
    </div>
  );
}

export function Segments({ total, done, style }: { total: number; done: number; style?: CSSProperties }) {
  return (
    <div className="segments" style={{ gridTemplateColumns: `repeat(${total}, minmax(0, 1fr))`, ...style }}>
      {Array.from({ length: total }, (_, i) => <span key={i} className={i < done ? 'on' : ''} />)}
    </div>
  );
}

export function Toggle({ on, onChange, title, sub }: { on: boolean; onChange: (v: boolean) => void; title: string; sub?: string }) {
  return (
    <button type="button" className="toggle-row" role="switch" aria-checked={on} onClick={() => onChange(!on)}>
      <span className={`toggle${on ? ' on' : ''}`} />
      <span className="col g4" style={{ gap: 0 }}>
        <span className="b" style={{ fontSize: 15 }}>{title}</span>
        {sub && <span className="small muted">{sub}</span>}
      </span>
    </button>
  );
}

export const Check = ({ on }: { on: boolean }) => <span className={`check${on ? ' on' : ''}`}>{on && <IconCheck size={13} />}</span>;
export const Radio = ({ on }: { on: boolean }) => <span className={`radio${on ? ' on' : ''}`} />;

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <div className="grab" />
        {title && (
          <div className="row between" style={{ alignItems: 'flex-start' }}>
            <h2 className="display d-m" style={{ fontSize: 26 }}>{title}</h2>
            <button className="icon-btn" aria-label={$t('Закрыть')} onClick={onClose}><IconClose size={16} /></button>
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

export function Loading() {
  return (
    <div className="page" aria-busy="true">
      <div className="skeleton" style={{ height: 44, width: '60%' }} />
      <div className="skeleton" style={{ height: 120 }} />
      <div className="skeleton" style={{ height: 160 }} />
      <div className="skeleton" style={{ height: 64, marginTop: 'auto' }} />
    </div>
  );
}

export function NotFound({ text = $t('Такой игры нет') }: { text?: string }) {
  return (
    <div className="page">
      <TopBar back="/" />
      <h1 className="display d-xl">{text.toUpperCase()}</h1>
      <p className="lede">{$t('Проверь ссылку — возможно, в ней опечатка.')}</p>
      <Link to="/" className="btn btn-lime push">{$t('На главную')}</Link>
    </div>
  );
}

export const Stage = ({ steps, current }: { steps: string[]; current: number }) => (
  <div className="grid4" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))`, gap: 4 }}>
    {steps.map((s, i) => (
      <span key={s} className="center" style={{
        minHeight: 30, borderRadius: 15, fontSize: 11, display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontWeight: i === current ? 800 : 700,
        background: i === current ? 'var(--ink)' : 'transparent',
        color: i === current ? 'var(--lime)' : i < current ? 'var(--ink)' : 'var(--muted)',
        border: i === current ? '0' : `2px solid ${i < current ? 'var(--ink)' : '#ABABA7'}`,
      }}>{s}</span>
    ))}
  </div>
);

/** RU / PL. value+onChange — для языка игры; без них — язык сайта (страница перезагрузится). */
export function LangSwitch({ value, onChange, disabled }: { value?: Lang; onChange?: (l: Lang) => void; disabled?: boolean }) {
  const cur = value ?? getLang();
  return (
    <span className="lang-switch" role="group" aria-label="Język / Язык">
      {LANGS.map((l) => (
        <button key={l.id} type="button" className={cur === l.id ? 'on' : ''} aria-pressed={cur === l.id} title={l.name} disabled={disabled}
          onClick={() => { if (cur !== l.id) (onChange ?? switchLang)(l.id); }}>{l.short}</button>
      ))}
    </span>
  );
}
