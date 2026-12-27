// The stored mesh without React: the links of a period from the server's link log,
// turned into what the graph draws.
import type { PacketNetworkNode } from '../../networkGraph/packetNetworkGraph';
import type { Contact, LinkPair } from '../../types';
import type { StoredPeriod } from '../../utils/visualizerSettings';
import { buildLinkKey, getNodeType } from '../../utils/visualizerUtils';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

interface PeriodDef {
  seconds: number;
  /** A link heard within the first is fresh, within the second older, else old. */
  ages: [number, number];
  /** How often the whole period is asked for again: old links have to leave it. */
  refreshMs: number;
}

export const STORED_PERIODS: Record<StoredPeriod, PeriodDef> = {
  '1h': { seconds: HOUR, ages: [15 * MINUTE, 30 * MINUTE], refreshMs: 60_000 },
  '24h': { seconds: DAY, ages: [6 * HOUR, 12 * HOUR], refreshMs: 5 * 60_000 },
  '7d': { seconds: 7 * DAY, ages: [2 * DAY, 4 * DAY], refreshMs: 30 * 60_000 },
  '30d': { seconds: 30 * DAY, ages: [7 * DAY, 14 * DAY], refreshMs: 30 * 60_000 },
};

/** Above this many nodes the drawing is a solid mass and slow; see `leftOut`. */
export const MAX_STORED_NODES = 400;

/** What "Seen at least N times" can be set to. */
export const MIN_SEEN_STEPS = [1, 2, 3, 5, 10, 20, 50, 100, 200, 500, 1000] as const;

/** 2, 3, 5, 7, 10, 15, 20, 30 and on to 70 million. */
const PLAIN_NUMBERS = Array.from({ length: 8 }, (_, power) =>
  [1, 1.5, 2, 3, 5, 7].map((n) => n * 10 ** power)
)
  .flat()
  .filter((n) => n >= 2);

/**
 * Lower bounds of the second to fourth line width, for these packet counts. They follow
 * how the counts are spread (half, 80% and 95% of the links stay below them), so one very
 * busy link does not make all the others thin. Rounded up to a plain number, because the
 * legend says them.
 */
export function widthSteps(counts: number[]): number[] {
  const sorted = [...counts].sort((a, b) => a - b);
  const steps: number[] = [];
  for (const share of [0.5, 0.8, 0.95]) {
    const at = sorted[Math.floor(sorted.length * share)] ?? 0;
    const step = PLAIN_NUMBERS.find((n) => n > at);
    if (step && step > (steps[steps.length - 1] ?? 1) && step <= sorted[sorted.length - 1]) {
      steps.push(step);
    }
  }
  return steps;
}

/** 0 fresh, 1 older, 2 old. */
export type AgeStep = 0 | 1 | 2;

/**
 * The links of `base`, plus those of `tail`: the same question asked again from the second
 * after the newest link in `base`. The two have no packet of a link in common, so the counts
 * add up. Whether a link is a guess was judged over the whole period, so that stays.
 */
export function addTail(base: LinkPair[], tail: LinkPair[]): LinkPair[] {
  if (tail.length === 0) return base;
  const newer = new Map(tail.map((pair) => [`${pair.a}|${pair.b}`, pair]));
  const merged = base.map((pair) => {
    const key = `${pair.a}|${pair.b}`;
    const more = newer.get(key);
    if (!more) return pair;
    newer.delete(key);
    return {
      ...pair,
      last_seen: more.last_seen,
      count: pair.count + more.count,
    };
  });
  return [...merged, ...newer.values()];
}

export interface StoredLink {
  sourceId: string;
  targetId: string;
  count: number;
  lastSeen: number;
  isGuess: boolean;
  widthStep: number;
  ageStep: AgeStep;
}

export interface StoredGraph {
  /** Every node of the period, also those not drawn. */
  nodes: Map<string, PacketNetworkNode>;
  /** The nodes that are drawn. */
  shown: Set<string>;
  /** The links that are drawn. */
  links: Map<string, StoredLink>;
  /** Neighbours over every link of the period, the most used link first. */
  neighbors: Map<string, { id: string; count: number; isGuess: boolean }[]>;
  /** Nodes with a link seen often enough that are not drawn, because there are too many. */
  leftOut: number;
  /** Played back: a link is only drawn while it is in the moment that is shown. */
  playback: boolean;
}

export function buildStoredGraph(
  pairs: LinkPair[],
  {
    ownKey,
    ownName,
    contacts,
    minSeen,
    ages,
    steps,
    nowSec,
    playback = false,
    maxNodes = MAX_STORED_NODES,
  }: {
    ownKey: string;
    ownName: string;
    contacts: Contact[];
    minSeen: number;
    ages: PeriodDef['ages'];
    steps: number[];
    nowSec: number;
    playback?: boolean;
    maxNodes?: number;
  }
): StoredGraph {
  const own = ownKey.toLowerCase();
  const idOf = (key: string) => (key === own ? 'self' : key.slice(0, 12));
  const byKey = new Map(contacts.map((contact) => [contact.public_key.toLowerCase(), contact]));

  const nodes = new Map<string, PacketNetworkNode>([
    ['self', { id: 'self', name: ownName, type: 'self', isAmbiguous: false, lastActivity: 0 }],
  ]);
  const neighbors: StoredGraph['neighbors'] = new Map();
  const uses = new Map<string, number>();
  for (const pair of pairs) {
    for (const [key, other] of [
      [pair.a, pair.b],
      [pair.b, pair.a],
    ]) {
      const id = idOf(key);
      const at = pair.last_seen * 1000;
      const node = nodes.get(id);
      if (node) node.lastActivity = Math.max(node.lastActivity, at);
      else {
        const contact = byKey.get(key);
        nodes.set(id, {
          id,
          name: contact?.name || null,
          type: getNodeType(contact),
          isAmbiguous: false,
          lastActivity: at,
        });
      }
      const near = { id: idOf(other), count: pair.count, isGuess: !pair.confident };
      const list = neighbors.get(id);
      if (list) list.push(near);
      else neighbors.set(id, [near]);
      if (pair.count >= minSeen) uses.set(id, (uses.get(id) ?? 0) + pair.count);
    }
  }
  for (const list of neighbors.values()) list.sort((a, b) => b.count - a.count);

  // Too many to read: the nodes whose links carried the most packets stay.
  uses.delete('self');
  const wanted = uses.size;
  const kept = new Set(
    [...uses.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, maxNodes)
      .map(([id]) => id)
  ).add('self');

  const shown = new Set(['self']);
  const links = new Map<string, StoredLink>();
  for (const pair of pairs) {
    const sourceId = idOf(pair.a);
    const targetId = idOf(pair.b);
    if (pair.count < minSeen || !kept.has(sourceId) || !kept.has(targetId)) continue;
    shown.add(sourceId).add(targetId);
    const age = nowSec - pair.last_seen;
    links.set(buildLinkKey(sourceId, targetId), {
      sourceId,
      targetId,
      count: pair.count,
      lastSeen: pair.last_seen,
      isGuess: !pair.confident,
      widthStep: steps.filter((step) => pair.count >= step).length,
      ageStep: age <= ages[0] ? 0 : age <= ages[1] ? 1 : 2,
    });
  }
  return { nodes, shown, links, neighbors, leftOut: wanted - (shown.size - 1), playback };
}
