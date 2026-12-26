/**
 * The Mesh Health lists and the page of one link in a viewpoint: what LAN observers
 * reported, next to what our own radio has (Merged). They meet here, in the browser, and
 * like the rest of a viewpoint what comes out is never a `Contact` or an own link.
 */
import type { RelaySummary } from '../components/MeshRelayReceptionPanel';
import type { MeshHealthContact } from '../components/MeshAdvertsPanel';
import type { ClockReportNode } from '../components/MeshClocksPanel';
import type {
  LanAdvertCount,
  LanAdverts,
  LanItem,
  LanLink,
  LanLinkReport,
  LanRelay,
  LinkTrafficPoint,
} from '../types';
import { IN_SYNC_SECONDS, type ClockState } from './clockOffset';
import { haversineKm } from './geo';
import type { TrafficBucket } from './packetTypeTraffic';
import { isPlaced, type ViewpointNode } from './viewpointMesh';
import { HOUR } from './viewpointTraffic';

type Resolve = (end: string) => string | null;
const LAN: LanItem = { data_source: 'lan_observer' };

// ─── adverts ─────────────────────────────────────────────────────────────────

/** Flood adverts in the window above which a node sends them too often, as in
 * `app/services/mesh_health.py`. */
export const HIGH_ADVERTS = 8;
export const MEDIUM_ADVERTS = 2;

export interface ViewpointAdverts extends LanItem {
  node_key: string;
  adverts: number;
  direct: number;
  flood: number;
  hops: number | null;
  hash_size: number | null;
  last_seen: number;
  observers: string[];
  /** Our own radio has adverts of it in the window. */
  own: boolean;
  level: 'high' | 'medium' | null;
}

/** Adverts per node; `lan` has only what is not among our own when there are any, and
 * `alsoHeard` who heard the nodes of which nothing is left then. */
export function mergeAdverts(
  lan: LanAdvertCount[],
  own: MeshHealthContact[],
  alsoHeard: LanAdverts['also_heard'] = []
): ViewpointAdverts[] {
  const heardBy = new Map(alsoHeard.map(({ node_key, observers }) => [node_key, observers]));
  const nodes = new Map<string, ViewpointAdverts>();
  for (const { first_seen: _, ...count } of lan) {
    nodes.set(count.node_key, {
      ...count,
      flood: count.adverts - count.direct,
      own: false,
      level: null,
    });
  }
  for (const ours of own) {
    const key = ours.public_key.toLowerCase();
    const theirs = nodes.get(key);
    const hops = [ours.min_path_len, theirs?.hops].filter((count) => count != null);
    nodes.set(key, {
      ...LAN,
      node_key: key,
      adverts: ours.advert_count + (theirs?.adverts ?? 0),
      direct: ours.direct_count + (theirs?.direct ?? 0),
      flood: ours.flood_count + (theirs?.flood ?? 0),
      hops: hops.length ? Math.min(...hops) : null,
      hash_size: ours.hash_mode === null ? (theirs?.hash_size ?? null) : ours.hash_mode + 1,
      last_seen: Math.max(ours.last_seen ?? 0, theirs?.last_seen ?? 0),
      observers: theirs?.observers ?? heardBy.get(key) ?? [],
      own: true,
      level: null,
    });
  }
  for (const node of nodes.values()) {
    if (node.flood > HIGH_ADVERTS) node.level = 'high';
    else if (node.flood > MEDIUM_ADVERTS) node.level = 'medium';
  }
  return [...nodes.values()];
}

// ─── clocks ──────────────────────────────────────────────────────────────────

/** A clock that was never set counts on from the time in the firmware; the bounds are
 * those of `has_default_clock` in `app/malformed.py`. */
const DEFAULT_CLOCK = 1715770351;
const DEFAULT_CLOCK_WINDOW = 30 * 86400;
const DEFAULT_CLOCK_BEHIND = 7 * 86400;

export interface ViewpointClock extends LanItem {
  node_key: string;
  name: string | null;
  role: number;
  /** Seconds, positive: ahead. */
  offset: number;
  state: ClockState;
  never_set: boolean;
  read_at: number;
  /** The observer the reading came from; null: our own radio. */
  observer: string | null;
}

