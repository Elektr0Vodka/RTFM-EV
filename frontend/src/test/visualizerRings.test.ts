import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { placeNames, type NameWish } from '../components/visualizer/placeNames';
import { loadPlaces, savePlaces } from '../components/visualizer/placesMemory';
import {
  handheldsOnOneRelay,
  hopsFromSelf,
  placeToPoint,
  planRings,
  spreadAngles,
  type RingLink,
  type RingNode,
} from '../components/visualizer/ringLayout';
import { buildStoredGraph, STORED_PERIODS } from '../components/visualizer/storedMesh';
import { useVisualizerData3D } from '../components/visualizer/useVisualizerData3D';
import type { Contact, LinkPair, RadioConfig } from '../types';

vi.mock('../hooks/useSoftResolutions', () => {
  const none = new Map();
  return { useSoftResolutions: () => none };
});

const node = (id: string): RingNode => ({
  id,
  type: id === 'self' ? 'self' : id.startsWith('h') ? 'client' : 'repeater',
});
/** "self r1 9": nine packets; "r1 r2 4?": four, and a guess. */
function mesh(...lines: string[]): [RingNode[], RingLink[]] {
  const links = lines.map((line): RingLink => {
    const [a, b, count = '1'] = line.split(' ');
    return { a, b, count: parseInt(count), isGuess: count.endsWith('?') };
  });
  const ids = new Set(['self', ...links.flatMap(({ a, b }) => [a, b])]);
  return [[...ids].map(node), links];
}

/** A tree of relays with some cross links and handhelds; the same for the same seed. */
function bigMesh(relays: number, seed = 5): [RingNode[], RingLink[]] {
  let state = seed;
  const random = (below: number) => (state = (state * 16807) % 2147483647) % below;
  const lines: string[] = [];
  for (let i = 0; i < relays; i++) {
    lines.push(`${i < 5 ? 'self' : `r${random(i)}`} r${i} ${1 + random(90)}`);
    if (i > 8 && i % 3 === 0) lines.push(`r${random(i - 1)} r${i} ${1 + random(9)}`);
    if (i % 2 === 0) lines.push(`r${i} h${i} 2`);
  }
  return mesh(...lines);
}

const between = (a: number, b: number) => {
  const d = Math.abs(a - b) % (2 * Math.PI);
  return Math.min(d, 2 * Math.PI - d);
};

describe('hops from your radio', () => {
  it('is the shortest way over relays', () => {
    const hops = hopsFromSelf(...mesh('self r1', 'r1 r2', 'r2 r3', 'r1 r3', 'r3 h1'));
    expect([...hops].sort()).toEqual([
      ['h1', 3],
      ['r1', 1],
      ['r2', 2],
      ['r3', 2],
      ['self', 0],
    ]);
  });

  it('takes a sure route before a shorter one that needs a guess', () => {
    const hops = hopsFromSelf(...mesh('self r1', 'r1 r2', 'r2 r3', 'self r3 5?'));
    expect(hops.get('r3')).toBe(3);
  });

  it('does not go through a handheld when there is another way', () => {
    const hops = hopsFromSelf(...mesh('self h1', 'h1 r3', 'self r1', 'r1 r2', 'r2 r3'));
    expect(hops.get('r3')).toBe(3);
  });

  it('knows no hops for what has no route to your radio here', () => {
    const graph = mesh('self r1', 'r8 r9');
    expect(hopsFromSelf(...graph).has('r8')).toBe(false);
    const plan = planRings(...graph);
    expect(plan.places.get('r8')?.hop).toBe(2);
    expect(plan.rings.map(({ hop, loose }) => [hop, loose])).toEqual([
      [1, false],
      [2, true],
    ]);
  });
});

