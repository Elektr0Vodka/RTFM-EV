import { useEffect, useRef, useState } from 'react';

import { api, isAbortError } from '../../api';
import type { LinkPair, RawPacket } from '../../types';
import { setVisibleInterval } from '../../utils/visibleInterval';
import type { VisualizerPeriod } from '../../utils/visualizerSettings';
import { STORED_PERIODS } from './storedMesh';

const RETRY_MS = 30_000;
/** After a new packet, how long until its links are asked for; also the time between two asks. */
const TAIL_MS = 5000;

export interface StoredMesh {
  /** The links of the whole period as last asked for; null until the first answer. */
  base: LinkPair[] | null;
  /** The links used since the newest one in `base`. */
  tail: LinkPair[];
  /** The latest request for the whole period failed; `base` is from before it, or null. */
  failed: boolean;
}

const NOTHING: StoredMesh = { base: null, tail: [], failed: false };

/**
 * The links of a stored period, kept up to date while packets come in. The server decides
 * which links a packet proves, here as for the period itself: a new packet only makes this
 * ask for the seconds since the last answer. Another period drops every answer still on its way.
 */
export function useStoredMesh(period: VisualizerPeriod, packets: RawPacket[]): StoredMesh {
  const [state, setState] = useState<{ period: VisualizerPeriod; mesh: StoredMesh }>({
    period,
    mesh: NOTHING,
  });
  const heardRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (period === 'live') {
      setState({ period, mesh: NOTHING });
      return;
    }
    const { seconds, refreshMs } = STORED_PERIODS[period];
    const stopped = new AbortController();
    let base: LinkPair[] | null = null;
    let tailFrom = 0;
    let tailTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let tailAsk: AbortController | null = null;

    const publish = (mesh: Partial<StoredMesh>) =>
      setState((prev) => ({
        period,
        mesh: { ...(prev.period === period ? prev.mesh : NOTHING), ...mesh },
      }));

    const loadBase = async () => {
      const since = Math.floor(Date.now() / 1000) - seconds;
      try {
        const answer = await api.getLinkPairs(since, stopped.signal);
        if (stopped.signal.aborted) return;
        // A tail asked for before this answer starts too early for it: ask again from here.
        if (tailAsk) {
          tailAsk.abort();
          tailAsk = null;
          heardRef.current();
        }
        base = answer;
        tailFrom = answer.reduce((max, pair) => Math.max(max, pair.last_seen), since - 1) + 1;
        publish({ base, tail: [], failed: false });
      } catch (error) {
        if (stopped.signal.aborted || isAbortError(error)) return;
        publish({ failed: true });
        clearTimeout(retryTimer);
        retryTimer = setTimeout(() => void loadBase(), RETRY_MS);
      }
    };

    const loadTail = async () => {
      tailTimer = null;
      if (!base || document.hidden) return;
      tailAsk?.abort();
      const ask = new AbortController();
      tailAsk = ask;
      try {
        const tail = await api.getLinkPairs(tailFrom, ask.signal);
        if (!ask.signal.aborted) publish({ tail });
      } catch {
        // The next packet asks again, and so does the next refresh.
      } finally {
        if (tailAsk === ask) tailAsk = null;
      }
    };

    publish(NOTHING);
    void loadBase();
    const stopRefresh = setVisibleInterval(() => void loadBase(), refreshMs);
    heardRef.current = () => {
      tailTimer ??= setTimeout(() => void loadTail(), TAIL_MS);
    };
    return () => {
      heardRef.current = () => {};
      stopRefresh();
      clearTimeout(retryTimer);
      if (tailTimer) clearTimeout(tailTimer);
      tailAsk?.abort();
      stopped.abort();
    };
  }, [period]);

  const newest = packets[packets.length - 1];
  const seenRef = useRef(newest);
  useEffect(() => {
    if (seenRef.current === newest) return;
    seenRef.current = newest;
    heardRef.current();
  }, [newest]);

  return state.period === period ? state.mesh : NOTHING;
}
