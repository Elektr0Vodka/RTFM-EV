import type { Channel, Contact, Conversation } from '../types';
import { findPublicChannel, PUBLIC_CHANNEL_NAME } from './publicChannel';
import { getContactDisplayName } from './pubkey';
import {
  resolveSettingsSection,
  type SettingsSection,
} from '../components/settings/settingsConstants';
import { isPageType, pageHash, parsePageHash, type PageType } from '../navigation/pageRegistry';

interface ParsedHashConversation {
  type: 'channel' | 'contact' | 'contact-info' | PageType;
  /** Conversation identity token (channel key or contact public key, or legacy name token) */
  name: string;
  /** Optional human-readable label segment (ignored for identity resolution) */
  label?: string;
  /** For map view: public key prefix to focus on */
  mapFocusKey?: string;
  /** For map view: an arbitrary point to focus on */
  mapFocusLatLon?: [number, number];
  /** For map view: public key whose Link walk is open */
  mapWalkKey?: string;
}

// Parse URL hash to get conversation
// (e.g., #channel/ABCDEF0123456789ABCDEF0123456789 or #contact/<64-char-pubkey>).
export function parseHashConversation(): ParsedHashConversation | null {
  const hash = window.location.hash.slice(1); // Remove leading #
  if (!hash) return null;

  // Pages (and their older aliases) come from the page registry.
  const page = parsePageHash(hash);
  if (page) return page;

  const slashIndex = hash.indexOf('/');
  if (slashIndex === -1) return null;

  const type = hash.slice(0, slashIndex);
  const value = hash.slice(slashIndex + 1);
  if (!(type === 'channel' || type === 'contact' || type === 'contact-info') || !value) {
    return null;
  }

  // Support both:
  // - Legacy: #channel/Public
  // - Stable: #channel/<id>
  // - Stable + readable: #channel/<id>/<display-name>
  const valueSlashIndex = value.indexOf('/');
  const tokenRaw = valueSlashIndex === -1 ? value : value.slice(0, valueSlashIndex);
  const labelRaw = valueSlashIndex === -1 ? '' : value.slice(valueSlashIndex + 1);

  const token = decodeURIComponent(tokenRaw);
  if (!token) return null;

  return {
    type,
    name: token,
    ...(labelRaw ? { label: decodeURIComponent(labelRaw) } : {}),
  };
}

export function parseHashSettingsSection(): SettingsSection | null {
  const hash = window.location.hash.slice(1);
  if (!hash.startsWith('settings/')) {
    return null;
  }

  // Old section keys (`#settings/local`, ...) map to the section that holds
  // their content now, so existing links and bookmarks keep working.
  let raw: string;
  try {
    raw = decodeURIComponent(hash.slice('settings/'.length));
  } catch {
    return null;
  }
  return resolveSettingsSection(raw);
}

/**
 * True when the hash names no page of the app, so showing another one needs
 * saying. A channel or contact hash counts as known even when nothing matches
 * it: those can only be judged once the data has loaded (useConversationRouter).
 */
export function isUnknownHash(): boolean {
  const hash = window.location.hash.slice(1);
  // `main-content` is the skip link's target, not a route.
  if (!hash || hash === 'main-content' || isAddContactHash()) return false;
  if (hash.startsWith('settings/')) return parseHashSettingsSection() === null;
  return parseHashConversation() === null;
}

/** A pre-fill for the New contact form, taken from an `#add-contact?...` link. */
export interface AddContactHashRequest {
  /** Full 64-hex public key, lowercased. */
  publicKey: string;
  /** Plain-text name, trimmed and capped; empty when the link has none. */
  name: string;
}

/** MeshCore stores a node name in 32 bytes, so a longer link name is cut. */
export const ADD_CONTACT_NAME_MAX = 32;

const ADD_CONTACT_ROUTE = 'add-contact';
const FULL_PUBKEY = /^[0-9a-f]{64}$/i;

/**
 * Read the query part of an add-contact link (`pubkey=<64 hex>&name=<text>`).
 * Returns null unless `pubkey` is a full 64-hex key. The name is plain text:
 * control characters are dropped and it is capped at ADD_CONTACT_NAME_MAX
 * characters. It is never interpreted as markup.
 */
export function parseAddContactQuery(query: string): AddContactHashRequest | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(query);
  } catch {
    return null;
  }
  const publicKey = (params.get('pubkey') ?? '').trim();
  if (!FULL_PUBKEY.test(publicKey)) return null;
  // eslint-disable-next-line no-control-regex
  const rawName = (params.get('name') ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  const name = Array.from(rawName).slice(0, ADD_CONTACT_NAME_MAX).join('').trim();
  return { publicKey: publicKey.toLowerCase(), name };
}