describe('the ring layout', () => {
  it('puts your radio in the middle and every other node on the ring of its hops', () => {
    const graph = bigMesh(60);
    const plan = planRings(...graph);
    expect(placeToPoint(plan.places.get('self')!)).toEqual({ x: 0, y: 0 });
    const hops = hopsFromSelf(...graph);
    const radius = new Map(plan.rings.map((ring) => [ring.hop, ring.radius]));
    for (const [id, place] of plan.places) {
      expect(place.hop).toBe(hops.get(id));
      if (!place.relay) expect(place.radius).toBe(id === 'self' ? 0 : radius.get(place.hop));
    }
  });

  it('gives the same picture for the same mesh, in whatever order it comes', () => {
    const [nodes, links] = bigMesh(60);
    const turned = planRings([...nodes].reverse(), [...links].reverse());
    expect([...turned.places].sort()).toEqual([...planRings(nodes, links).places].sort());
  });

  it('keeps nodes on a ring apart', () => {
    const { places } = planRings(...bigMesh(120));
    const points = [...places.values()].filter((place) => !place.relay).map(placeToPoint);
    points.forEach((a, i) =>
      points.slice(i + 1).forEach((b) => {
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(18);
      })
    );
  });

  it('moves nobody when a node comes, a link goes, or the counts change', () => {
    const [nodes, links] = bigMesh(60);
    const before = planRings(nodes, links);
    const next = planRings(
      [...nodes, node('r200'), node('r201')],
      [
        ...links.map((link) => ({ ...link, count: link.count + 7 })),
        { a: 'r3', b: 'r200', count: 1, isGuess: false },
        { a: 'r200', b: 'r201', count: 1, isGuess: false },
      ],
      before
    );
    for (const [id, { relay, angle, hop }] of before.places) {
      if (relay) continue;
      expect(next.places.get(id)).toMatchObject({ angle, hop });
    }
    // And the new one is on the side of the node it was heard through.
    const { angle, hop } = next.places.get('r200')!;
    expect(hop).toBe(before.places.get('r3')!.hop + 1);
    expect(between(angle, before.places.get('r3')!.angle)).toBeLessThan(1);
  });

  it('is the same again after a moment with nothing to draw', () => {
    // As on every visit: the links of a period are not there yet when the page opens.
    const graph = bigMesh(60);
    const before = planRings(...graph);
    const empty = planRings([node('self')], [], before);
    expect(empty.rings).toEqual([]);
    expect(planRings(...graph, empty)).toMatchObject({
      places: before.places,
      rings: before.rings,
    });
  });

  it('gives a node that was gone its own place back', () => {
    const [nodes, links] = bigMesh(60);
    const before = planRings(nodes, links);
    const without = (id: string) =>
      [
        nodes.filter((one) => one.id !== id),
        links.filter((link) => link.a !== id && link.b !== id),
      ] as const;
    // One at the edge, so the others keep their hops.
    const id = [...before.places].filter(([, place]) => !place.relay).pop()![0];
    const gone = planRings(...without(id), before);
    expect(gone.places.has(id)).toBe(false);
    expect(planRings(nodes, links, gone).places.get(id)).toEqual(before.places.get(id));
  });

  it('arranges again when the mesh is twice as large or another one', () => {
    const small = planRings(...bigMesh(20));
    const large = bigMesh(60);
    expect(planRings(...large, small).places).toEqual(planRings(...large).places);
    const other = mesh('self r900', 'r900 r901', 'r901 r902');
    expect(planRings(...other, small).places).toEqual(planRings(...other).places);
  });

  it('spreads angles that are too close, around the circle too', () => {
    const spread = spreadAngles(
      [
        { id: 'a', angle: 0.01 },
        { id: 'b', angle: 6.28 },
        { id: 'c', angle: 0.02 },
        { id: 'd', angle: 3 },
      ],
      0.3
    );
    expect(spread.get('d')).toBeCloseTo(3);
    expect(between(spread.get('b')!, spread.get('a')!)).toBeCloseTo(0.3);
    expect(between(spread.get('a')!, spread.get('c')!)).toBeCloseTo(0.3);
  });

  it('has a place for every node on a ring that is full', () => {
    for (let n = 1; n <= 300; n++) {
      const wanted = Array.from({ length: n }, (_, i) => ({ id: `n${i}`, angle: (i * i) % 7 }));
      const spread = [...spreadAngles(wanted, 1).values()].sort((a, b) => a - b);
      expect(spread).toHaveLength(n);
      const step = Math.min(1, (2 * Math.PI) / n);
      spread.forEach((angle, i) => {
        expect(angle).toBeGreaterThanOrEqual(0);
        if (i > 0) expect(angle - spread[i - 1]).toBeGreaterThan(step - 1e-6);
      });
    }
  });

  it('finds the handhelds that hang on one relay', () => {
    const graph = mesh('self r1', 'r1 h1', 'r1 h2', 'r2 h2', 'r1 r2', 'self h3', 'h4 h5');
    expect([...handheldsOnOneRelay(...graph)]).toEqual([['h1', 'r1']]);
  });
});

