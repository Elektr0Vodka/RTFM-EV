import { afterEach, describe, expect, it } from 'vitest';

import en from '../i18n/locales/en.json';
import nl from '../i18n/locales/nl.json';
import de from '../i18n/locales/de.json';
import {
  ALL_TOOL_KEYS,
  CHANNEL_FINDER_ENTRY,
  NAV_ENTRIES,
  NAV_GROUPS,
  NAV_GROUP_TITLE_KEYS,
  PAGE_LIST,
  PAGES,
  groupToolKeys,
  isPageActive,
  isToolAvailable,
  pageConversation,
  replaceGroupOrder,
} from '../navigation/pageRegistry';
import { resolveToolOrder } from '../utils/sidebarLayout';
import { getConversationHash, isUnknownHash, parseHashConversation } from '../utils/urlHash';
import type { Conversation } from '../types';

function parse(hash: string) {
  window.location.hash = hash;
  return parseHashConversation();
}

afterEach(() => {
  window.location.hash = '';
});

describe('page registry: hashes', () => {
  // Every hash the app understood before the registry, and what it opened.
  const LEGACY_HASHES: [string, Record<string, unknown>][] = [
    // Packet Feed, Packet History and Analyze Packet are tabs of Packets now.
    ['#raw', { type: 'raw', name: 'feed' }],
    ['#map', { type: 'map', name: 'map' }],
    ['#map/focus/abcd12', { type: 'map', name: 'map', mapFocusKey: 'abcd12' }],
    ['#map/focus/', { type: 'map', name: 'map' }],
    ['#map/at/52.1,5.2', { type: 'map', name: 'map', mapFocusLatLon: [52.1, 5.2] }],
    ['#map/at/x,y', { type: 'map', name: 'map' }],
    ['#visualizer', { type: 'visualizer', name: 'visualizer' }],
    ['#search', { type: 'search', name: 'search' }],
    ['#trace', { type: 'trace', name: 'trace' }],
    ['#channel-registry', { type: 'channel-registry', name: 'channel-registry' }],
    ['#node', { type: 'node', name: 'node' }],
    ['#mesh-health', { type: 'mesh-health', name: 'mesh-health' }],
    // Mesh Trends is the Trends tab of Mesh Health now.
    ['#mesh-trends', { type: 'mesh-health', name: 'trends' }],
    ['#mesh-discovery', { type: 'mesh-discovery', name: 'mesh-discovery' }],
    ['#snmp', { type: 'snmp', name: 'snmp' }],
    ['#snmp/aabbcc', { type: 'snmp', name: 'aabbcc' }],
    ['#snmp/', { type: 'snmp', name: 'snmp' }],
    ['#spam-guard', { type: 'spam-guard', name: 'spam-guard' }],
    ['#performance', { type: 'performance', name: 'performance' }],
    ['#soundscape', { type: 'soundscape', name: 'soundscape' }],
    ['#lan-scan', { type: 'lan-scan', name: 'lan-scan' }],
    ['#lan-observers', { type: 'lan-observers', name: 'lan-observers' }],
    [`#lan-observers/${'ab'.repeat(32)}`, { type: 'lan-observers', name: 'ab'.repeat(32) }],
    ['#lan-observers/bogus', { type: 'lan-observers', name: 'lan-observers' }],
    ['#wardrive', { type: 'wardrive', name: 'map' }],
    ['#wardrive-map', { type: 'wardrive', name: 'map' }],
    ['#wardrive/reports', { type: 'wardrive', name: 'reports' }],
    ['#wardrive-reports', { type: 'wardrive', name: 'reports' }],
    ['#wardrive/drivers', { type: 'wardrive', name: 'drivers' }],
    ['#mentions', { type: 'mentions', name: 'mentions' }],
    ['#bookmarks', { type: 'bookmarks', name: 'bookmarks' }],
    ['#meshdeck', { type: 'meshdeck', name: 'meshdeck' }],
    ['#dashboards', { type: 'dashboard', name: 'dashboards' }],
    ['#dashboard/abc%20d', { type: 'dashboard', name: 'abc d' }],
    ['#dashboard/', { type: 'dashboard', name: 'dashboards' }],
    ['#fleet', { type: 'fleet', name: 'fleet' }],
    ['#fleet/12', { type: 'fleet', name: '12' }],
    ['#fleet/new', { type: 'fleet', name: 'new' }],
    ['#fleet/templates', { type: 'fleet', name: 'templates' }],
    ['#fleet/onboard', { type: 'fleet', name: 'onboard' }],
    ['#fleet/bogus', { type: 'fleet', name: 'fleet' }],
    ['#analyze', { type: 'raw', name: 'analyze' }],
    ['#packet-history', { type: 'raw', name: 'history' }],
    ['#manual', { type: 'manual', name: 'manual' }],
    ['#knowledge-base', { type: 'knowledge-base', name: 'knowledge-base' }],
    ['#link/aa/bb', { type: 'link', name: 'aa~bb' }],
  ];

  it.each(LEGACY_HASHES)('%s opens the same page as before', (hash, expected) => {
    expect(parse(hash)).toEqual(expected);
  });

  // Tabbed pages: the open tab is the conversation id and part of the hash.
  const TAB_HASHES: [string, Record<string, unknown>][] = [
    ['#packets', { type: 'raw', name: 'feed' }],
    ['#packets/feed', { type: 'raw', name: 'feed' }],
    ['#packets/history', { type: 'raw', name: 'history' }],
    ['#packets/analyze', { type: 'raw', name: 'analyze' }],
    ['#mesh-health/requests', { type: 'mesh-health', name: 'requests' }],
    ['#mesh-health/trends', { type: 'mesh-health', name: 'trends' }],
    ['#mesh-health/route-watch', { type: 'mesh-health', name: 'route-watch' }],
    [
      `#mesh-health/link-walk/${'AB'.repeat(32)}`,
      { type: 'mesh-health', name: `link-walk/${'AB'.repeat(32)}` },
    ],
    ['#mesh-health/link-walk/abcd', { type: 'mesh-health', name: 'mesh-health' }],
    [`#map/walk/${'AB'.repeat(32)}`, { type: 'map', name: 'map', mapWalkKey: 'ab'.repeat(32) }],
    ['#map/walk/abcd', { type: 'map', name: 'map' }],
    ['#mesh-health/bogus', { type: 'mesh-health', name: 'mesh-health' }],
    ['#watches', { type: 'watches', name: 'watches' }],
    ['#event-log', { type: 'event-log', name: 'event-log' }],
    ['#event-log/overview', { type: 'event-log', name: 'overview' }],
    ['#event-log/categories', { type: 'event-log', name: 'categories' }],
    ['#event-log/sources', { type: 'event-log', name: 'sources' }],
  ];

  it.each(TAB_HASHES)('%s opens its page and tab', (hash, expected) => {
    expect(parse(hash)).toEqual(expected);
  });

  it('writes the open tab into the hash and reads it back', () => {
    const cases: [Conversation, string][] = [
      [{ type: 'raw', id: 'feed', name: 'x' }, '#packets'],
      [{ type: 'raw', id: 'history', name: 'x' }, '#packets/history'],
      [{ type: 'raw', id: 'analyze', name: 'x' }, '#packets/analyze'],
      // An id from before the merge (a stored "last conversation") is the feed.
      [{ type: 'raw', id: 'raw', name: 'x' }, '#packets'],
      [{ type: 'mesh-health', id: 'mesh-health', name: 'x' }, '#mesh-health'],
      [{ type: 'mesh-health', id: 'loops', name: 'x' }, '#mesh-health/loops'],
      [{ type: 'mesh-health', id: 'trends', name: 'x' }, '#mesh-health/trends'],
      [
        { type: 'mesh-health', id: `link-walk/${'ab'.repeat(32)}`, name: 'x' },
        `#mesh-health/link-walk/${'ab'.repeat(32)}`,
      ],
      [
        { type: 'map', id: 'map', name: 'x', mapWalkKey: 'ab'.repeat(32) },
        `#map/walk/${'ab'.repeat(32)}`,
      ],
    ];
    for (const [conv, hash] of cases) {
      expect(getConversationHash(conv)).toBe(hash);
      const back = parse(hash)!;
      expect(back.type).toBe(conv.type);
      expect(back.name).toBe(conv.id === 'raw' ? 'feed' : conv.id);
    }
  });

  it('keeps the menu entry current on every tab', () => {
    expect(isPageActive(PAGES.raw, { type: 'raw', id: 'history', name: 'x' })).toBe(true);
    expect(
      isPageActive(PAGES['mesh-health'], { type: 'mesh-health', id: 'trends', name: 'x' })
    ).toBe(true);
  });

  it('keeps hashes that name no page unknown', () => {
    for (const hash of ['#link', '#link/aa', '#link/', '#nope', '#tools']) {
      expect(parse(hash)).toBeNull();
      expect(isUnknownHash()).toBe(true);
    }
  });

  it('still leaves chat hashes to the chat routes', () => {
    expect(parse('#channel/ABC/Public')).toEqual({ type: 'channel', name: 'ABC', label: 'Public' });
    expect(parse('#contact/abc')).toEqual({ type: 'contact', name: 'abc' });
  });

  it('builds a hash that parses back to the same page for every route', () => {
    for (const [hash] of LEGACY_HASHES) {
      const parsed = parse(hash)!;
      const conv = {
        type: parsed.type,
        id: parsed.name,
        name: 'x',
        ...(parsed.mapFocusLatLon && { mapFocusLatLon: parsed.mapFocusLatLon }),
      } as Conversation;
      const rebuilt = getConversationHash(conv);
      const again = parse(rebuilt)!;
      expect(again.type).toBe(parsed.type);
      expect(again.name).toBe(parsed.name);
    }
  });

  it('gives every page with a menu entry its own primary hash', () => {
    for (const page of PAGE_LIST.filter((p) => p.navKey)) {
      expect(getConversationHash(pageConversation(page.type, (k) => k))).toBe(`#${page.hash}`);
    }
  });
});

