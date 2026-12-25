/**
 * Tests for useUnreadCounts hook.
 *
 * Focuses on the fix for stale server-side unreads overwriting local state
 * when the user is viewing a conversation (e.g. after WS reconnect or
 * contact/channel count change triggers a server re-fetch).
 */

import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { useUnreadCounts } from '../hooks/useUnreadCounts';
import type { Channel, Contact, Conversation, Message, UnreadCounts } from '../types';
import { getStateKey } from '../utils/conversationState';

// Mock api module
vi.mock('../api', () => ({
  api: {
    getUnreads: vi.fn(),
    markChannelRead: vi.fn().mockResolvedValue({ status: 'ok', key: '' }),
    markContactRead: vi.fn().mockResolvedValue({ status: 'ok', public_key: '' }),
    markAllRead: vi.fn().mockResolvedValue({ status: 'ok' }),
    markChannelUnread: vi
      .fn()
      .mockResolvedValue({ status: 'ok', key: '', message_id: 0, last_read_at: 0 }),
    markContactUnread: vi
      .fn()
      .mockResolvedValue({ status: 'ok', public_key: '', message_id: 0, last_read_at: 0 }),
  },
}));

// Mock prefetch - takePrefetchOrFetch calls the fetcher directly
vi.mock('../prefetch', () => ({
  takePrefetchOrFetch: vi.fn((_key: string, fetcher: () => Promise<unknown>) => fetcher()),
}));

function makeChannel(key: string, name: string): Channel {
  return {
    key,
    name,
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
  };
}

function makeContact(pubkey: string): Contact {
  return {
    public_key: pubkey,
    name: `Contact-${pubkey.slice(0, 6)}`,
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
  };
}

function makeMessage(overrides: Partial<Message> = {}): Message {
  return {
    id: 1,
    type: 'PRIV',
    conversation_key: CONTACT_KEY,
    text: 'hello',
    sender_timestamp: 1700000000,
    received_at: 1700000001,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: null,
    ...overrides,
  };
}

const CHANNEL_KEY = 'AABB00112233445566778899AABBCCDD';
const CONTACT_KEY = '00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff';

// Get typed references to the mocked api functions
async function getMockedApi() {
  const { api } = await import('../api');
  return {
    getUnreads: vi.mocked(api.getUnreads),
    markChannelRead: vi.mocked(api.markChannelRead),
    markContactRead: vi.mocked(api.markContactRead),
    markAllRead: vi.mocked(api.markAllRead),
    markChannelUnread: vi.mocked(api.markChannelUnread),
    markContactUnread: vi.mocked(api.markContactUnread),
  };
}

