/** Figures for the list and the page of a LAN observer. For showing only, as all LAN data. */
import type {
  LanFilter,
  LanFilterRate,
  LanFilterTotals,
  LanPacket,
  LanStatusSample,
  LanTraffic,
} from '../types';

/** Packets per bucket, all kinds together; a bucket without any stays, as 0. */
export function packetsPerHour(traffic: LanTraffic): number[] {
  const counts = new Array<number>(traffic.bucket_count).fill(0);
  for (const { bucket, packets } of traffic.cells) counts[bucket] += packets;
  return counts;
}

export interface HeardSignal {
  snr: number;
  rssi: number;
}

/** Signal of what it heard; a packet it sent itself has none. */
export function heardSignals(packets: LanPacket[]): HeardSignal[] {
  return packets.flatMap(({ direction, snr, rssi }) =>
    direction === 'rx' && snr !== null && rssi !== null ? [{ snr, rssi }] : []
  );
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** A frequency error with its sign, as "+210 Hz". */
export function hertz(value: number): string {
  const rounded = Math.round(value) || 0; // no -0
  return `${rounded > 0 ? '+' : ''}${rounded} Hz`;
}

export interface NoiseDay {
  /** Local midnight, in ms. */
  day: number;
  /** Mean noise floor per hour of the day, null without a report. */
  hours: (number | null)[];
}

export function noiseByHour(samples: LanStatusSample[]): {
  days: NoiseDay[];
  low: number;
  high: number;
} {
  const found = new Map<number, number[][]>();
  for (const { received_at, noise_floor } of samples) {
    if (noise_floor === null) continue;
    const time = new Date(received_at * 1000);
    const hour = time.getHours();
    const day = time.setHours(0, 0, 0, 0);
    const hours = found.get(day) ?? Array.from({ length: 24 }, () => []);
    hours[hour].push(noise_floor);
    found.set(day, hours);
  }
  const mean = (values: number[]) =>
    values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
  const days = [...found]
    .sort(([a], [b]) => a - b)
    .map(([day, hours]) => ({ day, hours: hours.map(mean) }));
  const all = days.flatMap(({ hours }) => hours.filter((value) => value !== null));
  return {
    days,
    low: all.reduce((a, b) => Math.min(a, b), Infinity),
    high: all.reduce((a, b) => Math.max(a, b), -Infinity),
  };
}

/** All drops together, of the rules it reported; null when it reported none. */
export function filterDrops({ allow: _relayed, ...drops }: LanFilterTotals): number | null {
  // Not `data_source`, which the server puts in everything from an observer.
  const reported = Object.values(drops).filter((value) => typeof value === 'number');
  return reported.length ? reported.reduce((sum, value) => sum + value, 0) : null;
}

/** The points of a graph, with an empty one where the line has a gap, and its dry runs. */
export function rateLine(
  rates: LanFilterRate[],
  key: 'dropped' | 'forged' | 'forged_dm' | 'air_gate'
): { points: { time: number; value: number | null }[]; shaded: [number, number][] } {
  const points: { time: number; value: number | null }[] = [];
  const shaded: [number, number][] = [];
  let last: LanFilterRate | null = null;
  for (const rate of rates) {
    const value = rate[key];
    if (value === null) continue;
    const goesOn: boolean =
      last !== null &&
      rate.start <= last.time &&
      (rate.reset ?? 0) <= last.time &&
      rate.dry_run === last.dry_run;
    if (last && !goesOn) points.push({ time: (last.time + rate.time) / 2, value: null });
    points.push({ time: rate.time, value });
    if (rate.dry_run) {
      if (goesOn) shaded[shaded.length - 1][1] = rate.time;
      else shaded.push([rate.start, rate.time]);
    }
    last = rate;
  }
  return { points, shaded };
}

/**
 * The totals also count drops from when the dry run was the other way: the firmware goes on
 * with the same counters, until a restart or until its statistics are cleared. 'maybe' when
 * the history cannot tell on which side of a switch or a restart the drops were.
 */
export function mixedTotals(
  rates: LanFilterRate[],
  report: LanFilter,
  receivedAt: number
): 'sure' | 'maybe' | null {
  if (report.dryrun === null) return null;
  const since = Math.max(
    receivedAt - (report.uptime_secs ?? Infinity),
    ...rates.map(({ reset }) => reset ?? 0)
  );
  const other = rates.filter(
    ({ time, dry_run, dropped }) =>
      time > since && dry_run !== null && dry_run !== report.dryrun && (dropped ?? 0) > 0
  );
  if (other.some(({ start }) => start >= since)) return 'sure';
  return other.length || rates.some(({ switched }) => (switched ?? 0) > since) ? 'maybe' : null;
}

/** What was known, with a newer answer in place of the buckets it has again. */
export function addRates(
  known: LanFilterRate[],
  newer: LanFilterRate[],
  after: number,
  since: number
): LanFilterRate[] {
  return [...known.filter(({ bucket, time }) => bucket < after && time >= since), ...newer];
}

/** Periods to choose from, in days: the usual ones within the history, and all of it. */
export function periodsFor(historyDays: number): number[] {
  return [...[1, 3, 7, 30].filter((days) => days < historyDays), historyDays];
}

// `ERR_EVENT_*` in `Dispatcher.h` of the observer firmware: 16 bits that stay set until a
// restart or a reset of the statistics.
const FAULTS = [
  [1, 'queue_full'],
  [2, 'cad'],
  [4, 'start_rx'],
  [8, 'watchdog'],
] as const;

export interface RadioFaults {
  known: (typeof FAULTS)[number][1][];
  /** The bits another firmware set that have no name here. */
  unknown: number;
  /** How many there are, those included. */
  count: number;
}

export function radioFaults(errors: number): RadioFaults {
  const known = FAULTS.filter(([bit]) => errors & bit);
  const unknown = known.reduce((rest, [bit]) => rest & ~bit, errors);
  let count = known.length;
  for (let rest = unknown; rest > 0; rest >>>= 1) count += rest & 1;
  return { known: known.map(([, name]) => name), unknown, count };
}
