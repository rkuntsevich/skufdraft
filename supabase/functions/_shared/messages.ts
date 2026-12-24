// Тексты сообщений Telegram-бота. Используются функцией бота и демо-режимом сайта.
import type { GameState } from './types.ts';
import { FB_TEAMS, captainOf, fbTable, fmt, footballLayout, teamLetters, layoutLabel, mapName, modeLabel, placeLabel, plural, seriesScore, sportLabel, teamName, teamPlayers } from './domain.ts';
import { $t, getLang, setLang } from './i18n.ts';

export interface BotMessage { text: string; button?: { text: string; url: string } }

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Сообщение пишется на языке игры (язык хоста при создании). */
export function formatMessage(
  kind: string,
  payload: Record<string, unknown>,
  s: GameState,
  siteUrl: string,
): BotMessage | null {
  const prev = getLang();
  setLang(s.game.lang);
  try { return build(kind, payload, s, siteUrl); } finally { setLang(prev); }
}

function build(kind: string, payload: Record<string, unknown>, s: GameState, siteUrl: string): BotMessage | null {
  const g = s.game;
  const url = `${siteUrl}/g/${g.code}${g.lang && g.lang !== 'ru' ? `?lang=${g.lang}` : ''}`;
  const when = `${fmt(g.starts_at, g.tz, 'date')}, ${fmt(g.starts_at, g.tz, 'time')}`;
  const title = `${sportLabel(g)} ${modeLabel(g)}`;
  const name = (id?: unknown) => esc(s.players.find((p) => p.id === id)?.name ?? $t('Игрок'));

  switch (kind) {
    case 'linked':
      return {
        text: $t('<b>SKUFDRAFT подключён к чату</b>\n{0} собирает {1} — {2}.\n', [esc(s.host.name), title, when]) +
          $t('Уже {0} из {1}. Записывайтесь и голосуйте{2}:', [g.count_in, g.max_players, g.place_mode === 'vote' ? $t(' за клуб') : '']),
        button: { text: $t('Я иду'), url },
      };
    case 'full':
      if (g.discipline === 'football') {
        const l = layoutLabel(footballLayout(g.count_in, g.team_min ?? 5, g.team_max ?? 5, g.max_teams ?? 2));
        return {
          text: $t('<b>Запись на футбол закрыта: {0} {1}</b>\n', [g.count_in, plural(g.count_in, 'игрок', 'игрока', 'игроков')]) +
            (l ? $t('Играем {0}. ', [l]) : '') + $t('Голосуйте за капитанов до {0}.', [fmt(g.captain_deadline, g.tz, 'datetime')]),
          button: { text: $t('Голосовать'), url },
        };
      }
      return {
        text: $t('<b>Набрали {0}/{1}!</b>\nГолосуйте за капитанов до {2}.', [g.count_in, g.max_players, fmt(g.captain_deadline, g.tz, 'datetime')]),
        button: { text: $t('Голосовать'), url },
      };
    case 'captains': {
      if (g.discipline === 'football') {
        const ls = teamLetters(s);
        const first = ls[ls.length - 1];
        return {
          text: $t('<b>Капитаны выбраны</b>\n') + ls.map((t) => `${FB_TEAMS[t].name}: ${esc(captainOf(s, t)?.name ?? '?')}`).join('\n') +
            $t('\n\nНачался драфт — первыми выбирают {0}.', [FB_TEAMS[first].name]),
          button: { text: $t('Смотреть драфт'), url },
        };
      }
      const a = captainOf(s, 'a'), b = captainOf(s, 'b');
      return {
        text: $t('<b>Капитаны: {0} и {1}</b>\nНачался драфт — первым выбирает {2}.', [esc(a?.name ?? '?'), esc(b?.name ?? '?'), esc(b?.name ?? '?')]),
        button: { text: $t('Смотреть драфт'), url },
      };
    }
    case 'turn':
      return {
        text: $t('Твой ход в драфте — выбери игрока до {0}.', [fmt(g.draft_deadline, g.tz, 'datetime')]),
        button: { text: $t('Выбрать'), url },
      };
    case 'teams': {
      if (g.discipline === 'football') {
        const ls = teamLetters(s);
        const fl = (t: typeof ls[number]) => `<b>${FB_TEAMS[t].name}</b>: ` +
          teamPlayers(s, t).map((p) => esc(p.name) + (p.sub ? $t(' (замена)') : '')).join(', ');
        return {
          text: $t('<b>Команды готовы</b>{0}\n{1}', [payload.auto ? $t(' (драфт добран автоматически)') : '', ls.map(fl).join('\n')]),
          button: { text: $t('Составы'), url },
        };
      }
      const line = (t: 'a' | 'b') =>
        `<b>${esc(teamName(s, t))}</b>: ${teamPlayers(s, t).map((p) => esc(p.name)).join(', ')}`;
      return {
        text: $t('<b>Команды готовы</b>{0}\n{1}\n{2}\n\nГолосуйте за карты!', [payload.auto ? $t(' (драфт добран автоматически)') : '', line('a'), line('b')]),
        button: { text: $t('Команды и афиша'), url },
      };
    }
    case 'place':
      return {
        text: $t('Место игры: <b>{0}</b>{1}\n{2}', [esc(String(payload.place ?? g.place_text ?? '')), payload.by_host ? $t(' (выбрал хост)') : '', when]),
        button: { text: $t('Открыть игру'), url },
      };
    case 'place_tie':
      return { text: $t('Ничья в голосовании за место — выбери клуб.'), button: { text: $t('Решить'), url: `${url}/host/place` } };
    case 'captain_tie':
      return { text: $t('Ничья в выборах капитанов — назначь их сам.'), button: { text: $t('Назначить'), url: `${url}/host/captains` } };
    case 'dropped':
      return {
        text: payload.captain
          ? $t('{0} был капитаном и вышел — команды распущены, снова выбираем капитанов.', [name(payload.user)])
          : $t('{0} выбыл из состава. Поставь замену или перезапусти драфт.', [name(payload.user)]),
        button: { text: $t('Разобраться'), url: `${url}/host/replace` },
      };
    case 'remind':
      return {
        text: $t('<b>Через час игра!</b>\n{0} · {1} · {2}', [title, fmt(g.starts_at, g.tz, 'time'), esc(placeLabel(g))]),
        button: { text: $t('Составы и тактика'), url },
      };
    case 'results': {
      if (g.discipline === 'football') {
        const rows = fbTable(s);
        const ups = s.results.filter((r) => tierUp(r.xp_before, r.xp_after)).map((r) => name(r.user_id));
        if (teamLetters(s).length === 2) {
          const ga = rows.find((r) => r.t === 'a')?.gf ?? 0, gb = rows.find((r) => r.t === 'b')?.gf ?? 0;
          return {
            text: $t('<b>Футбол окончен: {0} {1}:{2} {3}</b>\n', [FB_TEAMS.a.name, ga, gb, FB_TEAMS.b.name]) +
              $t('Опыт по голам: {0} +{1}, {2} +{3} каждому', [FB_TEAMS.a.name, ga, FB_TEAMS.b.name, gb]) +
              (ups.length ? $t('\n\nНовый уровень карточки: {0}', [ups.join(', ')]) : ''),
            button: { text: $t('Итоги и опыт'), url },
          };
        }
        return {
          text: $t('<b>Футбол окончен</b>\n') + rows.map((r) => $t('{0}: {1} В · {2} Н · {3} П', [FB_TEAMS[r.t].name, r.w, r.d, r.l])).join('\n') +
            (ups.length ? $t('\n\nНовый уровень карточки: {0}', [ups.join(', ')]) : ''),
          button: { text: $t('Итоги и опыт'), url },
        };
      }
      const sc = seriesScore(s);
      const winner = sc.a > sc.b ? 'a' : 'b';
      const maps = s.matches.filter((m) => m.finished).map((m) => `${mapName(m.map)} ${m.score_a}:${m.score_b}`).join(' · ');
      const ups = s.results
        .filter((r) => tierUp(r.xp_before, r.xp_after))
        .map((r) => name(r.user_id));
      return {
        text: `<b>${esc(teamName(s, 'a'))} ${sc.a}:${sc.b} ${esc(teamName(s, 'b'))}</b>\n` +
          $t('Победа — {0}!\n{1}', [esc(teamName(s, winner)), maps]) +
          (ups.length ? $t('\n\nНовый уровень карточки: {0}', [ups.join(', ')]) : ''),
        button: { text: $t('Итоги и опыт'), url },
      };
    }
    case 'cancelled':
      return { text: $t('<b>Игра {0} отменена.</b>{1}', [when, g.cancel_reason ? `\n${esc(s.host.name)}: ${esc(g.cancel_reason)}` : '']) };
    case 'promoted':
      return { text: $t('Освободилось место — ты в составе на {0}, {1}!', [title, when]), button: { text: $t('Открыть игру'), url } };
    case 'replaced':
      return { text: $t('Ты в составе на замене — {0}, {1}.', [title, when]), button: { text: $t('Моя команда'), url } };
    case 'kicked':
      return { text: $t('Хост исключил тебя из игры {0}.', [when]) };
    case 'unbanned':
      return { text: $t('{0} снова открыл тебе запись на {1}, {2}. Если идёшь — записывайся.', [esc(s.host.name), title, when]), button: { text: $t('Записаться'), url } };
    case 'unbanned_chat':
      return { text: $t('{0} снова может записаться на игру.', [esc(String(payload.name ?? $t('Игрок')))]), button: { text: $t('Открыть игру'), url } };
    case 'not_enough': {
      const need = Number(payload.need ?? 0);
      return {
        text: $t('<b>До игры 2 часа, а записалось {0}</b>\nДля футбола нужно ещё {1} {2}. ', [g.count_in, need, plural(need, 'игрок', 'игрока', 'игроков')]) +
          $t('Запись пока открыта — закрой её сам, когда соберётесь, или отмени игру.'),
        button: { text: $t('Открыть игру'), url: `${url}/host` },
      };
    }
    default:
      return null;
  }
}

function tierUp(before: number, after: number) {
  const t = (x: number) => (x >= 100 ? 3 : x >= 40 ? 2 : x >= 10 ? 1 : 0);
  return t(after) > t(before);
}

export const playersWord = (n: number) => plural(n, 'игрок', 'игрока', 'игроков');
