import { describe, expect, it } from 'vitest';

import {
  addTail,
  buildStoredGraph,
  STORED_PERIODS,
  widthSteps,
} from '../components/visualizer/storedMesh';
import type { Contact, LinkPair } from '../types';
import { buildLinkKey } from '../utils/visualizerUtils';

const NOW = 1_700_000_000;
const key = (start: string) => start.padEnd(64, '0');
const ME = key('f0');
const pair = (a: string, b: string, over: Partial<LinkPair> = {}): LinkPair => ({
  a: key(a),
  b: key(b),
  first_seen: NOW - 5000,
  last_seen: NOW - 60,
  count: 1,
  confident: true,
  ...over,
});
const build = (pairs: LinkPair[], over: Partial<Parameters<typeof buildStoredGraph>[1]> = {}) =>
  buildStoredGraph(pairs, {
    ownKey: ME,
    ownName: 'Base',
    contacts: [],
    minSeen: 1,
    ages: STORED_PERIODS['24h'].ages,
    steps: [],
    nowSec: NOW,
    ...over,
  });
const id = (start: string) => key(start).slice(0, 12);

describe('line width steps', () => {
  it('follows how the counts are spread, not the busiest link', () => {
    const counts = Array.from({ length: 100 }, (_, i) => i + 1);
    const steps = widthSteps(counts);
    expect(steps).toEqual([70, 100]); // from 51, and from 81 and 96
    expect(widthSteps([...counts, 5_000_000])).toEqual(steps);
  });

  it('leaves the thinnest line to at least half of the links', () => {
    const counts = [
      ...Array<number>(60).fill(2),
      ...Array<number>(25).fill(12),
      ...Array<number>(10).fill(90),
      ...Array<number>(5).fill(400),
    ];
    expect(widthSteps(counts)).toEqual([3, 15]);
  });

  it('has one width when every link was used once, and for no links', () => {
    expect(widthSteps([1, 1, 1, 1])).toEqual([]);
    expect(widthSteps([])).toEqual([]);
  });
});

describe('packets that came after the stored links', () => {
  it('adds their counts once, and links that are new', () => {
    const merged = addTail(
      [pair('aa', 'bb', { count: 7, last_seen: NOW - 100, confident: false }), pair('bb', 'cc')],
      [
        pair('aa', 'bb', { count: 2, first_seen: NOW - 9, last_seen: NOW - 5 }),
        pair('cc', 'dd', { count: 1 }),
      ]
    );
    expect(merged).toHaveLength(3);
    expect(merged[0]).toMatchObject({
      count: 9,
      first_seen: NOW - 5000,
      last_seen: NOW - 5,
      confident: false,
    });
    expect(merged[2]).toMatchObject({ a: key('cc'), b: key('dd'), count: 1 });
  });
});

describe('the stored graph', () => {
  it('knows our radio and the names, and marks guesses, use and age', () => {
    const graph = build(
      [
        pair('aa', 'f0', { count: 30, last_seen: NOW - 3600 }),
        pair('aa', 'bb', { count: 3, last_seen: NOW - 8 * 3600, confident: false }),
        pair('bb', 'cc', { last_seen: NOW - 20 * 3600 }),
      ],
      {
        steps: [5, 20],
        contacts: [{ public_key: key('aa').toUpperCase(), name: 'Tower', type: 2 } as Contact],
      }
    );
    expect(graph.nodes.get(id('aa'))).toMatchObject({ name: 'Tower', type: 'repeater' });
    expect(graph.nodes.get('self')).toMatchObject({ name: 'Base', type: 'self' });
    const link = (a: string, b: string) => graph.links.get(buildLinkKey(a, b));
    expect(link(id('aa'), 'self')).toMatchObject({ widthStep: 2, ageStep: 0, isGuess: false });
    expect(link(id('aa'), id('bb'))).toMatchObject({ widthStep: 0, ageStep: 1, isGuess: true });
    expect(link(id('bb'), id('cc'))).toMatchObject({ widthStep: 0, ageStep: 2 });
    expect(graph.leftOut).toBe(0);
  });

  it('hides links seen less often, but still lists them on the card', () => {
    const graph = build([pair('aa', 'f0', { count: 9 }), pair('aa', 'bb', { count: 2 })], {
      minSeen: 3,
    });
    expect([...graph.shown]).toEqual(['self', id('aa')]);
    expect(graph.links.size).toBe(1);
    expect(graph.neighbors.get(id('aa'))?.map((near) => near.id)).toEqual(['self', id('bb')]);
    expect(graph.leftOut).toBe(0); // not left out for lack of room
  });

  it('keeps the busiest nodes when there are too many, and counts the others', () => {
    const relays = Array.from({ length: 20 }, (_, i) => (0x10 + i).toString(16));
    const pairs = relays.map((relay, i) => pair(relay, 'f0', { count: 100 - i }));
    // Its only neighbour does not fit, so it would hang loose: left out as well.
    pairs.push(pair('23', 'ee', { count: 500 }));
    const graph = build(pairs, { maxNodes: 6 });
    expect(graph.shown.has(id('ee'))).toBe(true);
    expect(graph.shown.has(id('10'))).toBe(true);
    expect(graph.shown.has(id('22'))).toBe(false);
    expect(graph.shown.size - 1 + graph.leftOut).toBe(21);
  });
});
