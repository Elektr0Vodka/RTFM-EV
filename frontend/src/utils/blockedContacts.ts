// Which stored contacts the block lists hide: by key, by name, or both. Every
// count that leads to the Contact Manager's Blocked view uses this; it is the
// rule of the view's rows (`buildContactRows`), and a test holds them together.
import type { Contact } from '../types';
import { nameListed } from './meshNames';

/** Lower-case public keys of the blocked contacts, each once, in list order. */
export function blockedContactKeys(
  contacts: readonly Contact[],
  blockedKeys: readonly string[],
  blockedNames: readonly string[]
): Set<string> {
  const listed = new Set(blockedKeys.map((k) => k.toLowerCase()));
  const blocked = new Set<string>();
  if (listed.size === 0 && blockedNames.length === 0) return blocked;
  for (const contact of contacts) {
    const key = contact.public_key.toLowerCase();
    if (listed.has(key) || nameListed(blockedNames, contact.name)) blocked.add(key);
  }
  return blocked;
}
