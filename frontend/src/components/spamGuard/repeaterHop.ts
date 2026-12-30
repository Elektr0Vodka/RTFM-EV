/**
 * Repeater hashes for a hand-made block. A route carries only the first 1, 2 or
 * 3 bytes of a repeater's key, and a block matches routes written with its own
 * width only: `27` does not catch a route that says `27AB`, on the app, on the
 * host repeater and on an OpenHop node alike (`app/spam/detector.py`,
 * `app/spam/rules.py`).
 */
import { CONTACT_TYPE_REPEATER } from '../../types';
import type { Contact, SpamBlock, SpamGuardMessage } from '../../types';

export type HopBytes = 1 | 2 | 3;
export const HOP_BYTES: readonly HopBytes[] = [1, 2, 3];

/** The hash as the server stores it (`normalise_hop`), or null when it is none. */
export function parseHop(value: string): string | null {
  let hop = value.trim().toUpperCase();
  if (hop.startsWith('0X')) hop = hop.slice(2);
  return /^(?:[0-9A-F]{2}){1,3}$/.test(hop) ? hop : null;
}

export function hopOf(publicKey: string, bytes: HopBytes): string {
  return publicKey.slice(0, bytes * 2).toUpperCase();
}

/** Known repeaters whose key starts with `hop`, by name. */
export function repeatersWithHop(contacts: Contact[], hop: string): Contact[] {
  const prefix = hop.toLowerCase();
  return contacts
    .filter(
      (c) => c.type === CONTACT_TYPE_REPEATER && c.public_key.toLowerCase().startsWith(prefix)
    )
    .sort((a, b) => repeaterName(a).localeCompare(repeaterName(b)));
}

export function repeaterName(contact: Contact): string {
  return contact.name ?? contact.public_key.slice(0, 12);
}

/** How many of the messages Spam Guard read had exactly this hash in their route. */
export function seenThrough(messages: SpamGuardMessage[], hop: string): number {
  return messages.filter((m) => m.path.includes(hop)).length;
}

/**
 * The hash length offered first. 2 bytes: one repeater in 65536 shares it, a
 * 1 byte hash is shared by one in 256. When the recent messages never carried
 * the 2 byte hash but did carry another length, that one is offered, since a
 * 2 byte block would catch none of them. Lengths already blocked are skipped.
 */
export function defaultHopBytes(
  publicKey: string,
  messages: SpamGuardMessage[],
  isBlocked: (hop: string) => boolean = () => false
): HopBytes {
  const seen = (bytes: HopBytes) => seenThrough(messages, hopOf(publicKey, bytes));
  const bySeen = [...HOP_BYTES].sort((a, b) => seen(b) - seen(a) || b - a);
  const preferred: HopBytes[] = seen(2) > 0 || seen(bySeen[0]) === 0 ? [2, 3, 1] : bySeen;
  return preferred.find((bytes) => !isBlocked(hopOf(publicKey, bytes))) ?? 2;
}

/** The repeater blocks whose hash is the start of this repeater's key. */
export function hopBlocksFor(blocks: SpamBlock[], publicKey: string): SpamBlock[] {
  const key = publicKey.toUpperCase();
  return blocks.filter((b) => b.kind === 'hop' && key.startsWith(String(b.value)));
}
