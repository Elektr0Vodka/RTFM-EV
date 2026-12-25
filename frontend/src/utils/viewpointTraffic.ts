/**
 * Packet counts of a viewpoint that is not our own radio: LAN observers, or merged.
 *
 * Merged = our own report as the regular endpoint gives it, plus the LAN extra: only
 * packets our own radio does not have (`GET /lan-observers/traffic?extra=true`). The
 * two meet here, in the browser, and nowhere else.
 *
 * `ViewpointTraffic` is LAN data as a whole: it names its source and its cells have
 * another shape than those of our own report, so it does not fit where that is
 * expected (a share or an export).
 */
import type { LanTraffic, LanTrafficCell } from '../types';
import {
  buildBuckets,
  dimensionValues,
  type DimensionValue,
  type HiddenValues,
  type PacketTypeTrafficReport,
  type TrafficBucket,
  type TrafficDimension,
} from './packetTypeTraffic';

export const HOUR = 3600;

export interface ViewpointTraffic extends LanTraffic {
  /** The part from our own radio; null when it does not take part. */
  own_packets: number | null;
}

const BUCKETS = [1, 2, 3, 6, 12, 24].map((hours) => hours * HOUR);
const TARGET_BUCKETS = 60;

/** Bucket size for a window, as the server picks it for our own report, in whole hours. */
export function hourlyBucket(spanSeconds: number): number {
  const wanted = spanSeconds / TARGET_BUCKETS;
  return BUCKETS.find((size) => size >= wanted) ?? BUCKETS[BUCKETS.length - 1];
}

/** Our own report in the buckets of the LAN answer, as cells of the same kind. */
function ownCells(own: PacketTypeTrafficReport, lan: LanTraffic): LanTrafficCell[] {
  return own.cells.map(({ count, bucket, ...kind }) => ({
    ...kind,
    data_source: 'lan_observer',
    bucket: Math.min(
      lan.bucket_count - 1,
      Math.max(
        0,
        Math.floor((own.start_ts + bucket * own.bucket_seconds - lan.start_ts) / lan.bucket_seconds)
      )
    ),
    packets: count,
  }));
}

export function combineTraffic(
  own: PacketTypeTrafficReport | null,
  lan: LanTraffic
): ViewpointTraffic {
  if (own === null) return { ...lan, own_packets: null };
  return {
    ...lan,
    own_packets: own.total_packets,
    total_packets: own.total_packets + lan.total_packets,
    cells: [...ownCells(own, lan), ...lan.cells],
  };
}

// The chart's own shaping, on counts alone: what comes out has no packets and no shape
// anything else takes.
function shape({ cells, ...rest }: ViewpointTraffic): PacketTypeTrafficReport {
  return { ...rest, cells: cells.map(({ packets, ...kind }) => ({ ...kind, count: packets })) };
}

export function viewpointBuckets(
  traffic: ViewpointTraffic,
  splitBy: TrafficDimension,
  hidden: HiddenValues
): TrafficBucket[] {
  return buildBuckets(shape(traffic), splitBy, hidden);
}

export function viewpointValues(
  traffic: ViewpointTraffic,
  dimension: TrafficDimension
): DimensionValue[] {
  return dimensionValues(shape(traffic), dimension);
}

/** Only what came in from this time on. */
export function trafficSince(traffic: ViewpointTraffic, since: number): LanTrafficCell[] {
  return traffic.cells.filter(
    (cell) => traffic.start_ts + cell.bucket * traffic.bucket_seconds >= since
  );
}

export function countPackets(cells: LanTrafficCell[]): number {
  return cells.reduce((sum, cell) => sum + cell.packets, 0);
}
