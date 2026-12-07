/**
 * Data shaping for the Mesh Health "Packet types" chart.
 *
 * `GET /api/packets/type-traffic` answers with one cell per (bucket, payload
 * type, route, path hash size). The chart splits the series by one of those
 * three dimensions and filters on the other two, so a view change needs no new
 * request.
 */

export interface PacketTypeTrafficCell {
  bucket: number;
  payload_type: string;
  route_type: string;
  /** Bytes per path hash (1-3); 0 = unknown. */
  hash_size: number;
  count: number;
}

export interface PacketTypeTrafficReport {
  start_ts: number;
  end_ts: number;
  bucket_seconds: number;
  bucket_count: number;
  total_packets: number;
  cells: PacketTypeTrafficCell[];
}

export type TrafficDimension = 'type' | 'route' | 'hash';

export const TRAFFIC_DIMENSIONS: TrafficDimension[] = ['type', 'route', 'hash'];

/** Values switched off per dimension. */
export type HiddenValues = Record<TrafficDimension, ReadonlySet<string>>;

export const NOTHING_HIDDEN: HiddenValues = {
  type: new Set(),
  route: new Set(),
  hash: new Set(),
};

export function cellValue(cell: PacketTypeTrafficCell, dimension: TrafficDimension): string {
  if (dimension === 'type') return cell.payload_type;
  if (dimension === 'route') return cell.route_type;
  return String(cell.hash_size);
}

// Fixed orders, so the colours and legend do not move as counts change.
const ROUTE_ORDER = ['Flood', 'TransportFlood', 'Direct', 'TransportDirect', 'Unknown'];
const HASH_ORDER = ['1', '2', '3', '0'];

function fixedOrder(dimension: TrafficDimension): string[] | null {
  if (dimension === 'route') return ROUTE_ORDER;
  if (dimension === 'hash') return HASH_ORDER;
  return null;
}

export interface DimensionValue {
  value: string;
  total: number;
}

/**
 * Every value of `dimension` in the report with its total. Routes and hash
 * sizes keep a fixed order; payload types are sorted by count, largest first.
 */
export function dimensionValues(
  report: PacketTypeTrafficReport,
  dimension: TrafficDimension
): DimensionValue[] {
  const totals = new Map<string, number>();
  for (const cell of report.cells) {
    const value = cellValue(cell, dimension);
    totals.set(value, (totals.get(value) ?? 0) + cell.count);
  }
  const order = fixedOrder(dimension);
  const rank = (value: string) => {
    const index = order ? order.indexOf(value) : -1;
    return index === -1 ? Number.MAX_SAFE_INTEGER : index;
  };
  return [...totals.entries()]
    .map(([value, total]) => ({ value, total }))
    .sort((a, b) =>
      order
        ? rank(a.value) - rank(b.value) || a.value.localeCompare(b.value)
        : b.total - a.total || a.value.localeCompare(b.value)
    );
}

export interface TrafficBucket {
  /** Unix seconds at the start of the bucket. */
  ts: number;
  /** Count per series value; only values with packets in this bucket. */
  counts: Record<string, number>;
}

/**
 * One entry per bucket, counted per value of `splitBy`. Cells whose value on
 * another dimension is hidden are left out; hidden values of `splitBy` itself
 * stay in, so the legend can still show their totals (the chart skips them).
 */
export function buildBuckets(
  report: PacketTypeTrafficReport,
  splitBy: TrafficDimension,
  hidden: HiddenValues
): TrafficBucket[] {
  const buckets: TrafficBucket[] = Array.from({ length: report.bucket_count }, (_, i) => ({
    ts: report.start_ts + i * report.bucket_seconds,
    counts: {},
  }));
  for (const cell of report.cells) {
    const filtered = TRAFFIC_DIMENSIONS.some(
      (dimension) => dimension !== splitBy && hidden[dimension].has(cellValue(cell, dimension))
    );
    if (filtered) continue;
    const bucket = buckets[cell.bucket];
    if (!bucket) continue;
    const value = cellValue(cell, splitBy);
    bucket.counts[value] = (bucket.counts[value] ?? 0) + cell.count;
  }
  return buckets;
}

/** Sum of the `shown` series in one bucket. */
export function bucketTotal(bucket: TrafficBucket, shown: readonly string[]): number {
  let total = 0;
  for (const value of shown) total += bucket.counts[value] ?? 0;
  return total;
}

/** A copy of `hidden` with `value` of `dimension` switched on or off. */
export function toggleHidden(
  hidden: HiddenValues,
  dimension: TrafficDimension,
  value: string
): HiddenValues {
  const next = new Set(hidden[dimension]);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return { ...hidden, [dimension]: next };
}
