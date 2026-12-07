import { describe, expect, it } from 'vitest';

import type { Contact, MeshDeckColumn, Message } from '../types';
import {
  deckColumnMatches,
  deckHistoryParams,
  deckSenderName,
  emptyDeckFilter,
  mergeDeckMessages,
  moveDeckColumn,
  passesDeckFilter,
  deckFewestHops,
  deckLiveEdge,
  sortDeckColumns,
  sortDeckMessages,
} from '../utils/meshDeck';

const CHAN = 'AB'.repeat(16);
const OTHER_CHAN = 'CD'.repeat(16);
const PUB = 'ef'.repeat(32);

function msg(overrides: Partial<Message> = {}): Message {
  return {
    id: 1,
    type: 'CHAN',
    conversation_key: CHAN,
    text: 'Bob: hello mesh',
    sender_timestamp: 1700000000,
    received_at: 1700000000,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Bob',
    ...overrides,
  };
}

function column(overrides: Partial<MeshDeckColumn>): MeshDeckColumn {
  return {
    id: 'c',
    kind: 'channel',
    key: CHAN,
    keyword: null,
    filter: emptyDeckFilter(),
    sort: 'newest',
    ...overrides,
  };
}

describe('deckColumnMatches', () => {
  it('matches a channel by key, case-insensitively, and never a DM', () => {
    const col = column({ kind: 'channel', key: CHAN });
    expect(deckColumnMatches(col, msg({ conversation_key: CHAN.toLowerCase() }))).toBe(true);
    expect(deckColumnMatches(col, msg({ conversation_key: OTHER_CHAN }))).toBe(false);
    expect(deckColumnMatches(col, msg({ type: 'PRIV', conversation_key: CHAN }))).toBe(false);
  });

  it('matches a DM or room by public key', () => {
    const col = column({ kind: 'contact', key: PUB });
    expect(deckColumnMatches(col, msg({ type: 'PRIV', conversation_key: PUB.toUpperCase() }))).toBe(
      true
    );
    expect(deckColumnMatches(col, msg({ type: 'CHAN', conversation_key: PUB }))).toBe(false);
  });

  it('matches a keyword case-insensitively across conversations', () => {
    const col = column({ kind: 'keyword', key: null, keyword: 'CornMeister.NL' });
    expect(deckColumnMatches(col, msg({ text: 'Al: see cornmeister.nl/#packets' }))).toBe(true);
    expect(
      deckColumnMatches(col, msg({ type: 'PRIV', conversation_key: PUB, text: 'CORNMEISTER.nl' }))
    ).toBe(true);
    expect(deckColumnMatches(col, msg({ text: 'Al: nothing here' }))).toBe(false);
  });

  it('matches the sender prefix like Message Search does', () => {
    const col = column({ kind: 'keyword', key: null, keyword: 'bob' });
    expect(deckColumnMatches(col, msg({ text: 'Bob: hi' }))).toBe(true);
  });

  it('narrows a keyword column to one channel', () => {
    const col = column({ kind: 'keyword', key: CHAN, keyword: 'hello' });
    expect(deckColumnMatches(col, msg())).toBe(true);
    expect(deckColumnMatches(col, msg({ conversation_key: OTHER_CHAN }))).toBe(false);
    expect(deckColumnMatches(col, msg({ type: 'PRIV', conversation_key: PUB }))).toBe(false);
  });
});

describe('deckHistoryParams', () => {
  it('uses the indexed conversation query for channels and DMs', () => {
    expect(deckHistoryParams(column({ kind: 'channel', key: CHAN }))).toEqual({
      type: 'CHAN',
      conversation_key: CHAN,
    });
    expect(deckHistoryParams(column({ kind: 'contact', key: PUB }))).toEqual({
      type: 'PRIV',
      conversation_key: PUB,
    });
  });

  it('uses the message search for keywords', () => {
    expect(deckHistoryParams(column({ kind: 'keyword', key: null, keyword: 'rtfm' }))).toEqual({
      q: 'rtfm',
    });
    expect(deckHistoryParams(column({ kind: 'keyword', key: CHAN, keyword: 'rtfm' }))).toEqual({
      type: 'CHAN',
      conversation_key: CHAN,
      q: 'rtfm',
    });
  });
});

describe('passesDeckFilter', () => {
  const noBots = () => false;

  it('matches the sender name as a substring', () => {
    const filter = { sender: 'bo', hide: [] };
    expect(passesDeckFilter(filter, msg(), 'Bob', noBots)).toBe(true);
    expect(passesDeckFilter(filter, msg(), 'Alice', noBots)).toBe(false);
  });

  it('hides flagged incoming messages but never your own sends', () => {
    const filter = emptyDeckFilter();
    filter.hide = ['spam', 'malformed', 'name_filtered', 'unscoped', 'duplicates', 'bots'];
    expect(passesDeckFilter(filter, msg({ spam: true, region: 'nl' }), 'Bob', noBots)).toBe(false);
    expect(passesDeckFilter(filter, msg({ malformed: true, region: 'nl' }), 'Bob', noBots)).toBe(
      false
    );
    expect(
      passesDeckFilter(filter, msg({ name_filtered: true, region: 'nl' }), 'Bob', noBots)
    ).toBe(false);
    expect(passesDeckFilter(filter, msg({ duplicate: true, region: 'nl' }), 'Bob', noBots)).toBe(
      false
    );
    expect(passesDeckFilter(filter, msg({ region: null }), 'Bob', noBots)).toBe(false);
    expect(passesDeckFilter(filter, msg({ region: 'nl' }), 'Bob', () => true)).toBe(false);
    expect(passesDeckFilter(filter, msg({ region: 'nl' }), 'Bob', noBots)).toBe(true);
    expect(passesDeckFilter(filter, msg({ outgoing: true, spam: true }), 'Me', noBots)).toBe(true);
  });

  it('does not treat a DM as unscoped', () => {
    const filter = { sender: '', hide: ['unscoped' as const] };
    expect(passesDeckFilter(filter, msg({ type: 'PRIV', region: null }), 'Bob', noBots)).toBe(true);
  });
});

