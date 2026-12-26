import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import {
  addSharedChannel,
  findNameClash,
  findNameClashes,
  buildChannelShareLink,
  channelShareName,
  parseChannelShareLink,
} from '../utils/channelShare';
import { PUBLIC_CHANNEL_KEY } from '../utils/publicChannel';
import type { Channel } from '../types';

vi.mock('../api', () => ({
  api: {
    getChannels: vi.fn(),
    createChannel: vi.fn(),
    setChannelFloodScopeOverride: vi.fn(),
  },
}));

const PRIVATE_KEY = '00112233445566778899AABBCCDDEEFF';
// First 16 bytes of SHA-256("#test").
const HASHTAG_KEY = '9CD8FCF22A47333B591D96A2B848B73F';

function channel(overrides: Partial<Channel>): Channel {
  return {
    key: PRIVATE_KEY,
    name: 'Team',
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
    ...overrides,
  };
}

describe('channel share links', () => {
  it('builds the documented form for the Public channel', () => {
    expect(buildChannelShareLink(channel({ name: 'Public', key: PUBLIC_CHANNEL_KEY }))).toBe(
      'meshcore://channel/add?name=Public&secret=8b3387e9c5cdea6ac9e5edbaa115cd72'
    );
  });

  it.each([
    ['public', channel({ name: 'Public', key: PUBLIC_CHANNEL_KEY }), 'Public'],
    ['hashtag', channel({ name: '#test', key: HASHTAG_KEY, is_hashtag: true }), '#test'],
    ['hashtag stored bare', channel({ name: 'test', key: HASHTAG_KEY, is_hashtag: true }), '#test'],
    ['private', channel({ name: 'Ops & co + 50% é' }), 'Ops & co + 50% é'],
  ])('round-trips a %s channel', (_label, source, name) => {
    expect(channelShareName(source)).toBe(name);
    expect(parseChannelShareLink(buildChannelShareLink(source))).toEqual({
      name,
      key: source.key,
      regionScope: null,
    });
  });

  it('carries a region scope, but not an unscoped override', () => {
    const scoped = buildChannelShareLink(channel({ flood_scope_override: '#nl' }));
    expect(scoped).toContain('&region_scope=nl');
    expect(parseChannelShareLink(scoped)?.regionScope).toBe('nl');
    expect(buildChannelShareLink(channel({ flood_scope_override: '*' }))).not.toContain('region');
  });

  it('reads a form-encoded space, an upper-case scheme and surrounding space', () => {
    expect(
      parseChannelShareLink(` MeshCore://channel/add?name=My+Team&secret=${PRIVATE_KEY} `)
    ).toMatchObject({ name: 'My Team', key: PRIVATE_KEY });
  });

  it.each([
    'meshcore://11007e7662ab',
    'meshcore://contact/add?name=a&public_key=00&type=1',
    'meshcore://channel/add?name=Team',
    `meshcore://channel/add?secret=${PRIVATE_KEY}`,
    'meshcore://channel/add?name=Team&secret=1234',
    `meshcore://channel/add?name=${'x'.repeat(33)}&secret=${PRIVATE_KEY}`,
    `meshcore://channel/add?name=a%0Ab&secret=${PRIVATE_KEY}`,
    `https://example.test/channel/add?name=a&secret=${PRIVATE_KEY}`,
  ])('rejects %s', (text) => {
    expect(parseChannelShareLink(text)).toBeNull();
  });

  it.each([
    ['a zero-width space', 'Te%E2%80%8Bam'],
    ['a right-to-left override', '%E2%80%AETeam'],
    ['a soft hyphen', 'Te%C2%ADam'],
    ['a blank letter', 'Team%E3%85%A4'],
    ['a byte order mark', 'Te%EF%BB%BFam'],
    ['a variation selector', 'Team%EF%B8%8F'],
    ['a combining grapheme joiner', 'Te%CD%8Fam'],
  ])('reads a name with %s as the name that is seen', (_what, encoded) => {
    expect(
      parseChannelShareLink(`meshcore://channel/add?name=${encoded}&secret=${PRIVATE_KEY}`)?.name
    ).toBe('Team');
  });

  it('is no link when nothing of the name can be seen', () => {
    expect(
      parseChannelShareLink(`meshcore://channel/add?name=%E2%80%8B&secret=${PRIVATE_KEY}`)
    ).toBeNull();
  });

  it('keeps a joined emoji and a joiner between letters of a script that needs it apart', () => {
    const family = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}';
    const link = `meshcore://channel/add?name=${encodeURIComponent(family)}&secret=${PRIVATE_KEY}`;
    expect(parseChannelShareLink(link)?.name).toBe(family);
    // A link this app builds reads back.
    const built = buildChannelShareLink({
      name: `Team ${family}`,
      key: PRIVATE_KEY,
      is_hashtag: false,
      flood_scope_override: null,
    });
    expect(parseChannelShareLink(built)?.name).toBe(`Team ${family}`);
  });

  it('still reads names with accents, other alphabets and plain emoji', () => {
    for (const name of ['Zürich', 'Команда', '山田', 'Team 📡']) {
      const link = `meshcore://channel/add?name=${encodeURIComponent(name)}&secret=${PRIVATE_KEY}`;
      expect(parseChannelShareLink(link)?.name).toBe(name);
    }
  });
});