/** True when a hash (default: the current one) is an `#add-contact` route, valid or not. */
export function isAddContactHash(hash: string = window.location.hash): boolean {
  const value = hash.startsWith('#') ? hash.slice(1) : hash;
  return value === ADD_CONTACT_ROUTE || value.startsWith(`${ADD_CONTACT_ROUTE}?`);
}

/**
 * Parse `#add-contact?pubkey=<64 hex>&name=<text>`. Returns null when the hash
 * is not that route or the public key is not a full 64-hex key. The route only
 * pre-fills the New contact form; it never creates a contact by itself.
 */
export function parseHashAddContact(): AddContactHashRequest | null {
  const hash = window.location.hash;
  if (!isAddContactHash(hash)) return null;
  const queryIndex = hash.indexOf('?');
  return queryIndex === -1 ? null : parseAddContactQuery(hash.slice(queryIndex + 1));
}

/**
 * Remove an `#add-contact` hash from the address bar without a new history
 * entry, so a reload does not open the form again.
 */
export function clearAddContactHash(): void {
  if (!isAddContactHash()) return;
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}

export function getSettingsHash(section: SettingsSection): string {
  return `#settings/${encodeURIComponent(section)}`;
}

export function resolveChannelFromHashToken(token: string, channels: Channel[]): Channel | null {
  const normalizedToken = token.trim();
  if (!normalizedToken) return null;

  // Preferred path: stable identity by channel key.
  const byKey = channels.find((c) => c.key.toLowerCase() === normalizedToken.toLowerCase());
  if (byKey) return byKey;

  // Legacy Public hashes should resolve to the canonical Public key, not any
  // arbitrary row that happens to share the display name.
  if (normalizedToken.toLowerCase() === PUBLIC_CHANNEL_NAME.toLowerCase()) {
    const publicChannel = findPublicChannel(channels);
    if (publicChannel) return publicChannel;
  }

  // Backward compatibility for legacy name-based hashes.
  return (
    channels.find((c) => c.name === normalizedToken || c.name === `#${normalizedToken}`) || null
  );
}

export function resolveContactFromHashToken(token: string, contacts: Contact[]): Contact | null {
  const normalizedToken = token.trim();
  if (!normalizedToken) return null;
  const lowerToken = normalizedToken.toLowerCase();

  // Preferred path: stable identity by full public key.
  const byKey = contacts.find((c) => c.public_key.toLowerCase() === lowerToken);
  if (byKey) return byKey;

  // Backward compatibility for legacy name/prefix-based hashes.
  return (
    contacts.find(
      (c) =>
        getContactDisplayName(c.name, c.public_key, c.last_advert, c.nickname) ===
          normalizedToken || c.public_key.toLowerCase().startsWith(lowerToken)
    ) || null
  );
}

/**
 * Generate a URL hash for focusing on a contact in the map view
 * @param publicKeyPrefix - The public key or prefix to focus on
 */
export function getMapFocusHash(publicKeyPrefix: string): string {
  return `#map/focus/${encodeURIComponent(publicKeyPrefix)}`;
}

// Generate URL hash from conversation
export function getConversationHash(conv: Conversation | null): string {
  if (!conv) return '';
  if (isPageType(conv.type)) return pageHash(conv as Conversation & { type: PageType });

  // Use immutable IDs for identity, append readable label for UX.
  if (conv.type === 'channel') {
    const label = conv.name.startsWith('#') ? conv.name.slice(1) : conv.name;
    return `#channel/${encodeURIComponent(conv.id)}/${encodeURIComponent(label)}`;
  }
  if (conv.type === 'contact-info') {
    return `#contact-info/${encodeURIComponent(conv.id)}/${encodeURIComponent(conv.name)}`;
  }
  return `#contact/${encodeURIComponent(conv.id)}/${encodeURIComponent(conv.name)}`;
}

// Update URL hash without adding to history
export function updateUrlHash(conv: Conversation | null): void {
  const newHash = getConversationHash(conv);
  if (newHash !== window.location.hash) {
    window.history.replaceState(null, '', newHash || window.location.pathname);
  }
}

// Update URL hash and add a new browser history entry
export function pushUrlHash(conv: Conversation | null): void {
  const newHash = getConversationHash(conv);
  if (newHash !== window.location.hash) {
    window.history.pushState(null, '', newHash || window.location.pathname);
  }
}

export function updateSettingsHash(section: SettingsSection): void {
  const newHash = getSettingsHash(section);
  if (newHash !== window.location.hash) {
    window.history.replaceState(null, '', newHash);
  }
}

// Push a settings hash as a new browser history entry
export function pushSettingsHash(section: SettingsSection): void {
  const newHash = getSettingsHash(section);
  if (newHash !== window.location.hash) {
    window.history.pushState(null, '', newHash);
  }
}
