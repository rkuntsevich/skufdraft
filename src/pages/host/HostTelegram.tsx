import { useState } from 'react';
import { Link } from 'react-router-dom';
import type { GameState } from '@shared/types.ts';
import { formatMessage } from '@shared/messages.ts';
import { sportLabel } from '@shared/domain.ts';
import { useAction, useSession, useToast } from '../../lib/session';
import { copyText, tgGroupLink } from '../../lib/util';
import { TG_BOT } from '../../lib/backend';
import { Check, Toggle, TopBar } from '../../ui/kit';
import { IconCopy, IconSend } from '../../ui/icons';
import { HostGuard, useHostGame } from './HostPanel';
import type { DemoBackend } from '../../demo/demoBackend';
import { $t } from '@shared/i18n.ts';

const PREFS: [string, string][] = [
  ['open', $t('Запись открыта, место выбрано')],
  ['full', $t('Набрали состав — голосуйте за капитанов')],
  ['captains', $t('Капитаны выбраны, начался драфт')],
  ['teams', $t('Команды готовы')],
  ['remind', $t('Напоминание за час до игры')],
  ['results', $t('Итоги и опыт после игры')],
];

export function HostTelegram() {
  const { state, reload } = useHostGame();
  return <HostGuard s={state}>{(s) => <Inner s={s} reload={reload} />}</HostGuard>;
}

