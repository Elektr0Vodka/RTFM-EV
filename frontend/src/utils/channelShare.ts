/**
 * MeshCore channel share links, as documented by the MeshCore firmware
 * (docs/qr_codes.md):
 *
 *   meshcore://channel/add?name=<url-encoded>&secret=<32 hex>[&region_scope=<url-encoded>]
 *
 * The link holds the channel key. It is built and read in the browser only and
 * must never be logged or sent to another service.
 */

import { api } from '../api';
import type { Channel } from '../types';
import { nameKey as meshNameKey, shownName } from './meshNames';
import { isPublicChannelKey, PUBLIC_CHANNEL_NAME } from './publicChannel';

const LINK_PREFIX = 'meshcore://channel/add?';
// The radio's channel name field.
const MAX_NAME_BYTES = 32;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export interface ChannelShare {
  name: string;
  /** 32 upper-case hex characters. */
  key: string;
  /** Region without a leading '#', or null when the link names none. */
  regionScope: string | null;
  /**
   * The name exactly as the link carries it, when that differs from `name`.
   * The key of a '#' channel comes from its exact name, so such a channel is
   * checked and created under this one; `name` is what is shown and compared.
   */
  wireName?: string;
}

/** Thrown when a link names a hashtag channel but carries another key. */
export const HASHTAG_KEY_MISMATCH = 'hashtag-key-mismatch';
/** Thrown when the user has a channel of that name with another key and has not said yes. */
export const NAME_CLASH = 'name-clash';

export function channelShareName(channel: Pick<Channel, 'name' | 'is_hashtag'>): string {
  return channel.is_hashtag && !channel.name.startsWith('#') ? `#${channel.name}` : channel.name;
}

export function buildChannelShareLink(
  channel: Pick<Channel, 'name' | 'key' | 'is_hashtag' | 'flood_scope_override'>
): string {
  let link =
    `${LINK_PREFIX}name=${encodeURIComponent(channelShareName(channel))}` +
    `&secret=${channel.key.toLowerCase()}`;
  const override = channel.flood_scope_override;
  // '*' means "send unscoped here", which is not a region to hand on.
  if (override && override !== '*') {
    link += `&region_scope=${encodeURIComponent(override.replace(/^#/, ''))}`;
  }
  return link;
}

export function parseChannelShareLink(text: string): ChannelShare | null {
  const trimmed = text.trim();
  if (trimmed.slice(0, LINK_PREFIX.length).toLowerCase() !== LINK_PREFIX) return null;
  const params = new URLSearchParams(trimmed.slice(LINK_PREFIX.length));
  const rawName = params.get('name') ?? '';
  const rawScope = params.get('region_scope') ?? '';
  if (CONTROL_CHARS.test(rawName) || CONTROL_CHARS.test(rawScope)) return null;
  // The name as it is seen: what cannot be seen is left out, so the channel
  // gets the name the user read. Emoji stay whole.
  const name = shownName(rawName);
  const secret = params.get('secret') ?? '';
  const regionScope = shownName(rawScope).replace(/^#/, '').trim();
  if (!name) return null;
  if (new TextEncoder().encode(name).length > MAX_NAME_BYTES) return null;
  if (!/^[0-9a-f]{32}$/i.test(secret)) return null;
  const wireName = rawName.trim();
  return {
    name,
    key: secret.toUpperCase(),
    regionScope: regionScope || null,
    ...(wireName !== name ? { wireName } : {}),
  };
}

/**
 * A channel name as it is compared: the app's name key (nothing that cannot
 * be seen, `utils/meshNames`) on the compatibility form, so wide and other
 * presentation forms of a letter count as that letter; no '#', no case.
 */
function nameKey(name: string): string {
  return meshNameKey(name.normalize('NFKC')).replace(/^#/, '').trim().toLowerCase();
}

/** The first eight characters of a channel key, in two groups, to compare by eye. */
export function keyFingerprint(key: string): string {
  const head = key.slice(0, 8).toUpperCase();
  return `${head.slice(0, 4)} ${head.slice(4)}`;
}

/**
 * The channel the user already has under the name in this link, but with
 * another key. Adding the link then makes a second channel of that name.
 */
export function findNameClash(
  share: ChannelShare,
  channels: readonly Pick<Channel, 'name' | 'key'>[]
): Pick<Channel, 'name' | 'key'> | null {
  const wanted = nameKey(share.name);
  return (
    channels.find((c) => nameKey(c.name) === wanted && c.key.toUpperCase() !== share.key) ?? null
  );
}

/**
 * For a list of channels about to be added (a file, a catalog): the names
 * that more than one channel would then have with different keys. Those are
 * the names of channels the user already has, in the order of `channels`,
 * and then the names two entries of the list itself share.
 */
export function findNameClashes(
  adding: readonly Pick<Channel, 'name' | 'key'>[],
  channels: readonly Pick<Channel, 'name' | 'key'>[]
): string[] {
  const found = new Set<string>();
  const among: string[] = [];
  const firstOfName = new Map<string, { name: string; key: string }>();
  for (const item of adding) {
    const key = item.key.toUpperCase();
    const clash = findNameClash({ name: item.name, key, regionScope: null }, channels);
    if (clash) {
      found.add(clash.name);
      continue;
    }
    const first = firstOfName.get(nameKey(item.name));
    if (!first) firstOfName.set(nameKey(item.name), { name: item.name, key });
    else if (first.key !== key && !among.includes(first.name)) among.push(first.name);
  }
  return [...channels.map((c) => c.name).filter((name) => found.has(name)), ...among];
}

/**
 * Add the channel from a share link. A channel with the same key is returned
 * as it is, so a link never renames or rescopes one you already have.
 *
 * The name check is in here, so no way in can skip it: when the user has a
 * channel of that name with another key, this throws `NAME_CLASH` unless the
 * caller passes `allowNameClash`, which it does only after the user said yes
 * to the warning. When the channels cannot be read, nothing is added.
 */
export async function addSharedChannel(
  share: ChannelShare,
  options: { allowNameClash?: boolean } = {}
): Promise<{ channel: Channel; added: boolean }> {
  const channels = await api.getChannels();
  const existing = channels.find((c) => c.key.toUpperCase() === share.key);
  if (existing) return { channel: existing, added: false };
  if (!options.allowNameClash && findNameClash(share, channels)) throw new Error(NAME_CLASH);

  let name = isPublicChannelKey(share.key) ? PUBLIC_CHANNEL_NAME : share.name;
  // The server derives a '#' channel's key from its name and ignores the one
  // sent, so a different key would be replaced without a word. Check first,
  // with the exact name of the link and with the name as shown.
  if (name.startsWith('#')) {
    // Loaded on demand; SHA-256 in plain JS also works on http installs, where
    // crypto.subtle is missing.
    const { deriveKeyFromRoomName } = await import('meshcore-hashtag-cracker');
    const fits = [share.wireName, share.name].find(
      (candidate) =>
        !!candidate &&
        candidate.startsWith('#') &&
        deriveKeyFromRoomName(candidate).toUpperCase() === share.key
    );
    if (!fits) throw new Error(HASHTAG_KEY_MISMATCH);
    name = fits;
  }

  let channel = await api.createChannel(name, share.key);
  if (share.regionScope) {
    channel = await api.setChannelFloodScopeOverride(channel.key, share.regionScope);
  }
  return { channel, added: true };
}
