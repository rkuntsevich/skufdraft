// Язык сайта. Порядок: ?lang= в ссылке (так открываются ссылки-приглашения на языке игры) →
// выбор в этой вкладке → сохранённый выбор → язык браузера. Должен загружаться раньше всех страниц.
import { getLang, isLang, setLang, type Lang } from '@shared/i18n.ts';

const get = (st: () => Storage, k: string) => { try { return st().getItem(k); } catch { return null; } };
const put = (st: () => Storage, k: string, v: string) => { try { st().setItem(k, v); } catch { /* приватный режим */ } };

const fromUrl = new URLSearchParams(location.search).get('lang');
const saved = get(() => sessionStorage, 'lang') ?? get(() => localStorage, 'lang');
const browser = (navigator.languages?.[0] ?? navigator.language ?? '').toLowerCase().startsWith('pl') ? 'pl' : 'ru';

if (isLang(fromUrl)) put(() => sessionStorage, 'lang', fromUrl);
setLang(isLang(fromUrl) ? fromUrl : isLang(saved) ? saved : browser);
document.documentElement.lang = getLang();

export function switchLang(l: Lang) {
  put(() => localStorage, 'lang', l);
  put(() => sessionStorage, 'lang', l);
  const u = new URL(location.href);
  u.searchParams.delete('lang');
  location.replace(u.toString());
}

if (getLang() === 'pl') document.title = 'SKUFDRAFT — zbierz ekipę';
