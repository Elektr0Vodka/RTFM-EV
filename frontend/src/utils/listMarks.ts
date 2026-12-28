// The marks of a jump rail (components/ui/list-rail.tsx) beside a long list: what
// the lists share. Pure; labels are translated by components/contacts/contactMarkText.ts.
import { nameCollator } from './contactsTable';

export type MarkLabel =
  | { kind: 'text'; text: string }
  /** A translation key with its values. */
  | { kind: 'key'; key: string; params?: Record<string, string | number> }
  /** A calendar day: milliseconds of its local midnight. */
  | { kind: 'day'; day: number }
  /** A calendar month; `month` is 0 to 11. */
  | { kind: 'month'; year: number; month: number }
  | { kind: 'type'; type: number }
  /** Chats without messages, by when the contact was last heard. */
  | { kind: 'quiet'; when: MarkLabel }
  /** Several groups in one mark, first to last. */
  | { kind: 'range'; from: MarkLabel; to: MarkLabel };

export interface ListMark {
  id: string;
  /** Index of the first row of the group. */
  start: number;
  count: number;
  label: MarkLabel;
}

export interface MarkGroup {
  id: string;
  label: MarkLabel;
}

/** A row whose marks are spread over names or keys. */
export interface NamedRow {
  label: string;
  key: string;
}

/** Fewer rows than this behind a name or key mark is not worth a jump. */
const MIN_SPREAD_ROWS = 8;

export const markKey = (name: string, params?: Record<string, string | number>): MarkLabel =>
  params ? { kind: 'key', key: name, params } : { kind: 'key', key: name };

/** Day, week and month borders in local time; `Date` keeps them right over summer time. */
export function timeGrouper(now: Date): (time: number | null) => MarkGroup {
  const midnight = (daysAgo: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime() / 1000;
  const [tomorrow, today, yesterday, week, month] = [-1, 0, 1, 6, 29].map(midnight);
  const firstMonth = new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime() / 1000;
  return (time) => {
    // The list shows "Never" for 0 too.
    if (!time) return { id: 'never', label: markKey('contacts_page_never') };
    if (time >= tomorrow) return { id: 'ahead', label: markKey('contacts_rail_ahead') };
    if (time >= today) return { id: 'today', label: markKey('contacts_rail_today') };
    if (time >= yesterday) return { id: 'yesterday', label: markKey('contacts_rail_yesterday') };
    if (time >= week) return { id: 'days7', label: markKey('contacts_rail_days', { count: 7 }) };
    if (time >= month) return { id: 'days30', label: markKey('contacts_rail_days', { count: 30 }) };
    const date = new Date(time * 1000);
    const year = date.getFullYear();
    if (time < firstMonth) return { id: String(year), label: { kind: 'text', text: String(year) } };
    return {
      id: `${year}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: { kind: 'month', year, month: date.getMonth() },
    };
  };
}

/** Counts from the starts: a mark runs to the next one. */
function withCounts(starts: Omit<ListMark, 'count'>[], total: number): ListMark[] {
  return starts.map((mark, i) => ({
    ...mark,
    count: (starts[i + 1]?.start ?? total) - mark.start,
  }));
}

const isEnd = (mark: ListMark) => mark.id === 'ahead' || mark.id === 'never';

/** Joins the smallest neighbours until the marks fit. Clock ahead and Never go last. */
export function mergeMarks(marks: ListMark[], max: number): ListMark[] {
  const list = [...marks];
  while (list.length > max) {
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i + 1 < list.length; i++) {
      const pair = list[i].count + list[i + 1].count;
      const score = isEnd(list[i]) || isEnd(list[i + 1]) ? pair + 1e9 : pair;
      if (score < bestScore) {
        best = i;
        bestScore = score;
      }
    }
    const [a, b] = [list[best], list[best + 1]];
    list.splice(best, 2, {
      id: a.id,
      start: a.start,
      count: a.count + b.count,
      label: {
        kind: 'range',
        from: a.label.kind === 'range' ? a.label.from : a.label,
        to: b.label.kind === 'range' ? b.label.to : b.label,
      },
    });
  }
  return list;
}

/** How many of `max` marks two sections get. Each gives up its own, so no mark spans both. */
export function shareMarks(first: number, second: number, max: number): [number, number] {
  while (first + second > max && first + second > 2) {
    if (first > second) first--;
    else second--;
  }
  return [first, second];
}

/** A mark where the group changes, in the order of the rows. A group that comes back gets no second one. */
export function groupMarks<T>(rows: readonly T[], groupOf: (row: T) => MarkGroup): ListMark[] {
  const seen = new Set<string>();
  const starts: Omit<ListMark, 'count'>[] = [];
  rows.forEach((row, start) => {
    const group = groupOf(row);
    if (seen.has(group.id)) return;
    seen.add(group.id);
    starts.push({ ...group, start });
  });
  return withCounts(starts, rows.length);
}

/** The first letter without its accent; everything that is no letter counts as one group. */
function firstLetter(name: string): string {
  const char = [...name.normalize('NFD')][0]?.toUpperCase() ?? '';
  return /\p{L}/u.test(char) ? char : '#';
}

/** Something to see: no control or format characters, spaces or loose accents. */
const hasVisible = (text: string) => /[^\p{C}\p{Z}\p{M}]/u.test(text);

/** The shortest start of the name that differs from the row above. */
function nameLabel(row: NamedRow, above: NamedRow | undefined): string {
  const chars = [...row.label];
  const before = above ? [...above.label] : [];
  let length = 0;
  while (
    length < chars.length &&
    length < before.length &&
    nameCollator.compare(chars[length], before[length]) === 0
  ) {
    length++;
  }
  length++;
  while (length < chars.length && !hasVisible(chars.slice(0, length).join(''))) length++;
  const text = chars.slice(0, length).join('').trim();
  return (hasVisible(text) ? text : row.key.slice(0, 6)).toLocaleUpperCase();
}

/**
 * Names and keys: marks at even distances, each moved to a change of first
 * letter when one is near. One mark per letter does not work here: on a real
 * mesh half the names start with the same country prefix.
 */
export function spreadMarks(rows: readonly NamedRow[], byName: boolean, max: number): ListMark[] {
  if (rows.length === 0) return [];
  const count = Math.max(1, Math.min(max, Math.floor(rows.length / MIN_SPREAD_ROWS)));
  const step = rows.length / count;
  const half = Math.floor(step / 2) - 1;
  const newLetter = (i: number) =>
    i > 0 && i < rows.length && firstLetter(rows[i].label) !== firstLetter(rows[i - 1].label);
  const starts: Omit<ListMark, 'count'>[] = [];
  for (let i = 0; i < count; i++) {
    const even = Math.round(i * step);
    let start = even;
    if (byName && i > 0) {
      for (let d = 0; d <= half; d++) {
        if (newLetter(even - d)) start = even - d;
        else if (newLetter(even + d)) start = even + d;
        else continue;
        break;
      }
    }
    const row = rows[start];
    const text = byName ? nameLabel(row, rows[start - 1]) : row.key.slice(0, 4).toUpperCase();
    starts.push({ id: `n${i}`, start, label: { kind: 'text', text } });
  }
  return withCounts(starts, rows.length);
}