/** The clock of each node since then: our own reading, else that of its newest advert. */
export function viewpointClocks(
  nodes: ViewpointNode[],
  own: ClockReportNode[],
  since: number
): ViewpointClock[] {
  const clocks = new Map<string, ViewpointClock>();
  for (const { node_key, name, role, reports } of nodes) {
    // The observer itself (no hops) has its clock in this list too, from its own advert.
    const newest = reports
      .filter((report) => report.last_seen >= since)
      .sort((a, b) => b.advert_at - a.advert_at || b.last_seen - a.last_seen)[0];
    if (!newest) continue;
    const { advert_at: at, clock_offset: offset } = newest;
    const running = at - DEFAULT_CLOCK;
    clocks.set(node_key, {
      ...LAN,
      ...{ node_key, name, role, offset },
      state: Math.abs(offset) <= IN_SYNC_SECONDS ? 'in_sync' : offset > 0 ? 'ahead' : 'behind',
      never_set: running >= 0 && running < DEFAULT_CLOCK_WINDOW && -offset > DEFAULT_CLOCK_BEHIND,
      read_at: newest.last_seen,
      observer: newest.observer,
    });
  }
  for (const node of own) {
    if (node.offset_seconds === null || node.state === null) continue;
    const key = node.public_key.toLowerCase();
    clocks.set(key, {
      ...LAN,
      node_key: key,
      name: node.name ?? clocks.get(key)?.name ?? null,
      role: node.type,
      offset: node.offset_seconds,
      state: node.state,
      never_set: node.clock_never_set,
      read_at: node.last_advert ?? 0,
      observer: null,
    });
  }
  return [...clocks.values()];
}

// ─── prefix collisions ───────────────────────────────────────────────────────

/** Nodes this near to each other can be in one path; as `LOCAL_MAX_KM` in
 * `app/services/prefix_collisions.py`. */
const LOCAL_KM = 50;

export interface PrefixGroup extends LanItem {
  prefix: string;
  nodes: ViewpointNode[];
  max_distance_km: number | null;
  assessment: 'local' | 'regional' | 'unknown';
}

export interface PrefixUse extends LanItem {
  distinct: number;
  colliding_nodes: number;
  /** Per first byte the size of the largest group within it. */
  matrix: number[];
  groups: PrefixGroup[];
}

/** Which nodes share the first `width` bytes of their key. */
export function prefixUse(nodes: ViewpointNode[], width: number): PrefixUse {
  const owners = new Map<string, ViewpointNode[]>();
  for (const node of nodes) {
    const prefix = node.node_key.slice(0, width * 2);
    const known = owners.get(prefix);
    if (known) known.push(node);
    else owners.set(prefix, [node]);
  }
  const matrix = new Array<number>(256).fill(0);
  const groups: PrefixGroup[] = [];
  for (const [prefix, sharing] of owners) {
    const byte = parseInt(prefix.slice(0, 2), 16);
    matrix[byte] = Math.max(matrix[byte], sharing.length);
    if (sharing.length < 2) continue;
    const placed = sharing.filter(isPlaced);
    let farthest: number | null = null;
    placed.forEach((a, index) => {
      for (const b of placed.slice(index + 1)) {
        farthest = Math.max(farthest ?? 0, haversineKm(a.lat, a.lon, b.lat, b.lon));
      }
    });
    groups.push({
      ...LAN,
      prefix,
      nodes: sharing,
      max_distance_km: farthest === null ? null : Math.round(farthest * 10) / 10,
      assessment: farthest === null ? 'unknown' : farthest <= LOCAL_KM ? 'local' : 'regional',
    });
  }
  groups.sort((a, b) => b.nodes.length - a.nodes.length || (a.prefix < b.prefix ? -1 : 1));
  return {
    ...LAN,
    distinct: owners.size,
    colliding_nodes: groups.reduce((sum, group) => sum + group.nodes.length, 0),
    matrix,
    groups,
  };
}

// ─── relays ──────────────────────────────────────────────────────────────────

export interface ViewpointRelay extends LanItem {
  id: string;
  /** Who heard it; null: our own radio. */
  observer: string | null;
  /** Whole key when it is known whose it is, else the first bytes; null: the sender. */
  relay: string | null;
  receptions: number;
  packets: number;
  first_arrivals: number;
  only_way: number;
  best_snr: number | null;
  avg_snr: number | null;
  last_seen: number;
}

/**
 * A row per relay and per radio that heard it: the SNR at two places is not one number.
 * Paths with more or fewer bytes per hop come together when they are of the same relay.
 */
