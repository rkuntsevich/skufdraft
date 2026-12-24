import { useRef, useState } from 'react';
import { useSession, useToast } from '../lib/session';
import { copyText, prepareImage } from '../lib/util';
import { PlayerCard, Sheet } from './kit';
import { IconCheck, IconCopy } from './icons';
import { $t } from '@shared/i18n.ts';
import { forSport } from '@shared/domain.ts';
import type { GamePlayer, GameState, Sport } from '@shared/types.ts';

const PROMPT = $t('Убери фон с этого фото и сохрани как PNG с прозрачным фоном');

function Silhouette({ fill }: { fill: string }) {
  return (
    <svg width="100%" height="150" viewBox="0 0 160 150" preserveAspectRatio="xMidYMax meet" style={{ position: 'absolute', left: 0, bottom: 0 }} aria-hidden="true">
      <circle cx="80" cy="62" r="26" fill={fill} /><path d="M30 150c4-34 24-50 50-50s46 16 50 50z" fill={fill} />
    </svg>
  );
}

/**
 * Фото на карточку для дисциплины. Без target — своё; с target — хост ставит фото игроку своей игры
 * (сохраняется в профиль игрока, игрок потом может поменять).
 */
export function PhotoSheet({ open, onClose, onDone, sport = 'cs2', target }: {
  open: boolean; onClose: () => void; onDone?: () => void; sport?: Sport; target?: { s: GameState; p: GamePlayer };
}) {
  const { be, uid, profile, refreshProfile } = useSession();
  const who = target ? target.p : profile;
  const card = who ? forSport(who, sport) : null;
  const hasOwn = !!(who && (sport === 'football' ? who.has_photo_fb : who.has_photo));
  const sportName = sport === 'football' ? $t('для футбола') : $t('для CS2');

  async function store(url: string | null) {
    const clear = url === null;
    if (target) await be.rpc('host_set_photo', { p_game: target.s.game.id, p_user: target.p.id, p_url: url, p_clear: clear });
    else await be.rpc('set_photo', { p_sport: sport, p_url: url, p_clear: clear });
    if (!target || target.p.id === uid) await refreshProfile();
  }
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ url: string; blob: Blob } | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(f: File | undefined) {
    if (!f) return;
    try {
      const blob = await prepareImage(f);
      setPreview({ url: URL.createObjectURL(blob), blob });
    } catch (e) {
      toast(e instanceof Error ? e.message : $t('Не удалось открыть фото'), true);
    }
  }

  async function save() {
    if (!preview) return;
    setBusy(true);
    try {
      const url = await be.uploadPhoto(preview.blob);
      await store(url);
      toast($t('Фото на карточке'));
      setPreview(null);
      onClose();
      onDone?.();
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
    } finally {
      setBusy(false);
    }
  }

  const close = () => { setPreview(null); onClose(); };

  return (
    <Sheet open={open} onClose={close} title={target ? <>{$t('ФОТО')}<br />{$t('ИГРОКА')}</> : <>{$t('ФОТО')}<br />{$t('НА КАРТОЧКУ')}</>}>
      <p className="small b" style={{ marginTop: -6, color: '#2E2E2E' }}>
        {target ? $t('{0} · {1}. Фото сохранится в его профиль — он сможет поменять его сам.', [target.p.name, sportName]) : $t('Фото {0}. Для другой дисциплины — своё.', [sportName])}
      </p>
      <input ref={input} type="file" accept="image/png,image/webp,image/jpeg" hidden onChange={(e) => void onFile(e.target.files?.[0])} />

      {preview && card ? (
        <>
          <div className="row" style={{ justifyContent: 'center', gap: 16, padding: '8px 0' }}>
            <PlayerCard p={{ ...card, photo: preview.url, has_photo: true }} w={150} nameBar />
          </div>
          <p className="lede center">{preview.blob.type === 'image/png' ? $t('Если фон прозрачный — портрет встанет прямо на карточку.') : $t('Фото с фоном тоже подойдёт, но без фона эффектнее.')}</p>
          <div className="col" style={{ gap: 6 }}>
            <button className="btn btn-lime" disabled={busy} onClick={save}>{busy ? $t('Загружаю…') : $t('Поставить на карточку')}</button>
            <button className="btn-text" onClick={() => input.current?.click()}>{$t('Выбрать другое')}</button>
          </div>
        </>
      ) : (
        <>
          <div className="grid2" style={{ gap: 12 }}>
            <div className="col g6">
              <div style={{ height: 150, borderRadius: 14, overflow: 'hidden', position: 'relative', background: 'repeating-linear-gradient(45deg,#B9B4A8 0 14px,#A39E92 14px 28px)' }}>
                <Silhouette fill="#4C4C4A" />
              </div>
              <span className="xs b muted center">{$t('С фоном — теряется')}</span>
            </div>
            <div className="col g6">
              <div className="tier-bg-2" style={{ height: 150, borderRadius: 14, overflow: 'hidden', position: 'relative', boxShadow: '0 0 0 3px var(--ink)' }}>
                <span className="u9" style={{ position: 'absolute', left: 8, top: 6, fontSize: 20 }}>86</span>
                <Silhouette fill="#1E1E1E" />
                <span style={{ position: 'absolute', right: 8, top: 8, width: 24, height: 24, borderRadius: '50%', background: 'var(--lime)', border: '2px solid var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IconCheck size={12} /></span>
              </div>
              <span className="xs b center">{$t('Без фона — эффектно')}</span>
            </div>
          </div>
          <p className="lede">{$t('Рекомендуем фото без фона: так портрет красиво встанет на карточку и на афишу игры.')}</p>
          <div className="col">
            <div className="steps-num"><span>01</span><span className="small" style={{ fontSize: 14 }}>{$t('Сделай портрет по пояс, лицо прямо, хороший свет.')}</span></div>
            <div className="steps-num"><span>02</span><span className="small" style={{ fontSize: 14 }}>{$t('Отправь его в ChatGPT и попроси убрать фон:')}</span></div>
            <div className="box row" style={{ marginLeft: 36, padding: '10px 8px 10px 12px', borderRadius: 14 }}>
              <span className="grow small b" style={{ lineHeight: 1.35 }}>«{PROMPT}»</span>
              <button className="icon-btn" style={{ borderRadius: 10, background: 'var(--ink)', color: 'var(--white)', width: 40, height: 40 }} aria-label={$t('Скопировать текст запроса')}
                onClick={async () => { await copyText(PROMPT); toast($t('Запрос скопирован')); }}><IconCopy size={16} /></button>
            </div>
            <div className="steps-num"><span>03</span><span className="small" style={{ fontSize: 14 }}>{$t('Загрузи готовый PNG сюда.')}</span></div>
          </div>
          <div className="col" style={{ gap: 6 }}>
            <button className="btn btn-lime" onClick={() => input.current?.click()}>{$t('Выбрать фото')}</button>
            {hasOwn && (
              <button className="btn-text" onClick={async () => {
                try {
                  await store(null);
                  toast($t('Фото убрано'));
                  close();
                  onDone?.();
                } catch (e) { toast(e instanceof Error ? e.message : String(e), true); }
              }}>{$t('Убрать текущее фото')}</button>
            )}
          </div>
        </>
      )}
    </Sheet>
  );
}
