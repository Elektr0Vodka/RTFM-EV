// Reach forecast calibration: the reads behind the "How good is this forecast
// here" section. All GET requests to this app's own backend:
// - /api/statistics/noise-floor for the last 24 hours (the noise floor option);
// - /api/reach/measured-links for the node standing on the site (last CALIBRATION_DAYS days);
// - /api/wardrive-admin/map/points (only when the Wardrive plugin is on) for
//   receptions heard straight from that node inside the disc.
// Nothing is written, nothing goes over the radio.

import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { adminCoverageApi } from '../../components/wardriveAdminCoverageApi';
import { fetchAllPoints, POINTS_CAP } from '../../wardrive/coverage/api';
import type { LatLon } from '../../los/geometry';
import type { RadioConfig, ReachMeasuredLink } from '../../types';
import {
  measuredByNode,
  medianDbm,
  senderIdsFor,
  sensitivityWithFloor,
  siteNode,
  thermalFloorDbm,
  type KnownPosition,
  type WardriveReception,
} from './calibration';

/** Measurements (links and Wardrive) of the last this many days: old ones say
 * little about today's antennas, and the window bounds the server's read. */
export const CALIBRATION_DAYS = 30;

/** The measured noise floor is the median of this window. */
export const NOISE_WINDOW_S = 24 * 3600;

export interface NoiseFloorOption {
  on: boolean;
  setOn: (on: boolean) => void;
  /** Median of the last 24 h in dBm; null without samples; undefined while loading. */
  floorDbm: number | null | undefined;
  thermalDbm: number;
  /** The sensitivity the forecast uses: with the measured floor when on and higher. */
  sensitivityDbm: number;
  measuredApplied: boolean;
}

/** The "measured noise floor instead of thermal" option and the sensitivity it gives. */
export function useNoiseFloorOption(sf: number, bwKhz: number): NoiseFloorOption {
  const [on, setOn] = useState(false);
  const [floorDbm, setFloorDbm] = useState<number | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const end = Math.floor(Date.now() / 1000);
        const rows = await api.getNoiseFloorHistory(end - NOISE_WINDOW_S, end);
        if (live) setFloorDbm(medianDbm(rows.map((r) => r.noise_floor_dbm)));
      } catch {
        if (live) setFloorDbm(null);
      }
    })();
    return () => {
      live = false;
    };
  }, []);
  const applied = sensitivityWithFloor(
    sf,
    bwKhz,
    on && typeof floorDbm === 'number' ? floorDbm : null
  );
  return {
    on,
    setOn,
    floorDbm,
    thermalDbm: thermalFloorDbm(bwKhz),
    sensitivityDbm: applied.sensitivityDbm,
    measuredApplied: applied.measuredApplied,
  };
}

export type LoadState<T> =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; data: T }
  | { status: 'unavailable' };

function useMeasuredLinks(key: string | null): LoadState<ReachMeasuredLink[]> {
  const [state, setState] = useState<{ key: string; value: LoadState<ReachMeasuredLink[]> }>({
    key: '',
    value: { status: 'idle' },
  });
  useEffect(() => {
    if (!key) return;
    let live = true;
    (async () => {
      try {
        const res = await api.getReachMeasuredLinks(key, CALIBRATION_DAYS);
        if (live) setState({ key, value: { status: 'ready', data: res.links } });
      } catch {
        if (live) setState({ key, value: { status: 'unavailable' } });
      }
    })();
    return () => {
      live = false;
    };
  }, [key]);
  if (!key) return { status: 'idle' };
  return state.key === key ? state.value : { status: 'loading' };
}

export interface WardriveData {
  receptions: WardriveReception[];
  /** The server's read cap or the page cap cut the list. */
  truncated: boolean;
}

function useWardriveFrom(
  key: string | null,
  site: LatLon | null,
  radiusKm: number
): LoadState<WardriveData> {
  const ask = key && site ? `${key}|${site.lat}|${site.lon}|${radiusKm}` : '';
  const [state, setState] = useState<{ ask: string; value: LoadState<WardriveData> }>({
    ask: '',
    value: { status: 'idle' },
  });
  useEffect(() => {
    if (!ask || !key || !site) return;
    const ctrl = new AbortController();
    const dLat = radiusKm / 111.32;
    const dLon = dLat / Math.max(0.01, Math.cos((site.lat * Math.PI) / 180));
    const bbox = [
      Math.max(-90, site.lat - dLat),
      Math.max(-180, site.lon - dLon),
      Math.min(90, site.lat + dLat),
      Math.min(180, site.lon + dLon),
    ].join(',');
    (async () => {
      try {
        const page = await fetchAllPoints(
          adminCoverageApi(),
          {
            since: String(Math.floor(Date.now() / 1000) - CALIBRATION_DAYS * 86400),
            until: String(Math.floor(Date.now() / 1000)),
            sender: senderIdsFor(key),
            bbox,
          },
          POINTS_CAP,
          ctrl.signal
        );
        if (ctrl.signal.aborted) return;
        setState({
          ask,
          value: {
            status: 'ready',
            data: {
              truncated: page.truncated,
              receptions: page.points.map((p) => ({
                lat: p.lat,
                lon: p.lon,
                rssi: p.rssi,
                accuracy: p.accuracy,
                hops: p.hops,
                sender: { kind: p.sender.kind, id: p.sender.id },
              })),
            },
          },
        });
      } catch {
        // The plugin is off (404), or the read failed: no Wardrive comparison.
        if (!ctrl.signal.aborted) setState({ ask, value: { status: 'unavailable' } });
      }
    })();
    return () => ctrl.abort();
    // site and key are in `ask`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  if (!ask) return { status: 'idle' };
  return state.ask === ask ? state.value : { status: 'loading' };
}

export interface ReachCalibrationData {
  /** The node standing on the site (a contact or this radio), or null. */
  node: KnownPosition | null;
  /** Every located node, this radio included: the other ends of links. */
  positions: KnownPosition[];
  links: LoadState<ReachMeasuredLink[]>;
  /** Measured link to the site's node, by the other end's key (lowercase). */
  byNode: Map<string, ReachMeasuredLink>;
  wardrive: LoadState<WardriveData>;
}

export function useReachCalibration(opts: {
  site: LatLon | null;
  nodes: KnownPosition[];
  config: RadioConfig | null | undefined;
  radiusKm: number;
}): ReachCalibrationData {
  const { site, nodes, config, radiusKm } = opts;
  const positions = useMemo(() => {
    const out = nodes.map((n) => ({ ...n, id: n.id.toLowerCase() }));
    if (config?.public_key && (config.lat !== 0 || config.lon !== 0)) {
      const id = config.public_key.toLowerCase();
      if (!out.some((n) => n.id === id))
        out.push({ id, name: config.name, lat: config.lat, lon: config.lon });
    }
    return out;
  }, [nodes, config]);
  const node = useMemo(() => siteNode(site, positions), [site, positions]);
  const links = useMeasuredLinks(node?.id ?? null);
  const wardrive = useWardriveFrom(node?.id ?? null, site, radiusKm);
  const byNode = useMemo(
    () =>
      links.status === 'ready'
        ? measuredByNode(
            links.data,
            positions.map((p) => p.id)
          )
        : new Map<string, ReachMeasuredLink>(),
    [links, positions]
  );
  return { node, positions, links, byNode, wardrive };
}
