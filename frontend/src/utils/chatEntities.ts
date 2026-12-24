// Pure detectors for chat entities. Each returns non-overlapping matches with
// absolute [start, end) offsets into the input text. Used by tokenizeMessageText.

import { findLinkedChannelReferences } from './messageParser';
import { findMgrsReferences } from './mgrsText';
import { parseChannelShareLink, type ChannelShare } from './channelShare';

export interface PubkeyMatch {
  value: string;
  start: number;
  end: number;
}

export interface CoordinateMatch {
  lat: number;
  lon: number;
  start: number;
  end: number;
  raw: string;
  /** True for an MGRS reference (lat/lon is the centre of its grid square). */
  mgrs?: boolean;
}

// Exactly 64 hex chars not adjacent to more hex (so a 128-hex blob is not two keys).
const PUBKEY_PATTERN = /(?<![0-9a-fA-F])[0-9a-fA-F]{64}(?![0-9a-fA-F])/g;

// A decimal lat,lon pair. Both numbers must have a fractional part to avoid
// matching scores/versions. Covers bare, PREFIX:lat,lon, and geo: forms, since
// each contains a decimal pair.
const COORD_PATTERN = /(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/g;

export function findPubkeys(text: string): PubkeyMatch[] {
  const out: PubkeyMatch[] = [];
  PUBKEY_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = PUBKEY_PATTERN.exec(text)) !== null) {
    out.push({ value: m[0], start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export function findCoordinates(text: string): CoordinateMatch[] {
  const out: CoordinateMatch[] = [];
  COORD_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = COORD_PATTERN.exec(text)) !== null) {
    const lat = Number(m[1]);
    const lon = Number(m[2]);
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) continue;
    out.push({ lat, lon, start: m.index, end: m.index + m[0].length, raw: m[0] });
  }
  // MGRS references never overlap a decimal pair (they have no decimal point).
  for (const ref of findMgrsReferences(text)) {
    out.push({
      lat: ref.lat,
      lon: ref.lon,
      start: ref.start,
      end: ref.end,
      raw: ref.raw,
      mgrs: true,
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/**
 * The official MeshCore app's inline contact share: `<pubkey:type:Name>` with a
 * 64-hex public key, the contact type (1 client, 2 repeater, 3 room, 4 sensor)
 * and the display name (upstream issue jkingsman/Remote-Terminal-for-MeshCore#347).
 */
export interface ContactShareMatch {
  publicKey: string;
  type: number;
  name: string;
  raw: string;
  start: number;
  end: number;
}

const CONTACT_SHARE_PATTERN = /<([0-9a-fA-F]{64}):(\d{1,2}):([^<>\r\n]{1,64})>/g;

export function findContactShares(text: string): ContactShareMatch[] {
  const out: ContactShareMatch[] = [];
  CONTACT_SHARE_PATTERN.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = CONTACT_SHARE_PATTERN.exec(text)) !== null) {
    const name = m[3].trim();
    if (!name) continue;
    out.push({
      publicKey: m[1].toLowerCase(),
      type: Number(m[2]),
      name,
      raw: m[0],
      start: m.index,
      end: m.index + m[0].length,
    });
  }
  return out;
}

/** Build the share tag other MeshCore apps turn into an "Add contact" offer. */
export function formatContactShare(publicKey: string, type: number, name: string): string {
  return `<${publicKey.toLowerCase()}:${type}:${name.replace(/[<>\r\n]/g, ' ').trim()}>`;
}

export type ChatToken =
  | { kind: 'text'; value: string }
  | { kind: 'contact_share'; publicKey: string; type: number; name: string; raw: string }
  | { kind: 'mention'; name: string }
  | { kind: 'url'; value: string }
  | { kind: 'channel_link'; share: ChannelShare; raw: string }
  | { kind: 'hashtag'; label: string }
  | { kind: 'pubkey'; value: string }
  | { kind: 'coordinate'; lat: number; lon: number; raw: string; mgrs?: boolean };

export interface TokenizeOptions {
  parsePubkeys: boolean;
  parseCoordinates: boolean;
  linkifyUrls: boolean;
}

// Same URL pattern MessageList used historically (kept in sync here).
const URL_PATTERN =
  /https?:\/\/(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&//=]*)/g;
const MENTION_PATTERN = /@\[([^\]]+)\]/g;
const CHANNEL_LINK_PATTERN = /meshcore:\/\/channel\/add\?[^\s]+/gi;

interface RawMatch {
  start: number;
  end: number;
  priority: number; // lower wins on same start
  make: () => ChatToken;
}

// Split message text into ordered, non-overlapping typed tokens. One scan per
// entity kind; matches are sorted by position (priority breaks ties on the same
// start) and accepted greedily so a higher-priority entity wins an overlap
// (e.g. a URL that contains a coordinate). Mentions, hashtags and contact
// shares are always parsed; url/pubkey/coordinate parsing follows the toggles.
// The positioned form also returns each token's [start, end) in the text, so
// chat markup can treat entities as ranges it never splits.
export interface PositionedChatToken {
  token: ChatToken;
  start: number;
  end: number;
}

export function tokenizeMessageTextWithRanges(
  text: string,
  opts: TokenizeOptions
): PositionedChatToken[] {
  const raw: RawMatch[] = [];

  // Contact shares are an explicit protocol form (not a heuristic), so they are
  // always parsed and start before the key they contain, which keeps the bare
  // pubkey scanner from claiming the key on its own.
  for (const share of findContactShares(text)) {
    raw.push({
      start: share.start,
      end: share.end,
      priority: -1,
      make: () => ({
        kind: 'contact_share',
        publicKey: share.publicKey,
        type: share.type,
        name: share.name,
        raw: share.raw,
      }),
    });
  }

  // A channel share link is an explicit form too. One that does not parse stays
  // plain text.
  for (const link of text.matchAll(CHANNEL_LINK_PATTERN)) {
    const value = link[0];
    const share = parseChannelShareLink(value);
    if (!share) continue;
    raw.push({
      start: link.index,
      end: link.index + value.length,
      priority: -1,
      make: () => ({ kind: 'channel_link', share, raw: value }),
    });
  }

  MENTION_PATTERN.lastIndex = 0;
  let mm: RegExpExecArray | null;
  while ((mm = MENTION_PATTERN.exec(text)) !== null) {
    const name = mm[1];
    raw.push({
      start: mm.index,
      end: mm.index + mm[0].length,
      priority: 0,
      make: () => ({ kind: 'mention', name }),
    });
  }

  if (opts.linkifyUrls) {
    URL_PATTERN.lastIndex = 0;
    let um: RegExpExecArray | null;
    while ((um = URL_PATTERN.exec(text)) !== null) {
      const value = um[0];
      raw.push({
        start: um.index,
        end: um.index + value.length,
        priority: 1,
        make: () => ({ kind: 'url', value }),
      });
    }
  }

  if (opts.parseCoordinates) {
    for (const c of findCoordinates(text)) {
      raw.push({
        start: c.start,
        end: c.end,
        priority: 2,
        make: () => ({ kind: 'coordinate', lat: c.lat, lon: c.lon, raw: c.raw, mgrs: c.mgrs }),
      });
    }
  }

  if (opts.parsePubkeys) {
    for (const k of findPubkeys(text)) {
      raw.push({
        start: k.start,
        end: k.end,
        priority: 3,
        make: () => ({ kind: 'pubkey', value: k.value }),
      });
    }
  }

  for (const ref of findLinkedChannelReferences(text)) {
    raw.push({
      start: ref.start,
      end: ref.end,
      priority: 4,
      make: () => ({ kind: 'hashtag', label: ref.label }),
    });
  }

  raw.sort((a, b) => a.start - b.start || a.priority - b.priority);

  const tokens: PositionedChatToken[] = [];
  let cursor = 0;
  for (const match of raw) {
    if (match.start < cursor) continue; // overlaps an already-accepted match
    if (match.start > cursor) {
      tokens.push({
        token: { kind: 'text', value: text.slice(cursor, match.start) },
        start: cursor,
        end: match.start,
      });
    }
    tokens.push({ token: match.make(), start: match.start, end: match.end });
    cursor = match.end;
  }
  if (cursor < text.length) {
    tokens.push({
      token: { kind: 'text', value: text.slice(cursor) },
      start: cursor,
      end: text.length,
    });
  }
  return tokens;
}

export function tokenizeMessageText(text: string, opts: TokenizeOptions): ChatToken[] {
  return tokenizeMessageTextWithRanges(text, opts).map((t) => t.token);
}