describe('places kept for the next visit', () => {
  afterEach(() => localStorage.clear());

  it('are the same after a reload, also when the counts are others', () => {
    const [nodes, links] = bigMesh(60);
    const before = planRings(nodes, links);
    savePlaces('own', before);
    const later = links.map((link, i) => ({ ...link, count: 1 + ((link.count * (i + 3)) % 50) }));
    const next = planRings(nodes, later, loadPlaces('own'));
    for (const [id, { angle, radius }] of before.places) {
      const place = next.places.get(id)!;
      expect(place.radius).toBeCloseTo(radius);
      expect(between(place.angle, angle)).toBeLessThan(0.001);
    }
  });

  it('are of one radio, and survive nonsense in the browser', () => {
    savePlaces('own', planRings(...bigMesh(9)));
    expect(loadPlaces('other')).toBeUndefined();
    localStorage.setItem('remoteterm-visualizer-places', '{"own":"own","arranged":3}');
    expect(loadPlaces('own')).toBeUndefined();
    localStorage.setItem('remoteterm-visualizer-places', 'no');
    expect(loadPlaces('own')).toBeUndefined();
  });
});

describe('which names are written', () => {
  const picture = { width: 1000, height: 600 };
  const wish = (id: string, x: number, y: number, over: Partial<NameWish> = {}): NameWish => ({
    id,
    x,
    y,
    r: 4,
    width: 80,
    shortWidth: null,
    must: false,
    ...over,
  });

  it('never lays one name on another, and gives the first the room', () => {
    const wishes = Array.from({ length: 80 }, (_, i) =>
      wish(`n${i}`, 100 + ((i * 137) % 800), 50 + ((i * 53) % 500))
    );
    const placed = placeNames(wishes, wishes, picture);
    const boxes = [...placed.values()];
    expect(boxes.length).toBeGreaterThan(10);
    expect(placed.has('n0')).toBe(true);
    boxes.forEach((a, i) =>
      boxes.slice(i + 1).forEach((b) => {
        const apart =
          a.left + a.width <= b.left || b.left + b.width <= a.left || Math.abs(a.top - b.top) >= 14;
        expect(apart).toBe(true);
      })
    );
  });

  it('writes more names when the same nodes are further apart', () => {
    const at = (zoom: number) => {
      const wishes = Array.from({ length: 60 }, (_, i) =>
        wish(`n${i}`, 200 + (i % 10) * 20 * zoom, 100 + Math.floor(i / 10) * 20 * zoom)
      );
      return placeNames(wishes, wishes, { width: 4000, height: 4000 }).size;
    };
    expect(at(4)).toBeGreaterThan(at(1));
  });

  it('goes over a node only for a name that must be there', () => {
    const crowd = [
      [0, 12],
      [0, -12],
      [40, 0],
      [-40, 0],
    ].map(([x, y]) => ({ x: 300 + x, y: 300 + y, r: 4 }));
    expect(placeNames([wish('a', 300, 300)], crowd, picture).size).toBe(0);
    expect(placeNames([wish('a', 300, 300, { must: true })], crowd, picture).size).toBe(1);
  });

  it('writes the short form where the name has no room', () => {
    const crowd = [-1, 1].flatMap((side) => [
      { x: 300 + side * 30, y: 312, r: 4 },
      { x: 300 + side * 30, y: 288, r: 4 },
      { x: 300 + side * 40, y: 300, r: 4 },
    ]);
    const placed = placeNames([wish('a', 300, 300, { shortWidth: 14 })], crowd, picture);
    expect(placed.get('a')).toMatchObject({ short: true, width: 14 });
  });

  it('leaves out what the edge of the picture would cut off', () => {
    const placed = placeNames([wish('edge', 20, 300), wish('corner', 3, 3)], [], picture);
    expect(placed.get('edge')?.left).toBeGreaterThan(0);
    expect(placeNames([wish('out', -200, 300)], [], picture).size).toBe(0);
  });
});