describe('findNameClash', () => {
  const share = { name: 'Team', key: PRIVATE_KEY, regionScope: null };

  it('finds a channel of that name with another key, whatever the case or a leading #', () => {
    for (const name of ['Team', 'team', ' TEAM ', '#team']) {
      expect(findNameClash(share, [{ name, key: 'AB'.repeat(16) }])?.name).toBe(name);
    }
  });

  it('finds it however the name in the link is written', () => {
    const have = [{ name: 'Public', key: 'AB'.repeat(16) }];
    for (const name of [
      'Public\ufe0f',
      'Pub\u034flic',
      'Pu\u180bblic',
      '\uff30ublic',
      'Public\u{e0100}',
    ]) {
      expect(findNameClash({ name, key: PRIVATE_KEY, regionScope: null }, have)?.name).toBe(
        'Public'
      );
    }
  });

  it('is silent for another name and for the same key', () => {
    expect(findNameClash(share, [{ name: 'Teams', key: 'AB'.repeat(16) }])).toBeNull();
    expect(findNameClash(share, [{ name: 'Team', key: PRIVATE_KEY.toLowerCase() }])).toBeNull();
    expect(findNameClash(share, [])).toBeNull();
  });
});

describe('findNameClashes', () => {
  const have = [
    { name: 'Team', key: 'AB'.repeat(16) },
    { name: '#ops', key: 'CD'.repeat(16) },
  ];

  it('names the channels the user has under the same name with another key', () => {
    const picks = [
      { name: 'team\u200b', key: PRIVATE_KEY },
      { name: 'Ops', key: PRIVATE_KEY },
      { name: 'New', key: PRIVATE_KEY },
      { name: 'Team', key: 'ab'.repeat(16) }, // the same channel
    ];
    expect(findNameClashes(picks, have)).toEqual(['Team', '#ops']);
  });

  it('names what two entries of the list itself share', () => {
    const picks = [
      { name: 'Fresh', key: PRIVATE_KEY },
      { name: 'fresh\u200b', key: 'EE'.repeat(16) },
      { name: 'Fresh', key: PRIVATE_KEY.toLowerCase() }, // the same entry again
      { name: 'Team', key: PRIVATE_KEY },
    ];
    expect(findNameClashes(picks, have)).toEqual(['Team', 'Fresh']);
  });

  it('is empty when nothing clashes', () => {
    expect(findNameClashes([{ name: 'New', key: PRIVATE_KEY }], have)).toEqual([]);
    expect(findNameClashes([], have)).toEqual([]);
  });
});

