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
}

/** Thrown when a link names a hashtag channel but carries another key. */
export const HASHTAG_KEY_MISMATCH = 'hashtag-key-mismatch';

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
  const name = (params.get('name') ?? '').trim();
  const secret = params.get('secret') ?? '';
  const regionScope = (params.get('region_scope') ?? '').trim().replace(/^#/, '');
  if (!name || CONTROL_CHARS.test(name) || CONTROL_CHARS.test(regionScope)) return null;
  if (new TextEncoder().encode(name).length > MAX_NAME_BYTES) return null;
  if (!/^[0-9a-f]{32}$/i.test(secret)) return null;
  return { name, key: secret.toUpperCase(), regionScope: regionScope || null };
}

/**
 * Add the channel from a share link. A channel with the same key is returned
 * as it is, so a link never renames or rescopes one you already have.
 */
export async function addSharedChannel(
  share: ChannelShare
): Promise<{ channel: Channel; added: boolean }> {
  const existing = (await api.getChannels()).find((c) => c.key.toUpperCase() === share.key);
  if (existing) return { channel: existing, added: false };

  const name = isPublicChannelKey(share.key) ? PUBLIC_CHANNEL_NAME : share.name;
  // The server derives a '#' channel's key from its name and ignores the one
  // sent, so a different key would be replaced without a word. Check first.
  if (name.startsWith('#')) {
    // Loaded on demand; SHA-256 in plain JS also works on http installs, where
    // crypto.subtle is missing.
    const { deriveKeyFromRoomName } = await import('meshcore-hashtag-cracker');
    if (deriveKeyFromRoomName(name).toUpperCase() !== share.key) {
      throw new Error(HASHTAG_KEY_MISMATCH);
    }
  }

  let channel = await api.createChannel(name, share.key);
  if (share.regionScope) {
    channel = await api.setChannelFloodScopeOverride(channel.key, share.regionScope);
  }
  return { channel, added: true };
}
