import type { Channel, Contact, Conversation } from '../types';
import { findPublicChannel, PUBLIC_CHANNEL_NAME } from './publicChannel';
import { getContactDisplayName } from './pubkey';
import type { SettingsSection } from '../components/settings/settingsConstants';

interface ParsedHashConversation {
  type:
    | 'channel'
    | 'contact'
    | 'contact-info'
    | 'raw'
    | 'map'
    | 'visualizer'
    | 'search'
    | 'trace'
    | 'mentions'
    | 'bookmarks'
    | 'meshdeck'
    | 'dashboard'
    | 'channel-registry'
    | 'node'
    | 'mesh-health'
    | 'mesh-trends'
    | 'mesh-discovery'
    | 'snmp'
    | 'lan-scan'
    | 'fleet'
    | 'spam-guard'
    | 'wardrive'
    | 'performance'
    | 'soundscape'
    | 'analyze'
    | 'packet-history'
    | 'manual'
    | 'knowledge-base'
    | 'link';
  /** Conversation identity token (channel key or contact public key, or legacy name token) */
  name: string;
  /** Optional human-readable label segment (ignored for identity resolution) */
  label?: string;
  /** For map view: public key prefix to focus on */
  mapFocusKey?: string;
  /** For map view: an arbitrary point to focus on */
  mapFocusLatLon?: [number, number];
}

const SETTINGS_SECTIONS: SettingsSection[] = [
  'radio',
  'host-repeater',
  'local',
  'radio-app',
  'map',
  'fanout',
  'wardrive',
  'openhop',
  'database',
  'handy-info',
  'about',
];

