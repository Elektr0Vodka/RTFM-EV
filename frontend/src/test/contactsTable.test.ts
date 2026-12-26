import { describe, expect, it, vi } from 'vitest';

import type { Contact, ContactGroup } from '../types';
import { runBulkInChunks } from '../utils/contactsBulk';
import { contactMatchesQuery, getContactDisplayName } from '../utils/pubkey';
import {
  buildContactRows,
  unmatchedBlocks,
  contactExportRecords,
  contactsToCsv,
  contactsToJson,
  DEFAULT_CONTACT_FILTERS,
  filterContactRows,
  sortContactRows,
} from '../utils/contactsTable';

const KEY_A = 'aa'.repeat(32);
const KEY_B = 'bb'.repeat(32);
const KEY_C = 'cc'.repeat(32);
const KEY_D = 'dd'.repeat(32);

const contact = (over: Partial<Contact>): Contact => ({
  public_key: KEY_A,
  name: 'Alice',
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

const contacts: Contact[] = [
  contact({
    public_key: KEY_A,
    name: 'Alice',
    nickname: 'Mum',
    favorite: true,
    last_seen: 300,
    first_seen: 10,
    direct_path_len: 2,
    on_radio: true,
    notes: 'kitchen, "north"',
    owner_info: 'Owner A',
    power_source: 'solar',
    manual_lat: 52.1,
    manual_lon: 5.2,
  }),
  contact({ public_key: KEY_B, name: 'Bob', type: 2, last_seen: 100, first_seen: 50 }),
  contact({ public_key: KEY_C, name: 'Carol', type: 3, last_seen: null, radio_policy: 'excluded' }),
  contact({ public_key: KEY_D, name: null, type: 1, last_advert: 200, direct_path_len: 0 }),
];
const groups: ContactGroup[] = [
  { id: 'g1', name: 'Family', contact_keys: [KEY_A], channel_keys: [] },
  { id: 'g2', name: 'Hills', contact_keys: [KEY_B, KEY_A], channel_keys: [] },
];
const groupNames = new Map(groups.map((g) => [g.id, g.name]));
const rows = buildContactRows(contacts, [KEY_B], ['Carol'], groups);
const keys = (list: { key: string }[]) => list.map((r) => r.key);

describe('contacts table rows', () => {
  it('derives label, blocked, groups, hops and last heard', () => {
    const [a, b, c, d] = rows;
    expect(a.label).toBe('Mum');
    expect(a.advertisedName).toBe('Alice');
    expect(a.groupIds).toEqual(['g1', 'g2']);
    expect(a.hops).toBe(2);
    expect(b.blocked).toBe(true); // by key
    expect(c.blocked).toBe(true); // by advertised name
    expect(a.blocked).toBe(false);
    expect(c.hops).toBeNull();
    expect(d.hops).toBe(0);
    // Falls back to the last advert when last_seen is missing.
    expect(d.lastHeard).toBe(200);
    expect(d.label).toBe(KEY_D.slice(0, 12));
  });
});

describe('contacts table filters', () => {
  const run = (over: Partial<typeof DEFAULT_CONTACT_FILTERS>) =>
    keys(filterContactRows(rows, { ...DEFAULT_CONTACT_FILTERS, ...over }));

  it('knows a contact whose blocked name has nothing visible in it', () => {
    const blank = contact({ public_key: 'ee'.repeat(32), name: '\u2800' });
    const [row] = buildContactRows([blank], [], ['\u2800'], []);
    expect(row.blocked).toBe(true);
    expect(unmatchedBlocks([blank], [], ['\u2800', 'Nobody']).names).toEqual(['Nobody']);
  });

  it('searches nickname, advertised name and key', () => {
    expect(run({ search: 'mum' })).toEqual([KEY_A]);
    expect(run({ search: 'ALICE' })).toEqual([KEY_A]);
    expect(run({ search: 'cccc' })).toEqual([KEY_C]);
  });

  it('filters by type, state and group', () => {
    expect(run({ type: 2 })).toEqual([KEY_B]);
    expect(run({ state: 'favorite' })).toEqual([KEY_A]);
    expect(run({ state: 'blocked' })).toEqual([KEY_B, KEY_C]);
    expect(run({ state: 'not-blocked' })).toEqual([KEY_A, KEY_D]);
    expect(run({ state: 'on-radio' })).toEqual([KEY_A]);
    expect(run({ state: 'excluded' })).toEqual([KEY_C]);
    expect(run({ group: 'g2' })).toEqual([KEY_A, KEY_B]);
    expect(run({ group: 'none' })).toEqual([KEY_C, KEY_D]);
    expect(run({ type: 1, state: 'favorite', group: 'g1', search: 'mu' })).toEqual([KEY_A]);
  });
});

describe('contacts table sort', () => {
  const sorted = (field: Parameters<typeof sortContactRows>[1], dir: 'asc' | 'desc') =>
    keys(sortContactRows(rows, field, dir, groupNames));

  it('sorts by name using the shown label', () => {
    // D shows its key prefix "dddd..." and sorts after the names.
    expect(sorted('name', 'asc')).toEqual([KEY_B, KEY_C, KEY_D, KEY_A]);
    expect(sorted('name', 'desc')).toEqual([KEY_A, KEY_D, KEY_C, KEY_B]);
  });

  it('keeps missing values last in both directions', () => {
    expect(sorted('last_heard', 'desc')).toEqual([KEY_A, KEY_D, KEY_B, KEY_C]);
    expect(sorted('last_heard', 'asc')).toEqual([KEY_B, KEY_D, KEY_A, KEY_C]);
    expect(sorted('hops', 'asc')).toEqual([KEY_D, KEY_A, KEY_B, KEY_C]);
    expect(sorted('first_heard', 'asc')).toEqual([KEY_A, KEY_B, KEY_C, KEY_D]);
  });

  it('sorts every other column', () => {
    expect(sorted('type', 'desc')[0]).toBe(KEY_C);
    expect(sorted('key', 'desc')).toEqual([KEY_D, KEY_C, KEY_B, KEY_A]);
    expect(sorted('favorite', 'desc')[0]).toBe(KEY_A);
    expect(sorted('blocked', 'desc').slice(0, 2)).toEqual([KEY_B, KEY_C]);
    expect(sorted('on_radio', 'asc')[0]).toBe(KEY_A);
    // Grouped rows first; contacts without a group go last.
    expect(sorted('groups', 'asc')).toEqual([KEY_A, KEY_B, KEY_C, KEY_D]);
  });
});

describe('contacts export', () => {
  const records = contactExportRecords([rows[0], rows[1]], groupNames);

  it('carries table fields, annotations and the nickname, and no secret', () => {
    const a = records[0];
    expect(a).toMatchObject({
      public_key: KEY_A,
      name: 'Alice',
      nickname: 'Mum',
      type: 1,
      hops: 2,
      on_radio: true,
      radio_policy: 'auto',
      favorite: true,
      blocked: false,
      groups: ['Family', 'Hills'],
      notes: 'kitchen, "north"',
      owner_info: 'Owner A',
      power_source: 'solar',
      manual_lat: 52.1,
      manual_lon: 5.2,
    });
    expect(a.last_heard).toMatch(/^1970-01-01T/);
    const fieldNames = Object.keys(a).join(' ');
    expect(fieldNames).not.toMatch(/private|secret|password/i);
    expect(records[1].nickname).toBeNull();
    expect(records[1].blocked).toBe(true);
  });

  it('writes CSV with a header and quoted cells', () => {
    const csv = contactsToCsv(records);
    const lines = csv.trimEnd().split('\r\n');
    expect(lines[0]).toBe(
      'public_key,name,nickname,type,last_heard,first_heard,hops,on_radio,radio_policy,' +
        'favorite,blocked,groups,notes,owner_info,owner_key,lat,lon,manual_lat,manual_lon,power_source'
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain(`${KEY_A},Alice,Mum,1,`);
    expect(lines[1]).toContain(',Family; Hills,"kitchen, ""north""",Owner A,');
    expect(lines[1].endsWith(',52.1,5.2,solar')).toBe(true);
  });

  it('writes JSON with a count and the records', () => {
    const parsed = JSON.parse(contactsToJson(records, new Date(0)));
    expect(parsed.count).toBe(2);
    expect(parsed.contacts[0].nickname).toBe('Mum');
    expect(parsed.contacts[1].public_key).toBe(KEY_B);
  });
});

describe('runBulkInChunks', () => {
  it('chunks, reports progress and collects failures, also from a chunk that throws', async () => {
    const progress = vi.fn();
    const fn = vi
      .fn()
      .mockResolvedValueOnce([{ key: 'b', error: 'Contact not found' }])
      .mockRejectedValueOnce(new Error('HTTP 500'))
      .mockResolvedValueOnce([]);
    const outcome = await runBulkInChunks(['a', 'b', 'c', 'd', 'e'], 2, fn, progress);
    expect(fn).toHaveBeenCalledTimes(3);
    expect(fn.mock.calls.map((c) => c[0])).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    expect(outcome.total).toBe(5);
    expect(outcome.failed).toEqual([
      { key: 'b', error: 'Contact not found' },
      { key: 'c', error: 'HTTP 500' },
      { key: 'd', error: 'HTTP 500' },
    ]);
    expect(progress.mock.calls.map((c) => c[0].done)).toEqual([0, 2, 4, 5]);
  });
});

describe('nickname display helpers', () => {
  it('prefers the nickname, then the advertised name, then the key prefix', () => {
    expect(getContactDisplayName('Alice', KEY_A, 1, ' Mum ')).toBe('Mum');
    expect(getContactDisplayName('Alice', KEY_A, 1, '  ')).toBe('Alice');
    expect(getContactDisplayName('Alice', KEY_A, 1, null)).toBe('Alice');
    expect(getContactDisplayName(null, KEY_A, 1)).toBe(KEY_A.slice(0, 12));
  });

  it('matches a search on nickname, advertised name or key prefix', () => {
    const c = { name: 'Alice', nickname: 'Mum', public_key: KEY_A };
    expect(contactMatchesQuery(c, 'mum')).toBe(true);
    expect(contactMatchesQuery(c, 'ali')).toBe(true);
    expect(contactMatchesQuery(c, 'aaaa')).toBe(true);
    expect(contactMatchesQuery(c, 'bob')).toBe(false);
  });
});
