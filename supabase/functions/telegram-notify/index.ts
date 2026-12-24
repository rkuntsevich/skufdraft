// Рассылает накопившиеся уведомления в Telegram. Его раз в минуту дёргает pg_cron (см. 0002_supabase.sql).
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { formatMessage } from '../_shared/messages.ts';
import type { GameState } from '../_shared/types.ts';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN')!;
const NOTIFY_SECRET = Deno.env.get('NOTIFY_SECRET')!;
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

interface OutboxItem {
  id: number; kind: string; payload: Record<string, unknown>; user_id: string | null;
  code: string | null; chat_id: number | null; enabled: boolean;
}

Deno.serve(async (req) => {
  if (req.headers.get('authorization') !== `Bearer ${NOTIFY_SECRET}`) {
    return new Response('forbidden', { status: 403 });
  }
  const { data: items, error } = await db.rpc('bot_outbox', { p_limit: 30 });
  if (error) return new Response(error.message, { status: 500 });

  const states = new Map<string, GameState | null>();
  let sent = 0;
  for (const it of (items ?? []) as OutboxItem[]) {
    if (!it.enabled || !it.chat_id || !it.code) {
      await db.rpc('bot_mark', { p_id: it.id });
      continue;
    }
    if (!states.has(it.code)) {
      const { data } = await db.rpc('get_game', { p_code: it.code });
      states.set(it.code, data as GameState | null);
    }
    const state = states.get(it.code);
    const msg = state && formatMessage(it.kind, it.payload ?? {}, state, SITE_URL);
    if (!msg) {
      await db.rpc('bot_mark', { p_id: it.id });
      continue;
    }
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: it.chat_id,
        text: msg.text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: msg.button ? { inline_keyboard: [[msg.button]] } : undefined,
      }),
    });
    if (res.ok) {
      sent++;
      await db.rpc('bot_mark', { p_id: it.id });
    } else {
      await db.rpc('bot_mark', { p_id: it.id, p_error: (await res.text()).slice(0, 300) });
    }
  }
  return Response.json({ sent });
});