describe('page registry: entries', () => {
  it('declares each page type once', () => {
    const types = PAGE_LIST.map((p) => p.type);
    expect(new Set(types).size).toBe(types.length);
    expect(Object.keys(PAGES).sort()).toEqual([...types].sort());
  });

  it('has no duplicate menu keys, hashes or aliases', () => {
    const navKeys = NAV_ENTRIES.map((e) => e.key);
    expect(new Set(navKeys).size).toBe(navKeys.length);
    const routes = PAGE_LIST.flatMap((p) => [
      ...(p.hash ? [p.hash] : []),
      ...Object.keys(p.aliases ?? {}),
    ]);
    expect(new Set(routes).size).toBe(routes.length);
    const prefixes = PAGE_LIST.flatMap((p) => (p.subRoutes ?? []).map((r) => r.prefix));
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it('puts every menu entry in a known group, in group order', () => {
    const groupIndex = NAV_ENTRIES.map((e) => NAV_GROUPS.indexOf(e.group));
    expect(groupIndex.every((i) => i >= 0)).toBe(true);
    expect([...groupIndex].sort((a, b) => a - b)).toEqual(groupIndex);
    expect(ALL_TOOL_KEYS).toEqual(NAV_ENTRIES.map((e) => e.key));
  });

  it('has every title and group name in English, Dutch and German', () => {
    const keys = [
      ...PAGE_LIST.map((p) => p.titleKey),
      ...PAGE_LIST.flatMap((p) => (p.tipKey ? [p.tipKey] : [])),
      ...Object.values(NAV_GROUP_TITLE_KEYS),
      CHANNEL_FINDER_ENTRY.titleKey,
      CHANNEL_FINDER_ENTRY.hideTitleKey,
    ];
    for (const catalog of [en, nl, de] as Record<string, unknown>[]) {
      const missing = keys.filter((k) => typeof catalog[k] !== 'string' || !catalog[k]);
      expect(missing).toEqual([]);
    }
  });

  it('only offers gated pages while their feature is on', () => {
    const off = { spamGuardEnabled: false, wardriveEnabled: false };
    expect(isToolAvailable('spam-guard', off)).toBe(false);
    expect(isToolAvailable('wardrive', off)).toBe(false);
    expect(isToolAvailable('map', off)).toBe(true);
    expect(isToolAvailable('spam-guard', { ...off, spamGuardEnabled: true })).toBe(true);
  });

  it('marks a menu entry current on its sub-pages only where it should', () => {
    const snmpNode: Conversation = { type: 'snmp', id: 'aabb', name: 'x' };
    expect(isPageActive(PAGES.snmp, snmpNode)).toBe(true);
    const oneDashboard: Conversation = { type: 'dashboard', id: 'd1', name: 'x' };
    const observer = { type: 'lan-observers', id: 'ab'.repeat(32), name: 'x' } as const;
    expect(isPageActive(PAGES['lan-observers'], observer)).toBe(true);
    expect(isPageActive(PAGES.dashboard, oneDashboard)).toBe(false);
    expect(isPageActive(PAGES.map, { type: 'raw', id: 'raw', name: 'x' })).toBe(false);
  });
});

describe('page registry: the Event log', () => {
  it('sits under Library, also in an order saved while it was under Monitor', () => {
    expect(PAGES['event-log'].group).toBe('library');
    const saved = resolveToolOrder(['my-node', 'event-log', 'performance', 'contacts', 'manual']);
    expect(groupToolKeys(saved).find((g) => g.group === 'library')!.keys).toContain('event-log');
    expect(groupToolKeys(saved).find((g) => g.group === 'monitor')!.keys).not.toContain(
      'event-log'
    );
  });
});

describe('page registry: group helpers', () => {
  it('groups a custom order without changing the order inside a group', () => {
    const groups = groupToolKeys(['raw', 'map', 'trace', 'search', 'mesh-discovery']);
    expect(groups).toEqual([
      { group: 'chat-tools', keys: ['search'] },
      { group: 'map', keys: ['map'] },
      { group: 'packets', keys: ['raw', 'trace', 'mesh-discovery'] },
    ]);
  });

  it('puts a reordered group back into the slots it had', () => {
    const order = ['raw', 'map', 'trace', 'search', 'mesh-discovery'] as const;
    expect(replaceGroupOrder(order, 'packets', ['mesh-discovery', 'raw', 'trace'])).toEqual([
      'mesh-discovery',
      'map',
      'raw',
      'search',
      'trace',
    ]);
  });
});
