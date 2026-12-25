import { useEffect, useState } from 'react';

import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import type { LanTraffic } from '../../types';
import { errorText } from '../../utils/localizedError';
import { HOUR, hourlyBucket } from '../../utils/viewpointTraffic';
import { setVisibleInterval } from '../../utils/visibleInterval';

const REFRESH_MS = 5 * 60_000;

/** What one observer heard in the last `hours`, the running hour included. */
export function useObserverTraffic(
  publicKey: string,
  hours: number
): { traffic: LanTraffic | null; error: string | null } {
  const t = useT();
  const [traffic, setTraffic] = useState<LanTraffic | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const load = async (first: boolean) => {
      const endTs = Math.floor(Date.now() / 1000);
      try {
        const next = await api.lanTraffic(
          {
            observers: [publicKey],
            startTs: (Math.floor(endTs / HOUR) - hours + 1) * HOUR,
            endTs: (Math.floor(endTs / HOUR) + 1) * HOUR,
            bucketSeconds: hourlyBucket(hours * HOUR),
            extra: false,
          },
          controller.signal
        );
        if (controller.signal.aborted) return;
        setTraffic(next);
        setError(null);
      } catch (err) {
        // A failed refresh in the background keeps what is there.
        if (first && !isAbortError(err)) setError(errorText(err, t));
      }
    };
    setTraffic(null);
    setError(null);
    void load(true);
    const stop = setVisibleInterval(() => void load(false), REFRESH_MS);
    return () => {
      stop();
      controller.abort();
    };
  }, [publicKey, hours, t]);

  return { traffic, error };
}
