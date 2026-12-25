import { MeshCoreDecoder, PayloadType, Utils } from '@michaelhart/meshcore-decoder';

import type { RawFeedHistoricalStats, RawFeedNeighbor, RawPacket } from '../types';
import { FUOTA_TYPE_NAME, fuotaFromDecoded } from './fuotaPayload';
import { MESHCORENG_TYPE_NAME, recognizeThirdParty } from './thirdPartyPackets';
import { getRawPacketObservationKey } from './rawPacketIdentity';
import { formatDateTime } from './dateTimeFormat';

export const RAW_PACKET_STATS_WINDOWS = ['1m', '5m', '10m', '30m', 'session'] as const;
export type RawPacketStatsWindow = (typeof RAW_PACKET_STATS_WINDOWS)[number];

const RAW_PACKET_STATS_WINDOW_SECONDS: Record<Exclude<RawPacketStatsWindow, 'session'>, number> = {
  '1m': 60,
  '5m': 5 * 60,
  '10m': 10 * 60,
  '30m': 30 * 60,
};

export const MAX_RAW_PACKET_STATS_OBSERVATIONS = 20000;

/**
 * Feed type for packets whose header version bits (6-7) are 1-3. MeshCore
 * 1.18.0 drops them ("unsupported packet version"), so they are shown as their
 * own type instead of the inner payload type the decoder library reports.
 */
export const OTHER_VERSION_TYPE = 'OtherVersion';

export const KNOWN_PAYLOAD_TYPES = [
  'Advert',
  'GroupText',
  'TextMessage',
  'Ack',
  'Request',
  'Response',
  'Trace',
  'Path',
  'Control',
  OTHER_VERSION_TYPE,
  FUOTA_TYPE_NAME,
  MESHCORENG_TYPE_NAME,
  'Unknown',
] as const;

/** True for a decoded packet with header version 1-3. */
export function isOtherVersion(decoded: { isValid: boolean; payloadVersion: number }): boolean {
  return decoded.isValid && decoded.payloadVersion !== 0;
}

/** The payload type name the feed, filters and stats use for a decoded packet. */
export function feedPayloadTypeName(decoded: {
  isValid: boolean;
  payloadVersion: number;
  payloadType: PayloadType;
  routeType: number;
  pathLength: number;
  payload: { raw: string };
}): string {
  if (!decoded.isValid) return 'Unknown';
  if (isOtherVersion(decoded)) return OTHER_VERSION_TYPE;
  if (fuotaFromDecoded(decoded)) return FUOTA_TYPE_NAME;
  if (recognizeThirdParty(decoded)?.typeName === MESHCORENG_TYPE_NAME) return MESHCORENG_TYPE_NAME;
  return Utils.getPayloadTypeName(decoded.payloadType);
}

/**
 * Hop-byte-width buckets, shared by the stats "Hop Byte Width" chart and the
 * raw-feed hop-width filter so the two cannot drift. `No path` is 0-hop/direct
 * traffic that carries no hop identifiers to classify (distinct from `1 byte`),
 * and `Unknown width` covers path-bearing packets whose width cannot be derived.
 */
export const HOP_BYTE_WIDTH_BUCKETS = [
  'No path',
  '1 byte / hop',
  '2 bytes / hop',
  '3 bytes / hop',
  'Unknown width',
] as const;
export type HopByteWidthBucket = (typeof HOP_BYTE_WIDTH_BUCKETS)[number];

/**
 * Route types the feed and history can filter on: the decoder's names, which
 * are also the labels stored in `raw_packets.route_type`.
 */
export const ROUTE_FILTER_TYPES = ['Flood', 'TransportFlood', 'Direct', 'TransportDirect'] as const;

const KNOWN_ROUTE_TYPES = [
  'Flood',
  'Direct',
  'TransportFlood',
  'TransportDirect',
  'Unknown',
] as const;