export function relayRows(
  lan: LanRelay[],
  own: RelaySummary[],
  resolve: Resolve
): ViewpointRelay[] {
  const rows = new Map<string, ViewpointRelay & { measured: number }>();
  for (const found of lan) {
    const relay = found.relay_id && (resolve(found.relay_id) ?? found.relay_id);
    const id = `${found.observer}~${relay}`;
    const row = rows.get(id);
    if (!row) {
      const { relay_id: _, best_rssi: __, ...counts } = found;
      rows.set(id, { ...counts, id, relay });
      continue;
    }
    const measured = row.measured + found.measured;
    if (found.avg_snr !== null) {
      row.avg_snr = ((row.avg_snr ?? 0) * row.measured + found.avg_snr * found.measured) / measured;
      row.best_snr = Math.max(row.best_snr ?? -Infinity, found.best_snr ?? -Infinity);
    }
    row.measured = measured;
    row.receptions += found.receptions;
    row.packets += found.packets;
    row.first_arrivals += found.first_arrivals;
    row.only_way += found.only_way;
    row.last_seen = Math.max(row.last_seen, found.last_seen);
  }
  const ours = own.map((found): ViewpointRelay => {
    const relay = found.resolved_pubkey?.toLowerCase() ?? found.last_hop_hex;
    return {
      ...LAN,
      id: `own~${relay}`,
      observer: null,
      relay,
      receptions: found.receptions,
      packets: found.packets,
      first_arrivals: found.first_arrivals,
      only_way: found.unique_packets,
      best_snr: found.best_snr,
      avg_snr: found.avg_snr,
      last_seen: found.last_seen,
    };
  });
  return [...ours, ...rows.values()];
}

// ─── one link ────────────────────────────────────────────────────────────────

/** The reports that are about the link between exactly these two nodes. The others can be
 * about another node whose key starts the same: `unsure` says how many those are. */
export function onLink<T extends LanLink | LanLinkReport>(
  reports: T[],
  a: string,
  b: string,
  resolve: Resolve
): { found: T[]; unsure: number } {
  const found: T[] = [];
  let unsure = 0;
  for (const report of reports) {
    const [from, to] = [resolve(report.from_id), resolve(report.to_id)];
    if ((from === a && to === b) || (from === b && to === a)) found.push(report);
    else unsure += 'reports' in report ? report.reports : 1; // a total stands for many
  }
  return { found, unsure };
}

/** The totals of a link, a row per observer, direction and way it was seen: paths with more
 * or fewer bytes per hop come together. Ends become whole keys. */
export function linkTotals(links: LanLink[], resolve: Resolve): LanLink[] {
  const rows = new Map<string, LanLink>();
  for (const link of [...links].sort((x, y) => y.last_seen - x.last_seen)) {
    const from_id = resolve(link.from_id) ?? link.from_id;
    const to_id = resolve(link.to_id) ?? link.to_id;
    const id = `${link.observer}~${link.kind}~${from_id}~${to_id}`;
    const row = rows.get(id);
    if (!row) {
      rows.set(id, { ...link, from_id, to_id });
      continue;
    }
    row.reports += link.reports;
    row.first_seen = Math.min(row.first_seen, link.first_seen);
    row.snr ??= link.snr;
    row.rssi ??= link.rssi;
  }
  return [...rows.values()];
}

/** Packets per hour, a series per observer (its key) and one for our own radio ('own').
 * An observer that reported a packet more than once counts it once. */
export function linkTraffic(
  packets: LanLinkReport[],
  own: LinkTrafficPoint[],
  since: number,
  end: number
): TrafficBucket[] {
  const start = Math.floor(since / HOUR) * HOUR;
  const buckets: TrafficBucket[] = [];
  for (let ts = start; ts <= end; ts += HOUR) buckets.push({ ts, counts: {} });
  const add = (at: number, source: string, count: number) => {
    const bucket = buckets[Math.floor((at - start) / HOUR)];
    if (bucket) bucket.counts[source] = (bucket.counts[source] ?? 0) + count;
  };
  const seen = new Set<string>();
  for (const { observer, hash, received_at } of [...packets].reverse()) {
    const id = `${observer}${hash}`;
    if (seen.has(id)) continue;
    seen.add(id);
    add(received_at, observer, 1);
  }
  for (const { bucket, count } of own) add(bucket, 'own', count);
  return buckets;
}
