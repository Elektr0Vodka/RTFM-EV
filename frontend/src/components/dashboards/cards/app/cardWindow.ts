import { DASHBOARD_RANGE_EXTRAS } from '../../../../lib/dashboards/timeRange';
import type { DashboardTimeRange } from '../../../../types';
import {
  BASE_TIME_RANGES,
  CUSTOM_RANGE_ID,
  resolveRange,
  type TimeRange,
} from '../../../../utils/timeRanges';

/** Windows a chart card may pick instead of the dashboard's. */
export const CARD_WINDOW_OPTIONS: TimeRange[] = BASE_TIME_RANGES;

/** Windows this short or shorter refresh every 30 s, like the Mesh Health page. */
const AUTO_REFRESH_MAX_SECONDS = 3600;
const AUTO_REFRESH_MS = 30_000;

export interface CardWindow {
  /** Part of a shared-query key: the window id, or `custom:<start>-<end>`. */
  key: string;
  refreshMs: number | undefined;
  /** Absolute range, worked out when the fetch runs so a refresh moves along. */
  resolve: () => { startTs: number; endTs: number } | null;
}

/** The window a chart card uses: its own override, else the dashboard's range. */
export function cardWindow(tr: DashboardTimeRange, override: string | null): CardWindow {
  const own = override ? CARD_WINDOW_OPTIONS.find((r) => r.id === override) : undefined;
  if (own) return relative(own.id);
  if (tr.window === CUSTOM_RANGE_ID) {
    const { start, end } = tr;
    return {
      key: `custom:${start}-${end}`,
      refreshMs: undefined,
      resolve: () => resolveRange(CUSTOM_RANGE_ID, { customStartSec: start, customEndSec: end }),
    };
  }
  return relative(tr.window);
}

function relative(id: string): CardWindow {
  // The dashboard header also offers the longer extras (1y).
  const seconds =
    [...BASE_TIME_RANGES, ...DASHBOARD_RANGE_EXTRAS].find((r) => r.id === id)?.seconds ?? null;
  return {
    key: id,
    refreshMs:
      seconds !== null && seconds <= AUTO_REFRESH_MAX_SECONDS ? AUTO_REFRESH_MS : undefined,
    resolve: () => resolveRange(id, { extras: DASHBOARD_RANGE_EXTRAS }),
  };
}

/** A stored window override: a known window id, else null (follow the dashboard). */
export function parseWindowOverride(v: unknown): string | null {
  return typeof v === 'string' && CARD_WINDOW_OPTIONS.some((r) => r.id === v) ? v : null;
}
