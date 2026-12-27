// The calm layout: your own radio in the middle, every other node on the ring of its
// number of hops. Without React and without chance. What was planned before is kept: only
// what is new gets a place, because a few packets more or less would otherwise turn the
// whole picture.
import { buildLinkKey, type NodeType } from '../../utils/visualizerUtils';

export interface RingNode {
  id: string;
  type: NodeType;
}

export interface RingLink {
  a: string;
  b: string;
  /** How many packets used it. */
  count: number;
  isGuess: boolean;
}

export interface RingPlace {
  /** Hops from your radio. For a node with no route to it in this graph: one past the last. */
  hop: number;
  angle: number;
  radius: number;
  /** The relay this handheld hangs on, or null for a node on a ring. */
  relay: string | null;
}

export interface Ring {
  hop: number;
  radius: number;
  /** For the nodes with no route to your radio in this graph. */
  loose: boolean;
}

/** What the next plan starts from, also on the next visit. */
export interface RingMemory {
  /** Where a node on a ring is, or was when it was last here. */
  known: Map<string, { hop: number; angle: number }>;
  /** Radius per hop, also of a ring that has no nodes now. */
  radii: Map<number, number>;
  /** Nodes on a ring when everything was last arranged. */
  arranged: number;
}

export interface RingPlan extends RingMemory {
  places: Map<string, RingPlace>;
  rings: Ring[];
}

const TAU = 2 * Math.PI;
/** Between a ring and the one before it: wider the more nodes there are on it. */
const ringGap = (count: number) => Math.min(130, Math.max(70, 55 + 3 * count));
const FIRST_RING = 110;
/** Between two nodes on a ring, when arranged and at the least when one is added. */
const NODE_GAP = 34;
const TIGHT_GAP = 20;
/** The part of its even share of the ring a node keeps, so a ring never shrinks to a corner. */
const EVEN_SHARE = 0.7;
/** Places remembered of nodes that are gone, and of those that are here. */
const MAX_KNOWN = 1000;
const SWEEPS = 16;
/** Handhelds around their relay: rows on the outer side. */
const LEAF_DISTANCE = 34;
const LEAF_GAP = 17;
const LEAF_ROW = 6;

const turn = (angle: number) => ((angle % TAU) + TAU) % TAU;
/** From a to b the short way round, -PI to PI. */
const apart = (a: number, b: number) => turn(b - a + Math.PI) - Math.PI;
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1);

type Neighbours = Map<string, { id: string; count: number; isGuess: boolean }[]>;

function neighboursOf(nodes: RingNode[], links: RingLink[]): Neighbours {
  const near: Neighbours = new Map(nodes.map(({ id }) => [id, []]));
  for (const { a, b, count, isGuess } of links) {
    if (!near.has(a) || !near.has(b)) continue;
    near.get(a)!.push({ id: b, count, isGuess });
    near.get(b)!.push({ id: a, count, isGuess });
  }
  for (const list of near.values()) list.sort((x, y) => y.count - x.count || byId(x, y));
  return near;
}

/**
 * Hops from your radio over the links of this graph. A route over sure links goes before
 * one that needs a guess, and one through a handheld, which does not relay, comes last.
 */
export function hopsFromSelf(nodes: RingNode[], links: RingLink[]): Map<string, number> {
  const near = neighboursOf(nodes, links);
  const type = new Map(nodes.map((node) => [node.id, node.type]));
  const hops = new Map<string, number>();
  if (near.has('self')) hops.set('self', 0);
  const rounds: [guesses: boolean, throughHandhelds: boolean][] = [
    [false, false],
    [true, false],
    [true, true],
  ];
  for (const [guesses, throughHandhelds] of rounds) {
    // By distance: a later round starts from every node that has a number already.
    const waiting: string[][] = [];
    for (const [id, hop] of hops) (waiting[hop] ??= []).push(id);
    for (let hop = 0; hop < waiting.length; hop++) {
      for (const id of waiting[hop] ?? []) {
        if (type.get(id) === 'client' && !throughHandhelds) continue;
        for (const next of near.get(id)!) {
          if (hops.has(next.id) || (next.isGuess && !guesses)) continue;
          hops.set(next.id, hop + 1);
          (waiting[hop + 1] ??= []).push(next.id);
        }
      }
    }
  }
  return hops;
}

