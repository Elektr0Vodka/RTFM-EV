import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  addFromCatalog,
  addManualChannel,
  addMissingFromSync,
  addableRegistryChannelNames,
  applyChannelStats,
  loadRegistry,
  mergeImport,
  recordFinderDiscovery,
  recordMention,
  saveRegistry,
  seedFromRadioChannels,
  toProjectAFormat,
  updateChannel,
} from '../lib/channelManager';
import type { RegistryChannel } from '../lib/channelManager';

// channelManager reads/writes localStorage - provide a clean stub
const store: Record<string, string> = {};
beforeEach(() => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation((k) => store[k] ?? null);
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation((k, v) => {
    store[k] = v;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  for (const k of Object.keys(store)) delete store[k];
});

const existingChannel: RegistryChannel = {
  channel: '#amsterdam',
  category: 'city',
  subcategory: '',
  region: 'Noord-Holland',
  language: ['NL'],
  status: 'active',
  verified: true,
  recommended: false,
  alias_of: null,
  notes: '',
  tags: [],
  scopes: [],
  country: 'NL',
  firstSeen: '2024-01-01T00:00:00.000Z',
  lastHeard: '2024-06-01T00:00:00.000Z',
  added: '2024-01-01',
  packets: 42,
  source: 'finder',
};

describe('addMissingFromSync', () => {
  it('adds channels that are not in the existing registry', () => {
    const incoming = [
      { name: '#denhaag', key: '84eed36f62c7b22527dbf8883585ad14' },
      { name: '#amsterdam', key: 'd768f5a0aa65f8c54e4ea521bd49eb4f' },
    ];
    const { result, added } = addMissingFromSync(incoming, [existingChannel]);

    expect(added).toBe(1);
    expect(result).toHaveLength(2);
    const newEntry = result.find((c) => c.channel === '#denhaag');
    expect(newEntry).toBeDefined();
    expect(newEntry!.source).toBe('imported');
  });

  it('never modifies an existing entry', () => {
    const incoming = [{ name: '#amsterdam', key: 'd768f5a0aa65f8c54e4ea521bd49eb4f' }];
    const { result, added } = addMissingFromSync(incoming, [existingChannel]);

    expect(added).toBe(0);
    expect(result).toHaveLength(1);
    // Original entry is untouched
    const entry = result.find((c) => c.channel === '#amsterdam')!;
    expect(entry.packets).toBe(42);
    expect(entry.source).toBe('finder');
    expect(entry.category).toBe('city');
  });

  it('adds a channel whose name differs only in capitals', () => {
    const incoming = [{ name: '#Amsterdam', key: 'abc' }];
    const { result, added } = addMissingFromSync(incoming, [existingChannel]);
    expect(added).toBe(1);
    expect(result.map((e) => e.channel)).toEqual(['#amsterdam', '#Amsterdam']);
    expect(result[0]).toEqual(existingChannel);
  });

  it('normalises names that are missing the # prefix', () => {
    const incoming = [{ name: 'rotterdam', key: 'e3f3ad25' }];
    const { result, added } = addMissingFromSync(incoming, []);
    expect(added).toBe(1);
    expect(result[0].channel).toBe('#rotterdam');
  });

  it('returns empty result for empty input', () => {
    const { result, added } = addMissingFromSync([], [existingChannel]);
    expect(added).toBe(0);
    expect(result).toHaveLength(1);
  });

  it('new entry has firstSeen null, lastHeard null, packets 0', () => {
    const incoming = [{ name: '#test', key: 'abc123' }];
    const { result } = addMissingFromSync(incoming, []);
    expect(result[0].firstSeen).toBeNull();
    expect(result[0].lastHeard).toBeNull();
    expect(result[0].packets).toBe(0);
  });
});

const makeEntry = (over: Partial<RegistryChannel>): RegistryChannel => ({
  ...existingChannel,
  ...over,
});

describe('addableRegistryChannelNames', () => {
  it('returns hashtag channel names in input order', () => {
    const entries = [makeEntry({ channel: '#denhaag' }), makeEntry({ channel: '#amsterdam' })];
    expect(addableRegistryChannelNames(entries)).toEqual(['#denhaag', '#amsterdam']);
  });

  it('excludes entries flagged private', () => {
    const entries = [
      makeEntry({ channel: '#public-one' }),
      makeEntry({ channel: '#secret', private: true }),
    ];
    expect(addableRegistryChannelNames(entries)).toEqual(['#public-one']);
  });

  it('excludes non-hashtag entries (e.g. a radio-seeded "Public" channel)', () => {
    const entries = [
      makeEntry({ channel: 'Public', source: 'radio' }),
      makeEntry({ channel: '#amsterdam' }),
    ];
    expect(addableRegistryChannelNames(entries)).toEqual(['#amsterdam']);
  });

  it('returns an empty list for empty input', () => {
    expect(addableRegistryChannelNames([])).toEqual([]);
  });
});

describe('recordMention', () => {
  it('adds an unknown mention as source "mention" with no activity metadata', () => {
    const { result, added } = recordMention('#saarland', []);
    expect(added).toBe(true);
    expect(result).toHaveLength(1);
    const e = result[0];
    expect(e.channel).toBe('#saarland');
    expect(e.source).toBe('mention');
    expect(e.firstSeen).toBeNull();
    expect(e.lastHeard).toBeNull();
    expect(e.packets).toBe(0);
  });

  it('normalises a missing leading # and compares the name exactly', () => {
    const existing: RegistryChannel[] = recordMention('#Saarland', []).result;
    expect(recordMention('Saarland', existing).added).toBe(false);
    const { result, added } = recordMention('saarland', existing);
    expect(added).toBe(true);
    expect(result.map((e) => e.channel)).toEqual(['#Saarland', '#saarland']);
  });

  it('never mutates an existing entry', () => {
    const existing = recordMention('#a', []).result.map((e) => ({ ...e, notes: 'keep' }));
    const { result, added } = recordMention('#a', existing);
    expect(added).toBe(false);
    expect(result[0].notes).toBe('keep');
  });
});

describe('#Test and #test side by side', () => {
  const twins = [
    makeEntry({ channel: '#test', notes: 'lower', packets: 1, lastHeard: null }),
    makeEntry({ channel: '#Test', notes: 'capital', packets: 2, lastHeard: null }),
  ];
  const names = (entries: RegistryChannel[]) => entries.map((e) => e.channel);

  it('the finder counts the one it found and adds the other', () => {
    const counted = recordFinderDiscovery('#Test', twins);
    expect(counted.map((e) => e.packets)).toEqual([1, 3]);
    expect(names(recordFinderDiscovery('#TEST', twins))).toEqual(['#test', '#Test', '#TEST']);
  });

  it('adding by hand and editing touch one of them', () => {
    expect(names(addManualChannel('#Test', { notes: 'x' }, [twins[0]]))).toEqual([
      '#test',
      '#Test',
    ]);
    expect(updateChannel('#test', { notes: 'new' }, twins).map((e) => e.notes)).toEqual([
      'new',
      'capital',
    ]);
  });

  it('an import updates each from its own row', () => {
    const { result, added, updated } = mergeImport(
      [
        { channel: '#Test', packets: 10 },
        { channel: '#TEST', packets: 5 },
      ],
      twins
    );
    expect([added, updated]).toEqual([1, 1]);
    expect(result.map((e) => [e.channel, e.packets])).toEqual([
      ['#test', 1],
      ['#Test', 12],
      ['#TEST', 5],
    ]);
  });

  it('a sync, the catalog and the channel list each add the missing one', () => {
    const upper = { name: '#Test', key: 'AA' };
    expect(names(addMissingFromSync([upper], [twins[0]]).result)).toEqual(['#test', '#Test']);
    expect(names(seedFromRadioChannels([upper], [twins[0]]).result)).toEqual(['#test', '#Test']);
    const pick = { name: '#Test', description: 'Test', hashtag: true };
    expect(names(addFromCatalog([pick], '', [twins[0]]).result)).toEqual(['#test', '#Test']);
    expect(addFromCatalog([pick], '', twins).added).toBe(0);
  });

  it('statistics and the export use the key of each', () => {
    const { result } = applyChannelStats(
      {
        AA: { count: 7, first_at: 100, last_at: 200 },
        BB: { count: 9, first_at: 100, last_at: 200 },
      },
      new Map([
        ['BB', '#Test'],
        ['AA', '#test'],
      ]),
      twins
    );
    expect(result.map((e) => e.packets)).toEqual([7, 9]);

    const rows = toProjectAFormat(
      twins,
      new Map([
        ['#test', 'AA'],
        ['#Test', 'BB'],
      ])
    );
    expect(rows.map((r) => r.channel_hash)).toEqual(['AA', 'BB']);
  });

  it('bare Public is the built-in channel, #Public an ordinary one', () => {
    const { result } = addMissingFromSync(
      [
        { name: 'public', key: 'x' },
        { name: '#Public', key: 'y' },
        { name: '#public', key: 'z' },
      ],
      [makeEntry({ channel: 'Public', source: 'radio' })]
    );
    expect(names(result)).toEqual(['Public', '#Public', '#public']);
    expect(addableRegistryChannelNames(result)).toEqual(['#Public', '#public']);
  });
});

describe('a registry saved by an earlier version', () => {
  it('loads and stays as it was, also where capitals were merged before', () => {
    const saved = [
      makeEntry({ channel: '#Amsterdam', notes: 'typed with a capital', source: 'manual' }),
      makeEntry({ channel: '#den haag', packets: 3 }),
      makeEntry({ channel: 'Public', source: 'radio' }),
      makeEntry({ channel: '#Public', source: 'imported' }),
    ];
    store['meshcore-channel-registry'] = JSON.stringify(saved);
    const loaded = loadRegistry();
    expect(loaded).toEqual(saved);

    // The list the app has: "#amsterdam" is another channel, so it is added beside.
    const { result, added } = seedFromRadioChannels(
      [
        { name: '#amsterdam', key: 'AA', is_hashtag: true },
        { name: 'Public', key: 'BB', is_hashtag: false },
      ],
      loaded
    );
    expect(added).toBe(1);
    expect(result.slice(0, saved.length)).toEqual(saved);
    expect(result[saved.length].channel).toBe('#amsterdam');
    saveRegistry(result);
    expect(loadRegistry()).toHaveLength(5);
  });
});
