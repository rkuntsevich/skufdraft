import { useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { toPng } from 'html-to-image';
import type { GameState, GamePlayer, Team } from '@shared/types.ts';
import { fmt, mapName, modeLabel, placeLabel, teamName, teamPlayers } from '@shared/domain.ts';
import { useGame, useToast } from '../../lib/session';
import { Loading, NotFound, TopBar } from '../../ui/kit';
import { IconDownload, IconShare } from '../../ui/icons';
import { $t } from '@shared/i18n.ts';

// Цвета уровней карточки: светлый (тень, луч), основной и тёмный (плашка с именем).
const TIER = [
  { light: '#FF9F55', base: '#C9864F', deep: '#8A5629' },
  { light: '#F1F5F8', base: '#AEB7BF', deep: '#5F6B74' },
  { light: '#FFD23A', base: '#E9C04A', deep: '#7E5F0F' },
  { light: '#D9C8FF', base: '#B9A6EE', deep: '#4A3C8C' },
];
const SHADOW = 5; // толщина жёсткой цветной тени, px
const unb = 'Unbounded, sans-serif';

/** Игрок в столбе света цвета своей карточки. Тень — жёсткая полоса сбоку: левые — влево, правые — вправо. */
function Beam({ p, cap, side }: { p: GamePlayer; cap: boolean; side: -1 | 1 }) {
  const c = TIER[p.tier] ?? TIER[0];
  const w = cap ? 78 : 56;
  const h = cap ? 214 : 188;
  const photo = p.has_photo && p.photo;
  const imgBox: React.CSSProperties = {
    position: 'absolute', left: '50%', bottom: 22, width: Math.round(w * 1.5), height: Math.round(h * 0.78),
    transform: 'translateX(-50%)', filter: `drop-shadow(${side * SHADOW}px 0 0 ${c.light})`,
  };
  return (
    <div style={{ position: 'relative', flex: 'none', width: w, height: h, borderRadius: '10px 10px 4px 4px', overflow: 'hidden', background: '#141414' }}>
      <div style={{ position: 'absolute', inset: 0, opacity: 0.85, background: `linear-gradient(to top, ${c.light} 0%, ${c.base} 22%, ${c.deep}88 60%, transparent 100%)` }} />
      {photo ? (
        <img src={photo} alt="" crossOrigin="anonymous" style={{ ...imgBox, objectFit: 'cover', objectPosition: 'center top' }} />
      ) : (
        <svg viewBox="0 0 100 120" preserveAspectRatio="xMidYMax meet" aria-hidden="true" style={imgBox}>
          <circle cx="50" cy="48" r="20" fill={c.deep} />
          <path d="M12 120c3-30 19-46 38-46s35 16 38 46z" fill={c.deep} />
        </svg>
      )}
      <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 22, display: 'flex', alignItems: 'center', justifyContent: 'center',
                     background: c.deep, boxShadow: `0 -2px 0 ${c.light}`, color: '#fff', fontFamily: unb, fontWeight: 700, fontSize: cap ? 9 : 7.5,
                     letterSpacing: '.3px', textTransform: 'uppercase', whiteSpace: 'nowrap', overflow: 'hidden', padding: '0 3px' }}>{p.name}</span>
    </div>
  );
}

function Row({ s, t }: { s: GameState; t: Team }) {
  const ps = teamPlayers(s, t);
  const cap = t === 'a' ? s.game.captain_a : s.game.captain_b;
  const captain = ps.find((p) => p.id === cap) ?? ps[0];
  const rest = ps.filter((p) => p !== captain);
  const left = rest.filter((_, i) => i % 2 === 0).reverse();
  const right = rest.filter((_, i) => i % 2 === 1);
  const order = [...left, captain, ...right].filter(Boolean);
  const mid = left.length;
  return (
    <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'flex-end', gap: 4, height: 214 }}>
      {order.map((p, i) => <Beam key={p.id} p={p} cap={i === mid} side={i < mid ? -1 : 1} />)}
    </div>
  );
}

// Название команды: чем длиннее, тем мельче — чтобы влезло в две строки.
const Team = ({ name, color }: { name: string; color?: string }) => {
  const n = name.length;
  const size = n <= 7 ? 36 : n <= 10 ? 28 : n <= 14 ? 22 : 17;
  return <span style={{ fontFamily: unb, fontWeight: 900, fontSize: size, lineHeight: 0.95, letterSpacing: size > 24 ? '-1.5px' : '-0.5px', color, textTransform: 'uppercase', overflowWrap: 'break-word' }}>{name}</span>;
};