describe('the graph on the rings', () => {
  const own = 'f0'.repeat(32);
  const key = (id: string) => id.padEnd(64, '0');
  const pair = (a: string, b: string, count = 5): LinkPair =>
    ({
      a,
      b,
      count,
      confident: true,
      first_seen: 1_700_000_000,
      last_seen: 1_700_000_000,
    }) as unknown as LinkPair;
  const [r1, r2, h1, h2, h3] = ['a1', 'a2', 'b1', 'b2', 'b3'].map(key);
  const contacts = [
    [r1, 2],
    [r2, 2],
    [h1, 1],
    [h2, 1],
    // A room: not a handheld.
    [h3, 3],
  ].map(([public_key, type]) => ({ public_key, type, name: null })) as unknown as Contact[];
  const config = { public_key: own, name: 'Base' } as unknown as RadioConfig;
  const pairs = [pair(own, r1), pair(r1, r2), pair(r2, h1), pair(r2, h2), pair(r2, h3)];
  const id = (long: string) => long.slice(0, 12);
  const stored = (of: LinkPair[]) =>
    buildStoredGraph(of, {
      ownKey: own,
      ownName: 'Base',
      contacts,
      minSeen: 1,
      ages: STORED_PERIODS['24h'].ages,
      steps: [],
      nowSec: 1_700_000_000,
    });
  const base = {
    packets: [],
    contacts,
    config,
    repeaterAdvertPaths: [],
    showAmbiguousPaths: true,
    showAmbiguousNodes: false,
    useAdvertPathHints: false,
    collapseLikelyKnownSiblingRepeaters: false,
    splitAmbiguousByTraffic: false,
    chargeStrength: -200,
    letEmDrift: false,
    particleSpeedMultiplier: 1,
    observationWindowSec: 1,
    pruneStaleNodes: false,
    pruneStaleMinutes: 5,
    threeD: false,
    rings: true,
    foldHandhelds: true,
    openRelays: new Set<string>() as ReadonlySet<string>,
    reducedMotion: false,
  };
  const start = (over: Partial<Parameters<typeof useVisualizerData3D>[0]>) =>
    renderHook((props) => useVisualizerData3D({ ...base, stored: stored(pairs), ...props }), {
      initialProps: over,
    });

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('stands still, and says how many handhelds hang on a relay', () => {
    const graph = stored(pairs);
    const { result } = start({ stored: graph });
    expect(result.current.isMoving()).toBe(false);
    expect(result.current.rings.map((ring) => ring.hop)) // The room hangs on one relay, so it stands right behind that.
      .toEqual([1, 2]);
    expect([...result.current.nodes.keys()].sort()).toEqual(
      ['self', id(r1), id(r2), id(h3)].sort()
    );
    expect(result.current.folded).toEqual(new Map([[id(r2), [id(h1), id(h2)]]]));
    expect(result.current.links.size).toBe(3);
  });

  it('opens the handhelds of one relay without moving the others', () => {
    const graph = stored(pairs);
    const { result, rerender } = start({ stored: graph });
    const at = () => {
      const { x, y } = result.current.nodes.get(id(r2))!;
      return [x, y];
    };
    const before = at();
    rerender({ stored: graph, openRelays: new Set([id(r2)]) });
    expect(result.current.nodes.has(id(h1))).toBe(true);
    expect(result.current.folded.size).toBe(0);
    expect(at()).toEqual(before);
  });

  it('is on the same places on the next visit', () => {
    const { result, unmount } = start({ stored: stored(pairs) });
    const places = () =>
      [...result.current.nodes.values()].map(({ id: node, x, y }) => [
        node,
        Math.round(x!),
        Math.round(y!),
      ]);
    const before = places();
    unmount();
    expect(localStorage.getItem('remoteterm-visualizer-places')).toContain(id(r2));
    const again = start({ stored: stored(pairs.map((one, i) => ({ ...one, count: 40 - i * 9 }))) });
    expect(
      [...again.result.current.nodes.values()].map(({ id: node, x, y }) => [
        node,
        Math.round(x!),
        Math.round(y!),
      ])
    ).toEqual(before);
  });

  it('goes on in the free layout from where the nodes were', () => {
    const graph = stored(pairs);
    const { result, rerender } = start({ stored: graph });
    rerender({ stored: graph, rings: false });
    expect(result.current.rings).toEqual([]);
    expect(result.current.isMoving()).toBe(true);
    rerender({ stored: graph, rings: true });
    expect(result.current.isMoving()).toBe(false);
    act(() => result.current.arrangeAgain());
    expect(result.current.rings).toHaveLength(2);
  });
});