export interface RawPacketStatsObservation {
  observationKey: string;
  timestamp: number;
  payloadType: string;
  routeType: string;
  decrypted: boolean;
  rssi: number | null;
  snr: number | null;
  sourceKey: string | null;
  sourceLabel: string | null;
  pathTokenCount: number;
  pathSignature: string | null;
  hopByteWidth?: number | null;
}

export interface RawPacketStatsSessionState {
  sessionStartedAt: number;
  totalObservedPackets: number;
  trimmedObservationCount: number;
  observations: RawPacketStatsObservation[];
}

export interface RankedPacketStat {
  label: string;
  count: number;
  share: number;
}

export interface NeighborStat {
  key: string;
  label: string;
  count: number;
  bestRssi: number | null;
  lastSeen: number;
}

export interface PacketTimelineBin {
  /** Unix seconds. */
  start: number;
  label: string;
  total: number;
  countsByType: Record<string, number>;
}

export interface RawPacketStatsSnapshot {
  window: RawPacketStatsWindow;
  nowSec: number;
  packets: RawPacketStatsObservation[];
  packetCount: number;
  packetsPerMinute: number;
  uniqueSources: number;
  decryptedCount: number;
  undecryptedCount: number;
  decryptRate: number;
  pathBearingCount: number;
  pathBearingRate: number;
  distinctPaths: number;
  payloadBreakdown: RankedPacketStat[];
  routeBreakdown: RankedPacketStat[];
  topPacketTypes: RankedPacketStat[];
  hopProfile: RankedPacketStat[];
  hopByteWidthProfile: RankedPacketStat[];
  strongestNeighbors: NeighborStat[];
  mostActiveNeighbors: NeighborStat[];
  newestNeighbors: NeighborStat[];
  averageRssi: number | null;
  medianRssi: number | null;
  bestRssi: number | null;
  rssiBuckets: RankedPacketStat[];
  coverageSeconds: number;
  windowFullyCovered: boolean;
  oldestStoredTimestamp: number | null;
  timeline: PacketTimelineBin[];
}

function toSourceLabel(sourceKey: string): string {
  if (sourceKey.startsWith('name:')) {
    return sourceKey.slice(5);
  }
  return sourceKey.slice(0, 12).toUpperCase();
}

function getPathTokens(decoded: ReturnType<typeof MeshCoreDecoder.decode>): string[] {
  const tracePayload =
    decoded.payloadType === PayloadType.Trace && decoded.payload.decoded
      ? (decoded.payload.decoded as { pathHashes?: string[] })
      : null;
  return tracePayload?.pathHashes || decoded.path || [];
}