/** Handhelds with one neighbour, a relay: handheld to relay. */
export function handheldsOnOneRelay(nodes: RingNode[], links: RingLink[]): Map<string, string> {
  const type = new Map(nodes.map((node) => [node.id, node.type]));
  const only = new Map<string, string | null>();
  for (const { a, b } of links) {
    for (const [id, other] of [
      [a, b],
      [b, a],
    ]) {
      if (type.get(id) === 'client') only.set(id, only.has(id) ? null : other);
    }
  }
  const found = new Map<string, string>();
  for (const [id, relay] of only) if (relay && type.get(relay) === 'repeater') found.set(id, relay);
  return found;
}

/**
 * Angles as near as possible to the wanted ones, in that order and at least `gap` apart,
 * around the circle.
 */
export function spreadAngles(wanted: { id: string; angle: number }[], gap: number) {
  const sorted = wanted
    .map(({ id, angle }) => ({ id, angle: turn(angle) }))
    .sort((x, y) => x.angle - y.angle || byId(x, y));
  const n = sorted.length;
  const result = new Map<string, number>();
  if (n === 0) return result;
  // Cut the circle where it is emptiest, so the rest is a line.
  let cut = 0;
  let widest = -1;
  for (let i = 0; i < n; i++) {
    const space =
      i === 0 ? sorted[0].angle + TAU - sorted[n - 1].angle : sorted[i].angle - sorted[i - 1].angle;
    if (space > widest + 1e-9) [cut, widest] = [i, space];
  }
  const line = [
    ...sorted.slice(cut),
    ...sorted.slice(0, cut).map((s) => ({ ...s, angle: s.angle + TAU })),
  ];
  const step = Math.min(gap, TAU / n);
  // Pull together what is too close (pool adjacent violators), each pool around its mean.
  const pools: { sum: number; size: number }[] = [];
  line.forEach(({ angle }, i) => {
    pools.push({ sum: angle - i * step, size: 1 });
    while (pools.length > 1) {
      const [before, last] = pools.slice(-2);
      if (before.sum / before.size <= last.sum / last.size) break;
      pools.splice(-2, 2, { sum: before.sum + last.sum, size: before.size + last.size });
    }
  });
  const placed = pools.flatMap(({ sum, size }) => Array<number>(size).fill(sum / size));
  // The ends must not meet across the cut either.
  const spare = placed[n - 1] - placed[0];
  const room = Math.max(0, TAU - n * step);
  // On a full ring both are 0, give or take the rounding: nothing to squeeze then.
  const squeeze = spare > room + 1e-9 ? room / spare : 1;
  const middle = (placed[0] + placed[n - 1]) / 2;
  line.forEach(({ id }, i) => {
    const free = squeeze === 1 ? placed[i] : middle + (placed[i] - middle) * squeeze;
    result.set(id, turn(free + i * step));
  });
  return result;
}

/** Where a node wants to be: in the direction of its neighbours. Null when it has none. */
function pull(
  id: string,
  near: Neighbours,
  angles: Map<string, number>,
  hops: Map<string, number>
): number | null {
  let x = 0;
  let y = 0;
  const hop = hops.get(id) ?? Infinity;
  for (const next of near.get(id) ?? []) {
    const angle = angles.get(next.id);
    if (angle === undefined) continue;
    const inward = (hops.get(next.id) ?? Infinity) < hop ? 2 : 1;
    const weight = inward * (1 + Math.log2(next.count + 1)) * (next.isGuess ? 0.3 : 1);
    x += weight * Math.cos(angle);
    y += weight * Math.sin(angle);
  }
  return Math.hypot(x, y) < 1e-6 ? null : turn(Math.atan2(y, x));
}

