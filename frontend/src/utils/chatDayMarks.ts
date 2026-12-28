// Chat: the days its jump rail points at. The chat holds only part of a
// conversation, so the days and their counts come from the server.
import type { Message, MessageDay } from '../types';
import { startOfLocalDay } from './dayLabel';
import { mergeMarks, shareMarks, type ListMark } from './listMarks';

/** A day of the conversation; `start` is the number of messages before it. */
export interface ChatDay extends MessageDay {
  start: number;
}

/**
 * The server's days plus the loaded messages it had not counted yet. Those are
 * the ones with a higher id: an id is given when a message is stored.
 */
export function chatDays(days: MessageDay[], lastId: number, loaded: Message[]): ChatDay[] {
  const all = days.map((day) => ({ ...day }));
  let added = false;
  for (const { id, received_at } of loaded) {
    if (id <= lastId) continue;
    const day = startOfLocalDay(received_at * 1000);
    const known = all.find((entry) => startOfLocalDay(entry.first_at * 1000) === day);
    if (!known) {
      all.push({ first_id: id, first_at: received_at, count: 1 });
      added = true;
      continue;
    }
    known.count++;
    if (received_at < known.first_at) {
      known.first_id = id;
      known.first_at = received_at;
    }
  }
  if (added) all.sort((a, b) => a.first_at - b.first_at);
  let start = 0;
  return all.map((day) => {
    const entry = { ...day, start };
    start += day.count;
    return entry;
  });
}

/** Index of the last day that began at or before `time`; 0 when none did. */
export function chatDayAt(days: ChatDay[], time: number): number {
  let low = 0;
  let high = days.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (days[middle].first_at <= time) low = middle;
    else high = middle - 1;
  }
  return low;
}

const monthOf = (day: ChatDay) => {
  const date = new Date(day.first_at * 1000);
  return { year: date.getFullYear(), month: date.getMonth() };
};

/**
 * A mark per day. When they do not fit, the oldest months become one mark each,
 * so the days you are most likely to look for keep their own. What still does
 * not fit is joined with its neighbour, days with days and months with months.
 */
export function chatDayMarks(days: ChatDay[], max: number): ListMark[] {
  const months: ListMark[] = [];
  let next = 0;
  while (next < days.length && months.length + days.length - next > max) {
    const { year, month } = monthOf(days[next]);
    // The newest month keeps its days.
    const last = monthOf(days[days.length - 1]);
    if (last.year === year && last.month === month) break;
    const first = days[next];
    let count = 0;
    for (; next < days.length; next++) {
      const other = monthOf(days[next]);
      if (other.year !== year || other.month !== month) break;
      count += days[next].count;
    }
    months.push({
      id: `m${year}-${month + 1}`,
      start: first.start,
      count,
      label: { kind: 'month', year, month },
    });
  }
  const single = days.slice(next).map((day): ListMark => {
    const midnight = startOfLocalDay(day.first_at * 1000);
    return {
      id: `d${midnight}`,
      start: day.start,
      count: day.count,
      label: { kind: 'day', day: midnight },
    };
  });
  const [forMonths, forDays] = shareMarks(months.length, single.length, max);
  const marks = [...mergeMarks(months, forMonths), ...mergeMarks(single, forDays)];
  return marks.length < 2 ? [] : marks;
}