function getSourceInfo(
  packet: RawPacket,
  decoded: ReturnType<typeof MeshCoreDecoder.decode>
): Pick<RawPacketStatsObservation, 'sourceKey' | 'sourceLabel'> {
  if (!decoded.isValid || !decoded.payload.decoded) {
    const fallbackContactKey = packet.decrypted_info?.contact_key?.toUpperCase() ?? null;
    if (fallbackContactKey) {
      return {
        sourceKey: fallbackContactKey,
        sourceLabel: packet.decrypted_info?.sender || toSourceLabel(fallbackContactKey),
      };
    }
    if (packet.decrypted_info?.sender) {
      return {
        sourceKey: `name:${packet.decrypted_info.sender.toLowerCase()}`,
        sourceLabel: packet.decrypted_info.sender,
      };
    }
    return { sourceKey: null, sourceLabel: null };
  }

  switch (decoded.payloadType) {
    case PayloadType.Advert: {
      const publicKey = (decoded.payload.decoded as { publicKey?: string }).publicKey;
      if (!publicKey) return { sourceKey: null, sourceLabel: null };
      return {
        sourceKey: publicKey.toUpperCase(),
        sourceLabel: publicKey.slice(0, 12).toUpperCase(),
      };
    }
    case PayloadType.TextMessage:
    case PayloadType.Request:
    case PayloadType.Response: {
      const contactKey = packet.decrypted_info?.contact_key?.toUpperCase() ?? null;
      if (contactKey) {
        return {
          sourceKey: contactKey,
          sourceLabel: packet.decrypted_info?.sender || toSourceLabel(contactKey),
        };
      }
      const sourceHash = (decoded.payload.decoded as { sourceHash?: string }).sourceHash;
      if (!sourceHash) return { sourceKey: null, sourceLabel: null };
      return {
        sourceKey: `hash1:${sourceHash.toUpperCase()}`,
        sourceLabel: sourceHash.toUpperCase(),
      };
    }
    case PayloadType.GroupText: {
      const contactKey = packet.decrypted_info?.contact_key?.toUpperCase() ?? null;
      if (contactKey) {
        return {
          sourceKey: contactKey,
          sourceLabel: packet.decrypted_info?.sender || toSourceLabel(contactKey),
        };
      }
      if (packet.decrypted_info?.sender) {
        return {
          sourceKey: `name:${packet.decrypted_info.sender.toLowerCase()}`,
          sourceLabel: packet.decrypted_info.sender,
        };
      }
      return { sourceKey: null, sourceLabel: null };
    }
    case PayloadType.AnonRequest: {
      const senderPublicKey = (decoded.payload.decoded as { senderPublicKey?: string })
        .senderPublicKey;
      if (!senderPublicKey) return { sourceKey: null, sourceLabel: null };
      return {
        sourceKey: senderPublicKey.toUpperCase(),
        sourceLabel: senderPublicKey.slice(0, 12).toUpperCase(),
      };
    }
    default: {
      const fallbackContactKey = packet.decrypted_info?.contact_key?.toUpperCase() ?? null;
      if (fallbackContactKey) {
        return {
          sourceKey: fallbackContactKey,
          sourceLabel: packet.decrypted_info?.sender || toSourceLabel(fallbackContactKey),
        };
      }
      return { sourceKey: null, sourceLabel: null };
    }
  }
}

export function summarizeRawPacketForStats(packet: RawPacket): RawPacketStatsObservation {
  try {
    const decoded = MeshCoreDecoder.decode(packet.data);
    const pathTokens = decoded.isValid ? getPathTokens(decoded) : [];
    const payloadType = decoded.isValid ? feedPayloadTypeName(decoded) : packet.payload_type;
    const routeType = decoded.isValid ? Utils.getRouteTypeName(decoded.routeType) : 'Unknown';
    const sourceInfo = getSourceInfo(packet, decoded);

    return {
      observationKey: getRawPacketObservationKey(packet),
      timestamp: packet.timestamp,
      payloadType,
      routeType,
      decrypted: packet.decrypted,
      rssi: packet.rssi,
      snr: packet.snr,
      sourceKey: sourceInfo.sourceKey,
      sourceLabel: sourceInfo.sourceLabel,
      pathTokenCount: pathTokens.length,
      pathSignature: pathTokens.length > 0 ? pathTokens.join('>') : null,
      hopByteWidth: pathTokens.length > 0 ? (decoded.pathHashSize ?? 1) : null,
    };
  } catch {
    return {
      observationKey: getRawPacketObservationKey(packet),
      timestamp: packet.timestamp,
      payloadType: packet.payload_type,
      routeType: 'Unknown',
      decrypted: packet.decrypted,
      rssi: packet.rssi,
      snr: packet.snr,
      sourceKey: null,
      sourceLabel: null,
      pathTokenCount: 0,
      pathSignature: null,
      hopByteWidth: null,
    };
  }
}

function inferHopByteWidthCore(
  pathTokenCount: number,
  hopByteWidth: number | null | undefined,
  pathSignature: string | null
): number | null {
  if (pathTokenCount <= 0) {
    return null;
  }
  if (hopByteWidth && hopByteWidth > 0) {
    return hopByteWidth;
  }
  const firstToken = pathSignature?.split('>')[0] ?? null;
  if (!firstToken || firstToken.length % 2 !== 0) {
    return null;
  }
  const inferred = firstToken.length / 2;
  return inferred >= 1 && inferred <= 3 ? inferred : null;
}

