import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../../lib/session';
import type { GameStatsData } from '../../lib/gameStats';
import { $err } from '@shared/i18n.ts';

const cache = new Map<string, GameStatsData>();

/** Статистика игры (только для состава и хоста). rev — ревизия игры: изменилась — перечитываем. */
export function useGameStats(gameId: string | undefined, rev: number | undefined, enabled = true) {
  const { be, uid } = useSession();
  const key = `${uid}:${gameId}`;
  const [data, setData] = useState<GameStatsData | null>(cache.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!gameId || !uid || !enabled) return;
    try {
      const d = await be.rpc<GameStatsData>('get_game_stats', { p_game: gameId });
      cache.set(key, d);
      setData(d); setError(null);
    } catch (e) { setError($err(e instanceof Error ? e.message : String(e))); }
  }, [be, gameId, uid, enabled, key]);
  useEffect(() => { void reload(); }, [reload, rev]);
  return { data, error, reload };
}
