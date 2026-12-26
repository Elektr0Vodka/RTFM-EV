import { describe, expect, it } from 'vitest';

import { buildNodeFacts, compassPoint, shortAge } from '../cockpit/data/nodeFacts';
import {
  SCOPE_RING_RADII,
  SCOPE_UNKNOWN_HOPS_RADIUS,
  bearingBetween,
  buildScope,
  isUsablePosition,
  type ScopeNode,
} from '../cockpit/data/scopeModel';

const NOW = 1_800_000_000;
const OWN = { lat: 52.0, lon: 5.0 };

const node = (key: string, over: Partial<ScopeNode> = {}): ScopeNode => ({
  key,
  name: `Node ${key}`,
  lat: null,
  lon: null,
  lastSeen: NOW - 60,
  firstSeen: NOW - 86_400 * 30,
  type: 2,
  ...over,
});

const scope = (nodes: ScopeNode[], over: Partial<Parameters<typeof buildScope>[0]> = {}) =>
  buildScope({
    nodes,
    own: OWN,
    hops: new Map(),
    guessed: new Map(),
    nowS: NOW,
    maxDots: 60,
    ...over,
  });

describe('scope', () => {
  it('places a node by its real direction from the own position', () => {
    const view = scope([
      node('aa', { lat: 53.0, lon: 5.0 }),
      node('bb', { lat: 52.0, lon: 6.0 }),
      node('cc', { lat: 51.0, lon: 5.0 }),
      node('dd', { lat: 52.0, lon: 4.0 }),
    ]);
    const bearing = (key: string) => view.dots.find((d) => d.key === key)?.bearing ?? -1;
    expect(bearing('aa')).toBeCloseTo(0, 0);
    expect(bearing('bb')).toBeGreaterThan(88);
    expect(bearing('bb')).toBeLessThan(92);
    expect(bearing('cc')).toBeCloseTo(180, 0);
    expect(bearing('dd')).toBeGreaterThan(268);
    expect(bearing('dd')).toBeLessThan(272);
    expect(view.placed).toBe(4);
    expect(view.unknown).toBe(0);
  });

  it('puts a node on the ring of its hop count', () => {
    const view = scope(
      [
        node('aa', { lat: 53, lon: 5 }),
        node('bb', { lat: 53, lon: 5 }),
        node('cc', { lat: 53, lon: 5 }),
        node('dd', { lat: 53, lon: 5 }),
        node('ee', { lat: 53, lon: 5 }),
      ],
      {
        hops: new Map([
          ['aa', 0],
          ['bb', 1],
          ['cc', 2],
          ['dd', 7],
        ]),
      }
    );
    const dot = (key: string) => view.dots.find((d) => d.key === key)!;
    expect(dot('aa').ring).toBe(0);
    expect(dot('bb').ring).toBe(1);
    expect(dot('cc').ring).toBe(2);
    // Three hops or more share the outer ring.
    expect(dot('dd').ring).toBe(3);
    expect(dot('ee').ring).toBeNull();
    for (const [key, ring] of [
      ['aa', 0],
      ['bb', 1],
      ['cc', 2],
      ['dd', 3],
    ] as const) {
      expect(Math.abs(dot(key).radius - SCOPE_RING_RADII[ring])).toBeLessThan(0.07);
    }
    expect(Math.abs(dot('ee').radius - SCOPE_UNKNOWN_HOPS_RADIUS)).toBeLessThan(0.04);
    // Rings do not run into each other.
    expect(dot('aa').radius).toBeLessThan(dot('bb').radius);
    expect(dot('bb').radius).toBeLessThan(dot('cc').radius);
    expect(dot('cc').radius).toBeLessThan(dot('dd').radius);
  });

  it('keeps a dot where it was between redraws', () => {
    const nodes = [node('aa', { lat: 53, lon: 5 }), node('bb', { lat: 52.5, lon: 5.5 })];
    const a = scope(nodes);
    const b = scope([...nodes].reverse(), { nowS: NOW + 30 });
    for (const key of ['aa', 'bb']) {
      const before = a.dots.find((d) => d.key === key)!;
      const after = b.dots.find((d) => d.key === key)!;
      expect(after.radius).toBe(before.radius);
      expect(after.bearing).toBe(before.bearing);
    }
  });

  it('puts a node without a position on the direction-unknown arc', () => {
    const view = scope([
      node('aa', { lat: 53, lon: 5 }),
      node('bb'),
      node('cc', { lat: 0, lon: 0 }),
    ]);
    expect(view.placed).toBe(1);
    expect(view.unknown).toBe(2);
    const unknown = view.dots.filter((d) => d.place === 'unknown');
    expect(unknown.map((d) => d.key)).toEqual(['bb', 'cc']);
    expect(unknown.every((d) => d.bearing === null)).toBe(true);
    expect(unknown.map((d) => d.arc)).toEqual([0, 1]);
  });

  it('puts every node on the arc when the own position is not set', () => {
    const nodes = [node('aa', { lat: 53, lon: 5 }), node('bb', { lat: 52, lon: 6 }), node('cc')];
    for (const own of [null, { lat: 0, lon: 0 }]) {
      const view = scope(nodes, { own, guessed: new Map([['cc', { lat: 52.2, lon: 5.1 }]]) });
      expect(view.ownKnown).toBe(false);
      expect(view.placed).toBe(0);
      expect(view.unknown).toBe(3);
      expect(view.dots.every((d) => d.place === 'unknown' && !d.guessed)).toBe(true);
      // Spread along the arc, in a steady order.
      expect(view.dots.map((d) => d.arc)).toEqual([0, 0.5, 1]);
    }
  });

  it('marks a direction that comes from a guessed position', () => {
    const view = scope([node('aa'), node('bb', { lat: 53, lon: 5 })], {
      guessed: new Map([['aa', { lat: 52.0, lon: 6.0 }]]),
    });
    const guessed = view.dots.find((d) => d.key === 'aa')!;
    expect(guessed.place).toBe('bearing');
    expect(guessed.guessed).toBe(true);
    expect(guessed.bearing).toBeGreaterThan(85);
    expect(view.dots.find((d) => d.key === 'bb')!.guessed).toBe(false);
  });

  it('lights a node that was first seen just now', () => {
    const view = scope([
      node('aa', { firstSeen: NOW - 5 }),
      node('bb', { firstSeen: NOW - 300 }),
      node('cc', { firstSeen: NOW - 3600 }),
      node('dd', { firstSeen: null }),
    ]);
    const fresh = (key: string) => view.dots.find((d) => d.key === key)!.fresh;
    expect(fresh('aa')).toBeGreaterThan(0.95);
    expect(fresh('bb')).toBeCloseTo(0.5, 1);
    expect(fresh('cc')).toBe(0);
    expect(fresh('dd')).toBe(0);
  });

  it('shows only nodes heard lately, the newest first when there are too many', () => {
    const nodes = [
      node('old', { lastSeen: NOW - 86_400 * 3 }),
      node('never', { lastSeen: null }),
      ...Array.from({ length: 10 }, (_, i) => node(`n${i}`, { lastSeen: NOW - i * 100 })),
    ];
    const view = scope(nodes, { maxDots: 4 });
    expect(view.dots.map((d) => d.key).sort()).toEqual(['n0', 'n1', 'n2', 'n3']);
    expect(view.hidden).toBe(6);
  });

  it('knows a usable position from an unset one', () => {
    expect(isUsablePosition(52, 5)).toBe(true);
    expect(isUsablePosition(0, 0)).toBe(false);
    expect(isUsablePosition(null, 5)).toBe(false);
    expect(isUsablePosition(Number.NaN, 5)).toBe(false);
    expect(isUsablePosition(91, 5)).toBe(false);
  });

  it('measures a bearing clockwise from north', () => {
    expect(bearingBetween(OWN, { lat: 53, lon: 5 })).toBeCloseTo(0, 5);
    expect(bearingBetween(OWN, { lat: 51, lon: 5 })).toBeCloseTo(180, 5);
  });
});

