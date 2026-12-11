import type { Contact, RadioConfig } from '../types';
import { hasEffectiveLocation } from '../utils/pathUtils';
import { parsePacket } from '../utils/visualizerUtils';

function resolveNameToGps(name: string, nameIndex: Map<string, Contact>): Contact | null {
  const c = nameIndex.get(name);
  if (!c) return null;
  return hasEffectiveLocation(c) ? c : null;
}

// Which contacts a packet reveals in discovery mode. A contact is revealed only
// when it can be placed on the map, using the effective location
// (advertised-wins, manual-fallback) so a manual-only node is discoverable too.
// Exported for unit testing.
export function resolvePacketContacts(
  parsed: ReturnType<typeof parsePacket>,
  prefixIndex: Map<string, Contact[]>,
  nameIndex: Map<string, Contact>,
  myLatLon: [number, number] | null,
  config?: RadioConfig | null
): Set<string> {
  const keys = new Set<string>();
  if (!parsed) return keys;
  const sourcePrefixes = parsed.advertPubkey
    ? [parsed.advertPubkey.slice(0, 12).toLowerCase()]
    : parsed.srcHash
      ? [parsed.srcHash.toLowerCase()]
      : [];
  for (const prefix of sourcePrefixes) {
    const matches = prefixIndex.get(prefix);
    if (matches?.length === 1 && hasEffectiveLocation(matches[0])) {
      keys.add(matches[0].public_key);
    }
  }
  if (parsed.groupTextSender) {
    const c = resolveNameToGps(parsed.groupTextSender, nameIndex);
    if (c) keys.add(c.public_key);
  }
  for (const hop of parsed.pathBytes) {
    if (hop.length < 4) continue;
    const matches = prefixIndex.get(hop.toLowerCase());
    if (matches?.length === 1 && hasEffectiveLocation(matches[0])) {
      keys.add(matches[0].public_key);
    }
  }
  if (myLatLon && config?.public_key) keys.add(config.public_key.toLowerCase());
  if (parsed.dstHash) {
    const matches = prefixIndex.get(parsed.dstHash.toLowerCase());
    if (matches?.length === 1 && hasEffectiveLocation(matches[0])) {
      keys.add(matches[0].public_key);
    }
  }
  return keys;
}
