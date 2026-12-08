import type { Channel } from '../../../../types';

/**
 * A card's reference to one channel. `key` is the channel key on this
 * install; an export sets it to null (keys are never shared), so an imported
 * card carries only the name and whether it is a hashtag channel.
 */
export interface ChannelRef {
  key: string | null;
  name: string;
  hashtag: boolean;
}

const CHANNEL_KEY_RE = /^[0-9A-F]{32}$/;

export function parseChannelRef(v: unknown): ChannelRef | null {
  if (!v || typeof v !== 'object') return null;
  const raw = v as Record<string, unknown>;
  if (typeof raw.name !== 'string') return null;
  const key = typeof raw.key === 'string' ? raw.key.toUpperCase() : null;
  return {
    key: key !== null && CHANNEL_KEY_RE.test(key) ? key : null,
    name: raw.name,
    hashtag: raw.hashtag === true,
  };
}

/** The ref as it goes into an export: no key. */
export function withoutKey(ref: ChannelRef | null): ChannelRef | null {
  return ref ? { ...ref, key: null } : null;
}

export type ResolvedChannel =
  | { status: 'ok'; channel: Channel }
  /** No channel with that key, or no hashtag channel with that name, on this install. */
  | { status: 'missing' }
  /** A private channel whose key was stripped on export: the user picks it again. */
  | { status: 'repick' };

const bareTag = (name: string) => name.replace(/^#+/, '');

/**
 * Find the channel a ref points at. A hashtag channel's key is the SHA-256 of
 * its name, so a hashtag channel with the same name here has the same key:
 * matching the name re-derives it without hashing (`crypto.subtle` is absent
 * on plain-http installs). Names compare case-sensitively, like the hash.
 */
export function resolveChannel(ref: ChannelRef, channels: Channel[]): ResolvedChannel {
  if (ref.key !== null) {
    const key = ref.key.toUpperCase();
    const channel = channels.find((c) => c.key.toUpperCase() === key);
    return channel ? { status: 'ok', channel } : { status: 'missing' };
  }
  if (!ref.hashtag) return { status: 'repick' };
  const tag = bareTag(ref.name);
  const channel = channels.find((c) => c.is_hashtag && bareTag(c.name) === tag);
  return channel ? { status: 'ok', channel } : { status: 'missing' };
}