export function PosterArt({ s }: { s: GameState }) {
  const g = s.game;
  const maps = s.matches.length ? s.matches.map((m) => m.map)
    : [...s.maps].filter((m) => m.votes > 0).sort((a, b) => b.votes - a.votes).slice(0, 3).map((m) => m.map);
  const small: React.CSSProperties = { fontFamily: unb, fontWeight: 700, fontSize: 9, letterSpacing: 1, color: '#BDBDBD', lineHeight: 1.5 };
  return (
    <div style={{ width: 360, height: 640, background: '#070707', color: '#fff', borderRadius: 18, overflow: 'hidden', display: 'flex', flexDirection: 'column',
                  padding: 16, boxSizing: 'border-box', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
        <span style={{ minWidth: 0 }}><Team color="#C8F031" name={teamName(s, 'a')} /></span>
        <span style={{ ...small, textAlign: 'right', flex: 'none' }}>
          CS2 · {modeLabel(g)}<br />{fmt(g.starts_at, g.tz, 'weekday').toUpperCase()} {fmt(g.starts_at, g.tz, 'short')} · {fmt(g.starts_at, g.tz, 'time')}
        </span>
      </div>
      <div style={{ marginTop: 10 }}><Row s={s} t="a" /></div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, margin: '14px 0' }}>
        <span style={{ flex: 1, height: 2, background: '#333' }} />
        <span style={{ fontFamily: unb, fontWeight: 900, fontSize: 30, lineHeight: 1 }}>VS</span>
        <span style={{ flex: 1, height: 2, background: '#333' }} />
      </div>
      <Row s={s} t="b" />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginTop: 10, gap: 8 }}>
        <span style={{ ...small, letterSpacing: 0.5, textTransform: 'uppercase' }}>{placeLabel(g)}<br />{maps.map(mapName).join(' · ')}</span>
        <span style={{ textAlign: 'right', maxWidth: '62%', minWidth: 0 }}><Team name={teamName(s, 'b')} /></span>
      </div>
      <span style={{ marginTop: 'auto', fontFamily: unb, fontWeight: 900, fontSize: 11, color: '#C8F031' }}>SKUFDRAFT</span>
    </div>
  );
}

export function Poster() {
  const { code } = useParams();
  const { state: s } = useGame(code);
  const toast = useToast();
  const art = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  if (s === undefined) return <Loading />;
  if (s === null || !s.game.captain_a) return <NotFound text={$t('Афиши пока нет')} />;

  const noPhoto = s.players.filter((p) => p.status === 'in' && p.team && !p.has_photo);

  async function render() {
    return await toPng(art.current!, { pixelRatio: 3, cacheBust: true });
  }

  async function download() {
    setBusy(true);
    try {
      const url = await render();
      const a = document.createElement('a');
      a.href = url;
      a.download = `draft-${s!.game.code}.png`;
      a.click();
    } catch {
      toast($t('Не получилось собрать картинку — попробуй ещё раз'), true);
    } finally { setBusy(false); }
  }

  async function share() {
    setBusy(true);
    try {
      const url = await render();
      const blob = await (await fetch(url)).blob();
      const file = new File([blob], `draft-${s!.game.code}.png`, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: $t('Афиша игры') });
      else { await download(); toast($t('Сохранили картинку — отправь её в чат')); }
    } catch { /* отмена */ } finally { setBusy(false); }
  }

  return (
    <div className="page tight">
      <TopBar back={`/g/${s.game.code}`} title={$t('Афиша игры')} />
      <div style={{ display: 'flex', justifyContent: 'center' }}>
        <div ref={art}><PosterArt s={s} /></div>
      </div>
      {noPhoto.length > 0 && (
        <div className="xs b muted center" style={{ fontWeight: 600 }}>
          {$t('Без фото:')} {noPhoto.map((p) => p.name).join(', ')} {$t('— на афише силуэт. Фото добавляется в профиле.')}
        </div>
      )}
      <div className="grid2 push" style={{ gap: 8 }}>
        <button className="btn-plain" disabled={busy} onClick={download}><IconDownload size={16} /> {$t('Скачать PNG')}</button>
        <button className="btn btn-lime" style={{ minHeight: 48, fontSize: 13 }} disabled={busy} onClick={share}><IconShare size={16} /> {$t('Поделиться')}</button>
      </div>
    </div>
  );
}
