import { describe, expect, it } from 'vitest';

import en from '../i18n/locales/en.json';
import type { TFn } from '../i18n';
import type { Channel, Contact, ContactGroup, ConversationPreview } from '../types';
import {
  buildChatListEntries,
  buildChatListPills,
  matchesChatListFilter,
  matchesChatListQuery,
  resolveChatListFilter,
  sortChatListEntries,
  type ChatListEntry,
} from '../utils/chatListRows';
import {
  buildChatPreviewLine,
  formatChatListTime,
  previewPlainText,
} from '../utils/chatPreviewText';

const t = ((key: string, params?: Record<string, unknown>) => {
  const entry = (en as Record<string, unknown>)[key];
  const text =
    typeof entry === 'string'
      ? entry
      : (entry as Record<string, string>)[params?.count === 1 ? 'one' : 'other'];
  return text.replace(/\{(\w+)\}/g, (_, name) => String(params?.[name] ?? ''));
}) as unknown as TFn;

function contact(key: string, name: string, extra: Partial<Contact> = {}): Contact {
  return {
    public_key: key,
    name,
    type: 1,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: 100,
    lat: null,
    lon: null,
    last_seen: 100,
    on_radio: false,
    favorite: false,
    last_contacted: null,
    last_read_at: null,
    first_seen: 1,
    ...extra,
  } as Contact;
}

function channel(key: string, name: string, extra: Partial<Channel> = {}): Channel {
  return {
    key,
    name,
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
    ...extra,
  } as Channel;
}

const ALICE = 'aa'.repeat(32);
const BOB = 'bb'.repeat(32);
const CAROL = 'cc'.repeat(32);
const PUBLIC = 'A1'.repeat(16);
const TEST = 'B2'.repeat(16);

function entries(): ChatListEntry[] {
  return buildChatListEntries({
    contacts: [
      contact(ALICE, 'Alice', { nickname: 'Ali' }),
      contact(BOB, 'Bob', { favorite: true }),
      contact(CAROL, 'Carol', { last_seen: 500 }),
      contact('dd'.repeat(32), 'Blocked'),
    ],
    channels: [channel(PUBLIC, 'Public'), channel(TEST, '#test', { muted: true })],
    lastMessageTimes: {
      [`contact-${ALICE}`]: 300,
      [`channel-${PUBLIC}`]: 400,
      [`channel-${TEST}`]: 450,
    },
    unreadCounts: { [`contact-${ALICE}`]: 2, [`channel-${TEST}`]: 5, [`channel-${PUBLIC}`]: 1 },
    mentions: { [`channel-${PUBLIC}`]: true },
    blockedKeys: ['dd'.repeat(32)],
    blockedNames: [],
  });
}

describe('chat list entries', () => {
  it('lists channels and contacts, leaves blocked contacts out, mutes counts', () => {
    const list = entries();
    expect(list.map((e) => e.name)).toEqual(['Public', '#test', 'Ali', 'Bob', 'Carol']);
    const muted = list.find((e) => e.id === TEST)!;
    expect(muted.unreadCount).toBe(0);
    expect(muted.muted).toBe(true);
    // A DM is red whenever it is unread; a channel only on a mention.
    expect(list.find((e) => e.id === ALICE)!.highlight).toBe(true);
    expect(list.find((e) => e.id === PUBLIC)!.highlight).toBe(true);
  });

  it('leaves out a contact whose blocked name has nothing visible in it', () => {
    const list = buildChatListEntries({
      contacts: [contact(ALICE, '\u2800'), contact(BOB, 'Bob')],
      channels: [],
      lastMessageTimes: {},
      unreadCounts: {},
      mentions: {},
      blockedKeys: [],
      blockedNames: ['\u2800'],
    });
    expect(list.map((e) => e.name)).toEqual(['Bob']);
  });

  it('sorts favorites first, then newest message, then contacts by last heard', () => {
    const sorted = sortChatListEntries(entries(), 'recent').map((e) => e.name);
    expect(sorted).toEqual(['Bob', '#test', 'Public', 'Ali', 'Carol']);
  });

  it('sorts by name with favorites still first', () => {
    const sorted = sortChatListEntries(entries(), 'name').map((e) => e.name);
    expect(sorted).toEqual(['Bob', '#test', 'Ali', 'Carol', 'Public']);
  });

  it('filters by kind, favorites and contact group', () => {
    const groups: ContactGroup[] = [
      { id: 'g1', name: 'Team', contact_keys: [CAROL], channel_keys: [PUBLIC] },
    ];
    const list = entries();
    const names = (filter: string) =>
      list.filter((e) => matchesChatListFilter(e, filter, groups)).map((e) => e.name);
    expect(names('channels')).toEqual(['Public', '#test']);
    expect(names('contacts')).toEqual(['Ali', 'Bob', 'Carol']);
    expect(names('favorites')).toEqual(['Bob']);
    expect(names('group:g1')).toEqual(['Public', 'Carol']);
    expect(resolveChatListFilter('group:gone', groups)).toBe('all');
    expect(resolveChatListFilter('group:g1', groups)).toBe('group:g1');
  });

  it('searches name, nickname and key prefix', () => {
    const list = entries();
    const find = (q: string) => list.filter((e) => matchesChatListQuery(e, q)).map((e) => e.name);
    expect(find('ali')).toEqual(['Ali']);
    expect(find('alice')).toEqual(['Ali']);
    expect(find('bbbb')).toEqual(['Bob']);
    expect(find('a1a1')).toEqual(['Public']);
    expect(find('pub')).toEqual(['Public']);
  });

  it('gives each pill a count and an unread dot', () => {
    const pills = buildChatListPills(entries(), [], {
      all: 'All',
      channels: 'Channels',
      contacts: 'Contacts',
      favorites: 'Favorites',
    });
    expect(pills.map((p) => [p.value, p.count, p.unread])).toEqual([
      ['all', 5, 'mention'],
      ['channels', 2, 'mention'],
      ['contacts', 3, 'mention'],
      ['favorites', 1, 'none'],
    ]);
  });
});