describe('useUnreadCounts', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const mocks = await getMockedApi();
    // Re-establish default resolvers (clearAllMocks wipes them)
    mocks.getUnreads.mockResolvedValue({
      counts: {},
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });
    mocks.markChannelRead.mockResolvedValue({ status: 'ok', key: '' });
    mocks.markContactRead.mockResolvedValue({ status: 'ok', public_key: '' });
    mocks.markAllRead.mockResolvedValue({ status: 'ok', timestamp: 0 });
    mocks.markChannelUnread.mockResolvedValue({
      status: 'ok',
      key: '',
      message_id: 0,
      last_read_at: 0,
    });
    mocks.markContactUnread.mockResolvedValue({
      status: 'ok',
      public_key: '',
      message_id: 0,
      last_read_at: 0,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function renderWith({
    channels = [] as Channel[],
    contacts = [] as Contact[],
    activeConversation = null as Conversation | null,
  } = {}) {
    return renderHook(
      ({ channels: ch, contacts: ct, activeConversation: ac }) => useUnreadCounts(ch, ct, ac),
      { initialProps: { channels, contacts, activeConversation } }
    );
  }

  it('counts a message as unread when its open chat is hidden behind another viewpoint', async () => {
    const mocks = await getMockedApi();
    const channels = [makeChannel(CHANNEL_KEY, 'Test')];
    const open: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Test' };
    const { result } = renderHook(() => useUnreadCounts(channels, [], open, true));
    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });
    act(() =>
      result.current.recordMessageEvent({
        msg: makeMessage({ id: 9, type: 'CHAN', conversation_key: CHANNEL_KEY }),
        activeConversation: true,
        isNewMessage: true,
      })
    );
    expect(result.current.unreadCounts[`channel-${CHANNEL_KEY}`]).toBe(1);
    expect(mocks.markChannelRead).not.toHaveBeenCalled();
  });

  it('filters out active channel conversation from server unreads', async () => {
    const mocks = await getMockedApi();
    const channels = [makeChannel(CHANNEL_KEY, 'Test')];

    // Server reports 5 unreads for the channel we're viewing
    mocks.getUnreads.mockResolvedValue({
      counts: { [`channel-${CHANNEL_KEY}`]: 5 },
      mentions: { [`channel-${CHANNEL_KEY}`]: true },
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: { [`channel-${CHANNEL_KEY}`]: 1234 },
    });

    const activeConv: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Test' };
    const { result } = renderWith({ channels, activeConversation: activeConv });

    // Wait for the initial fetch + apply
    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    // The active conversation should NOT have unreads
    expect(result.current.unreadCounts[`channel-${CHANNEL_KEY}`]).toBeUndefined();
    expect(result.current.mentions[`channel-${CHANNEL_KEY}`]).toBeUndefined();
    expect(result.current.unreadLastReadAts[`channel-${CHANNEL_KEY}`]).toBe(1234);
  });

  it('filters out active contact conversation from server unreads', async () => {
    const mocks = await getMockedApi();
    const contacts = [makeContact(CONTACT_KEY)];

    mocks.getUnreads.mockResolvedValue({
      counts: { [`contact-${CONTACT_KEY}`]: 3 },
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: { [`contact-${CONTACT_KEY}`]: 2345 },
    });

    const activeConv: Conversation = { type: 'contact', id: CONTACT_KEY, name: 'Test' };
    const { result } = renderWith({ contacts, activeConversation: activeConv });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    expect(result.current.unreadCounts[`contact-${CONTACT_KEY}`]).toBeUndefined();
    expect(result.current.unreadLastReadAts[`contact-${CONTACT_KEY}`]).toBe(2345);
  });

  it('preserves unreads for non-active conversations', async () => {
    const mocks = await getMockedApi();
    const otherKey = 'FFEEDDCCBBAA99887766554433221100';
    const channels = [makeChannel(CHANNEL_KEY, 'Active'), makeChannel(otherKey, 'Other')];

    mocks.getUnreads.mockResolvedValue({
      counts: {
        [`channel-${CHANNEL_KEY}`]: 5,
        [`channel-${otherKey}`]: 2,
      },
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    const activeConv: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Active' };
    const { result } = renderWith({ channels, activeConversation: activeConv });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    // Active channel filtered out, other channel preserved
    expect(result.current.unreadCounts[`channel-${CHANNEL_KEY}`]).toBeUndefined();
    expect(result.current.unreadCounts[`channel-${otherKey}`]).toBe(2);
  });

  it('calls mark-read API for active channel after fetching unreads', async () => {
    const mocks = await getMockedApi();
    const channels = [makeChannel(CHANNEL_KEY, 'Test')];
    const activeConv: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Test' };

    renderWith({ channels, activeConversation: activeConv });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.markChannelRead).toHaveBeenCalledWith(CHANNEL_KEY));
    });
  });

  it('calls mark-read API for active contact after fetching unreads', async () => {
    const mocks = await getMockedApi();
    const contacts = [makeContact(CONTACT_KEY)];
    const activeConv: Conversation = { type: 'contact', id: CONTACT_KEY, name: 'Test' };

    renderWith({ contacts, activeConversation: activeConv });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.markContactRead).toHaveBeenCalledWith(CONTACT_KEY));
    });
  });

  it('does not treat search or trace views as readable conversations', async () => {
    const mocks = await getMockedApi();
    mocks.getUnreads.mockResolvedValue({
      counts: {
        [getStateKey('channel', CHANNEL_KEY)]: 4,
        [getStateKey('contact', CONTACT_KEY)]: 2,
      },
      mentions: {
        [getStateKey('channel', CHANNEL_KEY)]: true,
      },
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    const { result, rerender } = renderWith({
      channels: [makeChannel(CHANNEL_KEY, 'Test')],
      contacts: [makeContact(CONTACT_KEY)],
      activeConversation: { type: 'search', id: 'search', name: 'Message Search' },
    });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    expect(result.current.unreadCounts[getStateKey('channel', CHANNEL_KEY)]).toBe(4);
    expect(result.current.unreadCounts[getStateKey('contact', CONTACT_KEY)]).toBe(2);
    expect(mocks.markChannelRead).not.toHaveBeenCalled();
    expect(mocks.markContactRead).not.toHaveBeenCalled();

    rerender({
      channels: [makeChannel(CHANNEL_KEY, 'Test')],
      contacts: [makeContact(CONTACT_KEY)],
      activeConversation: { type: 'trace', id: 'trace', name: 'Trace' },
    });

    await act(async () => {
      await Promise.resolve();
    });

    expect(mocks.markChannelRead).not.toHaveBeenCalled();
    expect(mocks.markContactRead).not.toHaveBeenCalled();
  });

  it('re-fetches and filters when refreshUnreads is called (simulating WS reconnect)', async () => {
    const mocks = await getMockedApi();
    const channels = [makeChannel(CHANNEL_KEY, 'Test')];
    const activeConv: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Test' };

    // Initial fetch: no unreads
    mocks.getUnreads.mockResolvedValueOnce({
      counts: {},
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    const { result } = renderWith({ channels, activeConversation: activeConv });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(1));
    });

    // Simulate reconnect: server now reports unreads for the active conversation
    mocks.getUnreads.mockResolvedValueOnce({
      counts: { [`channel-${CHANNEL_KEY}`]: 7 },
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: { [`channel-${CHANNEL_KEY}`]: 3456 },
    });

    await act(async () => {
      await result.current.refreshUnreads();
    });

    // Should still be filtered out
    expect(result.current.unreadCounts[`channel-${CHANNEL_KEY}`]).toBeUndefined();
    expect(result.current.unreadLastReadAts[`channel-${CHANNEL_KEY}`]).toBe(3456);
  });

  it('re-fetches when channels change while contacts remain empty', async () => {
    const mocks = await getMockedApi();
    const initialChannels = [makeChannel(CHANNEL_KEY, 'Test')];
    const addedChannelKey = '11223344556677889900AABBCCDDEEFF';

    const { rerender } = renderWith({ channels: initialChannels, contacts: [] });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(1));
    });

    mocks.getUnreads.mockResolvedValueOnce({
      counts: { [`channel-${addedChannelKey}`]: 2 },
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    rerender({
      channels: [...initialChannels, makeChannel(addedChannelKey, 'Added')],
      contacts: [],
      activeConversation: null,
    });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(2));
    });
  });

  it('re-fetches when contacts change while channels remain empty', async () => {
    const mocks = await getMockedApi();
    const initialContact = makeContact(CONTACT_KEY);
    const addedContactKey = 'ffeeddccbbaa99887766554433221100ffeeddccbbaa99887766554433221100';

    const { rerender } = renderWith({ channels: [], contacts: [initialContact] });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(1));
    });

    mocks.getUnreads.mockResolvedValueOnce({
      counts: { [`contact-${addedContactKey}`]: 1 },
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    rerender({
      channels: [],
      contacts: [initialContact, makeContact(addedContactKey)],
      activeConversation: null,
    });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(2));
    });
  });

  it('does not filter when no active conversation', async () => {
    const mocks = await getMockedApi();
    mocks.getUnreads.mockResolvedValue({
      counts: { [`channel-${CHANNEL_KEY}`]: 5 },
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    const { result } = renderWith({});

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    expect(result.current.unreadCounts[`channel-${CHANNEL_KEY}`]).toBe(5);
  });

  it('does not filter for non-conversation views (raw, map, visualizer)', async () => {
    const mocks = await getMockedApi();
    mocks.getUnreads.mockResolvedValue({
      counts: { [`channel-${CHANNEL_KEY}`]: 5 },
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    const activeConv: Conversation = { type: 'raw', id: 'raw', name: 'Raw Packet Feed' };
    const { result } = renderWith({ activeConversation: activeConv });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    // Raw view doesn't filter any conversation's unreads
    expect(result.current.unreadCounts[`channel-${CHANNEL_KEY}`]).toBe(5);
  });

  it('recordMessageEvent updates last-message time and unread count for new inactive incoming messages', async () => {
    const mocks = await getMockedApi();
    const { result } = renderWith({});

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    const msg = makeMessage({
      id: 5,
      type: 'CHAN',
      conversation_key: CHANNEL_KEY,
      received_at: 1700001234,
    });

    await act(async () => {
      result.current.recordMessageEvent({
        msg,
        activeConversation: false,
        isNewMessage: true,
        hasMention: true,
      });
    });

    expect(result.current.unreadCounts[getStateKey('channel', CHANNEL_KEY)]).toBe(1);
    expect(result.current.mentions[getStateKey('channel', CHANNEL_KEY)]).toBe(true);
    expect(result.current.lastMessageTimes[getStateKey('channel', CHANNEL_KEY)]).toBe(1700001234);
  });

  it('recordMessageEvent skips unread increment for active or non-new messages but still tracks time', async () => {
    const mocks = await getMockedApi();
    const { result } = renderWith({});

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    const activeMsg = makeMessage({
      id: 6,
      type: 'PRIV',
      conversation_key: CONTACT_KEY,
      received_at: 1700002000,
    });

    vi.useFakeTimers();
    try {
      await act(async () => {
        result.current.recordMessageEvent({
          msg: activeMsg,
          activeConversation: true,
          isNewMessage: true,
          hasMention: true,
        });
        result.current.recordMessageEvent({
          msg: makeMessage({
            id: 7,
            type: 'CHAN',
            conversation_key: CHANNEL_KEY,
            received_at: 1700002001,
          }),
          activeConversation: false,
          isNewMessage: false,
          hasMention: true,
        });
      });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
    } finally {
      vi.useRealTimers();
    }

    expect(result.current.unreadCounts[getStateKey('contact', CONTACT_KEY)]).toBeUndefined();
    expect(result.current.unreadCounts[getStateKey('channel', CHANNEL_KEY)]).toBeUndefined();
    expect(result.current.lastMessageTimes[getStateKey('contact', CONTACT_KEY)]).toBe(1700002000);
    expect(result.current.lastMessageTimes[getStateKey('channel', CHANNEL_KEY)]).toBe(1700002001);
  });

  it('debounces active-message read updates and persists the newest exact boundary', async () => {
    const mocks = await getMockedApi();
    const activeConv: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Test' };
    const { result } = renderWith({
      channels: [makeChannel(CHANNEL_KEY, 'Test')],
      activeConversation: activeConv,
    });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });
    mocks.markChannelRead.mockClear();

    vi.useFakeTimers();
    try {
      act(() => {
        result.current.recordMessageEvent({
          msg: makeMessage({
            id: 40,
            type: 'CHAN',
            conversation_key: CHANNEL_KEY,
            received_at: 1700003000,
          }),
          activeConversation: true,
          isNewMessage: true,
        });
        result.current.recordMessageEvent({
          msg: makeMessage({
            id: 41,
            type: 'CHAN',
            conversation_key: CHANNEL_KEY,
            received_at: 1700003000,
          }),
          activeConversation: true,
          isNewMessage: true,
        });
      });

      expect(mocks.markChannelRead).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(mocks.markChannelRead).toHaveBeenCalledTimes(1);
      expect(mocks.markChannelRead).toHaveBeenCalledWith(CHANNEL_KEY, 41);
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes the latest active-message boundary when leaving a conversation', async () => {
    const mocks = await getMockedApi();
    const activeConv: Conversation = { type: 'contact', id: CONTACT_KEY, name: 'Alice' };
    const { result, rerender } = renderWith({
      contacts: [makeContact(CONTACT_KEY)],
      activeConversation: activeConv,
    });

    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });
    mocks.markContactRead.mockClear();

    vi.useFakeTimers();
    try {
      act(() => {
        result.current.recordMessageEvent({
          msg: makeMessage({ id: 52, received_at: 1700004000 }),
          activeConversation: true,
          isNewMessage: true,
        });
      });

      rerender({
        channels: [],
        contacts: [makeContact(CONTACT_KEY)],
        activeConversation: null,
      });

      expect(mocks.markContactRead).toHaveBeenCalledTimes(1);
      expect(mocks.markContactRead).toHaveBeenCalledWith(CONTACT_KEY, 52);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not persist an active-message read while the conversation is marked unread', async () => {
    const mocks = await getMockedApi();
    const activeConv: Conversation = { type: 'contact', id: CONTACT_KEY, name: 'Alice' };
    const { result } = renderWith({
      contacts: [makeContact(CONTACT_KEY)],
      activeConversation: activeConv,
    });
    await act(async () => {
      await vi.waitFor(() => expect(mocks.markContactRead).toHaveBeenCalledWith(CONTACT_KEY));
    });
    await act(async () => {
      await result.current.markConversationUnreadFromMessage({
        type: 'contact',
        id: CONTACT_KEY,
        messageId: 10,
      });
    });
    mocks.markContactRead.mockClear();

    vi.useFakeTimers();
    try {
      act(() => {
        result.current.recordMessageEvent({
          msg: makeMessage({ id: 60, received_at: 1700005000 }),
          activeConversation: true,
          isNewMessage: true,
        });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(mocks.markContactRead).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('seeds the first-unread boundary when a conversation goes unread over the socket', async () => {
    // Counts move live over WS but first_unread_ids only arrives with a full
    // fetch. Without seeding here, a channel that goes unread while the app is
    // open has a count but no boundary, so the divider never renders.
    const mocks = await getMockedApi();
    mocks.getUnreads.mockResolvedValue({
      counts: {},
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    const { result } = renderWith({ channels: [makeChannel(CHANNEL_KEY, 'Test')] });
    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    const key = getStateKey('channel', CHANNEL_KEY);
    act(() => {
      result.current.recordMessageEvent({
        msg: makeMessage({ id: 4711, type: 'CHAN', conversation_key: CHANNEL_KEY }),
        activeConversation: false,
        isNewMessage: true,
      });
    });
    expect(result.current.firstUnreadIds[key]).toBe(4711);

    // A later message must not move the boundary - it is not the *first* unread.
    act(() => {
      result.current.recordMessageEvent({
        msg: makeMessage({ id: 4712, type: 'CHAN', conversation_key: CHANNEL_KEY }),
        activeConversation: false,
        isNewMessage: true,
      });
    });
    expect(result.current.firstUnreadIds[key]).toBe(4711);
    expect(result.current.unreadCounts[key]).toBe(2);
  });

  it('drops first-unread boundaries on mark-all-read', async () => {
    const mocks = await getMockedApi();
    mocks.getUnreads.mockResolvedValue({
      counts: {},
      mentions: {},
      last_message_times: {},
      first_unread_ids: {},
      last_read_ats: {},
    });

    const { result } = renderWith({ channels: [makeChannel(CHANNEL_KEY, 'Test')] });
    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    act(() => {
      result.current.recordMessageEvent({
        msg: makeMessage({ id: 99, type: 'CHAN', conversation_key: CHANNEL_KEY }),
        activeConversation: false,
        isNewMessage: true,
      });
    });
    expect(result.current.firstUnreadIds[getStateKey('channel', CHANNEL_KEY)]).toBe(99);

    await act(async () => {
      await result.current.markAllRead();
    });
    expect(result.current.firstUnreadIds).toEqual({});
  });

  it('markConversationsRead clears local unread and calls per-conversation API', async () => {
    const mocks = await getMockedApi();
    const contacts = [makeContact(CONTACT_KEY)];

    const { result } = renderWith({ contacts });
    await act(async () => {
      await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
    });

    // Seed an unread + mention for the contact via a live message event.
    act(() => {
      result.current.recordMessageEvent({
        msg: makeMessage({ id: 42, type: 'PRIV', conversation_key: CONTACT_KEY }),
        activeConversation: false,
        isNewMessage: true,
        hasMention: true,
      });
    });
    expect(result.current.unreadCounts[getStateKey('contact', CONTACT_KEY)]).toBe(1);
    expect(result.current.mentions[getStateKey('contact', CONTACT_KEY)]).toBe(true);

    act(() => {
      result.current.markConversationsRead([{ type: 'contact', id: CONTACT_KEY }]);
    });

    expect(result.current.unreadCounts[getStateKey('contact', CONTACT_KEY)]).toBeUndefined();
    expect(result.current.mentions[getStateKey('contact', CONTACT_KEY)]).toBeUndefined();
    expect(mocks.markContactRead).toHaveBeenCalledWith(CONTACT_KEY);
  });

  describe('snapshot races', () => {
    const key = `channel-${CHANNEL_KEY}`;

    function deferredUnreads() {
      let resolve!: (value: UnreadCounts) => void;
      const promise = new Promise<UnreadCounts>((r) => {
        resolve = r;
      });
      return { promise, resolve };
    }

    function snapshot(count: number | null, firstUnreadId: number | null = null): UnreadCounts {
      return {
        counts: count == null ? {} : { [key]: count },
        mentions: {},
        last_message_times: {},
        first_unread_ids: firstUnreadId == null ? {} : { [key]: firstUnreadId },
        last_read_ats: {},
      };
    }

    function liveMessage(id: number) {
      return {
        msg: makeMessage({ id, type: 'CHAN', conversation_key: CHANNEL_KEY }),
        activeConversation: false,
        isNewMessage: true,
      };
    }

    it('refetches instead of applying a snapshot that a live message overtook', async () => {
      const mocks = await getMockedApi();
      const stale = deferredUnreads();
      mocks.getUnreads.mockReturnValueOnce(stale.promise).mockResolvedValueOnce(snapshot(1, 88));

      const { result } = renderWith({ channels: [makeChannel(CHANNEL_KEY, 'Test')] });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(1));
      });

      act(() => {
        result.current.recordMessageEvent(liveMessage(88));
      });

      // The server took this snapshot before message 88 existed.
      await act(async () => {
        stale.resolve(snapshot(null));
        await stale.promise;
      });

      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(2));
      });
      expect(result.current.unreadCounts[key]).toBe(1);
      expect(result.current.firstUnreadIds[key]).toBe(88);
    });

    it('ignores an older response that arrives after a newer one', async () => {
      const mocks = await getMockedApi();
      const older = deferredUnreads();
      mocks.getUnreads.mockReturnValueOnce(older.promise).mockResolvedValueOnce(snapshot(5));

      const { result } = renderWith({ channels: [makeChannel(CHANNEL_KEY, 'Test')] });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(1));
      });

      await act(async () => {
        await result.current.refreshUnreads();
      });
      expect(result.current.unreadCounts[key]).toBe(5);

      await act(async () => {
        older.resolve(snapshot(2));
        await older.promise;
      });
      expect(result.current.unreadCounts[key]).toBe(5);
      expect(mocks.getUnreads).toHaveBeenCalledTimes(2);
    });

    it('fetches unreads once on a normal boot', async () => {
      const mocks = await getMockedApi();
      const first = deferredUnreads();
      mocks.getUnreads.mockReturnValueOnce(first.promise);
      const other = makeChannel('11223344556677889900AABBCCDDEEFF', 'Other');

      // As App boots: empty lists and no conversation, then the default
      // conversation opens (and is marked read) and both lists arrive while
      // the first /unreads request is still in flight.
      const { result, rerender } = renderWith();
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(1));
      });
      const publicChannel = makeChannel(CHANNEL_KEY, 'Public');
      const active: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Public' };
      rerender({ channels: [], contacts: [], activeConversation: active });
      rerender({ channels: [publicChannel, other], contacts: [], activeConversation: active });
      rerender({
        channels: [publicChannel, other],
        contacts: [makeContact(CONTACT_KEY)],
        activeConversation: active,
      });

      await act(async () => {
        first.resolve({
          ...snapshot(4),
          counts: { [key]: 4, [`channel-${other.key}`]: 2 },
        });
        await first.promise;
      });
      await act(async () => {
        await new Promise((r) => setTimeout(r, 20));
      });

      console.log(`[boot unreads] requests=${mocks.getUnreads.mock.calls.length}`);
      expect(mocks.getUnreads).toHaveBeenCalledTimes(1);
      // The open conversation's count is stripped from the snapshot; others apply.
      expect(result.current.unreadCounts[key]).toBeUndefined();
      expect(result.current.unreadCounts[`channel-${other.key}`]).toBe(2);
    });

    it('refetches when the user leaves a conversation while a snapshot is in flight', async () => {
      const mocks = await getMockedApi();
      const first = deferredUnreads();
      mocks.getUnreads.mockReturnValueOnce(first.promise).mockResolvedValueOnce(snapshot(null));
      const channels = [makeChannel(CHANNEL_KEY, 'Test')];
      const active: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Test' };

      const { result, rerender } = renderWith({ channels, activeConversation: active });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(1));
      });
      // Leave the channel: its stale count in the snapshot is no longer filtered.
      rerender({ channels, contacts: [], activeConversation: null });
      await act(async () => {
        first.resolve(snapshot(3));
        await first.promise;
      });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(2));
      });
      expect(result.current.unreadCounts[key]).toBeUndefined();
    });

    it('applies the snapshot after a bounded number of retries on a busy mesh', async () => {
      const mocks = await getMockedApi();
      const attempts = [deferredUnreads(), deferredUnreads(), deferredUnreads()];
      for (const attempt of attempts) {
        mocks.getUnreads.mockReturnValueOnce(attempt.promise);
      }

      const { result } = renderWith({ channels: [makeChannel(CHANNEL_KEY, 'Test')] });

      for (let i = 0; i < attempts.length; i++) {
        await act(async () => {
          await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalledTimes(i + 1));
        });
        // A live message arrives during every single attempt.
        act(() => {
          result.current.recordMessageEvent(liveMessage(100 + i));
        });
        await act(async () => {
          attempts[i].resolve(snapshot(10 * (i + 1)));
          await attempts[i].promise;
        });
      }

      // The third answer is applied anyway, so the badges never stay empty.
      expect(result.current.unreadCounts[key]).toBe(30);
      expect(mocks.getUnreads).toHaveBeenCalledTimes(3);
    });
  });

  describe('markConversationUnreadFromMessage', () => {
    it('calls the contact mark-unread API and resyncs unreads', async () => {
      const mocks = await getMockedApi();
      const contacts = [makeContact(CONTACT_KEY)];
      const otherConv: Conversation = { type: 'contact', id: 'someone-else', name: 'Other' };

      const { result } = renderWith({ contacts, activeConversation: otherConv });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
      });

      mocks.getUnreads.mockResolvedValueOnce({
        counts: { [getStateKey('contact', CONTACT_KEY)]: 3 },
        mentions: {},
        last_message_times: {},
        first_unread_ids: { [getStateKey('contact', CONTACT_KEY)]: 42 },
        last_read_ats: {},
      });

      await act(async () => {
        await result.current.markConversationUnreadFromMessage({
          type: 'contact',
          id: CONTACT_KEY,
          messageId: 42,
        });
      });

      expect(mocks.markContactUnread).toHaveBeenCalledWith(CONTACT_KEY, 42);
      expect(result.current.unreadCounts[getStateKey('contact', CONTACT_KEY)]).toBe(3);
      expect(result.current.firstUnreadIds[getStateKey('contact', CONTACT_KEY)]).toBe(42);
    });

    it('calls the channel mark-unread API', async () => {
      const mocks = await getMockedApi();
      const channels = [makeChannel(CHANNEL_KEY, 'Test')];

      const { result } = renderWith({ channels });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
      });

      await act(async () => {
        await result.current.markConversationUnreadFromMessage({
          type: 'channel',
          id: CHANNEL_KEY,
          messageId: 7,
        });
      });

      expect(mocks.markChannelUnread).toHaveBeenCalledWith(CHANNEL_KEY, 7);
    });

    it('suppresses the auto re-mark-read for the still-open conversation until it is revisited', async () => {
      const mocks = await getMockedApi();
      const contacts = [makeContact(CONTACT_KEY)];
      const activeConv: Conversation = { type: 'contact', id: CONTACT_KEY, name: 'Test' };

      const { result, rerender } = renderWith({ contacts, activeConversation: activeConv });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.markContactRead).toHaveBeenCalledWith(CONTACT_KEY));
      });
      mocks.markContactRead.mockClear();

      // Mark unread from a message while still viewing this conversation.
      await act(async () => {
        await result.current.markConversationUnreadFromMessage({
          type: 'contact',
          id: CONTACT_KEY,
          messageId: 10,
        });
      });
      // The mark-unread flow itself resyncs via fetchUnreads, which must not
      // immediately re-mark the conversation read again.
      expect(mocks.markContactRead).not.toHaveBeenCalled();

      // Simulate something else triggering a refresh while still active
      // (e.g. a WS reconnect) - still must not re-mark it read.
      await act(async () => {
        await result.current.refreshUnreads();
      });
      expect(mocks.markContactRead).not.toHaveBeenCalled();

      // Re-render with the *same* activeConversation object identity changed
      // (e.g. a contacts list refresh) - still suppressed, since this is not
      // a real navigation.
      rerender({
        channels: [],
        contacts,
        activeConversation: { type: 'contact', id: CONTACT_KEY, name: 'Test Renamed' },
      });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mocks.markContactRead).not.toHaveBeenCalled();

      // Leave the conversation...
      rerender({ channels: [], contacts, activeConversation: null });
      await act(async () => {
        await Promise.resolve();
      });
      expect(mocks.markContactRead).not.toHaveBeenCalled();

      // ...and return: this is a genuine navigation, so the normal
      // mark-read-on-view behavior resumes.
      rerender({ channels: [], contacts, activeConversation: activeConv });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.markContactRead).toHaveBeenCalledWith(CONTACT_KEY));
      });
    });
  });

  describe('applyRemoteReadState (read in another browser, upstream #368)', () => {
    const OTHER_KEY = 'FFEEDDCCBBAA99887766554433221100';

    async function renderWithUnreads(activeConversation: Conversation | null = null) {
      const mocks = await getMockedApi();
      mocks.getUnreads.mockResolvedValue({
        counts: { [`channel-${CHANNEL_KEY}`]: 4, [`contact-${CONTACT_KEY}`]: 2 },
        mentions: { [`channel-${CHANNEL_KEY}`]: true },
        last_message_times: {},
        first_unread_ids: { [`channel-${CHANNEL_KEY}`]: 10, [`contact-${CONTACT_KEY}`]: 20 },
        last_read_ats: { [`channel-${CHANNEL_KEY}`]: 100, [`contact-${CONTACT_KEY}`]: 200 },
      });
      const hook = renderWith({
        channels: [makeChannel(CHANNEL_KEY, 'Busy'), makeChannel(OTHER_KEY, 'Other')],
        contacts: [makeContact(CONTACT_KEY)],
        activeConversation,
      });
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
      });
      expect(hook.result.current.firstUnreadIds[`contact-${CONTACT_KEY}`]).toBe(20);
      mocks.getUnreads.mockClear();
      mocks.markChannelRead.mockClear();
      mocks.markContactRead.mockClear();
      return { ...hook, mocks };
    }

    it('clears the badge, mention and divider boundary without a refetch or a post', async () => {
      const { result, mocks } = await renderWithUnreads();

      act(() => {
        result.current.applyRemoteReadState({
          type: 'channel',
          key: CHANNEL_KEY,
          last_read_at: 500,
          has_unread: false,
        });
      });

      const key = `channel-${CHANNEL_KEY}`;
      expect(result.current.unreadCounts[key]).toBeUndefined();
      expect(result.current.mentions[key]).toBeUndefined();
      expect(result.current.firstUnreadIds[key]).toBeUndefined();
      expect(result.current.unreadLastReadAts[key]).toBe(500);
      // The other conversation keeps its badge.
      expect(result.current.unreadCounts[`contact-${CONTACT_KEY}`]).toBe(2);
      expect(mocks.getUnreads).not.toHaveBeenCalled();
      expect(mocks.markChannelRead).not.toHaveBeenCalled();
      expect(mocks.markContactRead).not.toHaveBeenCalled();
    });

    it('is idempotent when the same event arrives twice (own request echoed back)', async () => {
      const { result } = await renderWithUnreads();
      const event = {
        type: 'contact' as const,
        key: CONTACT_KEY,
        last_read_at: 600,
        has_unread: false,
      };

      act(() => result.current.applyRemoteReadState(event));
      const countsAfterFirst = result.current.unreadCounts;
      const readAtsAfterFirst = result.current.unreadLastReadAts;
      act(() => result.current.applyRemoteReadState(event));

      expect(result.current.unreadCounts).toBe(countsAfterFirst);
      expect(result.current.unreadLastReadAts).toBe(readAtsAfterFirst);
      expect(result.current.unreadCounts[`contact-${CONTACT_KEY}`]).toBeUndefined();
    });

    it('leaves the open conversation alone so its unread divider stays put', async () => {
      const active: Conversation = { type: 'channel', id: CHANNEL_KEY, name: 'Busy' };
      const { result, mocks } = await renderWithUnreads(active);
      const key = `channel-${CHANNEL_KEY}`;
      expect(result.current.firstUnreadIds[key]).toBe(10);

      act(() => {
        result.current.applyRemoteReadState({
          type: 'channel',
          key: CHANNEL_KEY,
          last_read_at: 900,
          has_unread: false,
        });
      });
      expect(result.current.firstUnreadIds[key]).toBe(10);
      expect(result.current.unreadLastReadAts[key]).toBe(100);

      vi.useFakeTimers();
      try {
        act(() => {
          result.current.applyRemoteReadState({
            type: 'channel',
            key: CHANNEL_KEY,
            last_read_at: 50,
            has_unread: true,
          });
        });
        await act(async () => {
          vi.advanceTimersByTime(1000);
        });
      } finally {
        vi.useRealTimers();
      }
      expect(mocks.getUnreads).not.toHaveBeenCalled();
    });

    it('fetches /unreads once for a burst of events that leave unread messages', async () => {
      const { result, mocks } = await renderWithUnreads();
      mocks.getUnreads.mockResolvedValue({
        counts: { [`channel-${CHANNEL_KEY}`]: 1 },
        mentions: {},
        last_message_times: {},
        first_unread_ids: { [`channel-${CHANNEL_KEY}`]: 13 },
        last_read_ats: { [`channel-${CHANNEL_KEY}`]: 300 },
      });

      vi.useFakeTimers();
      try {
        act(() => {
          for (let i = 0; i < 5; i++) {
            result.current.applyRemoteReadState({
              type: 'channel',
              key: CHANNEL_KEY,
              last_read_at: 300,
              has_unread: true,
            });
          }
        });
        expect(mocks.getUnreads).not.toHaveBeenCalled();
        await act(async () => {
          vi.advanceTimersByTime(600);
        });
      } finally {
        vi.useRealTimers();
      }
      await act(async () => {
        await vi.waitFor(() => expect(mocks.getUnreads).toHaveBeenCalled());
      });
      expect(result.current.unreadCounts[`channel-${CHANNEL_KEY}`]).toBe(1);
      expect(mocks.getUnreads).toHaveBeenCalledTimes(1);
      expect(result.current.firstUnreadIds[`channel-${CHANNEL_KEY}`]).toBe(13);
      expect(mocks.markChannelRead).not.toHaveBeenCalled();
    });

    it('mark all read elsewhere clears every badge but the open conversation divider', async () => {
      const active: Conversation = { type: 'contact', id: CONTACT_KEY, name: 'Alice' };
      const { result, mocks } = await renderWithUnreads(active);

      act(() => {
        result.current.applyRemoteReadState({
          type: 'all',
          key: null,
          last_read_at: 999,
          has_unread: false,
        });
      });

      expect(result.current.unreadCounts).toEqual({});
      expect(result.current.mentions).toEqual({});
      expect(result.current.firstUnreadIds).toEqual({ [`contact-${CONTACT_KEY}`]: 20 });
      expect(result.current.unreadLastReadAts).toEqual({ [`contact-${CONTACT_KEY}`]: 200 });
      expect(mocks.markAllRead).not.toHaveBeenCalled();
    });
  });
});
