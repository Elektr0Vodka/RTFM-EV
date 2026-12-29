// Event log: the days its jump rail points at. The page holds only part of the
// list, so the days and their counts come from the server.
import type { EventDay } from '../types';
import { chatDayMarks, type ChatDay } from './chatDayMarks';
import { startOfLocalDay } from './dayLabel';
import type { ListMark } from './listMarks';

/** A day of the list: `day` is its local midnight in ms, `start` the rows before it. */
export interface ListDay {
  day: number;
  start: number;
  count: number;
}

/** The server's days (oldest first) in the order the list shows them. */
export function eventListDays(days: EventDay[], order: 'asc' | 'desc'): ListDay[] {
  let start = 0;
  return (order === 'asc' ? days : [...days].reverse()).map(({ first_at, count }) => {
    const day = { day: startOfLocalDay(first_at * 1000), start, count };
    start += count;
    return day;
  });
}

/**
 * The chat's day marks (days, the oldest joined to months when there are too
 * many), turned round when the list shows the newest first.
 */
export function eventDayMarks(days: EventDay[], order: 'asc' | 'desc', max: number): ListMark[] {
  let total = 0;
  const oldestFirst: ChatDay[] = days.map(({ first_at, count }) => {
    const day = { first_id: 0, first_at, count, start: total };
    total += count;
    return day;
  });
  const marks = chatDayMarks(oldestFirst, max);
  if (order === 'asc') return marks;
  return marks.reverse().map((mark) => ({
    ...mark,
    start: total - mark.start - mark.count,
    label:
      mark.label.kind === 'range'
        ? { kind: 'range', from: mark.label.to, to: mark.label.from }
        : mark.label,
  }));
}
