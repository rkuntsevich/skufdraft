import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useSession, useToast } from '../lib/session';
import { Avatar, Sheet, Toggle } from '../ui/kit';
import { tierOf } from '@shared/domain.ts';
import type { GameState } from '@shared/types.ts';
import type { DemoBackend } from './demoBackend';
import { $t } from '@shared/i18n.ts';

export function DemoPanel() {
  const { be, uid } = useSession();
  const demo = be as unknown as DemoBackend;
  const toast = useToast();
  const loc = useLocation();
  const [open, setOpen] = useState(false);
  const [, force] = useState(0);
  const [game, setGame] = useState<GameState | null>(null);
  const code = loc.pathname.match(/^\/g\/([a-z0-9]+)/)?.[1];

  useEffect(() => demo.onLog(() => force((x) => x + 1)), [demo]);
  useEffect(() => {
    if (!open || !code) { setGame(null); return; }
    be.rpc<GameState | null>('get_game', { p_code: code }).then(setGame).catch(() => setGame(null));
  }, [open, code, be]);

  const me = demo.users.find((u) => u.id === uid);
  const unread = demo.log.length;

  async function act(fn: () => Promise<unknown>, text: string) {
    await fn();
    toast(text);
    if (code) setGame(await be.rpc<GameState | null>('get_game', { p_code: code }));
  }

  return (
    <>
      <button className="demo-pill" onClick={() => setOpen(true)} aria-label={$t('Демо-пульт')}>
        <span className="v">{$t('ДЕМО ·')} {me ? me.name : $t('не вошёл')}</span>
        {unread > 0 && <span className="chip ink" style={{ padding: '1px 5px', fontSize: 10 }}>{Math.min(unread, 99)}</span>}
      </button>

      <Sheet open={open} onClose={() => setOpen(false)} title={$t('ДЕМО-ПУЛЬТ')}>
        <p className="lede small" style={{ fontSize: 13 }}>
          {$t('Сайт работает без сервера: база прямо в браузере, остальные игроки — боты. Переключайся между игроками, чтобы увидеть экраны хоста, капитана и обычного игрока.')}
        </p>

        <div className="col" style={{ gap: 8 }}>
          <div className="section-title"><span>{$t('Играть за')}</span><span>{me?.name ?? $t('никого')}</span></div>
          <div className="grid4" style={{ gap: 6 }}>
            {demo.users.map((u) => {
              const inGame = game?.players.find((p) => p.id === u.id);
              const tag = !game ? '' : u.id === game.game.host_id ? $t('хост')
                : u.id === game.game.captain_a || u.id === game.game.captain_b ? $t('кап.')
                : inGame?.status === 'in' ? $t('в игре') : inGame?.status === 'wait' ? $t('ждёт') : '';
              return (
                <button key={u.id} onClick={() => { demo.switchUser(u.id); toast($t('Теперь ты — {0}', [u.name])); }}
                  style={{ minHeight: 64, border: u.id === uid ? '3px solid var(--ink)' : '2px solid var(--line)', borderRadius: 14,
                           background: u.id === uid ? 'var(--lime)' : 'var(--white)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 2, padding: 4 }}>
                  <Avatar p={{ name: u.name, photo: null, tier: tierOf(u.xp) }} size={26} />
                  <span className="xs b nowrap" style={{ maxWidth: '100%' }}>{u.name}</span>
                  {tag && <span style={{ fontSize: 9, fontWeight: 800, color: 'var(--muted)' }}>{tag}</span>}
                </button>
              );
            })}
          </div>
        </div>

        {game && (
          <div className="col" style={{ gap: 8 }}>
            <div className="section-title"><span>{$t('Эта игра')}</span><span>{game.game.count_in}/{game.game.max_players} · {game.game.status}</span></div>
            <div className="grid2" style={{ gap: 8 }}>
              <button className="btn-plain" disabled={game.game.status !== 'signup'} onClick={() => act(() => demo.addOneBot(game.game.id), $t('Бот записался'))}>{$t('+1 бот')}</button>
              <button className="btn-plain lime" onClick={() => act(() => demo.fillWithBots(game.game.id), $t('Боты записались'))}>{$t('Заполнить ботами')}</button>
              <button className="btn-plain" onClick={() => act(() => demo.fastForward(game.game.id), $t('Дедлайны прошли'))}>{$t('Промотать дедлайн')}</button>
              <button className="btn-plain" disabled={game.game.tg_linked} onClick={() => act(() => demo.linkTelegram(game.game.id), $t('Чат подключён'))}>{$t('Подключить чат')}</button>
            </div>
          </div>
        )}

        <Toggle on={demo.botsOn} onChange={(v) => { demo.setBots(v); force((x) => x + 1); }} title={$t('Боты действуют сами')} sub={$t('голосуют, пикают, называют команды')} />

        <div className="col" style={{ gap: 8 }}>
          <div className="section-title"><span>{$t('Сообщения бота')}</span><span>{$t('как в Telegram')}</span></div>
          {demo.log.length === 0 && <div className="small muted">{$t('Пока тишина. Сообщения появятся, когда в игре что-то произойдёт.')}</div>}
          <div className="col" style={{ gap: 8, background: '#D9DDD6', borderRadius: 16, padding: demo.log.length ? 10 : 0 }}>
            {demo.log.slice(0, 12).map((m) => (
              <div key={m.id} className="col" style={{ gap: 4 }}>
                <span className="xs b" style={{ color: '#3A3A3A' }}>
                  {m.personal ? $t('Лично → {0}', [m.to]) : $t('Чат «{0}»', [m.to])}{!m.linked && $t(' · не подключён, не ушло бы')}
                </span>
                <div className="tg-bubble" style={{ opacity: m.linked ? 1 : 0.7 }}>
                  <span style={{ fontSize: 13, lineHeight: 1.4 }} dangerouslySetInnerHTML={{ __html: m.message.text.replace(/\n/g, '<br>') }} />
                  {m.message.button && <a className="tg-btn" href={m.message.button.url.replace(location.origin, '')}>{m.message.button.text} →</a>}
                </div>
              </div>
            ))}
          </div>
        </div>

        <button className="btn-text" onClick={() => { if (confirm($t('Стереть все демо-данные и начать заново?'))) void demo.reset(); }}>{$t('Сбросить демо')}</button>
      </Sheet>
    </>
  );
}
