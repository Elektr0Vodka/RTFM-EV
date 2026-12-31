import { describe, expect, it } from 'vitest';

import {
  layoutTimeline,
  MARK_ROOM,
  MAX_LINES,
  timelineRange,
  timelineTicks,
  timelineX,
} from '../eventMarks/timeline';
import type { TimelineEvent } from '../types';

const DAY = 86400;
const NOW = 1_770_000_000;
const RANGE = { from: NOW - 100 * DAY, to: NOW, now: NOW };
/** Ten pixels per day. */
const WIDTH = 1000 + MARK_ROOM;

/** An event `ago` days before now. */
const event = (id: number, ago: number, patch: Partial<TimelineEvent> = {}): TimelineEvent => ({
  id,
  category_id: 1,
  title: `E${id}`,
  starts_at: NOW - ago * DAY,
  ends_at: null,
  ongoing: false,
  hidden: false,
  subject_type: 'install',
  subject_key: null,
  subject_name: null,
  ...patch,
});
const period = (id: number, ago: number, days: number) =>
  event(id, ago, { ends_at: NOW - (ago - days) * DAY });
const row = (events: TimelineEvent[], range = RANGE) => layoutTimeline(events, range, WIDTH).get(1);
const ids = (events: TimelineEvent[], range = RANGE) =>
  row(events, range)?.items.map((item) => [item.kind, item.line, item.events.map((e) => e.id)]);

describe('overview chart: range', () => {
  it('ends now for a number of days', () => {
    expect(timelineRange([event(1, 400)], 30 * DAY, NOW)).toEqual({
      from: NOW - 30 * DAY,
      to: NOW,
      now: NOW,
    });
  });

  it('covers the whole log, a planned event and one still going on', () => {
    const planned = event(3, -20, { ends_at: NOW + 25 * DAY });
    const running = event(1, 400, { ongoing: true });
    expect(timelineRange([running, event(2, 10), planned], null, NOW)).toMatchObject({
      from: NOW - 400 * DAY,
      to: NOW + 25 * DAY,
    });
    // A log of one event of today still has a width.
    expect(timelineRange([event(1, 0)], null, NOW).from).toBe(NOW - 7 * DAY);
  });
});

describe('overview chart: places', () => {
  it('has a row per category with an event in the range, with its count', () => {
    const rows = layoutTimeline(
      [event(1, 200), event(2, 50, { category_id: 2 }), event(3, 20), event(4, 10)],
      RANGE,
      WIDTH
    );
    expect([...rows].map(([id, r]) => [id, r.count])).toEqual([
      [2, 1],
      [1, 2],
    ]);
  });

  it('draws a moment as a mark and a period as a bar over its time', () => {
    const { items, hasMarks, lines } = row([period(1, 60, 20), event(2, 10)])!;
    expect(items[0]).toMatchObject({ kind: 'bar', line: 1, cutStart: false, cutEnd: false });
    expect(items[0].x).toBeCloseTo(12 + 400);
    expect(items[0].width).toBeCloseTo(200);
    expect(items[1]).toMatchObject({ kind: 'mark', line: 0 });
    expect(items[1].x).toBeCloseTo(12 + 900);
    expect({ hasMarks, lines }).toEqual({ hasMarks: true, lines: 1 });
  });

  it('draws a period too short for a bar as a mark', () => {
    expect(ids([period(1, 60, 1)])).toEqual([['mark', 0, [1]]]);
  });

  it('joins marks that would lie over each other and keeps every event', () => {
    const events = [event(1, 50), event(2, 49), event(3, 48.5), event(4, 40)];
    expect(ids(events)).toEqual([
      ['mark', 0, [1, 2, 3]],
      ['mark', 0, [4]],
    ]);
  });

  it('puts overlapping periods on lines of their own and uses a free line again', () => {
    expect(ids([period(1, 90, 30), period(2, 80, 30), period(3, 40, 10)])).toEqual([
      ['bar', 1, [1]],
      ['bar', 2, [2]],
      ['bar', 1, [3]],
    ]);
  });

  it('joins what overlaps more than the lines there are, over the time of both', () => {
    const { items, lines } = row([
      period(1, 90, 50),
      period(2, 88, 50),
      period(3, 86, 10),
      period(4, 84, 40),
    ])!;
    expect(lines).toBe(MAX_LINES);
    expect(items.map((item) => item.events.map((e) => e.id))).toEqual([[1], [2], [3, 4]]);
    expect(items[2].x).toBeCloseTo(12 + 140);
    expect(items[2].width).toBeCloseTo(420);
  });

  it('runs an event that is still going on up to now, whatever its start', () => {
    const [item] = row([event(1, 300, { ongoing: true })])!.items;
    expect(item).toMatchObject({ kind: 'bar', x: 0, cutStart: true, cutEnd: false });
    expect(item.width).toBeCloseTo(timelineX(NOW, RANGE, WIDTH));
  });

  it('cuts a period at both ends of the range and leaves out what is outside it', () => {
    const [item] = row([period(1, 300, 400)])!.items;
    expect(item).toMatchObject({ x: 0, width: WIDTH, cutStart: true, cutEnd: true });
    expect(row([period(1, 300, 100), event(2, -5)])).toBeUndefined();
  });

  it('loses no event and keeps marks apart in a full log', () => {
    const events = Array.from({ length: 5000 }, (_, i) =>
      i % 3 ? event(i, 100 - i / 50) : period(i, 100 - i / 50, (i % 40) / 4)
    );
    const { items, lines } = row(events)!;
    const seen = items.flatMap((item) => item.events.map((e) => e.id));
    expect(seen.length).toBe(5000);
    expect(new Set(seen).size).toBe(5000);
    expect(lines).toBeLessThanOrEqual(MAX_LINES);
    const marks = items.filter((item) => item.kind === 'mark').map((item) => item.x);
    marks.slice(1).forEach((x, i) => expect(x - marks[i]).toBeGreaterThanOrEqual(MARK_ROOM));
    for (let line = 1; line <= MAX_LINES; line++) {
      const bars = items.filter((item) => item.line === line);
      bars.slice(1).forEach((bar, i) => {
        expect(bar.x).toBeGreaterThanOrEqual(bars[i].x + bars[i].width);
      });
    }
  });
});

