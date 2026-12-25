import { useCallback, useEffect, useRef, useState } from 'react';

import { api, isAbortError } from '../../api';
import { useT } from '../../i18n';
import { useViewpoint } from '../../stores/viewpointStore';
import type { LanTraffic } from '../../types';
import { errorText } from '../../utils/localizedError';
import type { PacketTypeTrafficReport } from '../../utils/packetTypeTraffic';
import { setVisibleInterval } from '../../utils/visibleInterval';
import {
  HOUR,
  combineTraffic,
  hourlyBucket,
  type ViewpointTraffic,
} from '../../utils/viewpointTraffic';

const REFRESH_MS = 60_000;

/** The answer when no observer takes part: nothing on top of our own report. */
function noObservers(startTs: number, endTs: number, bucketSeconds: number): LanTraffic {
  return {
    data_source: 'lan_observer',
    start_ts: startTs,
    end_ts: endTs,
    bucket_seconds: bucketSeconds,
    bucket_count: Math.ceil((endTs - startTs) / bucketSeconds),
    total_packets: 0,
    receptions: {},
    filling: false,
    counted_from: null,
    unknown: 0,
    known_from: null,
    cells: [],
  };
}

/** Packets per kind and time in the chosen viewpoint, over the last `hours`. */
export function useViewpointTraffic({
  hours,
  refreshKey = 0,
  onLoadingChange,
}: {
  hours: number;
  refreshKey?: number;
  onLoadingChange?: (loading: boolean) => void;
}): { traffic: ViewpointTraffic | null; error: string | null } {
  const t = useT();
  const { ownRadio, shown } = useViewpoint();
  const [traffic, setTraffic] = useState<ViewpointTraffic | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(0);

  const load = useCallback(
    async (visible: boolean, signal: AbortSignal) => {
      const request = ++latest.current;
      if (visible) onLoadingChange?.(true);
      const endTs = Math.floor(Date.now() / 1000);
      // Observers are counted per hour, so our own part starts at a whole hour too.
      const startTs = Math.floor((endTs - hours * HOUR) / HOUR) * HOUR;
      try {
        // Ours first: a packet that reaches our own radio in between is then missing for
        // a moment, not counted twice.
        const own: PacketTypeTrafficReport | null = ownRadio
          ? await api.packetTypeTraffic(startTs, endTs, signal)
          : null;
        const bucketSeconds = own
          ? Math.max(HOUR, own.bucket_seconds)
          : hourlyBucket(endTs - startTs);
        const lan =
          shown.length === 0
            ? noObservers(startTs, endTs, bucketSeconds)
            : await api.lanTraffic(
                {
                  observers: shown.map((observer) => observer.public_key),
                  startTs,
                  endTs,
                  bucketSeconds,
                  extra: ownRadio,
                },
                signal
              );
        if (request !== latest.current) return;
        setTraffic(combineTraffic(own, lan));
        setError(null);
      } catch (err) {
        // A failed refresh in the background keeps what is on the page.
        if (request === latest.current && visible && !isAbortError(err))
          setError(errorText(err, t));
      } finally {
        if (request === latest.current) onLoadingChange?.(false);
      }
    },
    [hours, ownRadio, shown, onLoadingChange, t]
  );

  // Another viewpoint or window; a refresh keeps what is there until the answer is in.
  useEffect(() => setTraffic(null), [load]);
  useEffect(() => {
    const controller = new AbortController();
    void load(true, controller.signal);
    const stop = setVisibleInterval(() => void load(false, controller.signal), REFRESH_MS);
    return () => {
      stop();
      controller.abort();
    };
  }, [load, refreshKey]);

  return { traffic, error };
}