describe('node facts', () => {
  const base = {
    own: OWN,
    hops: new Map([['aa', 2]]),
    guessed: new Map(),
    signals: new Map([['aa', { snr: 7.5, rssi: -92 }]]),
    nowS: NOW,
  };

  it('gathers what is stored about the node', () => {
    const facts = buildNodeFacts({
      ...base,
      node: node('AA', { name: 'Dune Relay', lat: 52.0, lon: 6.0, lastSeen: NOW - 420 }),
    });
    expect(facts.name).toBe('Dune Relay');
    expect(facts.role).toBe('repeater');
    expect(facts.heardAgoS).toBe(420);
    expect(facts.hops).toBe(2);
    expect(facts.signal).toEqual({ snr: 7.5, rssi: -92 });
    expect(facts.distanceKm).toBeGreaterThan(60);
    expect(facts.distanceKm).toBeLessThan(75);
    expect(compassPoint(facts.bearing!)).toBe('E');
    expect(facts.guessed).toBe(false);
  });

  it('leaves out what the app does not have', () => {
    const facts = buildNodeFacts({
      ...base,
      hops: new Map(),
      signals: new Map([['bb', { snr: null, rssi: null }]]),
      node: node('bb', { name: null, lastSeen: null }),
    });
    expect(facts.name).toBe('BB');
    expect(facts.heardAgoS).toBeNull();
    expect(facts.hops).toBeNull();
    expect(facts.signal).toBeNull();
    expect(facts.bearing).toBeNull();
    expect(facts.distanceKm).toBeNull();
  });

  it('bounds a name from the mesh and drops its control characters', () => {
    const facts = buildNodeFacts({
      ...base,
      node: node('cc', { name: `A very long node name\u202e that goes on\nand on and on` }),
    });
    expect(Array.from(facts.name).length).toBeLessThanOrEqual(20);
    expect(facts.name).not.toMatch(/[\n\u202e]/);
  });

  it('marks a direction that comes from a guess', () => {
    const facts = buildNodeFacts({
      ...base,
      guessed: new Map([['dd', { lat: 53, lon: 5 }]]),
      node: node('dd'),
    });
    expect(facts.guessed).toBe(true);
    expect(compassPoint(facts.bearing!)).toBe('N');
  });

  it('writes ages and compass points short', () => {
    expect(shortAge(12)).toBe('12 s');
    expect(shortAge(420)).toBe('7 min');
    expect(shortAge(3 * 3600)).toBe('3 h');
    expect(shortAge(5 * 86_400)).toBe('5 d');
    expect(compassPoint(0)).toBe('N');
    expect(compassPoint(359)).toBe('N');
    expect(compassPoint(225)).toBe('SW');
    expect(compassPoint(-90)).toBe('W');
  });
});