describe('addSharedChannel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getChannels).mockResolvedValue([]);
    vi.mocked(api.createChannel).mockImplementation(async (name, key) =>
      channel({ name, key: key ?? HASHTAG_KEY })
    );
  });

  it('leaves a channel with the same key alone', async () => {
    const existing = channel({ name: 'Mine' });
    vi.mocked(api.getChannels).mockResolvedValue([existing]);

    const result = await addSharedChannel({ name: 'Theirs', key: PRIVATE_KEY, regionScope: 'nl' });

    expect(result).toEqual({ channel: existing, added: false });
    expect(api.createChannel).not.toHaveBeenCalled();
    expect(api.setChannelFloodScopeOverride).not.toHaveBeenCalled();
  });

  it('creates a private channel with the key from the link', async () => {
    await addSharedChannel({ name: 'Team', key: PRIVATE_KEY, regionScope: null });

    expect(api.createChannel).toHaveBeenCalledWith('Team', PRIVATE_KEY);
    expect(api.setChannelFloodScopeOverride).not.toHaveBeenCalled();
  });

  it('creates a hashtag channel whose key matches its name', async () => {
    await addSharedChannel({ name: '#test', key: HASHTAG_KEY, regionScope: 'nl' });

    expect(api.createChannel).toHaveBeenCalledWith('#test', HASHTAG_KEY);
    expect(api.setChannelFloodScopeOverride).toHaveBeenCalledWith(HASHTAG_KEY, 'nl');
  });

  it('refuses a # name with another key, which the server would replace', async () => {
    await expect(
      addSharedChannel({ name: '#test', key: PRIVATE_KEY, regionScope: null })
    ).rejects.toThrow('hashtag-key-mismatch');
    expect(api.createChannel).not.toHaveBeenCalled();
  });

  it('adds no second channel of a name the user has, unless that was confirmed', async () => {
    vi.mocked(api.getChannels).mockResolvedValue([channel({ name: 'team', key: 'AB'.repeat(16) })]);
    const share = { name: 'Team', key: PRIVATE_KEY, regionScope: null };

    await expect(addSharedChannel(share)).rejects.toThrow('name-clash');
    expect(api.createChannel).not.toHaveBeenCalled();

    await addSharedChannel(share, { allowNameClash: true });
    expect(api.createChannel).toHaveBeenCalledWith('Team', PRIVATE_KEY);
  });

  it('adds nothing when the channels cannot be read', async () => {
    vi.mocked(api.getChannels).mockRejectedValue(new Error('offline'));

    await expect(
      addSharedChannel({ name: 'Team', key: PRIVATE_KEY, regionScope: null })
    ).rejects.toThrow('offline');
    expect(api.createChannel).not.toHaveBeenCalled();
  });

  it.each([
    ['a zero-width non-joiner', '#\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'],
    ['a zero-width joiner', '#\u0dc1\u0dca\u200d\u0dbb\u0dd3'],
    ['a decomposed letter', '#zu\u0308rich'],
  ])('reads back the link it makes for a # channel with %s', async (_what, name) => {
    const { deriveKeyFromRoomName } = await import('meshcore-hashtag-cracker');
    const key = deriveKeyFromRoomName(name).toUpperCase();
    const link = buildChannelShareLink(
      channel({ name, key, is_hashtag: true, flood_scope_override: null })
    );
    const share = parseChannelShareLink(link);
    expect(share).not.toBeNull();

    await addSharedChannel(share!);

    // Created under the exact name: the key of a # channel comes from it.
    expect(api.createChannel).toHaveBeenCalledWith(name, key);
  });

  it('stores the Public channel under its own name', async () => {
    await addSharedChannel({ name: 'public chat', key: PUBLIC_CHANNEL_KEY, regionScope: null });

    expect(api.createChannel).toHaveBeenCalledWith('Public', PUBLIC_CHANNEL_KEY);
  });
});