describe('deckSenderName', () => {
  const contacts = [
    { public_key: PUB, name: 'Carol', type: 1 },
    { public_key: 'aa'.repeat(32), name: 'Room', type: 3 },
  ] as Contact[];

  it('names channel senders, DM contacts, room authors and you', () => {
    expect(deckSenderName(msg({ sender_name: null, text: 'Dave: hi' }), contacts, 'Me')).toBe(
      'Dave'
    );
    expect(deckSenderName(msg({ type: 'PRIV', conversation_key: PUB }), contacts, 'Me')).toBe(
      'Carol'
    );
    expect(
      deckSenderName(
        msg({ type: 'PRIV', conversation_key: 'aa'.repeat(32), sender_name: 'Eve' }),
        contacts,
        'Me'
      )
    ).toBe('Eve');
    expect(deckSenderName(msg({ outgoing: true }), contacts, 'Me')).toBe('Me');
  });
});

describe('mergeDeckMessages', () => {
  it('keeps newest first, replaces by id and caps', () => {
    const a = msg({ id: 1, received_at: 10 });
    const b = msg({ id: 2, received_at: 20 });
    const c = msg({ id: 3, received_at: 20 });
    const merged = mergeDeckMessages([a], [b, c, { ...a, acked: 3 }]);
    expect(merged.map((m) => m.id)).toEqual([3, 2, 1]);
    expect(merged[2].acked).toBe(3);
    expect(mergeDeckMessages([a, b], [c], 2).map((m) => m.id)).toEqual([3, 2]);
  });

  it('returns the same list when nothing comes in', () => {
    const list = [msg()];
    expect(mergeDeckMessages(list, [])).toBe(list);
  });
});

describe('moveDeckColumn', () => {
  const cols = ['a', 'b', 'c'].map((id) => column({ id }));

  it('moves and clamps', () => {
    expect(moveDeckColumn(cols, 'a', 2).map((c) => c.id)).toEqual(['b', 'c', 'a']);
    expect(moveDeckColumn(cols, 'c', -5).map((c) => c.id)).toEqual(['c', 'a', 'b']);
  });

  it('returns the same list when nothing moves', () => {
    expect(moveDeckColumn(cols, 'b', 1)).toBe(cols);
    expect(moveDeckColumn(cols, 'missing', 0)).toBe(cols);
  });
});

describe('sortDeckMessages', () => {
  const path = (hops: number) => ({ path: 'aa'.repeat(hops), received_at: 1, path_len: hops });
  const a = msg({ id: 1, received_at: 10, paths: [path(5)] });
  const b = msg({ id: 2, received_at: 20, paths: [path(2), path(7), path(3)] });
  const c = msg({ id: 3, received_at: 30, paths: [path(2)] });
  const mine = msg({ id: 4, received_at: 40, paths: null, outgoing: true, acked: 2 });
  const newestFirst = [mine, c, b, a];

  it('keeps newest first, or reverses for oldest first', () => {
    expect(sortDeckMessages(newestFirst, 'newest')).toBe(newestFirst);
    expect(sortDeckMessages(newestFirst, 'oldest').map((m) => m.id)).toEqual([1, 2, 3, 4]);
  });

  it('orders by heard count, own sends by their repeats, ties newest first', () => {
    expect(sortDeckMessages(newestFirst, 'heard').map((m) => m.id)).toEqual([2, 4, 3, 1]);
  });

  it('orders by fewest hops, a message without a path last', () => {
    expect(deckFewestHops(b)).toBe(2);
    expect(deckFewestHops(mine)).toBeNull();
    expect(sortDeckMessages(newestFirst, 'hops').map((m) => m.id)).toEqual([3, 2, 1, 4]);
  });

  it('tells where live messages go', () => {
    expect(deckLiveEdge('newest')).toBe('top');
    expect(deckLiveEdge('oldest')).toBe('bottom');
    expect(deckLiveEdge('heard')).toBeNull();
    expect(deckLiveEdge('hops')).toBeNull();
  });
});

describe('sortDeckColumns', () => {
  const cols = [
    column({ id: 'k', kind: 'keyword', key: null, keyword: 'zulu' }),
    column({ id: 'd', kind: 'contact', key: PUB }),
    column({ id: 'b', kind: 'channel', key: CHAN }),
    column({ id: 'a', kind: 'channel', key: OTHER_CHAN }),
  ];
  const titles: Record<string, string> = { k: 'zulu', d: 'Aaron', b: 'bravo', a: 'Alpha' };
  const title = (c: MeshDeckColumn) => titles[c.id];

  it('sorts by name without regard to case', () => {
    expect(sortDeckColumns(cols, 'name', title, () => undefined).map((c) => c.id)).toEqual([
      'd',
      'a',
      'b',
      'k',
    ]);
  });

  it('sorts by kind, then name', () => {
    expect(sortDeckColumns(cols, 'kind', title, () => undefined).map((c) => c.id)).toEqual([
      'a',
      'b',
      'd',
      'k',
    ]);
  });

  it('sorts by latest message, columns without one last in their old order', () => {
    const latest: Record<string, number | undefined> = { k: 50, d: undefined, b: 90, a: undefined };
    expect(sortDeckColumns(cols, 'latest', title, (c) => latest[c.id]).map((c) => c.id)).toEqual([
      'b',
      'k',
      'd',
      'a',
    ]);
  });
});