function preview(extra: Partial<ConversationPreview>): ConversationPreview {
  return {
    message_id: 1,
    text: '',
    sender_name: null,
    outgoing: false,
    received_at: 100,
    ...extra,
  };
}

describe('chat preview line', () => {
  it('takes the sender off a channel message', () => {
    expect(
      buildChatPreviewLine(
        preview({ text: 'Ann: hello there', sender_name: 'Ann' }),
        'channel',
        'Public',
        t
      )
    ).toEqual({ sender: 'Ann', text: 'hello there', own: false });
    // Stored without sender_name: the prefix still names the sender.
    expect(buildChatPreviewLine(preview({ text: 'Bob: hi' }), 'channel', 'Public', t)).toEqual({
      sender: 'Bob',
      text: 'hi',
      own: false,
    });
  });

  it('marks your own message and names nobody in a DM', () => {
    expect(
      buildChatPreviewLine(
        preview({ text: 'Me: sent it', sender_name: 'Me', outgoing: true }),
        'channel',
        'Public',
        t
      )
    ).toEqual({ sender: null, text: 'sent it', own: true });
    expect(buildChatPreviewLine(preview({ text: 'hey' }), 'contact', 'Alice', t)).toEqual({
      sender: null,
      text: 'hey',
      own: false,
    });
    // A room server post names its author.
    expect(
      buildChatPreviewLine(preview({ text: 'post', sender_name: 'Dan' }), 'contact', 'Room', t)
        .sender
    ).toBe('Dan');
  });

  it('shows markup, mentions and quote replies as plain text', () => {
    expect(previewPlainText('@[Ann] **bold** and _it_\nnext line')).toBe(
      '@Ann bold and it next line'
    );
    expect(previewPlainText('@[Ann] >hello th...\nmy answer')).toBe('my answer');
    expect(previewPlainText('fire 🔥 emoji')).toBe('fire 🔥 emoji');
  });

  it('summarises reactions and GIFs', () => {
    const reaction = buildChatPreviewLine(
      preview({ text: 'Ann: r:1a2b:00', sender_name: 'Ann' }),
      'channel',
      'Public',
      t
    );
    expect(reaction.text).toMatch(/^Reacted /);
    expect(buildChatPreviewLine(preview({ text: 'g:abc123' }), 'contact', 'A', t).text).toBe('GIF');
  });
});

describe('chat list time', () => {
  const now = Date.UTC(2026, 11, 11, 12, 0, 0);
  const s = now / 1000;
  it('counts minutes and hours, then dates', () => {
    expect(formatChatListTime(s - 10, now, t)).toBe('now');
    expect(formatChatListTime(s - 5 * 60, now, t)).toBe('5m');
    expect(formatChatListTime(s - 3 * 3600, now, t)).toBe('3h');
    expect(formatChatListTime(s - 2 * 86400, now, t)).toMatch(/^[A-Z][a-z]{2}$/);
    expect(formatChatListTime(s - 30 * 86400, now, t)).toMatch(/Nov/);
    expect(formatChatListTime(s - 400 * 86400, now, t)).toMatch(/25/);
  });
});