/**
 * Bucket a packet by hop-byte width from its already-derived path stats.
 * Single source of truth for both the stats chart and the raw-feed filter.
 */
export function classifyHopByteWidth(
  pathTokenCount: number,
  hopByteWidth: number | null | undefined,
  pathSignature: string | null
): HopByteWidthBucket {
  if (pathTokenCount <= 0) {
    return 'No path';
  }
  const width = inferHopByteWidthCore(pathTokenCount, hopByteWidth, pathSignature);
  if (width === 1) return '1 byte / hop';
  if (width === 2) return '2 bytes / hop';
  if (width === 3) return '3 bytes / hop';
  return 'Unknown width';
}

/**
 * Bucket a decoded packet by hop-byte width, deriving path stats the same way
 * `summarizeRawPacketForStats` does. Invalid/undecodable packets carry no path,
 * so they classify as `No path`.
 */
export function classifyDecodedHopByteWidth(
  decoded: ReturnType<typeof MeshCoreDecoder.decode>
): HopByteWidthBucket {
  const pathTokens = decoded.isValid ? getPathTokens(decoded) : [];
  const count = pathTokens.length;
  return classifyHopByteWidth(
    count,
    count > 0 ? (decoded.pathHashSize ?? 1) : null,
    count > 0 ? pathTokens.join('>') : null
  );
}

function share(count: number, total: number): number {
  if (total <= 0) return 0;
  return count / total;
}

function createCountsMap(labels: readonly string[]): Map<string, number> {
  return new Map(labels.map((label) => [label, 0]));
}

function rankedBreakdown(counts: Map<string, number>, total: number): RankedPacketStat[] {
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([label, count]) => ({ label, count, share: share(count, total) }));
}

