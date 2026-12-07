import type { AnalyzerSite } from '../types';
import { isPublicChannelKey } from './publicChannel';
import { isAddContactHash, parseAddContactQuery } from './urlHash';

/**
 * The meshcore-analyzer.eu software (cornmeister.nl, meshcore-analyzer.eu,
 * analyzer.meshcorenetz.de, analyzer.meshdresden.eu; channel pages at
 * `#channels?channel={name}`) lists the default Public channel as `public`
 * in its `/api/channels`, so a `Public` link opens an empty page there. Other
 * analyzers (on8ar's CoreScope) keep `Public`.
 */
const LOWERCASE_PUBLIC_TEMPLATE = /#channels\?channel=\{name\}/;

/**
 * Build an external analyzer lookup URL by substituting a placeholder in a
 * user-configured template. Returns null when the template is unsafe or
 * malformed (not http(s), or missing the placeholder), so callers never hand
 * an unexpected scheme (e.g. `javascript:`) to `window.open`.
 *
 * Defense in depth: the backend validates templates at save time, but a stored
 * value could predate a validation rule, so the frontend re-checks at use time.
 */
export function buildAnalyzerLookupUrl(
  template: string,
  placeholder: '{pubkey}' | '{hash}',
  value: string
): string | null {
  const trimmed = template.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  if (!trimmed.includes(placeholder)) return null;
  if (!value) return null;
  return trimmed.split(placeholder).join(encodeURIComponent(value));
}

/** Build a node-lookup URL for a full pubkey, or null if the template is unusable. */
export function buildNodeLookupUrl(site: AnalyzerSite, pubkey: string): string | null {
  return buildAnalyzerLookupUrl(site.node_url_template, '{pubkey}', pubkey);
}

/**
 * Build a packet-lookup URL for a packet hash, or null when the site has no
 * packet template configured or the template is unusable.
 */
export function buildPacketLookupUrl(site: AnalyzerSite, hash: string): string | null {
  if (!site.packet_url_template) return null;
  return buildAnalyzerLookupUrl(site.packet_url_template, '{hash}', hash);
}

/**
 * Build a channel-lookup URL, or null when the site has no channel template or
 * the template is unusable. The template must be http(s) and contain at least
 * one of the placeholders {name} (channel display name, incl. leading # for
 * hashtag channels) or {channel} (channel key); every present placeholder is
 * substituted (URL-encoded), so a missing value for a used placeholder yields
 * null rather than an incomplete URL.
 */
export function buildChannelLookupUrl(
  site: AnalyzerSite,
  channel: { name: string; key: string }
): string | null {
  const trimmed = site.channel_url_template?.trim();
  if (!trimmed) return null;
  if (!/^https?:\/\//i.test(trimmed)) return null;

  const usesName = trimmed.includes('{name}');
  const usesKey = trimmed.includes('{channel}');
  if (!usesName && !usesKey) return null;

  let url = trimmed;
  if (usesName) {
    if (!channel.name) return null;
    const name =
      isPublicChannelKey(channel.key) && LOWERCASE_PUBLIC_TEMPLATE.test(trimmed)
        ? 'public'
        : channel.name;
    url = url.split('{name}').join(encodeURIComponent(name));
  }
  if (usesKey) {
    if (!channel.key) return null;
    url = url.split('{channel}').join(encodeURIComponent(channel.key));
  }
  return url;
}

const FULL_PUBKEY = /^[0-9a-f]{64}$/i;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Reverse of buildNodeLookupUrl: when `url` is a node link built from this
 * site's template, return the 64-hex public key it carries (lowercased), else
 * null. The scheme may be http or https and host/path compare case-insensitively.
 * Anything after the template is allowed when it starts with `/`, `?`, `#` or
 * `&` (a trailing slash or an extra query parameter), never more hex digits.
 */
export function matchNodeLookupUrl(site: AnalyzerSite, url: string): string | null {
  const template = site.node_url_template?.trim() ?? '';
  if (!/^https?:\/\//i.test(template) || !template.includes('{pubkey}')) return null;
  const parts = template.replace(/^https?:\/\//i, '').split('{pubkey}');
  let pattern = `^https?://${escapeRegExp(parts[0])}([0-9a-f]{64})`;
  for (let i = 1; i < parts.length; i++) {
    pattern += escapeRegExp(parts[i]);
    if (i < parts.length - 1) pattern += '\\1';
  }
  pattern += '(?:[/?#&].*)?$';
  const match = new RegExp(pattern, 'i').exec(url.trim());
  return match ? match[1].toLowerCase() : null;
}

export type ContactPasteResult =
  | {
      ok: true;
      publicKey: string;
      /** Name carried by the link, or null when it has none. */
      name: string | null;
      /** Analyzer site the link matched, or null for a bare key or an add-contact link. */
      siteName: string | null;
    }
  | { ok: false; reason: 'empty' | 'unknown-link' | 'invalid' };

/**
 * Read what a user pasted into the New contact form: a bare 64-hex public key,
 * a node link of one of the configured analyzer sites, or an RTFM-EV
 * `#add-contact?pubkey=...&name=...` link. A link that matches none of these is
 * reported as unknown; no key is guessed out of it.
 */
export function parseContactPaste(text: string, sites: AnalyzerSite[]): ContactPasteResult {
  const value = text.trim();
  if (!value) return { ok: false, reason: 'empty' };
  if (FULL_PUBKEY.test(value)) {
    return { ok: true, publicKey: value.toLowerCase(), name: null, siteName: null };
  }
  if (!/^https?:\/\//i.test(value)) return { ok: false, reason: 'invalid' };

  for (const site of sites) {
    const publicKey = matchNodeLookupUrl(site, value);
    if (publicKey) return { ok: true, publicKey, name: null, siteName: site.name };
  }

  const hashIndex = value.indexOf('#');
  if (hashIndex !== -1) {
    const hash = value.slice(hashIndex);
    if (isAddContactHash(hash)) {
      const queryIndex = hash.indexOf('?');
      const request = queryIndex === -1 ? null : parseAddContactQuery(hash.slice(queryIndex + 1));
      if (request) {
        return {
          ok: true,
          publicKey: request.publicKey,
          name: request.name || null,
          siteName: null,
        };
      }
      return { ok: false, reason: 'invalid' };
    }
  }
  return { ok: false, reason: 'unknown-link' };
}
