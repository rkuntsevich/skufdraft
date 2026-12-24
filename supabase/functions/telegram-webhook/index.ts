// Принимает сообщения от Telegram. Нужен, чтобы привязать чат к игре
// (хост добавляет бота в группу по ссылке ?startgroup=<код>) или игрока к личке (?start=<код>).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { formatMessage } from '../_shared/messages.ts';
import type { GameState } from '../_shared/types.ts';
import { $t, setLang } from '../_shared/i18n.ts';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN')!;
const WEBHOOK_SECRET = Deno.env.get('TELEGRAM_WEBHOOK_SECRET')!;
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

// Ветка форума (темы в группе), куда отвечать. Без неё ответ ушёл бы в «General».
let threadId: number | undefined;

async function send(chatId: number, text: string, button?: { text: string; url: string }) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      message_thread_id: threadId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      reply_markup: button ? { inline_keyboard: [[button]] } : undefined,
    }),
  });
  if (!res.ok) console.error('sendMessage failed', chatId, res.status, await res.text());
}

Deno.serve(async (req) => {
  if (req.headers.get('x-telegram-bot-api-secret-token') !== WEBHOOK_SECRET) {
    return new Response('forbidden', { status: 403 });
  }
  const update = await req.json().catch(() => null);
  const msg = update?.message;
  const text: string = msg?.text ?? '';
  if (!msg || !/^\/(start|link)/.test(text)) return new Response('ok');
  threadId = msg.is_topic_message ? msg.message_thread_id : undefined;
  setLang(String(msg.from?.language_code ?? '').startsWith('pl') ? 'pl' : 'ru');
  console.log('command', msg.chat?.type, msg.chat?.id, msg.chat?.title ?? '', text.slice(0, 40));

  // Код игры приходит либо сам (/start КОД при добавлении по ссылке), либо его присылают вручную: /link КОД
  const token = text.match(/^\/(?:start|link)(?:@\w+)?\s+([A-Za-z0-9_-]+)/)?.[1];
  const chat = msg.chat;
  if (!token) {
    if (chat.type !== 'private') {
      await send(chat.id, $t('Привет! Чтобы я писал сюда про игру, отправь в этот чат команду подключения — она есть на сайте в панели хоста → «Telegram».'));
    } else {
      await send(chat.id, $t('Привет! Я пишу о ваших играх: запись, капитаны, драфт и напоминания. ') +
        $t('Подключить меня можно на сайте — в профиле или в панели хоста.'), SITE_URL ? { text: $t('Открыть сайт'), url: SITE_URL } : undefined);
    }
    return new Response('ok');
  }

  const title = chat.title ?? [chat.first_name, chat.last_name].filter(Boolean).join(' ');
  const { data, error } = await db.rpc('bot_link', { p_token: token, p_chat_id: chat.id, p_title: title });
  if (error) console.error('bot_link error', error);
  console.log('bot_link result', JSON.stringify(data));
  if (error || !data) {
    await send(chat.id, $t('Ссылка устарела. Нажми «Подключить» на сайте ещё раз.'));
    return new Response('ok');
  }

  if (data.kind === 'need_group') {
    const me = (await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getMe`).then((r) => r.json()).catch(() => null))?.result?.username;
    await send(chat.id,
      $t('Эта команда подключает <b>групповой</b> чат, а сейчас ты пишешь мне в личку.\n\n') +
      $t('1. Открой ваш групповой чат → название чата → «Добавить участников» → найди {0}.\n', [me ? '@' + me : $t('меня')]) +
      $t('2. Отправь в группу эту команду:\n<code>/link{0} {1}</code>', [me ? '@' + me : '', token]));
    return new Response('ok');
  }
  if (data.kind === 'user') {
    await send(chat.id, $t('Готово, {0}! Буду писать лично: твой ход в драфте, освободилось место, напоминания.', [data.name]));
  } else {
    const { data: state } = await db.rpc('get_game', { p_code: data.code });
    const m = state && formatMessage('linked', {}, state as GameState, SITE_URL);
    if (m) await send(chat.id, m.text, m.button);
  }
  return new Response('ok');
});
