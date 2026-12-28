import { describe, expect, it } from 'vitest';

import type { Contact, ContactGroup } from '../types';
import { contactMarks } from '../utils/contactMarks';
import type { ListMark as ContactMark } from '../utils/listMarks';
import {
  buildContactRows,
  sortContactRows,
  type ContactSortField,
  type SortDir,
} from '../utils/contactsTable';

const NOW = new Date(2026, 11, 28, 12);
const at = (...args: [number, number, number, number?, number?]) =>
  new Date(args[0], args[1], args[2], args[3] ?? 12, args[4] ?? 0).getTime() / 1000;

let nextKey = 0;
const contact = (over: Partial<Contact>): Contact => ({
  public_key: (nextKey++).toString(16).padStart(4, '0').padEnd(64, 'a'),
  name: 'Node',
  type: 1,
  flags: 0,
  direct_path: null,
  direct_path_len: -1,
  direct_path_hash_mode: 0,
  last_advert: null,
  lat: null,
  lon: null,
  last_seen: null,
  on_radio: false,
  favorite: false,
  radio_policy: 'auto',
  last_contacted: null,
  last_read_at: null,
  first_seen: null,
  ...over,
});

function marks(
  contacts: Contact[],
  field: ContactSortField,
  {
    dir = 'asc',
    max = 24,
    groups = [],
    blockedKeys = [],
  }: { dir?: SortDir; max?: number; groups?: ContactGroup[]; blockedKeys?: string[] } = {}
): ContactMark[] {
  const groupNames = new Map(groups.map((g) => [g.id, g.name]));
  const rows = sortContactRows(
    buildContactRows(contacts, blockedKeys, [], groups),
    field,
    dir,
    groupNames
  );
  return contactMarks(rows, field, { max, now: NOW, groupNames });
}

const ids = (list: ContactMark[]) => list.map((m) => m.id);
const counts = (list: ContactMark[]) => list.map((m) => m.count);
const textOf = (mark: ContactMark) => (mark.label.kind === 'text' ? mark.label.text : null);
const many = (n: number, over: (i: number) => Partial<Contact>) =>
  Array.from({ length: n }, (_, i) => contact(over(i)));

const TIMES = [
  at(2026, 11, 29, 9),
  at(2026, 11, 28, 0),
  at(2026, 11, 27, 23, 59),
  at(2026, 11, 22),
  at(2026, 11, 21),
  at(2026, 10, 29),
  at(2026, 10, 28),
  at(2026, 0, 1),
  at(2025, 11, 31),
  null,
];

describe('contactMarks: times', () => {
  const contacts = TIMES.map((last_seen) => contact({ last_seen }));

  it('groups by day, month and year, newest first', () => {
    const list = marks(contacts, 'last_heard', { dir: 'desc' });
    expect(ids(list)).toEqual([
      'ahead',
      'today',
      'yesterday',
      'days7',
      'days30',
      '2026-11',
      '2026-01',
      '2025',
      'never',
    ]);
    expect(counts(list)).toEqual([1, 1, 1, 1, 2, 1, 1, 1, 1]);
    expect(list[5].label).toEqual({ kind: 'month', year: 2026, month: 10 });
  });

  it('keeps Never last when the sort is reversed', () => {
    expect(ids(marks(contacts, 'last_heard'))).toEqual([
      '2025',
      '2026-01',
      '2026-11',
      'days30',
      'days7',
      'yesterday',
      'today',
      'ahead',
      'never',
    ]);
  });

  it('groups first heard the same way', () => {
    const first = TIMES.map((first_seen) => contact({ first_seen }));
    expect(ids(marks(first, 'first_heard', { dir: 'desc' }))[1]).toBe('today');
  });

  it('merges the smallest neighbours when there is less room, but not Clock ahead or Never', () => {
    const monthly = [
      ...many(3, () => ({ last_seen: at(2027, 0, 5) })),
      ...many(40, (i) => ({ last_seen: at(2026, i % 11, 3) })),
      ...many(5, () => ({ last_seen: null })),
    ];
    const list = marks(monthly, 'last_heard', { dir: 'desc', max: 6 });
    expect(list).toHaveLength(6);
    expect(list[0].id).toBe('ahead');
    expect(list[5].id).toBe('never');
    expect(counts(list).reduce((a, b) => a + b)).toBe(48);
    const ranges = list.filter((m) => m.label.kind === 'range');
    expect(ranges.length).toBeGreaterThan(0);
    const range = list[1].label;
    if (range.kind !== 'range') throw new Error('expected a merged group');
    expect(range.from).toEqual({ kind: 'month', year: 2026, month: 10 });
    // A merged label never nests: it runs from the first group to the last.
    expect(range.to.kind).toBe('month');
  });
});

