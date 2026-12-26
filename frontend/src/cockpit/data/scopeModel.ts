/**
 * What the scope shows: every node heard lately as a dot, by its real
 * direction from the own position and on a ring for its hop count. A node
 * whose direction cannot be known (no position of its own, or the own position
 * is not set) sits on a separate arc instead. Pure: positions and hops come
 * in, numbers for the drawing come out.
 */

export type ScopeRole = 'companion' | 'repeater' | 'room' | 'sensor' | 'other';

export interface ScopeNode {
  key: string;
  name: string | null;
  lat: number | null;
  lon: number | null;
  /** Unix seconds; null when this server never heard it. */
  lastSeen: number | null;
  firstSeen: number | null;
  /** MeshCore contact type (1 companion, 2 repeater, 3 room, 4 sensor). */
  type: number;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export interface ScopeInput {
  nodes: readonly ScopeNode[];
  /** The own radio's position, or null when it is not set. */
  own: LatLon | null;
  /** Lower-case key to the hop count of the node's latest advert path. */
  hops: ReadonlyMap<string, number>;
  /** Lower-case key to a position estimated from advert paths. */
  guessed: ReadonlyMap<string, LatLon>;
  nowS: number;
  /** Dots drawn at most; the most recently heard win. */
  maxDots: number;
  /** Only nodes heard this recently are shown. */
  heardWithinS?: number;
  /** A node first seen this recently is lit. */
  freshForS?: number;
}

export interface ScopeDot {
  key: string;
  name: string | null;
  role: ScopeRole;
  /** Placed by direction, or on the "direction unknown" arc. */
  place: 'bearing' | 'unknown';
  /** Degrees clockwise from north; null on the unknown arc. */
  bearing: number | null;
  /** 0 = heard direct, 1, 2, and 3 = three hops or more; null = hops unknown. */
  ring: number | null;
  /** Distance from the centre, 0..1 (dots placed by direction). */
  radius: number;
  /** Position along the unknown arc, 0..1 (dots on the arc). */
  arc: number;
  /** The direction comes from an estimated position. */
  guessed: boolean;
  /** 1 when first seen just now, falling to 0 over `freshForS`. */
  fresh: number;
  /** 1 when heard just now, falling to 0 at the edge of the time window. */
  recent: number;
}

export interface ScopeView {
  dots: ScopeDot[];
  /** Dots placed by direction, and dots on the unknown arc. */
  placed: number;
  unknown: number;
  /** Nodes heard in the window that did not fit. */
  hidden: number;
  ownKnown: boolean;
}

/** Radius of each hop ring (0, 1, 2, 3 or more hops), then of "hops unknown". */
export const SCOPE_RING_RADII = [0.24, 0.44, 0.64, 0.82] as const;
export const SCOPE_UNKNOWN_HOPS_RADIUS = 0.93;
const RING_JITTER = 0.055;

const DEFAULT_HEARD_WITHIN_S = 24 * 60 * 60;
const DEFAULT_FRESH_FOR_S = 10 * 60;

export function isUsablePosition(lat: unknown, lon: unknown): boolean {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lon) <= 180 &&
    !(lat === 0 && lon === 0)
  );
}

const RAD = Math.PI / 180;

/** Initial great-circle bearing from `a` to `b`, degrees clockwise from north. */
export function bearingBetween(a: LatLon, b: LatLon): number {
  const lat1 = a.lat * RAD;
  const lat2 = b.lat * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

export function scopeRoleOf(type: number): ScopeRole {
  switch (type) {
    case 1:
      return 'companion';
    case 2:
      return 'repeater';
    case 3:
      return 'room';
    case 4:
      return 'sensor';
    default:
      return 'other';
  }
}

/** A steady number in 0..1 from a key, so a dot keeps its place between redraws. */
export function keyFraction(key: string, salt = 0): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 10007) / 10007;
}

export function buildScope(input: ScopeInput): ScopeView {
  const heardWithin = input.heardWithinS ?? DEFAULT_HEARD_WITHIN_S;
  const freshFor = input.freshForS ?? DEFAULT_FRESH_FOR_S;
  const ownKnown = input.own !== null && isUsablePosition(input.own.lat, input.own.lon);

  const heard = input.nodes
    .filter((n) => n.lastSeen !== null && input.nowS - n.lastSeen <= heardWithin)
    .sort((a, b) => (b.lastSeen as number) - (a.lastSeen as number) || a.key.localeCompare(b.key));
  const shown = heard.slice(0, Math.max(0, input.maxDots));

  const dots: ScopeDot[] = [];
  const unknownDots: ScopeDot[] = [];
  for (const node of shown) {
    const key = node.key.toLowerCase();
    const hop = input.hops.get(key);
    const ring = hop === undefined ? null : Math.max(0, Math.min(3, Math.round(hop)));
    const age = input.nowS - (node.lastSeen as number);
    const sinceFirst = node.firstSeen === null ? Infinity : input.nowS - node.firstSeen;
    const dot: ScopeDot = {
      key,
      name: node.name,
      role: scopeRoleOf(node.type),
      place: 'unknown',
      bearing: null,
      ring,
      radius: 0,
      arc: 0,
      guessed: false,
      fresh: sinceFirst >= 0 && sinceFirst < freshFor ? 1 - sinceFirst / freshFor : 0,
      recent: Math.max(0, 1 - age / heardWithin),
    };
    let position: LatLon | null = null;
    if (isUsablePosition(node.lat, node.lon)) {
      position = { lat: node.lat as number, lon: node.lon as number };
    } else {
      const guess = input.guessed.get(key);
      if (guess && isUsablePosition(guess.lat, guess.lon)) {
        position = guess;
        dot.guessed = true;
      }
    }
    if (ownKnown && position) {
      dot.place = 'bearing';
      dot.bearing = bearingBetween(input.own as LatLon, position);
      const base = ring === null ? SCOPE_UNKNOWN_HOPS_RADIUS : SCOPE_RING_RADII[ring];
      const spread = ring === null ? RING_JITTER * 0.4 : RING_JITTER;
      dot.radius = base + (keyFraction(key) - 0.5) * 2 * spread;
      dots.push(dot);
    } else {
      dot.guessed = false;
      unknownDots.push(dot);
    }
  }
  // Along the arc in a steady order, so a dot does not jump when another is heard.
  unknownDots.sort((a, b) => a.key.localeCompare(b.key));
  unknownDots.forEach((dot, i) => {
    dot.arc = unknownDots.length === 1 ? 0.5 : i / (unknownDots.length - 1);
  });
  return {
    dots: [...dots, ...unknownDots],
    placed: dots.length,
    unknown: unknownDots.length,
    hidden: heard.length - shown.length,
    ownKnown,
  };
}
