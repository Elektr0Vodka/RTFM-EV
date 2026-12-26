/**
 * The mesh in a viewpoint that is not our own radio: nodes and links as LAN observers
 * reported them, or together with what our own radio knows (Merged).
 *
 * The two meet here, in the browser, and nowhere else. What comes out names its source
 * and is no `Contact` and no own link, so it does not fit where those are taken: it
 * cannot be messaged, saved, exported or looked up.
 */
import type { LanItem, LanLink, LanNode } from '../types';

/** A node of our own radio, with only what is needed to put it next to the others. */
export interface OwnNode {
  key: string;
  name: string | null;
  role: number;
  lat: number | null;
  lon: number | null;
  heardAt: number;
}

/** A link our own radio has evidence of, between two whole keys. */
export interface OwnLink {
  a: string;
  b: string;
  heardAt: number;
}

export interface ViewpointNode extends LanItem {
  node_key: string;
  name: string | null;
  role: number;
  lat: number | null;
  lon: number | null;
  heard_at: number;
  /** What each observer reported of it, the last heard first. */
  reports: LanNode[];
  /** Our own radio has heard it too; always false when it does not take part. */
  own: boolean;
}

const place = (node: { lat: number | null; lon: number | null }) =>
  node.lat !== null && node.lon !== null && !(node.lat === 0 && node.lon === 0)
    ? { lat: node.lat, lon: node.lon }
    : { lat: null, lon: null };

/** Each node once, the last heard first. What our own radio knows of it goes before. */
export function mergeNodes(lan: LanNode[], own: OwnNode[]): ViewpointNode[] {
  const nodes = new Map<string, ViewpointNode>();
  for (const report of [...lan].sort((a, b) => b.last_seen - a.last_seen)) {
    const node = nodes.get(report.node_key);
    if (!node) {
      nodes.set(report.node_key, {
        data_source: 'lan_observer',
        node_key: report.node_key,
        name: report.name,
        role: report.role,
        ...place(report),
        heard_at: report.last_seen,
        reports: [report],
        own: false,
      });
      continue;
    }
    node.reports.push(report);
    node.name ??= report.name;
    if (node.lat === null) Object.assign(node, place(report));
  }
  for (const known of own) {
    const node = nodes.get(known.key);
    const ours = place(known);
    nodes.set(known.key, {
      data_source: 'lan_observer',
      node_key: known.key,
      name: known.name ?? node?.name ?? null,
      role: known.role || (node?.role ?? 0),
      lat: ours.lat ?? node?.lat ?? null,
      lon: ours.lat === null ? (node?.lon ?? null) : ours.lon,
      heard_at: Math.max(known.heardAt, node?.heard_at ?? 0),
      reports: node?.reports ?? [],
      own: true,
    });
  }
  return [...nodes.values()].sort((a, b) => b.heard_at - a.heard_at);
}

/** Has a position. */
export type PlacedNode = ViewpointNode & { lat: number; lon: number };
export const isPlaced = (node: ViewpointNode): node is PlacedNode => node.lat !== null;

/** Repeaters and room servers: the ones that relay, so the ones a path can name. */
const RELAYS = new Set([2, 3]);

/**
 * Whose key an end of a link is. A whole key speaks for itself. The first bytes in a path
 * count only when exactly one relay we know of starts with them; null when none does, or
 * more than one: a guess would draw a link that nobody reported.
 */
export function endResolver(nodes: ViewpointNode[]): (end: string) => string | null {
  const owners = new Map<string, string | null>();
  for (const { node_key: key, role } of nodes) {
    if (!RELAYS.has(role)) continue;
    for (const size of [2, 4, 6]) {
      const start = key.slice(0, size);
      owners.set(start, owners.has(start) ? null : key);
    }
  }
  return (end) => (end.length === 64 ? end : (owners.get(end) ?? null));
}

export interface ViewpointLink extends LanItem {
  /** Both ends, in the order of their keys. */
  a: string;
  b: string;
  heard_at: number;
  /** The last one an observer measured on this link. */
  snr: number | null;
  /** Observers that reported it. */
  observers: string[];
  own: boolean;
}

/** Links between nodes that are known, each once whatever its direction. */
export function mergeLinks(
  lan: LanLink[],
  own: OwnLink[],
  resolve: (end: string) => string | null
): { links: ViewpointLink[]; unknown: number } {
  const links = new Map<string, ViewpointLink>();
  const linkOf = (x: string, y: string): ViewpointLink => {
    const [a, b] = x < y ? [x, y] : [y, x];
    const id = `${a}~${b}`;
    let link = links.get(id);
    if (!link) {
      link = {
        ...{ data_source: 'lan_observer', a, b, heard_at: 0, snr: null, observers: [] },
        own: false,
      } as ViewpointLink;
      links.set(id, link);
    }
    return link;
  };
  let unknown = 0;
  const newestFirst = [...lan].sort((x, y) => y.last_seen - x.last_seen);
  for (const report of newestFirst) {
    const [from, to] = [resolve(report.from_id), resolve(report.to_id)];
    if (from === null || to === null) {
      unknown += report.reports;
      continue;
    }
    if (from === to) continue;
    const link = linkOf(from, to);
    link.heard_at = Math.max(link.heard_at, report.last_seen);
    link.snr ??= report.snr;
    if (!link.observers.includes(report.observer)) link.observers.push(report.observer);
  }
  for (const { a, b, heardAt } of own) {
    if (a === b) continue;
    const link = linkOf(a, b);
    link.heard_at = Math.max(link.heard_at, heardAt);
    link.own = true;
  }
  return { links: [...links.values()], unknown };
}

export interface ViewpointNeighbour extends LanItem {
  /** A whole key, or the first bytes of one when it is not known whose they are. */
  id: string;
  known: boolean;
  heard_at: number;
  snr: number | null;
  /** The observer measured it, or its own table has it: not only seen in a path. */
  measured: boolean;
  observers: string[];
  own: boolean;
}

/**
 * The other ends of the links of one node. `unsure` counts the reports that can be about
 * this node or about another one whose key starts the same.
 */
export function neighboursOf(
  node: string,
  lan: LanLink[],
  resolve: (end: string) => string | null
): { neighbours: ViewpointNeighbour[]; unsure: number } {
  const found = new Map<string, ViewpointNeighbour>();
  let unsure = 0;
  for (const link of [...lan].sort((x, y) => y.last_seen - x.last_seen)) {
    const [from, to] = [resolve(link.from_id), resolve(link.to_id)];
    if (from !== node && to !== node) {
      unsure += link.reports;
      continue;
    }
    if (from === to) continue;
    const [key, end] = from === node ? [to, link.to_id] : [from, link.from_id];
    const id = key ?? end;
    const measured = link.kind !== 'path';
    const known = found.get(id);
    if (!known) {
      found.set(id, {
        data_source: 'lan_observer',
        id,
        known: key !== null,
        heard_at: link.last_seen,
        snr: link.snr,
        measured,
        observers: [link.observer],
        own: false,
      });
      continue;
    }
    known.snr ??= link.snr;
    known.measured ||= measured;
    if (!known.observers.includes(link.observer)) known.observers.push(link.observer);
  }
  return { neighbours: [...found.values()], unsure };
}

/** Measured links first, the strongest on top; then the last heard. */
export function byStrength(a: ViewpointNeighbour, b: ViewpointNeighbour): number {
  if (a.snr !== null && b.snr !== null) return b.snr - a.snr;
  if (a.snr !== null || b.snr !== null) return a.snr !== null ? -1 : 1;
  return b.heard_at - a.heard_at;
}