function orderedBreakdown(counts: Map<string, number>, total: number): RankedPacketStat[] {
  return Array.from(counts.entries()).map(([label, count]) => ({
    label,
    count,
    share: share(count, total),
  }));
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatTimelineLabel(timestamp: number): string {
  return formatDateTime(new Date(timestamp * 1000), {
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Raw-feed windows served from the in-memory session ring (short/live); every
// other (base) window is DB-backed via /packets/raw-feed-stats.
export const RAW_FEED_LIVE_IDS = new Set(['1m', '5m', '10m', 'session']);

export function isRawFeedLiveWindow(id: string): boolean {
  return RAW_FEED_LIVE_IDS.has(id);
}

function neighborFromHistorical(item: RawFeedNeighbor): NeighborStat {
  return {
    key: item.key,
    label: item.label,
    count: item.count,
    bestRssi: item.best_rssi,
    lastSeen: item.last_seen,
  };
}

/** A bin start: the time of day, with the date once the range spans more than a day. */
function formatHistoricalBinLabel(timestamp: number, spanSeconds: number): string {
  if (spanSeconds <= 24 * 3600) return formatTimelineLabel(timestamp);
  return formatDateTime(new Date(timestamp * 1000), {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/**
 * Adapt a DB-computed historical breakdown into a RawPacketStatsSnapshot so the
 * existing cards render unchanged. Only the per-packet list stays empty.
 */
export function buildSnapshotFromHistorical(
  db: RawFeedHistoricalStats,
  windowId: string,
  startSec: number,
  endSec: number,
  nowSec: number = Math.floor(Date.now() / 1000)
): RawPacketStatsSnapshot {
  const coverageSeconds = Math.max(1, endSec - startSec);
  return {
    window: windowId as RawPacketStatsWindow,
    nowSec,
    packets: [],
    packetCount: db.packet_count,
    packetsPerMinute: db.packet_count / Math.max(coverageSeconds / 60, 1 / 60),
    uniqueSources: db.unique_sources,
    decryptedCount: db.decrypted_count,
    undecryptedCount: db.undecrypted_count,
    decryptRate: db.decrypt_rate,
    pathBearingCount: db.path_bearing_count,
    pathBearingRate: db.path_bearing_rate,
    distinctPaths: db.distinct_paths,
    payloadBreakdown: db.payload_breakdown,
    routeBreakdown: db.route_breakdown,
    topPacketTypes: db.payload_breakdown.slice(0, 5),
    hopProfile: db.hop_profile,
    hopByteWidthProfile: db.hop_byte_width_profile,
    strongestNeighbors: db.strongest_neighbors.map(neighborFromHistorical),
    mostActiveNeighbors: db.most_active_neighbors.map(neighborFromHistorical),
    newestNeighbors: db.newest_neighbors.map(neighborFromHistorical),
    averageRssi: db.average_rssi,
    medianRssi: db.median_rssi,
    bestRssi: db.best_rssi,
    rssiBuckets: db.rssi_buckets,
    coverageSeconds,
    windowFullyCovered: true,
    oldestStoredTimestamp: startSec,
    timeline: db.timeline.map((bin) => ({
      start: bin.start_ts,
      label: formatHistoricalBinLabel(bin.start_ts, coverageSeconds),
      total: bin.total,
      countsByType: bin.counts_by_type,
    })),
  };
}

function getHopProfileBucket(pathTokenCount: number): string {
  if (pathTokenCount <= 0) {
    return '0';
  }
  if (pathTokenCount === 1) {
    return '1';
  }
  if (pathTokenCount <= 5) {
    return '2-5';
  }
  if (pathTokenCount <= 10) {
    return '6-10';
  }
  if (pathTokenCount <= 15) {
    return '11-15';
  }
  if (pathTokenCount <= 20) {
    return '16-20';
  }
  if (pathTokenCount <= 31) {
    return '21-31';
  }
  return '32+';
}

export function buildRawPacketStatsSnapshot(
  session: RawPacketStatsSessionState,
  window: RawPacketStatsWindow,
  nowSec: number = Math.floor(Date.now() / 1000)
): RawPacketStatsSnapshot {
  const sessionStartedSec = Math.floor(session.sessionStartedAt / 1000);
  const windowSeconds = window === 'session' ? null : RAW_PACKET_STATS_WINDOW_SECONDS[window];
  const windowStart = windowSeconds === null ? sessionStartedSec : nowSec - windowSeconds;
  const packets = session.observations.filter((packet) => packet.timestamp >= windowStart);
  const packetCount = packets.length;
  const uniqueSources = new Set(packets.map((packet) => packet.sourceKey).filter(Boolean)).size;
  const decryptedCount = packets.filter((packet) => packet.decrypted).length;
  const undecryptedCount = packetCount - decryptedCount;
  const pathBearingCount = packets.filter((packet) => packet.pathTokenCount > 0).length;
  const distinctPaths = new Set(
    packets.map((packet) => packet.pathSignature).filter((value): value is string => Boolean(value))
  ).size;
  const effectiveCoverageSeconds =
    windowSeconds ?? Math.max(1, nowSec - Math.min(sessionStartedSec, nowSec));
  const packetsPerMinute = packetCount / Math.max(effectiveCoverageSeconds / 60, 1 / 60);

  const payloadCounts = createCountsMap(KNOWN_PAYLOAD_TYPES);
  const routeCounts = createCountsMap(KNOWN_ROUTE_TYPES);
  const hopCounts = new Map<string, number>([
    ['0', 0],
    ['1', 0],
    ['2-5', 0],
    ['6-10', 0],
    ['11-15', 0],
    ['16-20', 0],
    ['21-31', 0],
    ['32+', 0],
  ]);
  const hopByteWidthCounts = new Map<string, number>([
    ['No path', 0],
    ['1 byte / hop', 0],
    ['2 bytes / hop', 0],
    ['3 bytes / hop', 0],
    ['Unknown width', 0],
  ]);
  const neighborMap = new Map<string, NeighborStat>();
  const rssiValues: number[] = [];
  const rssiBucketCounts = new Map<string, number>([
    ['Strong (>-70 dBm)', 0],
    ['Okay (-70 to -85 dBm)', 0],
    ['Weak (<-85 dBm)', 0],
  ]);

  for (const packet of packets) {
    payloadCounts.set(packet.payloadType, (payloadCounts.get(packet.payloadType) ?? 0) + 1);
    routeCounts.set(packet.routeType, (routeCounts.get(packet.routeType) ?? 0) + 1);

    const hopProfileBucket = getHopProfileBucket(packet.pathTokenCount);
    hopCounts.set(hopProfileBucket, (hopCounts.get(hopProfileBucket) ?? 0) + 1);

    const hopBucket = classifyHopByteWidth(
      packet.pathTokenCount,
      packet.hopByteWidth,
      packet.pathSignature
    );
    hopByteWidthCounts.set(hopBucket, (hopByteWidthCounts.get(hopBucket) ?? 0) + 1);

    if (packet.sourceKey && packet.sourceLabel) {
      const existing = neighborMap.get(packet.sourceKey);
      if (!existing) {
        neighborMap.set(packet.sourceKey, {
          key: packet.sourceKey,
          label: packet.sourceLabel,
          count: 1,
          bestRssi: packet.rssi,
          lastSeen: packet.timestamp,
        });
      } else {
        existing.count += 1;
        existing.lastSeen = Math.max(existing.lastSeen, packet.timestamp);
        if (
          packet.rssi !== null &&
          (existing.bestRssi === null || packet.rssi > existing.bestRssi)
        ) {
          existing.bestRssi = packet.rssi;
        }
      }
    }

    if (packet.rssi !== null) {
      rssiValues.push(packet.rssi);
      if (packet.rssi > -70) {
        rssiBucketCounts.set(
          'Strong (>-70 dBm)',
          (rssiBucketCounts.get('Strong (>-70 dBm)') ?? 0) + 1
        );
      } else if (packet.rssi >= -85) {
        rssiBucketCounts.set(
          'Okay (-70 to -85 dBm)',
          (rssiBucketCounts.get('Okay (-70 to -85 dBm)') ?? 0) + 1
        );
      } else {
        rssiBucketCounts.set('Weak (<-85 dBm)', (rssiBucketCounts.get('Weak (<-85 dBm)') ?? 0) + 1);
      }
    }
  }

  const averageRssi =
    rssiValues.length > 0
      ? rssiValues.reduce((sum, value) => sum + value, 0) / rssiValues.length
      : null;
  const bestRssi = rssiValues.length > 0 ? Math.max(...rssiValues) : null;
  const medianRssi = median(rssiValues);
  const neighbors = Array.from(neighborMap.values());
  const strongestNeighbors = [...neighbors]
    .filter((neighbor) => neighbor.bestRssi !== null)
    .sort(
      (a, b) =>
        (b.bestRssi ?? Number.NEGATIVE_INFINITY) - (a.bestRssi ?? Number.NEGATIVE_INFINITY) ||
        b.count - a.count ||
        a.label.localeCompare(b.label)
    )
    .slice(0, 5);
  const mostActiveNeighbors = [...neighbors]
    .sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen || a.label.localeCompare(b.label))
    .slice(0, 5);
  const newestNeighbors = [...neighbors]
    .sort((a, b) => b.lastSeen - a.lastSeen || b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, 5);

  const oldestStoredTimestamp = session.observations[0]?.timestamp ?? null;
  const detailedCoverageStart =
    session.trimmedObservationCount > 0 ? (oldestStoredTimestamp ?? nowSec) : sessionStartedSec;
  const windowFullyCovered =
    window === 'session'
      ? session.trimmedObservationCount === 0
      : detailedCoverageStart <= windowStart;
  const coverageStart = Math.max(windowStart, detailedCoverageStart);
  const coverageSeconds =
    window === 'session'
      ? Math.max(1, nowSec - detailedCoverageStart)
      : Math.max(1, nowSec - coverageStart);

  const timelineSpanSeconds = Math.max(
    windowSeconds ?? Math.max(60, nowSec - sessionStartedSec),
    60
  );
  const timelineBinCount = 10;
  const binWidth = Math.max(1, timelineSpanSeconds / timelineBinCount);
  const timeline = Array.from({ length: timelineBinCount }, (_, index) => {
    const start = Math.floor(windowStart + index * binWidth);
    return {
      start,
      label: formatTimelineLabel(start),
      total: 0,
      countsByType: {} as Record<string, number>,
    };
  });

  for (const packet of packets) {
    const rawIndex = Math.floor((packet.timestamp - windowStart) / binWidth);
    const index = Math.max(0, Math.min(timelineBinCount - 1, rawIndex));
    const bin = timeline[index];
    bin.total += 1;
    bin.countsByType[packet.payloadType] = (bin.countsByType[packet.payloadType] ?? 0) + 1;
  }

  return {
    window,
    nowSec,
    packets,
    packetCount,
    packetsPerMinute,
    uniqueSources,
    decryptedCount,
    undecryptedCount,
    decryptRate: share(decryptedCount, packetCount),
    pathBearingCount,
    pathBearingRate: share(pathBearingCount, packetCount),
    distinctPaths,
    payloadBreakdown: rankedBreakdown(payloadCounts, packetCount),
    routeBreakdown: rankedBreakdown(routeCounts, packetCount),
    topPacketTypes: rankedBreakdown(payloadCounts, packetCount).slice(0, 5),
    hopProfile: orderedBreakdown(hopCounts, packetCount),
    hopByteWidthProfile: rankedBreakdown(hopByteWidthCounts, packetCount),
    strongestNeighbors,
    mostActiveNeighbors,
    newestNeighbors,
    averageRssi,
    medianRssi,
    bestRssi,
    rssiBuckets: rankedBreakdown(rssiBucketCounts, rssiValues.length),
    coverageSeconds,
    windowFullyCovered,
    oldestStoredTimestamp,
    timeline,
  };
}

export interface RawPacketRateSummary {
  packetCount: number;
  packetsPerMinute: number;
  /** Packets per timeline bin, same bins as the snapshot's `timeline`. */
  binTotals: number[];
}

/**
 * The count, rate and per-bin totals of buildRawPacketStatsSnapshot for a fixed
 * window, in one pass and without the breakdowns, neighbours, RSSI or labels.
 * For small always-on widgets that only draw a rate and a sparkline.
 */
export function buildRawPacketRateSummary(
  session: RawPacketStatsSessionState,
  window: Exclude<RawPacketStatsWindow, 'session'>,
  nowSec: number = Math.floor(Date.now() / 1000)
): RawPacketRateSummary {
  const windowSeconds = RAW_PACKET_STATS_WINDOW_SECONDS[window];
  const windowStart = nowSec - windowSeconds;
  const timelineBinCount = 10;
  const binWidth = Math.max(1, Math.max(windowSeconds, 60) / timelineBinCount);
  const binTotals = new Array<number>(timelineBinCount).fill(0);
  let packetCount = 0;
  for (const packet of session.observations) {
    if (packet.timestamp < windowStart) continue;
    packetCount += 1;
    const rawIndex = Math.floor((packet.timestamp - windowStart) / binWidth);
    binTotals[Math.max(0, Math.min(timelineBinCount - 1, rawIndex))] += 1;
  }
  return {
    packetCount,
    packetsPerMinute: packetCount / Math.max(windowSeconds / 60, 1 / 60),
    binTotals,
  };
}