/** First angles: every node in the slice of the one it is reached through. */
function treeAngles(members: string[], near: Neighbours, hops: Map<string, number>) {
  const children = new Map<string, string[]>();
  const parentOf = new Map<string, string>();
  for (const id of members) {
    const parent = (near.get(id) ?? []).find((next) => hops.get(next.id) === hops.get(id)! - 1);
    const at = parent?.id ?? 'self';
    parentOf.set(id, at);
    const list = children.get(at);
    if (list) list.push(id);
    else children.set(at, [id]);
  }
  const size = new Map<string, number>();
  for (const id of [...members].sort((a, b) => hops.get(b)! - hops.get(a)!)) {
    size.set(id, 1 + (children.get(id) ?? []).reduce((sum, child) => sum + size.get(child)!, 0));
  }

  // The branches next to each other that have most to do with each other.
  const branchOf = new Map<string, string>();
  for (const id of [...members].sort((a, b) => hops.get(a)! - hops.get(b)!)) {
    const parent = parentOf.get(id)!;
    branchOf.set(id, parent === 'self' ? id : branchOf.get(parent)!);
  }
  const shared = new Map<string, number>();
  for (const id of members) {
    for (const next of near.get(id)!) {
      const [a, b] = [branchOf.get(id), branchOf.get(next.id)];
      if (!a || !b || a === b) continue;
      const key = buildLinkKey(a, b);
      shared.set(key, (shared.get(key) ?? 0) + 1);
    }
  }
  const tops = [...(children.get('self') ?? [])].sort(
    (a, b) => size.get(b)! - size.get(a)! || (a < b ? -1 : 1)
  );
  const order: string[] = tops.splice(0, 1);
  while (tops.length > 0) {
    let best = { at: 0, end: true, value: -1 };
    tops.forEach((id, at) => {
      const right = shared.get(buildLinkKey(order[order.length - 1], id)) ?? 0;
      const left = shared.get(buildLinkKey(order[0], id)) ?? 0;
      if (Math.max(left, right) > best.value)
        best = { at, end: right >= left, value: Math.max(left, right) };
    });
    const [id] = tops.splice(best.at, 1);
    if (best.end) order.push(id);
    else order.unshift(id);
  }

  const angles = new Map<string, number>();
  const slice = (ids: string[], from: number, width: number) => {
    const total = ids.reduce((sum, id) => sum + size.get(id)!, 0);
    for (const id of ids) {
      const part = (width * size.get(id)!) / total;
      angles.set(id, from + part / 2);
      slice(children.get(id) ?? [], from, part);
      from += part;
    }
  };
  slice(order, 0, TAU);
  return angles;
}

/** Radius of each ring, with room for its nodes. Never smaller than before. */
function ringsFor(
  counts: number[],
  loose: number,
  before: RingMemory['radii'],
  gap: number
): Ring[] {
  const rings: Ring[] = [];
  let radius = 0;
  counts.forEach((count, hop) => {
    if (hop === 0 || count === 0) return;
    radius = Math.max(
      radius + ringGap(count),
      FIRST_RING,
      (count * gap) / TAU,
      before.get(hop) ?? 0
    );
    rings.push({ hop, radius, loose: hop === loose });
  });
  return rings;
}

function placeHandhelds(places: Map<string, RingPlace>, leaves: Map<string, string>) {
  const perRelay = new Map<string, string[]>();
  for (const [id, relay] of leaves) {
    const list = perRelay.get(relay);
    if (list) list.push(id);
    else perRelay.set(relay, [id]);
  }
  for (const [relay, ids] of perRelay) {
    const at = places.get(relay);
    if (!at) continue;
    ids.sort();
    ids.forEach((id, i) => {
      const row = Math.floor(i / LEAF_ROW);
      const inRow = Math.min(LEAF_ROW, ids.length - row * LEAF_ROW);
      const radius = at.radius + LEAF_DISTANCE + row * LEAF_GAP;
      const across = ((i % LEAF_ROW) - (inRow - 1) / 2) * LEAF_GAP;
      places.set(id, { hop: at.hop + 1, angle: at.angle + across / radius, radius, relay });
    });
  }
}

export function planRings(nodes: RingNode[], links: RingLink[], before?: RingMemory): RingPlan {
  const all = [...nodes].sort(byId);
  const near = neighboursOf(all, links);
  const hops = hopsFromSelf(all, links);
  const leaves = handheldsOnOneRelay(all, links);
  const loose = Math.max(0, ...hops.values()) + 1;
  for (const { id } of all) if (!hops.has(id)) hops.set(id, loose);

  const members = all.map(({ id }) => id).filter((id) => id !== 'self' && !leaves.has(id));
  const perHop: string[][] = [];
  for (const id of members) (perHop[hops.get(id)!] ??= []).push(id);
  const counts = Array.from(perHop, (ids) => ids?.length ?? 0);

  // Twice the nodes, or mostly others, is another graph: worth arranging again.
  const kept = before ? members.filter((id) => before.known.has(id)).length : 0;
  const again =
    !before || members.length >= 2 * Math.max(before.arranged, 1) || kept < members.length / 2;
  const radii: RingMemory['radii'] = new Map(again ? [] : before.radii);
  const rings = ringsFor(counts, loose, radii, again ? NODE_GAP : TIGHT_GAP);
  for (const ring of rings) radii.set(ring.hop, ring.radius);
  const radiusOf = new Map(rings.map((ring) => [ring.hop, ring.radius]));

  const angles = again
    ? arrange(members, perHop, near, hops, radiusOf)
    : fillIn(members, near, hops, radiusOf, before.known);

  const places = new Map<string, RingPlace>([
    ['self', { hop: 0, angle: 0, radius: 0, relay: null }],
  ]);
  const known: RingMemory['known'] = new Map(again ? [] : before.known);
  for (const id of members) {
    const hop = hops.get(id)!;
    const angle = turn(angles.get(id)!);
    places.set(id, { hop, angle, radius: radiusOf.get(hop)!, relay: null });
    // Last in: the longest gone are the first to be forgotten.
    known.delete(id);
    known.set(id, { hop, angle });
  }
  for (const id of known.keys()) {
    if (known.size <= MAX_KNOWN) break;
    known.delete(id);
  }
  placeHandhelds(places, leaves);
  return { places, rings, known, radii, arranged: again ? members.length : before.arranged };
}

