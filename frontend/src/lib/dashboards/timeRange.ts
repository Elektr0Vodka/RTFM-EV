/**
 * Dashboard time ranges: resolve a stored `{window, start, end}` to absolute
 * seconds, label it, key shared queries by it, and convert the My Node page's
 * localStorage shape (datetime-local strings) to and from it.
 */
import type { TFn } from '../../i18n';
import type { DashboardTimeRange } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { BASE_TIME_RANGES, CUSTOM_RANGE_ID, type TimeRange } from '../../utils/timeRanges';
import type { StoredTimeRange } from '../../utils/timeRangePreference';

/** Windows beyond the shared base set that dashboards offer (My Node had 1y). */
export const DASHBOARD_RANGE_EXTRAS: TimeRange[] = [
  { id: '1y', labelKey: 'time_range_1y', seconds: 365 * 24 * 60 * 60 },
];

/** The live window: drawn from the in-memory packet feed, not the database. */
export const LIVE_WINDOW_ID = '20m';

const ALL_RANGES: TimeRange[] = [...BASE_TIME_RANGES, ...DASHBOARD_RANGE_EXTRAS];
const LIVE_SECONDS = 20 * 60;

export interface ResolvedRange {
  windowId: string;
  isLive: boolean;
  isCustom: boolean;
  /** False for a custom range without a usable start and end. */
  valid: boolean;
  startTs: number;
  endTs: number;
  windowSeconds: number;
}

export function resolveDashboardRange(tr: DashboardTimeRange, nowSec: number): ResolvedRange {
  if (tr.window === CUSTOM_RANGE_ID) {
    const { start, end } = tr;
    const valid =
      start !== null &&
      end !== null &&
      Number.isFinite(start) &&
      Number.isFinite(end) &&
      end > start;
    return {
      windowId: CUSTOM_RANGE_ID,
      isLive: false,
      isCustom: true,
      valid,
      startTs: valid ? start : nowSec,
      endTs: valid ? end : nowSec,
      windowSeconds: valid ? end - start : LIVE_SECONDS,
    };
  }
  const range = ALL_RANGES.find((r) => r.id === tr.window && r.seconds !== null);
  const windowId = range ? range.id : LIVE_WINDOW_ID;
  const seconds = range?.seconds ?? LIVE_SECONDS;
  return {
    windowId,
    isLive: windowId === LIVE_WINDOW_ID,
    isCustom: false,
    valid: true,
    startTs: nowSec - seconds,
    endTs: nowSec,
    windowSeconds: seconds,
  };
}

/** Shared-query key part: stable across clock ticks for presets. */
export function rangeKey(tr: DashboardTimeRange): string {
  return tr.window === CUSTOM_RANGE_ID ? `c:${tr.start}:${tr.end}` : `p:${tr.window}`;
}

export function rangeLabel(tr: DashboardTimeRange, t: TFn): string {
  if (tr.window !== CUSTOM_RANGE_ID) {
    const range = ALL_RANGES.find((r) => r.id === tr.window);
    return t('node_window_last', { label: range ? t(range.labelKey) : tr.window });
  }
  if (tr.start !== null && tr.end !== null) {
    const fmt = (sec: number) =>
      formatDateTime(new Date(sec * 1000), { month: 'short', day: 'numeric' });
    return `${fmt(tr.start)} – ${fmt(tr.end)}`;
  }
  return t('node_window_custom_range');
}

export function toLocalInput(sec: number | null): string {
  if (sec === null) return '';
  const d = new Date(sec * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(value: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export function storedToRange(stored: StoredTimeRange): DashboardTimeRange {
  if (stored.id !== CUSTOM_RANGE_ID) return { window: stored.id, start: null, end: null };
  return {
    window: CUSTOM_RANGE_ID,
    start: fromLocalInput(stored.customStart),
    end: fromLocalInput(stored.customEnd),
  };
}

export function rangeToStored(tr: DashboardTimeRange): StoredTimeRange {
  return {
    id: tr.window,
    customStart: toLocalInput(tr.start),
    customEnd: toLocalInput(tr.end),
  };
}

const isBound = (v: unknown) =>
  v === undefined || v === null || (typeof v === 'number' && Number.isFinite(v));

/** A card's own time range from its config, or null when absent or malformed. */
export function readTimeRangeOverride(config: Record<string, unknown>): DashboardTimeRange | null {
  const raw = config.time_range;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const { window, start, end } = raw as Record<string, unknown>;
  if (typeof window !== 'string' || window.length < 1 || window.length > 32) return null;
  if (!isBound(start) || !isBound(end)) return null;
  return {
    window,
    start: (start as number | null | undefined) ?? null,
    end: (end as number | null | undefined) ?? null,
  };
}
