import { useEffect, useRef, useState } from 'react';

import { isAbortError } from '../../api';
import { setVisibleInterval } from '../../utils/visibleInterval';

/** How often everything about an observer that is not pushed is asked for again. */
export const LAN_REFRESH_MS = 5 * 60_000;

/**
 * What `load` gives, now and again every few minutes. Another `load` starts over, another
 * `refreshKey` only asks again; a later failure keeps what is there. `error` is that of
 * the first answer.
 */
export function useRefreshed<T>(
  load: (signal: AbortSignal) => Promise<T>,
  refreshKey = 0
): {
  value: T | null;
  error: unknown;
} {
  const [state, setState] = useState<{ value: T | null; error: unknown }>({
    value: null,
    error: null,
  });

  const shownOf = useRef<typeof load | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const run = async () => {
      try {
        const value = await load(signal);
        if (!signal.aborted) setState({ value, error: null });
      } catch (error) {
        if (signal.aborted || isAbortError(error)) return;
        setState((current) => (current.value === null ? { value: null, error } : current));
      }
    };
    if (shownOf.current !== load) setState({ value: null, error: null });
    shownOf.current = load;
    void run();
    const stop = setVisibleInterval(() => void run(), LAN_REFRESH_MS);
    return () => {
      stop();
      controller.abort();
    };
  }, [load, refreshKey]);

  return state;
}
