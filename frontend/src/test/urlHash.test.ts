/**
 * Tests for URL hash utilities.
 *
 * These tests verify the URL hash parsing and generation
 * for deep linking to conversations.
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  parseHashConversation,
  parseHashSettingsSection,
  getSettingsHash,
  getMapFocusHash,
  getConversationHash,
  resolveChannelFromHashToken,
  resolveContactFromHashToken,
  parseHashAddContact,
  parseAddContactQuery,
  isAddContactHash,
  clearAddContactHash,
  ADD_CONTACT_NAME_MAX,
  isUnknownHash,
} from '../utils/urlHash';
import type { Channel, Contact } from '../types';
import { PUBLIC_CHANNEL_KEY } from '../utils/publicChannel';

describe('parseHashConversation', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('returns null for empty hash', () => {
    window.location.hash = '';

    const result = parseHashConversation();

    expect(result).toBeNull();
  });

  it('parses #raw as the feed tab of Packets', () => {
    window.location.hash = '#raw';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'raw', name: 'feed' });
  });

  it('parses #map as map type', () => {
    window.location.hash = '#map';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'map', name: 'map' });
  });

  it('parses #trace as trace type', () => {
    window.location.hash = '#trace';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'trace', name: 'trace' });
  });

  it('parses #map/focus/PUBKEY with focus key', () => {
    window.location.hash = '#map/focus/ABCD1234';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'map', name: 'map', mapFocusKey: 'ABCD1234' });
  });

  it('parses #map/focus/ with empty focus as plain map', () => {
    window.location.hash = '#map/focus/';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'map', name: 'map' });
  });

  it('decodes URL-encoded map focus key', () => {
    window.location.hash = '#map/focus/AB%20CD';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'map', name: 'map', mapFocusKey: 'AB CD' });
  });

  it('parses channel hash', () => {
    window.location.hash = '#channel/ABCDEF0123456789ABCDEF0123456789';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'channel', name: 'ABCDEF0123456789ABCDEF0123456789' });
  });

  it('parses contact hash', () => {
    window.location.hash =
      '#contact/abc123def4567890abc123def4567890abc123def4567890abc123def4567890';

    const result = parseHashConversation();

    expect(result).toEqual({
      type: 'contact',
      name: 'abc123def4567890abc123def4567890abc123def4567890abc123def4567890',
    });
  });

  it('parses id plus readable label and preserves id token', () => {
    window.location.hash = '#channel/ABCDEF0123456789ABCDEF0123456789/Public%20Room';

    const result = parseHashConversation();

    expect(result).toEqual({
      type: 'channel',
      name: 'ABCDEF0123456789ABCDEF0123456789',
      label: 'Public Room',
    });
  });

  it('decodes URL-encoded names', () => {
    window.location.hash = '#contact/John%20Doe';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'contact', name: 'John Doe' });
  });

  it('returns null for invalid type', () => {
    window.location.hash = '#invalid/Test';

    const result = parseHashConversation();

    expect(result).toBeNull();
  });

  it('returns null for hash without slash', () => {
    window.location.hash = '#channelPublic';

    const result = parseHashConversation();

    expect(result).toBeNull();
  });

  it('returns null for hash with empty name', () => {
    window.location.hash = '#channel/';

    const result = parseHashConversation();

    expect(result).toBeNull();
  });

  it('handles channel names with special characters', () => {
    window.location.hash = '#channel/Test%20Channel%21';

    const result = parseHashConversation();

    expect(result).toEqual({ type: 'channel', name: 'Test Channel!' });
  });
});

describe('settings URL hashes', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses a valid settings section hash', () => {
    window.location.hash = '#settings/data';

    expect(parseHashSettingsSection()).toBe('data');
  });

  it.each([
    ['local', 'appearance'],
    ['radio-app', 'contacts'],
    ['fanout', 'integrations'],
    ['database', 'data'],
    ['handy-info', 'about'],
  ])('maps the old settings hash #settings/%s to %s', (oldKey, section) => {
    window.location.hash = `#settings/${oldKey}`;

    expect(parseHashSettingsSection()).toBe(section);
  });

  it('keeps section keys that did not change', () => {
    for (const key of ['radio', 'host-repeater', 'map', 'wardrive', 'openhop', 'about']) {
      window.location.hash = `#settings/${key}`;
      expect(parseHashSettingsSection()).toBe(key);
    }
  });

  it('returns null for a malformed settings hash', () => {
    window.location.hash = '#settings/%E0%A4%A';

    expect(parseHashSettingsSection()).toBeNull();
  });

  it('parses the wardrive settings section hash', () => {
    window.location.hash = '#settings/wardrive';

    expect(parseHashSettingsSection()).toBe('wardrive');
  });

  it('returns null for an invalid settings section hash', () => {
    window.location.hash = '#settings/not-a-section';

    expect(parseHashSettingsSection()).toBeNull();
  });

  it('builds a stable settings hash', () => {
    expect(getSettingsHash('appearance')).toBe('#settings/appearance');
  });
});

describe('resolveChannelFromHashToken', () => {
  const channels: Channel[] = [
    {
      key: PUBLIC_CHANNEL_KEY,
      name: 'Public',
      is_hashtag: false,
      on_radio: true,
      last_read_at: null,
      favorite: false,
      muted: false,
    },
    {
      key: '11111111111111111111111111111111',
      name: '#mesh',
      is_hashtag: true,
      on_radio: false,
      last_read_at: null,
      favorite: false,
      muted: false,
    },
    {
      key: '22222222222222222222222222222222',
      name: 'Public',
      is_hashtag: false,
      on_radio: false,
      last_read_at: null,
      favorite: false,
      muted: false,
    },
  ];

  it('prefers stable key lookup (case-insensitive)', () => {
    const result = resolveChannelFromHashToken(PUBLIC_CHANNEL_KEY.toLowerCase(), channels);
    expect(result?.key).toBe(PUBLIC_CHANNEL_KEY);
  });

  it('resolves legacy Public hashes to the canonical Public key', () => {
    const result = resolveChannelFromHashToken('Public', channels);
    expect(result?.key).toBe(PUBLIC_CHANNEL_KEY);
  });

  it('supports legacy hashtag hash without leading #', () => {
    const result = resolveChannelFromHashToken('mesh', channels);
    expect(result?.key).toBe('11111111111111111111111111111111');
  });
});

describe('resolveContactFromHashToken', () => {
  const contacts: Contact[] = [
    {
      public_key: 'abc123def4567890abc123def4567890abc123def4567890abc123def4567890',
      name: 'Alice',
      type: 1,
      flags: 0,
      direct_path: null,
      direct_path_len: -1,
      direct_path_hash_mode: 0,
      last_advert: null,
      lat: null,
      lon: null,
      last_seen: null,
      on_radio: false,
      favorite: false,
      radio_policy: 'auto',
      last_contacted: null,
      last_read_at: null,
      first_seen: null,
    },
    {
      public_key: 'def456abc1237890def456abc1237890def456abc1237890def456abc1237890',
      name: 'Alice',
      type: 1,
      flags: 0,
      direct_path: null,
      direct_path_len: -1,
      direct_path_hash_mode: 0,
      last_advert: null,
      lat: null,
      lon: null,
      last_seen: null,
      on_radio: false,
      favorite: false,
      radio_policy: 'auto',
      last_contacted: null,
      last_read_at: null,
      first_seen: null,
    },
    {
      public_key: 'eeeeee111111222222333333444444555555666666777777888888999999aaaa',
      name: null,
      type: 1,
      flags: 0,
      direct_path: null,
      direct_path_len: -1,
      direct_path_hash_mode: 0,
      last_advert: null,
      lat: null,
      lon: null,
      last_seen: null,
      on_radio: false,
      favorite: false,
      radio_policy: 'auto',
      last_contacted: null,
      last_read_at: null,
      first_seen: null,
    },
  ];

  it('prefers stable public-key lookup (case-insensitive)', () => {
    const result = resolveContactFromHashToken(
      'ABC123DEF4567890ABC123DEF4567890ABC123DEF4567890ABC123DEF4567890',
      contacts
    );
    expect(result?.public_key).toBe(
      'abc123def4567890abc123def4567890abc123def4567890abc123def4567890'
    );
  });

  it('supports legacy display-name hash lookup', () => {
    const result = resolveContactFromHashToken('Alice', contacts);
    expect(result?.public_key).toBe(
      'abc123def4567890abc123def4567890abc123def4567890abc123def4567890'
    );
  });

  it('supports legacy unnamed-contact prefix hash lookup', () => {
    const result = resolveContactFromHashToken('eeeeee111111', contacts);
    expect(result?.public_key).toBe(
      'eeeeee111111222222333333444444555555666666777777888888999999aaaa'
    );
  });
});

describe('getMapFocusHash', () => {
  it('generates hash with focus key', () => {
    const result = getMapFocusHash('ABCD1234');

    expect(result).toBe('#map/focus/ABCD1234');
  });

  it('encodes special characters in key', () => {
    const result = getMapFocusHash('AB CD/12');

    expect(result).toBe('#map/focus/AB%20CD%2F12');
  });
});

describe('contact-info hash', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses a contact-info hash to its token', () => {
    window.location.hash = '#contact-info/ABCDEF/Node%20One';

    expect(parseHashConversation()).toMatchObject({ type: 'contact-info', name: 'ABCDEF' });
  });

  it('still parses a plain contact hash', () => {
    window.location.hash = '#contact/DEADBEEF';

    expect(parseHashConversation()).toMatchObject({ type: 'contact', name: 'DEADBEEF' });
  });

  it('builds a contact-info hash with label', () => {
    expect(getConversationHash({ type: 'contact-info', id: 'ABCDEF', name: 'Node One' })).toBe(
      '#contact-info/ABCDEF/Node%20One'
    );
  });
});

describe('link route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #link/<a>/<b>', () => {
    window.location.hash = '#link/aa11/bb22';
    expect(parseHashConversation()).toEqual({ type: 'link', name: 'aa11~bb22' });
  });

  it('rejects malformed link hashes', () => {
    window.location.hash = '#link/aa11';
    expect(parseHashConversation()).toBeNull();
  });

  it('builds the hash from a link conversation', () => {
    expect(getConversationHash({ type: 'link', id: 'aa11~bb22', name: 'Link' })).toBe(
      '#link/aa11/bb22'
    );
  });
});

describe('manual (User Guide) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #manual', () => {
    window.location.hash = '#manual';
    expect(parseHashConversation()).toEqual({ type: 'manual', name: 'manual' });
  });

  it('builds #manual from a manual conversation', () => {
    expect(getConversationHash({ type: 'manual', id: 'manual', name: 'User Guide' })).toBe(
      '#manual'
    );
  });
});

describe('spam-guard (Tools > Spam Guard) route', () => {
  it('parses #spam-guard', () => {
    window.location.hash = '#spam-guard';
    expect(parseHashConversation()).toEqual({ type: 'spam-guard', name: 'spam-guard' });
  });

  it('builds #spam-guard from a spam-guard conversation', () => {
    expect(getConversationHash({ type: 'spam-guard', id: 'spam-guard', name: 'Spam Guard' })).toBe(
      '#spam-guard'
    );
  });
});

describe('soundscape (Tools > Soundscape) route', () => {
  it('parses #soundscape', () => {
    window.location.hash = '#soundscape';
    expect(parseHashConversation()).toEqual({ type: 'soundscape', name: 'soundscape' });
  });

  it('builds #soundscape from a soundscape conversation', () => {
    expect(getConversationHash({ type: 'soundscape', id: 'soundscape', name: 'Soundscape' })).toBe(
      '#soundscape'
    );
  });
});

describe('snmp (Tools > SNMP) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #snmp', () => {
    window.location.hash = '#snmp';
    expect(parseHashConversation()).toEqual({ type: 'snmp', name: 'snmp' });
  });

  it('builds #snmp from an snmp conversation', () => {
    expect(getConversationHash({ type: 'snmp', id: 'snmp', name: 'SNMP' })).toBe('#snmp');
  });

  it('parses #snmp/<public key> as the full page of one node', () => {
    const key = 'ab'.repeat(32);
    window.location.hash = `#snmp/${key}`;
    expect(parseHashConversation()).toEqual({ type: 'snmp', name: key });
  });

  it('falls back to the overview for #snmp/ without a key', () => {
    window.location.hash = '#snmp/';
    expect(parseHashConversation()).toEqual({ type: 'snmp', name: 'snmp' });
  });

  it('builds #snmp/<public key> from the conversation of one node', () => {
    const key = 'ab'.repeat(32);
    expect(getConversationHash({ type: 'snmp', id: key, name: 'SNMP' })).toBe(`#snmp/${key}`);
  });
});

describe('lan-scan (Tools > Network scan) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #lan-scan', () => {
    window.location.hash = '#lan-scan';
    expect(parseHashConversation()).toEqual({ type: 'lan-scan', name: 'lan-scan' });
  });

  it('builds #lan-scan', () => {
    expect(getConversationHash({ type: 'lan-scan', id: 'lan-scan', name: 'Network scan' })).toBe(
      '#lan-scan'
    );
  });
});

describe('wardrive (Tools > Wardrive) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #wardrive as the Map tab and #wardrive/reports as Reports', () => {
    window.location.hash = '#wardrive';
    expect(parseHashConversation()).toEqual({ type: 'wardrive', name: 'map' });
    window.location.hash = '#wardrive/reports';
    expect(parseHashConversation()).toEqual({ type: 'wardrive', name: 'reports' });
  });

  it('opens the right tab for the old #wardrive-map and #wardrive-reports links', () => {
    window.location.hash = '#wardrive-map';
    expect(parseHashConversation()).toEqual({ type: 'wardrive', name: 'map' });
    window.location.hash = '#wardrive-reports';
    expect(parseHashConversation()).toEqual({ type: 'wardrive', name: 'reports' });
  });

  it('parses and builds #wardrive/drivers as the Drivers tab', () => {
    window.location.hash = '#wardrive/drivers';
    expect(parseHashConversation()).toEqual({ type: 'wardrive', name: 'drivers' });
    expect(getConversationHash({ type: 'wardrive', id: 'drivers', name: 'Wardrive' })).toBe(
      '#wardrive/drivers'
    );
  });

  it('builds #wardrive and #wardrive/reports', () => {
    expect(getConversationHash({ type: 'wardrive', id: 'map', name: 'Wardrive' })).toBe(
      '#wardrive'
    );
    expect(getConversationHash({ type: 'wardrive', id: 'reports', name: 'Wardrive' })).toBe(
      '#wardrive/reports'
    );
  });
});

describe('fleet (Tools > Fleet) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #fleet as the list', () => {
    window.location.hash = '#fleet';
    expect(parseHashConversation()).toEqual({ type: 'fleet', name: 'fleet' });
  });

  it('parses #fleet/<id> and #fleet/new as the page of one asset', () => {
    window.location.hash = '#fleet/42';
    expect(parseHashConversation()).toEqual({ type: 'fleet', name: '42' });
    window.location.hash = '#fleet/new';
    expect(parseHashConversation()).toEqual({ type: 'fleet', name: 'new' });
  });

  it('parses #fleet/templates as the config templates page', () => {
    window.location.hash = '#fleet/templates';
    expect(parseHashConversation()).toEqual({ type: 'fleet', name: 'templates' });
    expect(getConversationHash({ type: 'fleet', id: 'templates', name: 'Fleet' })).toBe(
      '#fleet/templates'
    );
  });

  it('parses #fleet/onboard as the onboarding wizard', () => {
    window.location.hash = '#fleet/onboard';
    expect(parseHashConversation()).toEqual({ type: 'fleet', name: 'onboard' });
    expect(getConversationHash({ type: 'fleet', id: 'onboard', name: 'Fleet' })).toBe(
      '#fleet/onboard'
    );
  });

  it('falls back to the list for anything that is not an asset id', () => {
    for (const hash of ['#fleet/', '#fleet/abc', '#fleet/0', '#fleet/1x']) {
      window.location.hash = hash;
      expect(parseHashConversation()).toEqual({ type: 'fleet', name: 'fleet' });
    }
  });

  it('builds the hash of the list and of one asset', () => {
    expect(getConversationHash({ type: 'fleet', id: 'fleet', name: 'Fleet' })).toBe('#fleet');
    expect(getConversationHash({ type: 'fleet', id: '42', name: 'Fleet' })).toBe('#fleet/42');
    expect(getConversationHash({ type: 'fleet', id: 'new', name: 'Fleet' })).toBe('#fleet/new');
  });
});

describe('mentions (Tools > Mentions) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #mentions', () => {
    window.location.hash = '#mentions';
    expect(parseHashConversation()).toEqual({ type: 'mentions', name: 'mentions' });
  });

  it('builds #mentions', () => {
    expect(getConversationHash({ type: 'mentions', id: 'mentions', name: 'Mentions' })).toBe(
      '#mentions'
    );
  });
});

describe('bookmarks (Tools > Bookmarks) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #bookmarks', () => {
    window.location.hash = '#bookmarks';
    expect(parseHashConversation()).toEqual({ type: 'bookmarks', name: 'bookmarks' });
  });

  it('builds #bookmarks', () => {
    expect(getConversationHash({ type: 'bookmarks', id: 'bookmarks', name: 'Bookmarks' })).toBe(
      '#bookmarks'
    );
  });
});

describe('add-contact route', () => {
  const KEY = 'cd'.repeat(32);
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses a valid key and name', () => {
    window.location.hash = `#add-contact?pubkey=${KEY.toUpperCase()}&name=Hill%20Top`;
    expect(parseHashAddContact()).toEqual({ publicKey: KEY, name: 'Hill Top' });
    // Not a conversation route.
    expect(parseHashConversation()).toBeNull();
  });

  it('allows a missing name', () => {
    window.location.hash = `#add-contact?pubkey=${KEY}`;
    expect(parseHashAddContact()).toEqual({ publicKey: KEY, name: '' });
  });

  it('rejects a missing, short or non-hex key', () => {
    for (const pubkey of ['', 'abc', KEY.slice(0, 62), 'z'.repeat(64), `${KEY}00`]) {
      window.location.hash = `#add-contact?pubkey=${pubkey}&name=x`;
      expect(parseHashAddContact()).toBeNull();
    }
    window.location.hash = '#add-contact';
    expect(parseHashAddContact()).toBeNull();
  });

  it('keeps the name as plain text: markup stays literal, control characters go, length is capped', () => {
    expect(parseAddContactQuery(`pubkey=${KEY}&name=${encodeURIComponent('<img src=x>')}`)).toEqual(
      { publicKey: KEY, name: '<img src=x>' }
    );
    expect(parseAddContactQuery(`pubkey=${KEY}&name=a%0Ab%00c`)?.name).toBe('abc');
    const long = 'n'.repeat(ADD_CONTACT_NAME_MAX + 20);
    expect(parseAddContactQuery(`pubkey=${KEY}&name=${long}`)?.name).toHaveLength(
      ADD_CONTACT_NAME_MAX
    );
  });

  it('recognises only the add-contact route', () => {
    expect(isAddContactHash('#add-contact?pubkey=1')).toBe(true);
    expect(isAddContactHash('#add-contact')).toBe(true);
    expect(isAddContactHash('#add-contacts')).toBe(false);
    expect(isAddContactHash('#contact/abc')).toBe(false);
  });

  it('clears the add-contact hash and leaves other hashes alone', () => {
    window.location.hash = `#add-contact?pubkey=${KEY}`;
    clearAddContactHash();
    expect(window.location.hash).toBe('');

    window.location.hash = '#raw';
    clearAddContactHash();
    expect(window.location.hash).toBe('#raw');
  });
});

describe('meshdeck (Tools > MeshDeck) route', () => {
  let originalHash: string;

  beforeEach(() => {
    originalHash = window.location.hash;
  });

  afterEach(() => {
    window.location.hash = originalHash;
  });

  it('parses #meshdeck', () => {
    window.location.hash = '#meshdeck';
    expect(parseHashConversation()).toEqual({ type: 'meshdeck', name: 'meshdeck' });
  });

  it('builds #meshdeck', () => {
    expect(getConversationHash({ type: 'meshdeck', id: 'meshdeck', name: 'MeshDeck' })).toBe(
      '#meshdeck'
    );
  });
});

describe('isUnknownHash', () => {
  afterEach(() => {
    window.history.replaceState(null, '', window.location.pathname);
  });

  const check = (hash: string) => {
    window.history.replaceState(null, '', hash || window.location.pathname);
    return isUnknownHash();
  };

  it.each([
    '',
    '#raw',
    '#map',
    '#map/focus/abcd',
    '#dashboard/some-id',
    '#wardrive/reports',
    '#fleet/3',
    // A channel or contact that does not exist (yet) is the router's own
    // "not found" case, not an unknown page.
    '#channel/nope',
    '#contact/Someone',
    '#settings/radio',
    '#settings/handy-info',
    '#add-contact?pubkey=abc',
    // The skip link.
    '#main-content',
  ])('accepts %s', (hash) => {
    expect(check(hash)).toBe(false);
  });

  it.each(['#nonsense-xyz', '#guide', '#spam', '#registry', '#settings/nope', '#channel/'])(
    'rejects %s',
    (hash) => {
      expect(check(hash)).toBe(true);
    }
  );
});
