// Contacts page: the groups the jump rail beside the list points at, made from
// the rows as shown (filtered and sorted). Pure; labels are translated by
// components/contacts/contactMarkText.ts.
import type { ContactRow, ContactSortField } from './contactsTable';
import { contactGroupNames, nameCollator } from './contactsTable';

export type MarkLabel =
  | { kind: 'text'; text: string }
  /** A translation key with its values. */
  | { kind: 'key'; key: string; params?: Record<string, string | number> }
  /** A calendar month; `month` is 0 to 11. */
  | { kind: 'month'; year: number; month: number }
  | { kind: 'type'; type: number }
  /** Several groups in one mark, first to last. */
  | { kind: 'range'; from: MarkLabel; to: MarkLabel };

export interface ContactMark {
  id: string;
  /** Index of the first row of the group. */
  start: number;
  count: number;
  label: MarkLabel;
}

interface Group {
  id: string;
  label: MarkLabel;
}

export interface ContactMarkOptions {
  /** The most marks there is room for. */
  max: number;
  now: Date;
  groupNames: Map<string, string>;
}

/** Fewer rows than this behind a name or key mark is not worth a jump. */
const MIN_SPREAD_ROWS = 8;

const key = (name: string, params?: Record<string, string | number>): MarkLabel =>
  params ? { kind: 'key', key: name, params } : { kind: 'key', key: name };

/** Day, week and month borders in local time; `Date` keeps them right over summer time. */
function timeGrouper(now: Date): (time: number | null) => Group {
  const midnight = (daysAgo: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo).getTime() / 1000;
  const [tomorrow, today, yesterday, week, month] = [-1, 0, 1, 6, 29].map(midnight);
  const firstMonth = new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime() / 1000;
  return (time) => {
    // The list shows "Never" for 0 too.
    if (!time) return { id: 'never', label: key('contacts_page_never') };
    if (time >= tomorrow) return { id: 'ahead', label: key('contacts_rail_ahead') };
    if (time >= today) return { id: 'today', label: key('contacts_rail_today') };
    if (time >= yesterday) return { id: 'yesterday', label: key('contacts_rail_yesterday') };
    if (time >= week) return { id: 'days7', label: key('contacts_rail_days', { count: 7 }) };
    if (time >= month) return { id: 'days30', label: key('contacts_rail_days', { count: 30 }) };
    const date = new Date(time * 1000);
    const year = date.getFullYear();
    if (time < firstMonth) return { id: String(year), label: { kind: 'text', text: String(year) } };
    return {
      id: `${year}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: { kind: 'month', year, month: date.getMonth() },
    };
  };
}

function hopsGroup(hops: number | null): Group {
  if (hops === null) return { id: 'flood', label: key('contacts_page_flood') };
  if (hops >= 20) return { id: 'h20+', label: key('contacts_rail_hops_more', { from: 20 }) };
  if (hops >= 10) {
    return { id: 'h10-19', label: key('contacts_rail_hops_range', { from: 10, to: 19 }) };
  }
  return { id: `h${hops}`, label: key('contacts_page_hops_count', { count: hops }) };
}

function stateGroup(state: 'on_radio' | 'favorite' | 'blocked', yes: boolean): Group {
  return {
    id: yes ? 'yes' : 'no',
    label: key(`contacts_page_state_${yes ? '' : 'not_'}${state}`),
  };
}

/** The group a row belongs to; null for the sorts that spread their marks evenly. */
function grouper(
  field: ContactSortField,
  { now, groupNames }: ContactMarkOptions
): ((row: ContactRow) => Group) | null {
  switch (field) {
    case 'last_heard': {
      const group = timeGrouper(now);
      return (row) => group(row.lastHeard);
    }
    case 'first_heard': {
      const group = timeGrouper(now);
      return (row) => group(row.contact.first_seen);
    }
    case 'hops':
      return (row) => hopsGroup(row.hops);
    case 'type':
      return ({ contact: { type } }) => ({ id: `t${type}`, label: { kind: 'type', type } });
    case 'on_radio':
      return (row) => stateGroup('on_radio', row.contact.on_radio);
    case 'favorite':
      return (row) => stateGroup('favorite', row.contact.favorite);
    case 'blocked':
      return (row) => stateGroup('blocked', row.blocked);
    case 'groups':
      return (row) => {
        const name = contactGroupNames(row, groupNames)[0];
        return name
          ? { id: `g:${name}`, label: { kind: 'text', text: name } }
          : { id: 'none', label: key('contacts_page_group_none') };
      };
    default:
      return null;
  }
}

/** Counts from the starts: a mark runs to the next one. */
function withCounts(starts: Omit<ContactMark, 'count'>[], total: number): ContactMark[] {
  return starts.map((mark, i) => ({
    ...mark,
    count: (starts[i + 1]?.start ?? total) - mark.start,
  }));
}

const isEnd = (mark: ContactMark) => mark.id === 'ahead' || mark.id === 'never';

/** Joins the smallest neighbours until the marks fit. Clock ahead and Never go last. */
function merge(marks: ContactMark[], max: number): ContactMark[] {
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

/** The first letter without its accent; everything that is no letter counts as one group. */
function firstLetter(name: string): string {
  const char = [...name.normalize('NFD')][0]?.toUpperCase() ?? '';
  return /\p{L}/u.test(char) ? char : '#';
}

/** Something to see: no control or format characters, spaces or loose accents. */
const hasVisible = (text: string) => /[^\p{C}\p{Z}\p{M}]/u.test(text);

/** The shortest start of the name that differs from the row above. */
function nameLabel(row: ContactRow, above: ContactRow | undefined): string {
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
function spreadMarks(rows: ContactRow[], byName: boolean, max: number): ContactMark[] {
  const count = Math.min(max, Math.floor(rows.length / MIN_SPREAD_ROWS));
  const step = rows.length / count;
  const half = Math.floor(step / 2) - 1;
  const newLetter = (i: number) =>
    i > 0 && i < rows.length && firstLetter(rows[i].label) !== firstLetter(rows[i - 1].label);
  const starts: Omit<ContactMark, 'count'>[] = [];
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

/**
 * The marks for the rows as shown, in their order, together covering every row
 * once. Empty when there is nothing to jump between.
 */
export function contactMarks(
  rows: ContactRow[],
  field: ContactSortField,
  options: ContactMarkOptions
): ContactMark[] {
  const groupOf = grouper(field, options);
  let marks: ContactMark[];
  if (!groupOf) {
    marks = spreadMarks(rows, field === 'name', options.max);
  } else {
    const seen = new Set<string>();
    const starts: Omit<ContactMark, 'count'>[] = [];
    rows.forEach((row, start) => {
      const group = groupOf(row);
      if (seen.has(group.id)) return;
      seen.add(group.id);
      starts.push({ ...group, start });
    });
    marks = merge(withCounts(starts, rows.length), options.max);
  }
  return marks.length < 2 ? [] : marks;
}
