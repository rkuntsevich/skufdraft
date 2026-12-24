import { $err } from '@shared/i18n.ts';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import type { Backend } from './backend';
import type { GameState, Profile } from '@shared/types.ts';
import { forSport } from '@shared/domain.ts';

interface SessionValue {
  be: Backend;
  uid: string | null;
  profile: Profile | null;
  refreshProfile: () => Promise<void>;
}

const SessionCtx = createContext<SessionValue | null>(null);

export function SessionProvider({ be, children }: { be: Backend; children: ReactNode }) {
  const [uid, setUid] = useState(be.uid());
  const [profile, setProfile] = useState<Profile | null>(null);

  const refreshProfile = useCallback(async () => {
    if (!be.uid()) { setProfile(null); return; }
    try { setProfile(await be.rpc<Profile | null>('get_me')); } catch { setProfile(null); }
  }, [be]);

  useEffect(() => {
    void refreshProfile();
    return be.onAuthChange((u) => { setUid(u); void refreshProfile(); });
  }, [be, refreshProfile]);

  return <SessionCtx.Provider value={{ be, uid, profile, refreshProfile }}>{children}</SessionCtx.Provider>;
}

export function useSession() {
  const v = useContext(SessionCtx);
  if (!v) throw new Error('no session');
  return v;
}

// ── Тосты ──

interface Toast { id: number; text: string; error?: boolean }
const ToastCtx = createContext<(text: string, error?: boolean) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<number>();
  const show = useCallback((text: string, error?: boolean) => {
    window.clearTimeout(timer.current);
    setToast({ id: Date.now(), text: error ? $err(text) : text, error });
    timer.current = window.setTimeout(() => setToast(null), error ? 4200 : 2400);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      {toast && <div key={toast.id} className={`toast${toast.error ? ' error' : ''}`} role="status">{toast.text}</div>}
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);

// ── Игра: загрузка и живое обновление ──

// В футбольной игре у всех на карточках футбольный опыт и уровень.
function forGameSport(s: GameState): GameState {
  const sp = s.game.discipline;
  return {
    ...s,
    host: forSport(s.host, sp),
    players: s.players.map((p) => forSport(p, sp)),
    my_guests: s.my_guests?.map((p) => forSport(p, sp)),
  };
}

export function useGame(code: string | undefined) {
  const { be, uid } = useSession();
  const [state, setState] = useState<GameState | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const load = useCallback(async () => {
    if (!code) return;
    const my = ++seq.current;
    try {
      const s = await be.rpc<GameState | null>('get_game', { p_code: code });
      if (my === seq.current) { setState(s && forGameSport(s)); setError(null); }
    } catch (e) {
      if (my === seq.current) setError($err(e instanceof Error ? e.message : String(e)));
    }
  }, [be, code]);

  useEffect(() => { void load(); }, [load, uid]);

  const gameId = state?.game.id;
  useEffect(() => {
    if (!gameId) return;
    return be.subscribe(gameId, () => void load());
  }, [be, gameId, load]);

  return { state, error, reload: load };
}

// Выполнить действие: блокирует кнопку, показывает ошибку, перезагружает игру.
export function useAction(after?: () => unknown) {
  const { be } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: string, args: Record<string, unknown> = {}, okText?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const r = await be.rpc<T>(fn, args);
      if (okText) toast(okText);
      await after?.();
      return r;
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), true);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [be, toast, after]);
  return { run, busy };
}

export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
