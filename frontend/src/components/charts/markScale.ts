import type { ChartWindow } from '../../lib/chartZoom';

// Where a moment falls on a chart's X axis, as a fraction (0..1) of the plot.
// Pure maths, shared by the event marks of every kind of chart. All times are
// unix seconds.

/** Data collected per bin: a bar, or a point that stands for a stretch of time. */
export interface MarkBins {
  /** Start of each bin, ascending. */
  starts: readonly number[];
  /** Length of a bin; without it the usual distance between two starts. */
  seconds?: number;
}

export interface MarkScale {
  /** The time the chart shows. */
  from: number;
  to: number;
  /** Null for a moment the chart does not show. */
  at: (time: number) => number | null;
  /** The part of a period the chart shows; null for none of it. */
  span: (start: number, end: number) => [number, number] | null;
  /**
   * The time under a fraction of the plot: the moment on a time axis, both ends
   * of the bin on a chart of bins.
   */
  pick: (fraction: number) => { start: number; end: number };
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/** The usual distance between two starts (gaps in the data do not count for much). */
export function binSeconds({ starts, seconds }: MarkBins): number {
  if (seconds) return seconds;
  const steps: number[] = [];
  for (let i = 1; i < starts.length; i += 1) {
    if (starts[i] > starts[i - 1]) steps.push(starts[i] - starts[i - 1]);
  }
  steps.sort((a, b) => a - b);
  return steps[Math.floor(steps.length / 2)] ?? 1;
}

/** The bin that holds `time`; `i + 0.5` in a gap after bin i; null outside all of them. */
function binAt(starts: readonly number[], seconds: number, time: number): number | null {
  if (starts.length === 0 || time < starts[0]) return null;
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  if (time < starts[lo] + seconds) return lo;
  return lo === starts.length - 1 ? null : lo + 0.5;
}

/** A period cut to the time shown; null when it lies outside. */
function cut(from: number, to: number, start: number, end: number): [number, number] | null {
  return end < from || start > to ? null : [Math.max(start, from), Math.min(end, to)];
}

/** An axis that runs over time. With bins, a moment sits on the start of its bin. */
export function timeScale(domain: ChartWindow, bins?: MarkBins): MarkScale | null {
  const [from, last] = domain;
  if (!(last > from)) return null;
  const seconds = bins ? binSeconds(bins) : 0;
  const to = last + seconds;
  const frac = (time: number) => (time - from) / (last - from);
  const at = (time: number) => {
    const bin = bins ? binAt(bins.starts, seconds, time) : null;
    const x = frac(bins && bin !== null && Number.isInteger(bin) ? bins.starts[bin] : time);
    return x >= 0 && x <= 1 ? x : null;
  };
  return {
    from,
    to,
    at,
    span: (start, end) => {
      const shown = cut(from, to, start, end);
      return shown && [clamp01(at(shown[0]) ?? frac(shown[0])), clamp01(frac(shown[1]))];
    },
    pick: (fraction) => {
      const time = from + clamp01(fraction) * (last - from);
      const bin = bins ? binAt(bins.starts, seconds, time) : null;
      if (bins && bin !== null && Number.isInteger(bin)) {
        return { start: bins.starts[bin], end: bins.starts[bin] + seconds };
      }
      return { start: Math.round(time), end: Math.round(time) };
    },
  };
}

/** An axis that counts the bins: `domain` is in positions, 0 is the first bin. */
export function indexScale(domain: ChartWindow, bins: MarkBins): MarkScale | null {
  const { starts } = bins;
  const [first, last] = domain;
  if (starts.length === 0 || !(last > first)) return null;
  const seconds = binSeconds(bins);
  const from = starts[Math.max(0, Math.min(starts.length - 1, Math.ceil(first)))];
  const to = starts[Math.max(0, Math.min(starts.length - 1, Math.floor(last)))] + seconds;
  const frac = (bin: number) => (bin - first) / (last - first);
  const at = (time: number) => {
    const bin = binAt(starts, seconds, time);
    const x = bin === null ? -1 : frac(bin);
    return x >= 0 && x <= 1 ? x : null;
  };
  return {
    from,
    to,
    at,
    span: (start, end) => {
      const shown = cut(from, to, start, end);
      return shown && [at(shown[0]) ?? 0, at(shown[1]) ?? 1];
    },
    pick: (fraction) => {
      const position = first + clamp01(fraction) * (last - first);
      const bin = Math.max(0, Math.min(starts.length - 1, Math.round(position)));
      return { start: starts[bin], end: starts[bin] + seconds };
    },
  };
}

/**
 * The visible bins of a hand-drawn chart, filling the plot. `band`: each bin has
 * its own strip (bars); `point`: the first and last sit on the edges; `time`:
 * placed by their time.
 */
export type BinAlign = 'band' | 'point' | 'time';

export function binScale(bins: MarkBins, align: BinAlign): MarkScale | null {
  const { starts } = bins;
  const n = starts.length;
  if (n === 0) return null;
  const seconds = binSeconds(bins);
  const from = starts[0];
  const last = starts[n - 1];
  if (align === 'time') return timeScale([from, last], bins);
  if (align === 'point' && n > 1) return indexScale([0, n - 1], bins);
  const to = last + seconds;
  const at = (time: number) => {
    const bin = binAt(starts, seconds, time);
    return bin === null ? null : (bin + 0.5) / n;
  };
  return {
    from,
    to,
    at,
    span: (start, end) => {
      const shown = cut(from, to, start, end);
      if (!shown) return null;
      // From the left edge of the first bin to the right edge of the last one.
      const a = binAt(starts, seconds, shown[0]) ?? 0;
      const b = binAt(starts, seconds, shown[1]) ?? n - 1;
      return [Math.ceil(a) / n, (Math.floor(b) + 1) / n];
    },
    pick: (fraction) => {
      const bin = Math.min(n - 1, Math.floor(clamp01(fraction) * n));
      return { start: starts[bin], end: starts[bin] + seconds };
    },
  };
}
