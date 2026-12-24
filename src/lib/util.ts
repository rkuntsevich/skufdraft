import type { GameState } from '@shared/types.ts';
import { endTime, modeLabel, placeLabel } from '@shared/domain.ts';
import { TG_BOT } from './backend';
import { $t } from '@shared/i18n.ts';

/** Ссылка на игру. С языком игры — друзья откроют её на языке хоста. */
export const inviteUrl = (code: string, lang?: string | null) => `${location.origin}/g/${code}${lang && lang !== 'ru' ? `?lang=${lang}` : ''}`;
export const tgGroupLink = (token: string) => `https://t.me/${TG_BOT}?startgroup=${token}`;
export const tgUserLink = (token: string) => `https://t.me/${TG_BOT}?start=${token}`;

const gcalDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function calendarUrl(s: GameState) {
  const g = s.game;
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: $t('CS2 {0} — катка с друзьями', [modeLabel(g)]),
    dates: `${gcalDate(g.starts_at)}/${gcalDate(endTime(g))}`,
    details: $t('Составы, тактика и счёт: {0}', [inviteUrl(g.code, g.lang)]),
    location: placeLabel(g),
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

// На телефоне — системное «Поделиться», на компьютере — копируем ссылку.
export async function shareOrCopy(url: string, text: string): Promise<'shared' | 'copied' | 'cancelled'> {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title: 'SKUFDRAFT', text, url });
      return 'shared';
    } catch {
      return 'cancelled';
    }
  }
  await copyText(`${text}\n${url}`);
  return 'copied';
}

// Уменьшаем фото перед загрузкой. PNG/WebP сохраняем с прозрачностью — для портретов без фона.
export async function prepareImage(file: File, maxSide = 900): Promise<Blob> {
  const keepAlpha = /png|webp/.test(file.type);
  const bitmap = await createImageBitmap(file);
  // Обрезаем прозрачные поля вокруг фигуры, чтобы на карточке голова была у верхнего края
  let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height;
  if (keepAlpha) {
    const probe = document.createElement('canvas');
    probe.width = bitmap.width; probe.height = bitmap.height;
    const pctx = probe.getContext('2d', { willReadFrequently: true })!;
    pctx.drawImage(bitmap, 0, 0);
    const data = pctx.getImageData(0, 0, probe.width, probe.height).data;
    let minX = probe.width, minY = probe.height, maxX = -1, maxY = -1;
    for (let y = 0; y < probe.height; y++) {
      for (let x = 0; x < probe.width; x++) {
        if (data[(y * probe.width + x) * 4 + 3] > 16) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    if (maxX >= minX && maxY >= minY) { sx = minX; sy = minY; sw = maxX - minX + 1; sh = maxY - minY + 1; }
  }
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  canvas.getContext('2d')!.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error($t('Не удалось обработать фото')))),
      keepAlpha ? 'image/png' : 'image/jpeg', 0.88));
}

export function initials(name: string) {
  const parts = name.trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
}

export function timeLeft(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return '';
  let s = Math.max(0, Math.floor((new Date(iso).getTime() - now) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  if (d > 0) return $t('{0} д {1} ч', [d, h]);
  return [h, m, s].map((x) => String(x).padStart(2, '0')).join(':');
}

export const isPhotoCutout = (url: string | null) => !!url && /\.png($|\?)|^data:image\/png|^\/home\/.+\.webp$/.test(url);