describe('overview chart: dates under it', () => {
  const at = (text: string) => new Date(text).getTime() / 1000;
  const range = (from: string, to: string) => ({ from: at(from), to: at(to), now: at(to) });
  const days = (ticks: { at: number }[]) =>
    ticks.map((tick) => {
      const d = new Date(tick.at * 1000);
      return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()} ${d.getHours()}`;
    });

  it('are times of day over a few hours, with the date at midnight', () => {
    const ticks = timelineTicks(range('2026-04-08T20:10', '2026-04-09T05:00'), 5);
    expect(days(ticks)).toEqual(['2026-4-8 21', '2026-4-9 0', '2026-4-9 3']);
    expect(ticks.map((tick) => tick.unit)).toEqual(['minute', 'day', 'minute']);
    // The night the clock changes too.
    const night = timelineTicks(range('2026-03-28T22:00', '2026-03-29T10:00'), 6);
    expect(days(night)).toEqual(['2026-3-29 0', '2026-3-29 3', '2026-3-29 6', '2026-3-29 9']);
    expect(timelineTicks(range('2026-04-08T20:10', '2026-04-08T20:20'), 5)).toHaveLength(3);
  });

  it('are Mondays, also over a change of the clock', () => {
    const ticks = timelineTicks(range('2026-03-10T12:00', '2026-04-09T12:00'), 8);
    expect(days(ticks)).toEqual(['2026-3-16 0', '2026-3-23 0', '2026-3-30 0', '2026-4-6 0']);
    expect(ticks[0].unit).toBe('day');
  });

  it('are the first of a month or a year over a longer time, never more than fit', () => {
    const quarters = timelineTicks(range('2025-12-20T00:00', '2026-12-20T00:00'), 5);
    expect(days(quarters)).toEqual(['2026-1-1 0', '2026-4-1 0', '2026-7-1 0', '2026-10-1 0']);
    const years = timelineTicks(range('2019-06-01T00:00', '2026-06-01T00:00'), 8);
    expect(years.map((tick) => tick.unit)).toEqual(Array(7).fill('year'));
    // A mistyped year is no reason for a thousand ticks.
    expect(timelineTicks(range('1970-01-02T00:00', '2106-01-01T00:00'), 5).length).toBeLessThan(8);
  });
});
