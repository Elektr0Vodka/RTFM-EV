/**
 * Packets reported by LAN observers, for showing only. `LanPacket` is a type of its own
 * on purpose: it does not fit where a packet of our own radio is expected, so it cannot
 * end up in an export, a share or a lookup by accident.
 */
import { MeshCoreDecoder, Utils } from '@michaelhart/meshcore-decoder';

import type { PacketFilters } from '../hooks/usePacketFilters';
import type { LanPacket } from '../types';
import { packetSfBucket } from './radioSf';
import { decodePacketSummary, type RawPacketSummary } from './rawPacketInspector';
import {
  KNOWN_PAYLOAD_TYPES,
  classifyDecodedHopByteWidth,
  feedPayloadTypeName,
} from './rawPacketStats';

/** Whose packets the Packets page shows. */
export type PacketSource = 'radio' | 'lan' | 'both';

export interface LanPacketGroup {
  /** The newest report. */
  packet: LanPacket;
  /** Keys of the observers in this group, newest report first. */
  observers: string[];
  count: number;
}

const summaries = new WeakMap<LanPacket, RawPacketSummary>();

/** Without channel keys: a channel message only an observer heard stays closed. */
export function lanPacketSummary(packet: LanPacket): RawPacketSummary {
  const known = summaries.get(packet);
  if (known) return known;
  const summary = decodePacketSummary({ data: packet.data });
  summaries.set(packet, summary);
  return summary;
}

function classify(packet: LanPacket): { type: string; hopWidth: string; route: string } {
  try {
    const decoded = MeshCoreDecoder.decode(packet.data);
    const type = feedPayloadTypeName(decoded);
    return {
      type: (KNOWN_PAYLOAD_TYPES as readonly string[]).includes(type) ? type : 'Unknown',
      hopWidth: classifyDecodedHopByteWidth(decoded),
      route: decoded.isValid ? Utils.getRouteTypeName(decoded.routeType) : 'Unknown',
    };
  } catch {
    return { type: 'Unknown', hopWidth: 'No path', route: 'Unknown' };
  }
}

/** The part of the page's filters that says something about a LAN packet. */
export type LanPacketFilters = Pick<
  PacketFilters,
  | 'enabledTypes'
  | 'enabledHopWidths'
  | 'enabledRoutes'
  | 'enabledSfs'
  | 'allTypesEnabled'
  | 'allHopWidthsEnabled'
  | 'allRoutesEnabled'
  | 'allSfsEnabled'
  | 'hexQuery'
  | 'hexInvalid'
  | 'searchTerm'
  | 'policyOnly'
>;

/**
 * The page's filters, on LAN packets. What only our own packets have (a policy rule, a
 * decrypted text) never matches; the text search looks at the observer's name.
 */
export function filterLanPackets(
  packets: LanPacket[],
  filters: LanPacketFilters,
  nameOf: (publicKey: string) => { name: string }
): LanPacket[] {
  if (filters.hexInvalid || filters.policyOnly) return [];
  if (!filters.allSfsEnabled && !filters.enabledSfs.has(packetSfBucket(null))) return [];
  const byKind =
    !filters.allTypesEnabled || !filters.allHopWidthsEnabled || !filters.allRoutesEnabled;
  const search = filters.searchTerm.toLowerCase();
  return packets.filter((packet) => {
    if (filters.hexQuery !== '' && !packet.data.includes(filters.hexQuery)) return false;
    if (search && !nameOf(packet.public_key).name.toLowerCase().includes(search)) return false;
    if (!byKind) return true;
    const { type, hopWidth, route } = classify(packet);
    return (
      (filters.allTypesEnabled || filters.enabledTypes.has(type)) &&
      (filters.allHopWidthsEnabled || filters.enabledHopWidths.has(hopWidth)) &&
      (filters.allRoutesEnabled || filters.enabledRoutes.has(route))
    );
  });
}

/** One entry per report, or per packet when repeats are grouped. */
export function groupLanPackets(packets: LanPacket[], byPacket: boolean): LanPacketGroup[] {
  const groups = new Map<string, LanPacketGroup>();
  for (const packet of packets) {
    const key = byPacket ? packet.hash : String(packet.id);
    const older = groups.get(key);
    groups.set(key, {
      packet,
      observers: [
        packet.public_key,
        ...(older?.observers.filter((observer) => observer !== packet.public_key) ?? []),
      ],
      count: (older?.count ?? 0) + 1,
    });
  }
  return [...groups.values()];
}
