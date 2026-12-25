import { useCallback } from 'react';

import { api } from '../../api';
import { useT } from '../../i18n';
import type { LanTraffic } from '../../types';
import { errorText } from '../../utils/localizedError';
import { HOUR, hourlyBucket } from '../../utils/viewpointTraffic';
import { useRefreshed } from './useRefreshed';

/** What one observer heard in the last `hours`, the running hour included. */
export function useObserverTraffic(
  publicKey: string,
  hours: number
): { traffic: LanTraffic | null; error: string | null } {
  const t = useT();
  const load = useCallback(
    (signal: AbortSignal) => {
      const hour = Math.floor(Date.now() / 1000 / HOUR);
      return api.lanTraffic(
        {
          observers: [publicKey],
          startTs: (hour - hours + 1) * HOUR,
          endTs: (hour + 1) * HOUR,
          bucketSeconds: hourlyBucket(hours * HOUR),
          extra: false,
        },
        signal
      );
    },
    [publicKey, hours]
  );
  const { value, error } = useRefreshed(load);
  return { traffic: value, error: error === null ? null : errorText(error, t) };
}
