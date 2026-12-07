import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import {
  fetchElevationProfile,
  type ElevationProfile,
  type ElevationSourceConfig,
} from './elevation';
import type { LatLon } from './geometry';

export type ElevationState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; profile: ElevationProfile }
  | { status: 'error'; message: string };

const pointKey = (p: LatLon | null) => (p ? `${p.lat.toFixed(6)},${p.lon.toFixed(6)}` : '');

/** The elevation source from the app settings; the global tiles when they cannot be read. */
export async function loadElevationSourceConfig(): Promise<ElevationSourceConfig> {
  try {
    const s = await api.getSettings();
    return {
      source: s.los_elevation_source,
      customUrl: s.los_custom_tiles_url,
      customEncoding: s.los_custom_tiles_encoding,
      customMaxZoom: s.los_custom_tiles_max_zoom,
    };
  } catch {
    return {};
  }
}

/** Ground elevation along a to b; refetches when either end moves. */
export function useElevationProfile(a: LatLon | null, b: LatLon | null) {
  const [state, setState] = useState<ElevationState>({ status: 'idle' });
  const [attempt, setAttempt] = useState(0);
  const aKey = pointKey(a);
  const bKey = pointKey(b);

  useEffect(() => {
    if (!a || !b) {
      setState({ status: 'idle' });
      return;
    }
    let cancelled = false;
    setState({ status: 'loading' });
    loadElevationSourceConfig()
      .then((config) => fetchElevationProfile(a, b, undefined, config))
      .then(
        (profile) => {
          if (!cancelled) setState({ status: 'ready', profile });
        },
        (err: unknown) => {
          // The panel shows a generic line; the cause goes to the console.
          console.warn('Line of sight: elevation profile failed', err);
          if (!cancelled) {
            setState({
              status: 'error',
              message: err instanceof Error ? err.message : String(err),
            });
          }
        }
      );
    return () => {
      cancelled = true;
    };
    // The keys stand for a and b: a new object with the same position must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aKey, bKey, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, retry };
}
