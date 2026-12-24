import { useEffect, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { useSession, useToast } from '../lib/session';
import type { GameState } from '@shared/types.ts';
import { fmt, modeLabel } from '@shared/domain.ts';
import { GoogleG, IconClose } from '../ui/icons';
import { Avatar, LangSwitch } from '../ui/kit';
import type { DemoBackend } from '../demo/demoBackend';
import { tierOf } from '@shared/domain.ts';
import { $t } from '@shared/i18n.ts';

export function Login() {
  const { be, uid } = useSession();
  const toast = useToast();
  const [params] = useSearchParams();
  const next = params.get('next') || '/';
  const code = next.match(/^\/g\/([a-z0-9]+)/)?.[1];
  const [game, setGame] = useState<GameState | null>(null);

  useEffect(() => {
    if (code) be.rpc<GameState | null>('get_game', { p_code: code }).then(setGame).catch(() => undefined);
  }, [be, code]);

  if (uid) return <Navigate to={next} replace />;
  const g = game?.game;
  const demo = be.demo ? (be as unknown as DemoBackend) : null;

  return (
    <div className="page">
      <div className="row between">
        <span className="u9" style={{ fontSize: 18 }}>SKUFDRAFT</span>
        <span className="row" style={{ gap: 10 }}>
          <LangSwitch />
          <Link to={code ? `/g/${code}` : '/'} className="icon-btn" aria-label={$t('Закрыть')}><IconClose size={16} /></Link>
        </span>
      </div>

      {g && (
        <div className="dark row" style={{ gap: 14, padding: '14px 16px', borderRadius: 18 }}>
          <span className="u9" style={{ fontSize: 34, color: 'var(--lime)', letterSpacing: '-0.06em', lineHeight: 1 }}>CS2</span>
          <span className="col g4" style={{ gap: 2 }}>
            <span className="b" style={{ fontSize: 14 }}>{game.host.name} {$t('зовёт на игру')}</span>
            <span className="small muted">{fmt(g.starts_at, g.tz, 'date')} · {fmt(g.starts_at, g.tz, 'time')} · {modeLabel(g)} · {g.count_in}/{g.max_players}</span>
          </span>
        </div>
      )}

      <h1 className="display" style={{ fontSize: 'clamp(30px, 9.6vw, 40px)', letterSpacing: '-0.045em' }}>{$t('ВОЙДИ,')}<br />{$t('ЧТОБЫ')}<br /><span className="hl">{code ? $t('ЗАПИСАТЬСЯ') : $t('ИГРАТЬ')}</span></h1>

      <div className="col">
        {[$t('Твоя карточка и опыт сохранятся между играми'), $t('Никто не запишется под твоим именем'), $t('Один тап — без паролей и регистрации')]
          .map((t, i) => <div key={t} className="steps-num"><span>0{i + 1}</span><span style={{ fontSize: 15 }}>{t}</span></div>)}
      </div>

      <div className="col push" style={{ gap: 12 }}>
        {!demo && (
          <button className="btn-plain full" style={{ minHeight: 60, fontSize: 16, background: 'var(--white)' }}
            onClick={() => be.signIn(next).catch((e) => toast(String(e.message ?? e), true))}>
            <GoogleG /> {$t('Продолжить с Google')}
          </button>
        )}
        {demo && (
          <div className="col" style={{ gap: 8 }}>
            <div className="dashed">
              <b>{$t('Демо-режим.')}</b> {$t('Здесь будет вход через Google. Пока выбери, за кого играть, — остальные будут ботами.')}
            </div>
            <div className="grid3" style={{ gap: 8 }}>
              {demo.users.map((u) => (
                <button key={u.id} className="btn-plain" style={{ minHeight: 48, padding: '0 8px', gap: 6, justifyContent: 'flex-start', background: 'var(--white)' }}
                  onClick={() => demo.switchUser(u.id)}>
                  <Avatar p={{ name: u.name, photo: null, tier: tierOf(u.xp) }} size={26} />
                  <span className="nowrap" style={{ fontSize: 13 }}>{u.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="xs muted center" style={{ lineHeight: 1.45 }}>
          {$t('Берём только имя, почту и аватарку. Почту никто из игроков не увидит.')}
        </div>
      </div>
    </div>
  );
}
