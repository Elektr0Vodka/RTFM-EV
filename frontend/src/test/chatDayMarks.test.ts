import { describe, expect, it } from 'vitest';

import type { Message, MessageDay } from '../types';
import { chatDayAt, chatDayMarks, chatDays } from '../utils/chatDayMarks';

const at = (year: number, month: number, day: number, hour = 12) =>
  new Date(year, month - 1, day, hour).getTime() / 1000;
const day = (first_id: number, first_at: number, count: number): MessageDay => ({
  first_id,
  first_at,
  count,
});
const message = (id: number, received_at: number) => ({ id, received_at }) as Message;
const brief = (days: ReturnType<typeof chatDays>) =>
  days.map((d) => [d.first_id, d.start, d.count]);

/** A message a day, ten of them, for `count` days up to and including 28 December 2026. */
const run = (count: number) =>
  chatDays(
    Array.from({ length: count }, (_, i) => day(i + 1, at(2026, 12, 28 - (count - 1 - i)), 10)),
    count * 10,
    []
  );

describe('chatDays', () => {
  const counted = [day(1, at(2026, 12, 26), 4), day(5, at(2026, 12, 28), 2)];

  it('numbers the days by the messages before them', () => {
    expect(brief(chatDays(counted, 6, []))).toEqual([
      [1, 0, 4],
      [5, 4, 2],
    ]);
  });

  it('adds loaded messages the server had not counted, and only those', () => {
    const loaded = [
      message(6, at(2026, 12, 28)),
      message(7, at(2026, 12, 28, 13)),
      message(8, at(2026, 12, 29)),
    ];
    expect(brief(chatDays(counted, 6, loaded))).toEqual([
      [1, 0, 4],
      [5, 4, 3],
      [8, 7, 1],
    ]);
  });

  it('puts a late message in its own day, first when it is the earliest', () => {
    const loaded = [message(7, at(2026, 12, 27)), message(8, at(2026, 12, 26, 1))];
    expect(brief(chatDays(counted, 6, loaded))).toEqual([
      [8, 0, 5],
      [7, 5, 1],
      [5, 6, 2],
    ]);
  });

  it('leaves the server answer as it was', () => {
    chatDays(counted, 6, [message(7, at(2026, 12, 28))]);
    expect(counted[1].count).toBe(2);
  });
});

describe('chatDayAt', () => {
  it('finds the day a time falls in', () => {
    const days = run(5);
    expect(chatDayAt(days, 0)).toBe(0);
    expect(chatDayAt(days, days[2].first_at)).toBe(2);
    expect(chatDayAt(days, days[3].first_at - 1)).toBe(2);
    expect(chatDayAt(days, Infinity)).toBe(4);
  });
});

describe('chatDayMarks', () => {
  it('has a mark per day when they fit', () => {
    const marks = chatDayMarks(run(10), 24);
    expect(marks).toHaveLength(10);
    expect(marks.every((mark) => mark.label.kind === 'day' && mark.count === 10)).toBe(true);
  });

  it('turns the oldest months into one mark each and keeps the newest days', () => {
    // 28 days of December, 30 of November, 12 of October.
    const marks = chatDayMarks(run(70), 40);
    expect(marks.slice(0, 2).map((mark) => [mark.label.kind, mark.count])).toEqual([
      ['month', 120],
      ['month', 300],
    ]);
    expect(marks.slice(2).every((mark) => mark.label.kind === 'day')).toBe(true);
    expect(marks).toHaveLength(30);
  });

  it.each([2, 3, 5, 12, 24])('covers every message once with room for %i marks', (max) => {
    for (const count of [1, 2, 27, 28, 29, 70, 400]) {
      const days = run(count);
      const marks = chatDayMarks(days, max);
      expect(marks.length).toBeLessThanOrEqual(max);
      if (count === 1) {
        expect(marks).toEqual([]);
        continue;
      }
      let next = 0;
      for (const mark of marks) {
        expect(mark.start).toBe(next);
        // A jump looks the day up by the messages before it.
        expect(days.some((entry) => entry.start === mark.start)).toBe(true);
        next += mark.count;
      }
      expect(next).toBe(count * 10);
      expect(new Set(marks.map((mark) => mark.id)).size).toBe(marks.length);
    }
  });
});