function arrange(
  members: string[],
  perHop: string[][],
  near: Neighbours,
  hops: Map<string, number>,
  radiusOf: Map<number, number>
): Map<string, number> {
  const angles = treeAngles(members, near, hops);
  const usual = [...radiusOf.keys()];
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (const hop of sweep % 2 ? [...usual].reverse() : usual) {
      const ids = perHop[hop];
      const wanted = ids.map((id) => ({
        id,
        angle: pull(id, near, angles, hops) ?? angles.get(id)!,
      }));
      const gap = Math.max(NODE_GAP / radiusOf.get(hop)!, (EVEN_SHARE * TAU) / ids.length);
      for (const [id, angle] of spreadAngles(wanted, gap)) angles.set(id, angle);
    }
  }
  return angles;
}

/**
 * Who stays on its ring keeps its place. Who moved to another ring gets the free place
 * nearest to where it was, and who is new the one nearest to its neighbours.
 */
function fillIn(
  members: string[],
  near: Neighbours,
  hops: Map<string, number>,
  radiusOf: Map<number, number>,
  known: RingMemory['known']
): Map<string, number> {
  const angles = new Map<string, number>();
  const taken = new Map<number, number[]>([...radiusOf.keys()].map((hop) => [hop, []]));
  const homeless: string[] = [];
  for (const id of members) {
    const was = known.get(id);
    if (was?.hop !== hops.get(id)) homeless.push(id);
    else {
      angles.set(id, was!.angle);
      taken.get(was!.hop)!.push(was!.angle);
    }
  }
  const rank = (id: string) => (known.has(id) ? 0 : 1);
  homeless.sort((a, b) => rank(a) - rank(b) || hops.get(a)! - hops.get(b)! || (a < b ? -1 : 1));
  for (const id of homeless) {
    const hop = hops.get(id)!;
    const wish = known.get(id)?.angle ?? pull(id, near, angles, hops) ?? 0;
    const angle = freeAngle(wish, taken.get(hop)!, TIGHT_GAP / radiusOf.get(hop)!);
    angles.set(id, angle);
    taken.get(hop)!.push(angle);
  }
  return angles;
}

/** The angle nearest to `wish` that is `gap` from every other, or halfway the widest space. */
function freeAngle(wish: number, taken: number[], gap: number): number {
  const free = (angle: number) =>
    taken.every((other) => Math.abs(apart(angle, other)) >= gap - 1e-9);
  if (free(wish)) return wish;
  const edges = taken.flatMap((other) => [other - gap, other + gap]).filter(free);
  if (edges.length > 0) {
    return edges.reduce((best, angle) =>
      Math.abs(apart(wish, angle)) < Math.abs(apart(wish, best)) ? angle : best
    );
  }
  const sorted = taken.map(turn).sort((a, b) => a - b);
  let best = { angle: wish, space: 0 };
  sorted.forEach((angle, i) => {
    const space = i + 1 < sorted.length ? sorted[i + 1] - angle : sorted[0] + TAU - angle;
    if (space > best.space) best = { angle: angle + space / 2, space };
  });
  return best.angle;
}

export const placeToPoint = ({ angle, radius }: RingPlace) => ({
  // The first node at the top, and on clockwise.
  x: radius * Math.sin(angle),
  y: radius * Math.cos(angle),
});