describe('contactMarks: names', () => {
  it('splits the names behind one prefix', () => {
    const contacts = [
      ...many(600, (i) => ({
        name: `NL-${String.fromCharCode(65 + (i % 26))}${String.fromCharCode(65 + (i % 17))}-${i}`,
      })),
      ...many(40, (i) => ({ name: `${String.fromCharCode(65 + (i % 26))} node ${i}` })),
    ];
    const list = marks(contacts, 'name', { max: 20 });
    expect(list.length).toBeLessThanOrEqual(20);
    expect(list.filter((m) => textOf(m)?.startsWith('NL-')).length).toBeGreaterThan(8);
    for (const mark of list) expect(mark.count).toBeLessThanOrEqual((2 * 640) / 20);
  });

  it('tells names behind a long shared prefix apart', () => {
    const contacts = many(200, (i) => ({ name: `NL-RTM-HOOGVLIET-${100 + i}` }));
    const texts = marks(contacts, 'name').map(textOf);
    expect(new Set(texts.slice(1)).size).toBe(texts.length - 1);
    expect(texts[1]).toMatch(/^NL-RTM-HOOGVLIET-1\d*$/);
  });

  it('starts a mark at a new first letter when one is near', () => {
    const contacts = [
      ...many(90, (i) => ({ name: `Alpha ${100 + i}` })),
      ...many(110, (i) => ({ name: `Bravo ${100 + i}` })),
    ];
    const list = marks(contacts, 'name', { max: 4 });
    expect(list.map((m) => m.start)).toContain(90);
    expect(textOf(list.find((m) => m.start === 90)!)).toBe('B');
  });

  it('labels in capitals and never leaves a label empty', () => {
    const odd = ['nl-x', ' Space', '\u200bzero', '\u200b\u200b', '🚗 car', '   ', '🚗\u200d'];
    const contacts = many(70, (i) => ({ name: `${odd[i % odd.length]}${i % 3 ? '' : i}` }));
    for (const dir of ['asc', 'desc'] as const) {
      for (const mark of marks(contacts, 'name', { dir })) {
        const text = textOf(mark)!;
        expect(text.replace(/[\p{C}\p{Z}\p{M}]/gu, '')).not.toBe('');
        expect(text).toBe(text.toLocaleUpperCase());
      }
    }
  });

  it('labels the key sort with the start of the key', () => {
    const list = marks(
      many(64, () => ({})),
      'key',
      { max: 8 }
    );
    expect(list).toHaveLength(8);
    for (const mark of list) expect(textOf(mark)).toMatch(/^[0-9A-F]{4}$/);
  });
});