// Parse URL hash to get conversation
// (e.g., #channel/ABCDEF0123456789ABCDEF0123456789 or #contact/<64-char-pubkey>).
export function parseHashConversation(): ParsedHashConversation | null {
  const hash = window.location.hash.slice(1); // Remove leading #
  if (!hash) return null;

  if (hash === 'raw') {
    return { type: 'raw', name: 'raw' };
  }

  if (hash === 'map') {
    return { type: 'map', name: 'map' };
  }

  if (hash === 'visualizer') {
    return { type: 'visualizer', name: 'visualizer' };
  }

  if (hash === 'search') {
    return { type: 'search', name: 'search' };
  }

  if (hash === 'trace') {
    return { type: 'trace', name: 'trace' };
  }

  if (hash === 'channel-registry') {
    return { type: 'channel-registry', name: 'channel-registry' };
  }

  if (hash === 'node') {
    return { type: 'node', name: 'node' };
  }

  if (hash === 'mesh-health') {
    return { type: 'mesh-health', name: 'mesh-health' };
  }

  if (hash === 'mesh-trends') {
    return { type: 'mesh-trends', name: 'mesh-trends' };
  }

  if (hash === 'mesh-discovery') {
    return { type: 'mesh-discovery', name: 'mesh-discovery' };
  }

  if (hash === 'snmp') {
    return { type: 'snmp', name: 'snmp' };
  }

  if (hash === 'spam-guard') {
    return { type: 'spam-guard', name: 'spam-guard' };
  }

  if (hash === 'performance') {
    return { type: 'performance', name: 'performance' };
  }

  if (hash === 'soundscape') {
    return { type: 'soundscape', name: 'soundscape' };
  }

  if (hash === 'lan-scan') {
    return { type: 'lan-scan', name: 'lan-scan' };
  }

  // Tools > Wardrive: #wardrive (Map tab) and #wardrive/reports. The two
  // pages it replaced keep working as links to their tab.
  if (hash === 'wardrive' || hash === 'wardrive-map') {
    return { type: 'wardrive', name: 'map' };
  }

  if (hash === 'wardrive/reports' || hash === 'wardrive-reports') {
    return { type: 'wardrive', name: 'reports' };
  }

  if (hash === 'wardrive/drivers') {
    return { type: 'wardrive', name: 'drivers' };
  }

  if (hash === 'mentions') {
    return { type: 'mentions', name: 'mentions' };
  }

  if (hash === 'bookmarks') {
    return { type: 'bookmarks', name: 'bookmarks' };
  }

  if (hash === 'meshdeck') {
    return { type: 'meshdeck', name: 'meshdeck' };
  }

  // Tools > Dashboards: #dashboards is the list, #dashboard/<id> one dashboard.
  if (hash === 'dashboards') {
    return { type: 'dashboard', name: 'dashboards' };
  }
  if (hash.startsWith('dashboard/')) {
    const id = decodeURIComponent(hash.slice('dashboard/'.length));
    return { type: 'dashboard', name: id || 'dashboards' };
  }

  // SNMP page of one node: #snmp/<public key>
  if (hash.startsWith('snmp/')) {
    const key = decodeURIComponent(hash.slice('snmp/'.length));
    return { type: 'snmp', name: key || 'snmp' };
  }

  if (hash === 'fleet') {
    return { type: 'fleet', name: 'fleet' };
  }

  // One fleet asset: #fleet/<asset id>, or #fleet/new for the empty form.
  // #fleet/templates is the config templates page, #fleet/onboard the
  // onboarding wizard.
  if (hash.startsWith('fleet/')) {
    const id = hash.slice('fleet/'.length);
    const known = id === 'new' || id === 'templates' || id === 'onboard' || /^[1-9]\d*$/.test(id);
    return { type: 'fleet', name: known ? id : 'fleet' };
  }

  if (hash === 'analyze') {
    return { type: 'analyze', name: 'analyze' };
  }

  if (hash === 'packet-history') {
    return { type: 'packet-history', name: 'packet-history' };
  }

  if (hash === 'manual') {
    return { type: 'manual', name: 'manual' };
  }

  if (hash === 'knowledge-base') {
    return { type: 'knowledge-base', name: 'knowledge-base' };
  }

  // Link detail page: #link/<pubkeyA>/<pubkeyB>
  if (hash.startsWith('link/')) {
    const [a, b] = hash.slice('link/'.length).split('/');
    if (a && b) {
      return { type: 'link', name: `${decodeURIComponent(a)}~${decodeURIComponent(b)}` };
    }
    return null;
  }

  // Check for map focused on an arbitrary point: #map/at/<lat>,<lon>
  if (hash.startsWith('map/at/')) {
    const coords = hash.slice('map/at/'.length);
    const [latRaw, lonRaw] = coords.split(',');
    const lat = Number.parseFloat(latRaw);
    const lon = Number.parseFloat(lonRaw);
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      return { type: 'map', name: 'map', mapFocusLatLon: [lat, lon] };
    }
    return { type: 'map', name: 'map' };
  }

  // Check for map with focus: #map/focus/{pubkey_prefix}
  if (hash.startsWith('map/focus/')) {
    const focusKey = hash.slice('map/focus/'.length);
    if (focusKey) {
      return { type: 'map', name: 'map', mapFocusKey: decodeURIComponent(focusKey) };
    }
    return { type: 'map', name: 'map' };
  }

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

  const section = decodeURIComponent(hash.slice('settings/'.length)) as SettingsSection;
  return SETTINGS_SECTIONS.includes(section) ? section : null;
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
        getContactDisplayName(c.name, c.public_key, c.last_advert) === normalizedToken ||
        c.public_key.toLowerCase().startsWith(lowerToken)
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
  if (conv.type === 'raw') return '#raw';
  if (conv.type === 'map') {
    if (conv.mapFocusLatLon) {
      const [lat, lon] = conv.mapFocusLatLon;
      return `#map/at/${lat},${lon}`;
    }
    return '#map';
  }
  if (conv.type === 'visualizer') return '#visualizer';
  if (conv.type === 'search') return '#search';
  if (conv.type === 'trace') return '#trace';
  if (conv.type === 'channel-registry') return '#channel-registry';
  if (conv.type === 'node') return '#node';
  if (conv.type === 'mesh-health') return '#mesh-health';
  if (conv.type === 'mesh-trends') return '#mesh-trends';
  if (conv.type === 'mesh-discovery') return '#mesh-discovery';
  if (conv.type === 'spam-guard') return '#spam-guard';
  if (conv.type === 'performance') return '#performance';
  if (conv.type === 'soundscape') return '#soundscape';
  if (conv.type === 'lan-scan') return '#lan-scan';
  if (conv.type === 'wardrive') {
    if (conv.id === 'reports') return '#wardrive/reports';
    if (conv.id === 'drivers') return '#wardrive/drivers';
    return '#wardrive';
  }
  if (conv.type === 'mentions') return '#mentions';
  if (conv.type === 'bookmarks') return '#bookmarks';
  if (conv.type === 'meshdeck') return '#meshdeck';
  if (conv.type === 'dashboard') {
    // id 'dashboards' is the list; any other id is one dashboard.
    return conv.id === 'dashboards' ? '#dashboards' : `#dashboard/${encodeURIComponent(conv.id)}`;
  }
  if (conv.type === 'snmp') {
    // id 'snmp' is the overview; any other id is the public key of one node.
    return conv.id === 'snmp' ? '#snmp' : `#snmp/${encodeURIComponent(conv.id)}`;
  }
  if (conv.type === 'fleet') {
    // id 'fleet' is the list; 'templates' the config templates; 'onboard' the
    // onboarding wizard; 'new' or an
    // asset id is the page of one asset.
    return conv.id === 'fleet' ? '#fleet' : `#fleet/${encodeURIComponent(conv.id)}`;
  }
  if (conv.type === 'analyze') return '#analyze';
  if (conv.type === 'packet-history') return '#packet-history';
  if (conv.type === 'manual') return '#manual';
  if (conv.type === 'knowledge-base') return '#knowledge-base';
  if (conv.type === 'link') {
    const [a, b] = conv.id.split('~');
    return `#link/${encodeURIComponent(a)}/${encodeURIComponent(b)}`;
  }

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
