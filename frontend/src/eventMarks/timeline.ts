// Where the overview chart of the Event log puts its events: one row per
// category, with a line of marks and up to three lines of bars. Pure.

import type { TimelineEvent } from '../types';

/** Room of one mark and height of one line: also the smallest press target. */
export const MARK_ROOM = 24;
/** A period narrower than this is drawn as a mark; its card says how long it was. */
const MIN_BAR = 16;
/** Lines of bars in a row; what overlaps more than this becomes one bar with a count. */
export const MAX_LINES = 3;
/** Space between two bars on one line. */
const BAR_GAP = 2;
const DAY = 86400;
/** The shortest time the whole log is drawn over. */
const MIN_SPAN = 7 * DAY;

export interface TimelineRange {
  /** Unix seconds. */
  from: number;
  to: number;
  now: number;
}

export interface TimelineItem {
  kind: 'mark' | 'bar';
  /** Pixels from the left of the plot: the middle of a mark, the start of a bar. */
  x: number;
  /** Of a bar. */
  width: number;
  /** 0 is the line of the marks, 1 and up those of the bars. */
  line: number;
  /** By start; more than one when they lie too close together to tell apart. */
  events: TimelineEvent[];
  /** The bar goes on outside the chart. */
  cutStart: boolean;
  cutEnd: boolean;
}

export interface TimelineRow {
  categoryId: number;
  /** Events in the range. */
  count: number;
  /** By place, for the arrow keys. */
  items: TimelineItem[];
  hasMarks: boolean;
  /** Lines of bars used. */
  lines: number;
}

const endOf = (event: TimelineEvent, now: number) =>
  event.ongoing ? Math.max(now, event.starts_at) : (event.ends_at ?? event.starts_at);

/** The last `seconds`, or with null the whole log: from its first event to its last, or now. */
export function timelineRange(
  events: readonly TimelineEvent[],
  seconds: number | null,
  now: number
): TimelineRange {
  if (seconds !== null) return { from: now - seconds, to: now, now };
  let from = now - MIN_SPAN;
  let to = now;
  for (const event of events) {
    from = Math.min(from, event.starts_at);
    to = Math.max(to, endOf(event, now));
  }
  return { from, to, now };
}

/** Pixels from the left; half a mark is kept free at both ends of the range. */
export function timelineX(at: number, range: TimelineRange, width: number): number {
  const pad = MARK_ROOM / 2;
  const x = pad + ((at - range.from) / (range.to - range.from)) * (width - 2 * pad);
  return Math.max(0, Math.min(width, x));
}

function layoutRow(
  categoryId: number,
  events: readonly TimelineEvent[],
  range: TimelineRange,
  width: number
): TimelineRow {
  const marks: TimelineItem[] = [];
  const bars: TimelineItem[] = [];
  /** The last bar on each line. */
  const last: TimelineItem[] = [];
  const points: { x: number; event: TimelineEvent }[] = [];
  for (const event of events) {
    const end = endOf(event, range.now);
    const x = timelineX(event.starts_at, range, width);
    const right = timelineX(end, range, width);
    if (right - x < MIN_BAR) {
      const middle = Math.max(MARK_ROOM / 2, Math.min(width - MARK_ROOM / 2, (x + right) / 2));
      points.push({ x: middle, event });
      continue;
    }
    const cutStart = event.starts_at < range.from;
    const cutEnd = end > range.to;
    let line = last.findIndex((bar) => bar.x + bar.width + BAR_GAP <= x);
    if (line < 0) line = last.length;
    if (line === MAX_LINES) {
      const bar = last[MAX_LINES - 1];
      bar.events.push(event);
      bar.width = Math.max(bar.width, right - bar.x);
      bar.cutEnd ||= cutEnd;
      continue;
    }
    const bar: TimelineItem = {
      kind: 'bar',
      x,
      width: right - x,
      line: line + 1,
      events: [event],
      cutStart,
      cutEnd,
    };
    last[line] = bar;
    bars.push(bar);
  }
  // A short period stands at its middle, so not always in the order of the starts.
  points.sort((a, b) => a.x - b.x);
  for (const { x, event } of points) {
    const before = marks[marks.length - 1];
    if (before && x - before.x < MARK_ROOM) {
      before.events.push(event);
      continue;
    }
    marks.push({
      kind: 'mark',
      x,
      width: 0,
      line: 0,
      events: [event],
      cutStart: false,
      cutEnd: false,
    });
  }
  for (const { events: group } of marks) {
    group.sort((a, b) => a.starts_at - b.starts_at || a.id - b.id);
  }
  return {
    categoryId,
    count: events.length,
    items: [...marks, ...bars].sort((a, b) => a.x - b.x || a.line - b.line),
    hasMarks: marks.length > 0,
    lines: last.length,
  };
}

/** The rows of the categories with an event in the range. `events` are by start. */
export function layoutTimeline(
  events: readonly TimelineEvent[],
  range: TimelineRange,
  width: number
): Map<number, TimelineRow> {
  const perCategory = new Map<number, TimelineEvent[]>();
  for (const event of events) {
    if (event.starts_at > range.to || endOf(event, range.now) < range.from) continue;
    const list = perCategory.get(event.category_id);
    if (list) list.push(event);
    else perCategory.set(event.category_id, [event]);
  }
  return new Map(
    [...perCategory].map(([id, list]) => [id, layoutRow(id, list, range, width)] as const)
  );
}

export interface TimelineTick {
  /** Unix seconds: a local midnight, or a round time of day. */
  at: number;
  unit: 'minute' | 'day' | 'month' | 'year';
}

/** Minutes. */
const TIME_STEPS = [1, 5, 15, 30, 60, 180, 360, 720];
/** Up to this many days the dates alone say too little, so the axis has times. */
const TIMES_UP_TO = 2;
const DAY_STEPS = [1, 2, 7];
const MONTH_STEPS = [1, 3, 6, 12, 24, 60, 120];

/** Times of day, whole local days, Mondays, months or years, at most about `max` of them. */
export function timelineTicks({ from, to }: TimelineRange, max: number): TimelineTick[] {
  const ticks: TimelineTick[] = [];
  const add = (date: Date, unit: TimelineTick['unit']) => {
    const at = date.getTime() / 1000;
    if (at >= from && at <= to) ticks.push({ at, unit });
  };
  const start = new Date(from * 1000);
  const days = (to - from) / DAY;
  const timeStep = days <= TIMES_UP_TO && TIME_STEPS.find((step) => (days * 1440) / step <= max);
  if (timeStep) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    for (; date.getTime() / 1000 <= to; date.setMinutes(date.getMinutes() + timeStep)) {
      add(date, date.getHours() + date.getMinutes() === 0 ? 'day' : 'minute');
    }
    return ticks;
  }
  const dayStep = DAY_STEPS.find((step) => days / step <= max);
  if (dayStep) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate());
    if (dayStep === 7) date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
    for (; date.getTime() / 1000 <= to; date.setDate(date.getDate() + dayStep)) add(date, 'day');
    return ticks;
  }
  const months = days / 30;
  let step = MONTH_STEPS.find((s) => months / s <= max) ?? 120;
  while (months / step > max) step *= 2;
  const first = start.getFullYear() * 12 + start.getMonth();
  const date = new Date(0, 0, 1);
  date.setFullYear(0, first - (first % step), 1);
  for (; date.getTime() / 1000 <= to; date.setMonth(date.getMonth() + step)) {
    add(date, step >= 12 ? 'year' : 'month');
  }
  return ticks;
}