describe('contactMarks: other sorts', () => {
  it('gives hops a mark per count, then two ranges, then Flood', () => {
    const contacts = [0, 9, 10, 19, 20, 63, -1].map((direct_path_len) =>
      contact({ direct_path_len })
    );
    const list = marks(contacts, 'hops');
    expect(ids(list)).toEqual(['h0', 'h9', 'h10-19', 'h20+', 'flood']);
    expect(counts(list)).toEqual([1, 1, 2, 2, 1]);
  });

  it('gives one mark per type and per first group name', () => {
    const contacts = many(6, (i) => ({ type: (i % 3) + 1 }));
    expect(marks(contacts, 'type').map((m) => m.label)).toEqual(
      [1, 2, 3].map((type) => ({ kind: 'type', type }))
    );
    const group = (id: string, name: string, members: Contact[]) =>
      ({
        id,
        name,
        contact_keys: members.map((c) => c.public_key),
        channel_keys: [],
      }) as ContactGroup;
    const groups = [
      group('g1', 'Work', [contacts[0], contacts[1]]),
      group('g2', 'Family', [contacts[1], contacts[2]]),
    ];
    const list = marks(contacts, 'groups', { groups });
    expect(list.map((m) => m.label)).toEqual([
      { kind: 'text', text: 'Family' },
      { kind: 'text', text: 'Work' },
      { kind: 'key', key: 'contacts_page_group_none' },
    ]);
    expect(counts(list)).toEqual([2, 1, 3]);
  });

  it('counts by first group when one name starts with another, or differs in capitals', () => {
    const contacts = many(24, () => ({}));
    const group = (id: string, name: string, from: number, to: number) =>
      ({
        id,
        name,
        contact_keys: contacts.slice(from, to).map((c) => c.public_key),
        channel_keys: [],
      }) as ContactGroup;
    // 0-4 Utrecht, 5-14 both, 15-19 Utrecht Noord, 20-23 utrecht.
    const groups = [
      group('a', 'Utrecht', 0, 15),
      group('b', 'Utrecht Noord', 5, 20),
      group('c', 'utrecht', 20, 24),
    ];
    for (const dir of ['asc', 'desc'] as const) {
      const list = marks(contacts, 'groups', { groups, dir });
      expect(Object.fromEntries(list.map((m) => [textOf(m), m.count]))).toEqual({
        Utrecht: 15,
        'Utrecht Noord': 5,
        utrecht: 4,
      });
    }
  });

  it('counts a time of 0 as never heard', () => {
    const contacts = [
      ...many(3, () => ({ last_seen: 0, first_seen: 0 })),
      ...many(10, () => ({ last_seen: at(2026, 11, 28), first_seen: at(2026, 11, 28) })),
      ...many(20, () => ({})),
    ];
    for (const field of ['last_heard', 'first_heard'] as const) {
      for (const dir of ['asc', 'desc'] as const) {
        const list = marks(contacts, field, { dir });
        expect([ids(list), counts(list)]).toEqual([
          ['today', 'never'],
          [10, 23],
        ]);
      }
    }
  });

  it('gives the yes and no sorts two marks', () => {
    const contacts = many(6, (i) => ({ on_radio: i < 2, favorite: i < 3 }));
    expect(counts(marks(contacts, 'on_radio'))).toEqual([2, 4]);
    expect(counts(marks(contacts, 'favorite', { dir: 'desc' }))).toEqual([3, 3]);
    expect(
      counts(marks(contacts, 'blocked', { dir: 'desc', blockedKeys: [contacts[0].public_key] }))
    ).toEqual([1, 5]);
  });

  it('covers every row once, for every sort in both directions', () => {
    const contacts = many(300, (i) => ({
      name: `${['NL-', 'BE ', 'x', '7'][i % 4]}${(i * 37) % 101}`,
      type: i % 5,
      last_seen: i % 7 ? at(2026, 11 - (i % 14), 1 + (i % 27)) : null,
      first_seen: i % 9 ? at(2025, i % 24, 5) : null,
      direct_path_len: (i % 30) - 1,
      on_radio: i % 3 === 0,
      radio_policy: (['auto', 'pinned', 'excluded'] as const)[i % 3],
      favorite: i % 6 === 0,
    }));
    const fields: ContactSortField[] = [
      'name',
      'type',
      'key',
      'last_heard',
      'first_heard',
      'hops',
      'on_radio',
      'favorite',
    ];
    for (const field of fields) {
      for (const dir of ['asc', 'desc'] as const) {
        for (const max of [2, 7, 24]) {
          const list = marks(contacts, field, { dir, max });
          expect(list.length).toBeGreaterThanOrEqual(2);
          expect(list.length).toBeLessThanOrEqual(max);
          let next = 0;
          for (const mark of list) {
            expect(mark.start).toBe(next);
            expect(mark.count).toBeGreaterThan(0);
            next += mark.count;
          }
          expect(next).toBe(300);
          expect(new Set(ids(list)).size).toBe(list.length);
        }
      }
    }
  });

  it('gives nothing when there is nowhere to jump to', () => {
    expect(marks([], 'last_heard')).toEqual([]);
    expect(marks([contact({})], 'name')).toEqual([]);
    expect(
      marks(
        many(20, () => ({})),
        'type'
      )
    ).toEqual([]);
  });
});
