/**
 * Stored history turned into `{ts, value}` points, plus the maths the
 * presentations share. Pure: no fetching here.
 */
import type { TFn } from '../../../../i18n';
import type {
  AirtimeSample,
  BatterySample,
  NoiseFloorSample,
  SnmpHistoryEntry,
  StatisticsResponse,
  TelemetryHistoryEntry,
} from '../../../../types';
import type { RelayDetailResponse } from '../../../MeshRelayReceptionPanel';
import { isSnmpSentinel } from '../../../snmp/snmpFields';
import type { EntityMetricRef, EntityThresholds } from './entityConfig';
import { snmpField } from './metrics';

export interface Point {
  ts: number;
  value: number;
}

export type EntityStatusValue = 'ok' | 'warn' | 'stale' | 'no_data';

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function byTime(points: Point[]): Point[] {
  return points.sort((a, b) => a.ts - b.ts);
}

export function telemetryPoints(entries: TelemetryHistoryEntry[], m: EntityMetricRef): Point[] {
  const out: Point[] = [];
  for (const entry of entries) {
    const value =
      m.channel === null
        ? entry.data[m.key]
        : entry.data.lpp_sensors?.find((s) => s.type_name === m.key && s.channel === m.channel)
            ?.value;
    if (isNumber(value)) out.push({ ts: entry.timestamp, value });
  }
  return byTime(out);
}

export function snmpPoints(entries: SnmpHistoryEntry[], key: string): Point[] {
  const field = snmpField(key);
  const out: Point[] = [];
  for (const entry of entries) {
    const value = entry.values[key];
    if (!isNumber(value) || (field && isSnmpSentinel(field, value))) continue;
    out.push({ ts: entry.timestamp, value });
  }
  return byTime(out);
}

export interface OwnRadioRaw {
  battery?: BatterySample[];
  noise?: NoiseFloorSample[];
  airtime?: AirtimeSample[];
  stats?: StatisticsResponse;
}

export function ownRadioPoints(key: string, raw: OwnRadioRaw): Point[] {
  const pick = <T>(rows: T[] | undefined, ts: (r: T) => number, value: (r: T) => unknown) => {
    const out: Point[] = [];
    for (const row of rows ?? []) {
      const v = value(row);
      if (isNumber(v)) out.push({ ts: ts(row), value: v });
    }
    return byTime(out);
  };
  switch (key) {
    case 'battery_volts':
      return pick(
        raw.battery,
        (r) => r.timestamp,
        (r) => r.battery_mv / 1000
      );
    case 'noise_floor_dbm':
      return pick(
        raw.noise,
        (r) => r.timestamp,
        (r) => r.noise_floor_dbm
      );
    case 'airtime_tx_pct':
      return pick(
        raw.airtime,
        (r) => r.timestamp,
        (r) => r.tx_pct
      );
    case 'airtime_rx_pct':
      return pick(
        raw.airtime,
        (r) => r.timestamp,
        (r) => r.rx_pct
      );
    case 'rx_errors':
      return pick(
        raw.airtime,
        (r) => r.timestamp,
        (r) => r.rx_errors
      );
    case 'packets_per_hour':
      return pick(
        raw.stats?.packets_per_hour_72h,
        (r) => r.timestamp,
        (r) => r.count
      );
    default:
      return [];
  }
}

export function signalPoints(detail: RelayDetailResponse, key: 'snr' | 'rssi'): Point[] {
  const out: Point[] = [];
  for (const row of detail.series) {
    const value = key === 'snr' ? row.avg_snr : row.avg_rssi;
    if (isNumber(value)) out.push({ ts: row.ts, value });
  }
  return byTime(out);
}

export function inWindow(points: Point[], startTs: number, endTs: number): Point[] {
  return points.filter((p) => p.ts >= startTs && p.ts <= endTs);
}

export function latestPoint(points: Point[]): Point | null {
  return points.length > 0 ? points[points.length - 1] : null;
}

export function isOutside(value: number, th: EntityThresholds): boolean {
  return (
    (th.warn_below !== null && value < th.warn_below) ||
    (th.warn_above !== null && value > th.warn_above)
  );
}

export function entityStatus(
  latest: Point | null,
  th: EntityThresholds,
  staleAfterSec: number,
  nowSec: number
): EntityStatusValue {
  if (latest === null) return 'no_data';
  if (nowSec - latest.ts > staleAfterSec) return 'stale';
  return isOutside(latest.value, th) ? 'warn' : 'ok';
}

export function gaugeFraction(value: number, min: number, max: number): number {
  if (max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/** "just now", "5 min ago", "3 h ago", "2 d ago"; a reading from the future is "just now". */
export function formatAge(ageSec: number, t: TFn): string {
  const sec = Math.round(ageSec);
  if (sec < 90) return t('dashboards_age_now');
  if (sec < 3600) return t('dashboards_age_minutes', { count: Math.round(sec / 60) });
  if (sec < 86400) return t('dashboards_age_hours', { count: Math.round(sec / 3600) });
  return t('dashboards_age_days', { count: Math.round(sec / 86400) });
}