function Inner({ s, reload }: { s: GameState; reload: () => unknown }) {
  const { be } = useSession();
  const toast = useToast();
  const { run, busy } = useAction(reload);
  const [token, setToken] = useState<string | null>(null);
  const g = s.game;
  const back = `/g/${g.code}/host`;

  async function connect() {
    if (be.demo) {
      await (be as unknown as DemoBackend).linkTelegram(g.id);
      toast($t('Демо: чат «Пятничная катка» подключён'));
      return;
    }
    const t = await run<string>('host_tg_token', { p_game: g.id });
    if (t) { setToken(t); window.open(tgGroupLink(t), '_blank'); }
  }

  if (g.tg_linked) {
    const first = formatMessage('linked', {}, s, location.origin);
    const prefs = g.tg_prefs ?? {};
    return (
      <div className="page">
        <div className="row" style={{ gap: 12, paddingTop: 6 }}>
          <span style={{ width: 48, height: 48, borderRadius: '50%', background: 'var(--lime)', border: '3px solid var(--ink)', display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}><Check on /></span>
          <div>
            <h1 className="display d-m">{$t('ЧАТ ПОДКЛЮЧЁН')}</h1>
            <div className="small b" style={{ marginTop: 4, color: '#2E2E2E', fontWeight: 600 }}>«{g.tg_chat_title}»</div>
          </div>
        </div>
        {first && (
          <div className="col" style={{ background: '#D9DDD6', borderRadius: 20, padding: 14, gap: 6 }}>
            <span className="xs b" style={{ color: '#3A3A3A' }}>{$t('ПЕРВОЕ СООБЩЕНИЕ В ЧАТЕ')}</span>
            <div className="tg-bubble" style={{ maxWidth: 300 }}>
              <span className="xs bb">SKUFDRAFT</span>
              <span style={{ fontSize: 14, lineHeight: 1.4 }} dangerouslySetInnerHTML={{ __html: first.text.replace(/\n/g, '<br>') }} />
              {first.button && <span className="tg-btn">{first.button.text} →</span>}
            </div>
          </div>
        )}
        <div className="col" style={{ gap: 0 }}>
          <div className="section-title"><span>{$t('Что пишет бот')}</span></div>
          {PREFS.map(([k, label]) => (
            <div key={k} style={{ borderBottom: '1px solid var(--line)' }}>
              <Toggle on={prefs[k] !== false} title={label} onChange={(v) => void run('host_set_tg_prefs', { p_game: g.id, p_prefs: { [k]: v } })} />
            </div>
          ))}
          <div className="xs muted" style={{ paddingTop: 8 }}>{$t('Личные сообщения («твой ход», «освободилось место») приходят тем, кто подключил бота в профиле.')}</div>
        </div>
        <div className="grid2 push" style={{ gridTemplateColumns: 'auto minmax(0,1fr)', gap: 8 }}>
          <button className="btn-plain" disabled={busy} onClick={() => { if (confirm($t('Отключить бота от этого чата?'))) void run('host_tg_unlink', { p_game: g.id }); }}>{$t('Отключить')}</button>
          <Link to={back} className="btn btn-lime" style={{ minHeight: 48 }}>{$t('Готово')}</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <TopBar back={back} title={$t('{0} · игра {1}', [sportLabel(g), g.code.toUpperCase()])} />
      <div>
        <h1 className="display d-l">{$t('ПОДКЛЮЧИ')}<br />{$t('ЧАТ ИГРЫ')}</h1>
        <p className="lede" style={{ marginTop: 8 }}>{$t('Бот сам будет писать в ваш Telegram-чат: когда начать выборы капитанов, кто в каких командах, напомнит об игре.')}</p>
      </div>
      <div className="box col" style={{ gap: 6 }} aria-hidden="true">
        <div className="label" style={{ marginBottom: 4 }}>{$t('ТАК ЭТО БУДЕТ В TELEGRAM')}</div>
        <div className="b small" style={{ fontSize: 14 }}>{$t('Добавить бота в группу')}</div>
        {[[$t('ПК'), $t('Пятничная катка'), true], [$t('Р'), $t('Работа'), false], [$t('Д'), $t('Друзья с универа'), false]].map(([i, n, on]) => (
          <div key={n as string} className="row" style={{ minHeight: 44, padding: '0 10px', borderRadius: 12, background: on ? 'var(--lime)' : undefined }}>
            <span className="avatar" style={{ width: 30, height: 30, background: on ? 'var(--ink)' : '#D4D4D1', color: on ? 'var(--lime)' : 'var(--ink)', fontSize: 11 }}>{i}</span>
            <span className="grow b" style={{ fontWeight: on ? 700 : 600, color: on ? 'var(--ink)' : '#2E2E2E' }}>{n}</span>
          </div>
        ))}
      </div>
      <div className="col">
        {[$t('Нажми кнопку — откроется Telegram'), $t('Выбери чат с друзьями и подтверди'), $t('Вернись сюда — чат подключится сам')].map((t, i) => (
          <div key={t} className="steps-num"><span>0{i + 1}</span><span style={{ fontSize: 14 }}>{t}</span></div>
        ))}
      </div>
      {token && (
        <div className="box col" style={{ gap: 8 }}>
          <span className="b small" style={{ fontSize: 14 }}>{$t('Telegram открыл личку с ботом, а не выбор группы?')}</span>
          <span className="small" style={{ fontSize: 13, lineHeight: 1.4 }}>{$t('Открой групповой чат → название чата → «Добавить участников» → найди')} <b>@{TG_BOT}</b>{$t('. Потом отправь в группу эту команду:')}</span>
          <div className="row" style={{ gap: 8 }}>
            <code className="grow small b" style={{ wordBreak: 'break-all', background: 'var(--bg)', padding: '8px 10px', borderRadius: 10 }}>/link@{TG_BOT} {token}</code>
            <button className="icon-btn" style={{ borderRadius: 10, background: 'var(--ink)', color: 'var(--white)', width: 40, height: 40 }} aria-label={$t('Скопировать команду')}
              onClick={async () => { await copyText(`/link@${TG_BOT} ${token}`); toast($t('Команда скопирована — вставь её в чат')); }}><IconCopy size={16} /></button>
          </div>
          <span className="xs muted">{$t('После этого бот напишет в чат, а эта страница сама покажет «Чат подключён».')}</span>
        </div>
      )}
      <div className="col push" style={{ gap: 6 }}>
        <button className="btn btn-ink" disabled={busy} onClick={connect}><IconSend size={18} /> {$t('Открыть Telegram')}</button>
        <Link to={back} className="btn-text center" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{$t('Позже')}</Link>
      </div>
    </div>
  );
}
