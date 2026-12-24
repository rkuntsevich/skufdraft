import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { GameState } from '@shared/types.ts';
import { useAction } from '../../lib/session';
import { Radio, TopBar } from '../../ui/kit';
import { HostGuard, useHostGame } from './HostPanel';
import { $t } from '@shared/i18n.ts';

export function HostPlace() {
  const { state, reload } = useHostGame();
  return <HostGuard s={state}>{(s) => <Inner s={s} reload={reload} />}</HostGuard>;
}

function Inner({ s, reload }: { s: GameState; reload: () => unknown }) {
  const g = s.game;
  const nav = useNavigate();
  const { run, busy } = useAction(reload);
  const sorted = [...s.place_options].sort((a, b) => b.votes - a.votes);
  const [pick, setPick] = useState(sorted[0]?.id);
  const top = sorted[0]?.votes ?? 0;
  const tie = g.place_status === 'tie';
  const chosen = s.place_options.find((o) => o.id === pick);

  async function choose() {
    await run('host_set_place', { p_game: g.id, p_option: pick }, $t('Место выбрано — игроки увидят'));
    nav(`/g/${g.code}/host`);
  }

  return (
    <div className="page">
      <TopBar back={`/g/${g.code}/host`} right={<span className="tag">{$t('Ты хост')}</span>} />
      <div>
        <h1 className="display d-xl">{tie ? <>{$t('НИЧЬЯ')}<br />{$t('ЗА КЛУБ')}</> : <>{$t('ВЫБРАТЬ')}<br />{$t('МЕСТО')}</>}</h1>
        <p className="lede" style={{ marginTop: 8 }}>
          {tie ? $t('Голосование закрылось с равным счётом. Последнее слово за тобой.')
               : g.place_status === 'decided' ? $t('Сейчас: {0}. Можно поменять.', [g.place_text])
               : $t('Голосование ещё идёт — но можно решить за всех прямо сейчас.')}
        </p>
      </div>
      <div className="col">
        {sorted.map((o) => (
          <button key={o.id} className={`option${pick === o.id ? ' on' : ''}`} style={{ minHeight: 76 }} onClick={() => setPick(o.id)}>
            <Radio on={pick === o.id} />
            <span className="col grow" style={{ gap: 2 }}>
              <span className="u" style={{ fontSize: 16 }}>{o.name}</span>
              <span className="xs b muted" style={{ fontWeight: 600 }}>{o.votes === top && tie ? $t('ничья · {0} гол.', [o.votes]) : $t('{0} гол.', [o.votes])}</span>
            </span>
            <span className="u9" style={{ fontSize: 30 }}>{o.votes}</span>
          </button>
        ))}
      </div>
      <div className="dashed"><b>{$t('Ничья за капитанов')}</b> {$t('решается сама — по уровню карточки. Если и уровни равны, ты увидишь такой же экран с выбором.')}</div>
      <div className="col push" style={{ gap: 6 }}>
        <div className="xs b muted center" style={{ fontWeight: 600 }}>{$t('Игроки увидят «место выбрал хост», бот напишет в чат')}</div>
        <button className="btn btn-lime" disabled={busy || !pick} onClick={choose}>{$t('Выбрать')} {chosen?.name}</button>
      </div>
    </div>
  );
}
