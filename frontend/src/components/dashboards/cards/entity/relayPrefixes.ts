/**
 * Last-hop hashes (1 to 3 bytes) that stand for a node in the relay history.
 * Port of `app/node_watch.py:relay_prefixes`: only repeaters (2) and room
 * servers (3) relay, and a width is used only when no other known relay key
 * shares that prefix.
 */
export const RELAY_TYPES: readonly number[] = [2, 3];

export function relayPrefixes(
  publicKey: string,
  contactType: number,
  otherRelayKeys: string[]
): string[] {
  if (!RELAY_TYPES.includes(contactType)) return [];
  const key = publicKey.toLowerCase();
  const others = otherRelayKeys.map((k) => k.toLowerCase()).filter((k) => k !== key);
  const out: string[] = [];
  for (const width of [1, 2, 3]) {
    const prefix = key.slice(0, width * 2);
    if (!others.some((k) => k.startsWith(prefix))) out.push(prefix);
  }
  return out;
}
