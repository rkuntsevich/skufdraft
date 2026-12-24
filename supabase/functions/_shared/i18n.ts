// Переводы. Исходный текст — русский: он же ключ словаря. Нет перевода — показываем русский.
// Общий для сайта и Telegram-бота: язык задаётся setLang (сайт — один раз при загрузке,
// бот — перед каждым сообщением по языку игры).
import { PL } from './pl.ts';

export type Lang = 'ru' | 'pl';
export const LANGS: { id: Lang; short: string; name: string }[] = [
  { id: 'ru', short: 'RU', name: 'Русский' },
  { id: 'pl', short: 'PL', name: 'Polski' },
];

let cur: Lang = 'ru';
export const setLang = (l: string | null | undefined) => { cur = l === 'pl' ? 'pl' : 'ru'; };
export const getLang = (): Lang => cur;
export const isLang = (l: unknown): l is Lang => l === 'ru' || l === 'pl';
export const locale = () => (cur === 'pl' ? 'pl-PL' : 'ru-RU');

/** Перевести строку. {0}, {1}… — подстановки по порядку, {name} — по имени. */
export function $t(ru: string, vars?: unknown[] | Record<string, unknown>): string {
  let s = cur === 'pl' ? (PL[ru] ?? ru) : ru;
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => {
    const v = (vars as Record<string, unknown>)[k];
    return v === undefined ? m : String(v);
  });
  return s;
}

/** Перевести сообщение об ошибке с сервера: точное совпадение или шаблон с числами. */
export function $err(msg: string): string {
  if (cur === 'ru' || !msg) return msg;
  if (PL[msg]) return PL[msg];
  const nums: string[] = [];
  const key = msg.replace(/\d+/g, (d) => { nums.push(d); return `{${nums.length - 1}}`; });
  return PL[key] ? $t(key, nums) : msg;
}

/** Форма слова по числу. Аргументы — русские формы (1, 2, 5); для польского берутся из словаря «один|два|пять». */
export function plural(n: number, one: string, few: string, many: string) {
  const m10 = n % 10, m100 = n % 100;
  if (cur === 'pl') {
    const f = PL[`${one}|${few}|${many}`]?.split('|');
    if (f) {
      if (n === 1) return f[0];
      if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return f[1];
      return f[2];
    }
  }
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/** Массив строк, который переводится в момент чтения (для справочников уровня модуля). */
export function tlist(items: string[]): string[] {
  return new Proxy(items, {
    get(target, prop, recv) {
      const v = Reflect.get(target, prop, recv);
      return typeof v === 'string' && typeof prop === 'string' && /^\d+$/.test(prop) ? $t(v) : v;
    },
  });
}
