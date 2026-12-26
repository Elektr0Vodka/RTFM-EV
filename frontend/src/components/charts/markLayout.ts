import type { EventMark } from '../../types';
import type { MarkScale } from './markScale';

/** Room a flag needs; marks closer together than this become one with a count. */
export const FLAG_WIDTH = 18;
/** Wide charts get no more than about this many flags. */
const MAX_FLAGS = 24;
/** Bands lie over each other: more than this is one grey smear. */
const MAX_BANDS = 40;

export interface MarkFlag {
  /** Stays the same while its first event does. */
  key: number;
  /** Pixels from the left of the plot. */
  x: number;
  events: EventMark[];
}

export interface MarkBand {
  event: EventMark;
  x: number;
  width: number;
}

export interface MarkLayout {
  flags: MarkFlag[];
  bands: MarkBand[];
}

/**
 * Place `events` (ascending by start) on a plot of `width` pixels. A period still
 * going on runs up to `now` (unix seconds).
 */
export function layoutMarks(
  events: readonly EventMark[],
  scale: MarkScale,
  width: number,
  now: number = Date.now() / 1000
): MarkLayout {
  const placed: { event: EventMark; x: number }[] = [];
  const bands: MarkBand[] = [];
  for (const event of events) {
    const end = event.ongoing ? Math.max(now, event.starts_at) : event.ends_at;
    if (end === null) {
      const x = scale.at(event.starts_at);
      if (x !== null) placed.push({ event, x: x * width });
      continue;
    }
    const span = scale.span(event.starts_at, end);
    if (!span) continue;
    const x = span[0] * width;
    placed.push({ event, x });
    bands.push({ event, x, width: Math.max(2, span[1] * width - x) });
  }
  placed.sort((a, b) => a.x - b.x);
  const gap = Math.max(FLAG_WIDTH, width / MAX_FLAGS);
  const flags: MarkFlag[] = [];
  for (const { event, x } of placed) {
    const last = flags[flags.length - 1];
    if (last && x - last.x < gap) last.events.push(event);
    else flags.push({ key: event.id, x, events: [event] });
  }
  return { flags, bands: bands.slice(-MAX_BANDS) };
}
