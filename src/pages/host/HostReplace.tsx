import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { GameState } from '@shared/types.ts';
import { teamName } from '@shared/domain.ts';
import { useAction, useToast } from '../../lib/session';
import { copyText, inviteUrl } from '../../lib/util';
import { Radio, TierDot, TopBar } from '../../ui/kit';
import { HostGuard, useHostGame } from './HostPanel';
import { $t } from '@shared/i18n.ts';

export function HostReplace() {
  const { state, reload } = useHostGame();
  return <HostGuard s={state}>{(s) => <Inner s={s} reload={reload} />}</HostGuard>;
}

function Inner({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const nav = useNavigate();
  const toast = useToast();
  const { run, busy } = useAction(reload);
  const dropped = s.players.filter((p) => p.status === 'out' && p.team);
  const waiting = s.players.filter((p) => p.status === 'wait');
  const [outId, setOutId] = useState(dropped[0]?.id);
  const [mode, setMode] = useState<'replace' | 'redraft'>(waiting.length ? 'replace' : 'redraft');
  const [cand, setCand] = useState(waiting[0]?.id);
  const out = dropped.find((p) => p.id === outId) ?? dropped[0];
  const canRedraft = g.status === 'ready';

  if (!out) {
    return (
      <div className="page">
        <TopBar back={`/g/${g.code}/host`} right={<span className="tag">{$t('Ты хост')}</span>} />
        <h1 className="display d-xl">{$t('ВСЕ')}<br />{$t('НА МЕСТЕ')}</h1>
        <p className="lede">{$t('Никто не выбыл из команд. Если кто-то отпишется после драфта — здесь можно будет поставить замену.')}</p>
        <Link to={`/g/${g.code}/host`} className="btn btn-ink push">{$t('В панель хоста')}</Link>
      </div>
    );
  }

  async function submit() {
    if (mode === 'replace' && cand) {
      const name = waiting.find((w) => w.id === cand)?.name;
      const r = await run('host_replace', { p_game: g.id, p_out: out!.id, p_in: cand }, $t('{0} в составе', [name]));
      if (r !== undefined) nav(`/g/${g.code}/host`);
    } else {
      const r = await run('host_redraft', { p_game: g.id }, $t('Драфт перезапущен'));
      if (r !== undefined) nav(`/g/${g.code}`);
    }
  }

  return (
    <div className="page tight">
      <TopBar back={`/g/${g.code}/host`} right={<span className="tag">{$t('Ты хост')}</span>} />
      <div>
        <h1 className="display d-l">{out.name.toUpperCase()}<br />{$t('ВЫБЫЛ')}</h1>
        <p className="lede" style={{ marginTop: 8 }}>{$t('Он отписался из «')}{teamName(s, out.team!)}{$t('» после драфта. В команде теперь на одного меньше.')}</p>
      </div>
      {dropped.length > 1 && (
        <div className="row wrap" style={{ gap: 6 }}>
          {dropped.map((p) => (
            <button key={p.id} className="btn-plain" style={{ minHeight: 36, ...(p.id === out.id ? { background: 'var(--ink)', color: 'var(--lime)' } : {}) }} onClick={() => setOutId(p.id)}>{p.name}</button>
          ))}
        </div>
      )}

      <button className={`option${mode === 'replace' ? ' on' : ''}`} style={{ alignItems: 'flex-start' }} onClick={() => setMode('replace')}>
        <span style={{ paddingTop: 2 }}><Radio on={mode === 'replace'} /></span>
        <span className="col" style={{ gap: 2 }}><span className="bb" style={{ fontSize: 16 }}>{$t('Поставить замену')}</span>
          <span className="small muted">{$t('Новый игрок займёт место')} {out.name}{$t(', остальные составы не меняются')}</span></span>
      </button>
      <button className={`option${mode === 'redraft' ? ' on' : ''}`} style={{ alignItems: 'flex-start' }} disabled={!canRedraft} onClick={() => setMode('redraft')}>
        <span style={{ paddingTop: 2 }}><Radio on={mode === 'redraft'} /></span>
        <span className="col" style={{ gap: 2 }}><span className="bb" style={{ fontSize: 16 }}>{$t('Перезапустить драфт')}</span>
          <span className="small muted">{canRedraft ? $t('Команды распустятся, капитаны выберут игроков заново') : $t('Игра уже идёт — только замена')}</span></span>
      </button>

      {mode === 'replace' && (
        <div className="col" style={{ gap: 0 }}>
          <div className="section-title"><span>{$t('Лист ожидания')}</span></div>
          {waiting.length === 0 && <div className="small muted" style={{ padding: '10px 0' }}>{$t('Пока пусто. Позови кого-то по ссылке — он встанет в очередь.')}</div>}
          {waiting.map((c) => (
            <button key={c.id} className={`pick-row${cand === c.id ? ' on-white' : ''}`} onClick={() => setCand(c.id)}>
              <Radio on={cand === c.id} />
              <TierDot tier={c.tier} />
              <span className="grow b" style={{ fontSize: 15 }}>{c.name}</span>
              <span className="u" style={{ fontSize: 12 }}>{c.xp} XP</span>
            </button>
          ))}
          <button className="btn-text" style={{ alignSelf: 'flex-start' }} onClick={async () => { await copyText(inviteUrl(g.code, g.lang)); toast($t('Ссылка скопирована')); }}>{$t('Позвать кого-то ещё по ссылке')}</button>
        </div>
      )}
      {mode === 'redraft' && <div className="dashed">{$t('Капитаны останутся те же. Им придёт сообщение в Telegram, тактика сбросится.')}</div>}

      <button className="btn btn-lime push" disabled={busy || (mode === 'replace' && !cand)} onClick={submit}>
        {mode === 'replace' ? $t('На замену: {0}', [waiting.find((w) => w.id === cand)?.name ?? '']) : $t('Перезапустить драфт')}
      </button>
    </div>
  );
}
