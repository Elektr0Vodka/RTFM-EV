import { boundText } from './chatModel';
import {
  bearingBetween,
  isUsablePosition,
  scopeRoleOf,
  type LatLon,
  type ScopeNode,
  type ScopeRole,
} from './scopeModel';

/**
 * The stored facts of the node the ship is heading for, for the node facts
 * screen. Everything here is data the app already has: the contact row, the
 * hop count of its latest advert path, and the signal of the last packet this
 * browser saw arrive straight from it. Nothing is asked of the node.
 */

export const FACT_NAME_MAX = 20;

export interface NodeSignal {
  snr: number | null;
  rssi: number | null;
}

export interface NodeFacts {
  key: string;
  /** Bounded; the first characters of the key when the node has no name. */
  name: string;
  role: ScopeRole;
  /** Seconds since it was last heard; null when never. */
  heardAgoS: number | null;
  hops: number | null;
  /** Of the last packet heard straight from it; null when there is none (the line is left out). */
  signal: NodeSignal | null;
  /** Degrees from north and kilometres, when both positions are known. */
  bearing: number | null;
  distanceKm: number | null;
  /** The position is an estimate. */
  guessed: boolean;
}

function distanceKm(a: LatLon, b: LatLon): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function buildNodeFacts(input: {
  node: ScopeNode;
  own: LatLon | null;
  hops: ReadonlyMap<string, number>;
  guessed: ReadonlyMap<string, LatLon>;
  signals: ReadonlyMap<string, NodeSignal>;
  nowS: number;
}): NodeFacts {
  const { node, own } = input;
  const key = node.key.toLowerCase();
  let position: LatLon | null = null;
  let guessed = false;
  if (isUsablePosition(node.lat, node.lon)) {
    position = { lat: node.lat as number, lon: node.lon as number };
  } else {
    const guess = input.guessed.get(key);
    if (guess && isUsablePosition(guess.lat, guess.lon)) {
      position = guess;
      guessed = true;
    }
  }
  const ownKnown = own !== null && isUsablePosition(own.lat, own.lon);
  const signal = input.signals.get(key) ?? null;
  const hop = input.hops.get(key);
  return {
    key,
    name: boundText(node.name, FACT_NAME_MAX) || key.slice(0, 8).toUpperCase(),
    role: scopeRoleOf(node.type),
    heardAgoS: node.lastSeen === null ? null : Math.max(0, input.nowS - node.lastSeen),
    hops: hop === undefined ? null : hop,
    signal: signal && (signal.snr !== null || signal.rssi !== null) ? signal : null,
    bearing: ownKnown && position ? bearingBetween(own as LatLon, position) : null,
    distanceKm: ownKnown && position ? distanceKm(own as LatLon, position) : null,
    guessed: guessed && ownKnown,
  };
}

/** Age as a short text: `12 s`, `7 min`, `3 h`, `5 d`. Numbers and units only, no words to translate. */
export function shortAge(seconds: number): string {
  if (seconds < 60) return `${Math.max(0, Math.round(seconds))} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86400)} d`;
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/** A bearing as one of eight compass points. */
export function compassPoint(bearing: number): (typeof POINTS)[number] {
  return POINTS[Math.round((((bearing % 360) + 360) % 360) / 45) % 8];
}
