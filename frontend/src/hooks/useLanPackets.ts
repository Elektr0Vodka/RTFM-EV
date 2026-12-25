import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api, isAbortError } from '../api';
import type { LanPacket } from '../types';
import { subscribeLanPacketsEvents } from '../utils/lanObserverEvents';

const PAGE_LIMIT = 200;
/** Rows the live feed keeps, as many as it keeps of our own packets. */
const MAX_LIVE = 500;

export interface LanPackets {
  /** Oldest first, like the packets of our own radio. */
  rows: LanPacket[];
  loading: boolean;
  error: string | null;
  nextCursor: number | null;
  loadOlder: () => Promise<void>;
}

function merged(...lists: LanPacket[][]): LanPacket[] {
  const byId = new Map(lists.flat().map((packet) => [packet.id, packet]));
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/**
 * Packets that LAN observers reported: a window from the past (`startTs`, `endTs`), or
 * the newest ones kept up to date. Asks for nothing while `enabled` is false.
 */
export function useLanPackets({
  enabled,
  observers,
  startTs,
  endTs,
  refreshToken = 0,
}: {
  enabled: boolean;
  /** Only what these reported; keep the array the same between renders. */
  observers?: string[];
  startTs?: number;
  endTs?: number;
  refreshToken?: number;
}): LanPackets {
  const live = startTs === undefined;
  const [rows, setRows] = useState<LanPacket[]>([]);
  const [nextCursor, setNextCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  const load = useCallback(
    async (beforeId: number | null, keep: boolean) => {
      const id = ++request.current;
      setLoading(true);
      try {
        const page = await api.lanPackets({
          limit: PAGE_LIMIT,
          beforeId,
          startTs,
          endTs,
          observers,
        });
        if (id !== request.current) return;
        setRows((current) => merged(keep ? current : [], page.packets));
        setNextCursor(page.next_cursor);
        setError(null);
      } catch (err) {
        if (id === request.current && !isAbortError(err)) setError(String(err));
      } finally {
        if (id === request.current) setLoading(false);
      }
    },
    [startTs, endTs, observers]
  );

  useEffect(() => {
    setRows([]);
    setNextCursor(null);
    setError(null);
    if (enabled) void load(null, false);
    return () => {
      request.current += 1;
    };
  }, [enabled, load, refreshToken]);

  useEffect(() => {
    if (!enabled || !live) return;
    return subscribeLanPacketsEvents(({ receptions, more }) => {
      const wanted = observers
        ? receptions.filter((packet) => observers.includes(packet.public_key))
        : receptions;
      setRows((current) => merged(current, wanted).slice(-MAX_LIVE));
      if (more > 0) void load(null, true);
    });
  }, [enabled, live, load, observers]);

  const loadOlder = useCallback(async () => {
    if (nextCursor !== null) await load(nextCursor, true);
  }, [load, nextCursor]);

  return useMemo(
    () => ({ rows, loading, error, nextCursor, loadOlder }),
    [rows, loading, error, nextCursor, loadOlder]
  );
}
