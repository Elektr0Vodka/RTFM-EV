/** Figures for the list and the page of a LAN observer. For showing only, as all LAN data. */
import type {
  LanFilterSample,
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
  const reported = Object.values(drops).filter((value) => value !== null);
  return reported.length ? reported.reduce((sum, value) => sum + value, 0) : null;
}

/**
 * Drops per hour between two reports, from the running totals, as the SNMP graphs do it:
 * no point when the observer restarted or its statistics were cleared in between.
 */
export function dropRates(
  samples: LanFilterSample[],
  key: 'dropped' | 'forged' | 'air_gate'
): { time: number; value: number }[] {
  const points: { time: number; value: number }[] = [];
  let last: LanFilterSample | null = null;
  for (const sample of samples) {
    const total = sample[key];
    if (total === null) continue;
    if (last) {
      const seconds = sample.received_at - last.received_at;
      const more = total - last[key]!;
      if (seconds > 0 && more >= 0 && !restarted(last, sample)) {
        points.push({
          time: sample.received_at,
          value: Math.round((more / seconds) * 3600 * 100) / 100,
        });
      }
    }
    last = sample;
  }
  return points;
}

function restarted(before: LanFilterSample, after: LanFilterSample): boolean {
  const differs = (a: number | null, b: number | null) => a !== null && b !== null && a !== b;
  return (
    differs(before.boot_id, after.boot_id) ||
    (before.uptime_secs !== null &&
      after.uptime_secs !== null &&
      after.uptime_secs < before.uptime_secs)
  );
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
