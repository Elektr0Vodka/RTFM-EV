import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { subscribeBuddyEvents, type BuddyEvent } from '../buddy/buddyEvents';
import { conversationMessageCache } from '../hooks/useConversationMessages';
import { useRealtimeAppState } from '../hooks/useRealtimeAppState';
import { MADE_THEMES_STALE_EVENT } from '../lib/themes/madeThemes';
import { subscribeLiveMessageEvents, type LiveMessageEvent } from '../utils/messageEvents';
import {
  getRawPacketStatsSession,
  getRawPackets,
  resetRawPacketStore,
  seedRawPacketStore,
} from '../stores/rawPacketStore';
import type { Channel, Contact, Conversation, HealthStatus, Message, RawPacket } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    getChannels: vi.fn(),
    getRecentPackets: vi.fn(),
    getBotLists: vi.fn(),
  },
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

vi.mock('../api', () => ({
  api: mocks.api,
}));

vi.mock('../components/ui/sonner', () => ({
  toast: mocks.toast,
}));

const publicChannel: Channel = {
  key: '8B3387E9C5CDEA6AC9E5EDBAA115CD72',
  name: 'Public',
  is_hashtag: false,
  on_radio: false,
  last_read_at: null,
  favorite: false,
  muted: false,
};

const rawPacketFixture: RawPacket = {
  id: 1,
  observation_id: 2,
  timestamp: 1700000000,
  data: 'aabb',
  payload_type: 'GROUP_TEXT',
  snr: 7.5,
  rssi: -80,
  decrypted: false,
  decrypted_info: null,
};

const incomingDm: Message = {
  id: 7,
  type: 'PRIV',
  conversation_key: 'aa'.repeat(32),
  text: 'hello',
  sender_timestamp: 1700000000,
  received_at: 1700000001,
  paths: null,
  txt_type: 0,
  signature: null,
  sender_key: 'aa'.repeat(32),
  outgoing: false,
  acked: 0,
  sender_name: 'Alice',
};

function createRealtimeArgs(overrides: Partial<Parameters<typeof useRealtimeAppState>[0]> = {}) {
  const setHealth = vi.fn();
  const setChannels = vi.fn();
  const setContacts = vi.fn();

  return {
    args: {
      prevHealthRef: { current: null as HealthStatus | null },
      setHealth,
      fetchConfig: vi.fn(),
      reconcileOnReconnect: vi.fn(),
      refreshUnreads: vi.fn(async () => {}),
      setChannels,
      fetchAllContacts: vi.fn(async () => [] as Contact[]),
      setContacts,
      blockedKeysRef: { current: [] as string[] },
      channelsRef: { current: [publicChannel] },
      blockedNamesRef: { current: [] as string[] },
      activeConversationRef: { current: null as Conversation | null },
      observeMessage: vi.fn(() => ({ added: false, activeConversation: false })),
      recordMessageEvent: vi.fn(),
      renameConversationState: vi.fn(),
      removeConversationState: vi.fn(),
      checkMention: vi.fn(() => false),
      pendingDeleteFallbackRef: { current: false },
      setActiveConversation: vi.fn(),
      renameConversationMessages: vi.fn(),
      removeConversationMessages: vi.fn(),
      receiveMessageAck: vi.fn(),
      removeMessage: vi.fn(),
      removeMessagesFromSender: vi.fn(),
      notifyIncomingMessage: vi.fn(),
      ...overrides,
    },
    fns: {
      setHealth,
      setChannels,
      setContacts,
    },
  };
}

describe('useRealtimeAppState', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetRawPacketStore();
    mocks.api.getChannels.mockResolvedValue([publicChannel]);
    mocks.api.getRecentPackets.mockResolvedValue([]);
  });

  it('reconnect re-seeds raw packets from the DB and refetches channels/contacts/unreads', async () => {
    const contacts: Contact[] = [
      {
        public_key: 'bb'.repeat(32),
        name: 'Bob',
        type: 1,
        flags: 0,
        direct_path: null,
        direct_path_len: 0,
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

    const { args, fns } = createRealtimeArgs({
      fetchAllContacts: vi.fn(async () => contacts),
    });

    const { result } = renderHook(() => useRealtimeAppState(args));

    // Stale live packet before reconnect; the DB is the source of truth on reconnect.
    seedRawPacketStore({ packets: [{ ...rawPacketFixture, id: 99 }] });
    mocks.api.getRecentPackets.mockResolvedValueOnce([rawPacketFixture]);

    act(() => {
      result.current.onReconnect?.();
    });

    await waitFor(() => {
      expect(args.reconcileOnReconnect).toHaveBeenCalledTimes(1);
      expect(args.refreshUnreads).toHaveBeenCalledTimes(1);
      expect(mocks.api.getChannels).toHaveBeenCalledTimes(1);
      expect(args.fetchAllContacts).toHaveBeenCalledTimes(1);
      expect(mocks.api.getRecentPackets).toHaveBeenCalledTimes(1);
      // Bot list events missed while offline: the browser copy is read again.
      expect(mocks.api.getBotLists).toHaveBeenCalledTimes(1);
      // Feed re-seeded from the DB result, not left as the stale live packet.
      expect(getRawPackets()).toEqual([rawPacketFixture]);
      expect(fns.setChannels).toHaveBeenCalledWith([publicChannel]);
      expect(fns.setContacts).toHaveBeenCalledWith(contacts);
    });
  });

  it('reconnect tells live message views to refill what they missed', () => {
    const { args } = createRealtimeArgs();
    const { result } = renderHook(() => useRealtimeAppState(args));
    const seen: LiveMessageEvent[] = [];
    const unsubscribe = subscribeLiveMessageEvents((event) => seen.push(event));
    act(() => {
      result.current.onReconnect?.();
    });
    unsubscribe();
    expect(seen).toEqual([{ kind: 'reconnected' }]);
  });

  it('reconnect has the made themes read again: the one on the screen may have been edited', () => {
    const { args } = createRealtimeArgs();
    const { result } = renderHook(() => useRealtimeAppState(args));
    const stale = vi.fn();
    window.addEventListener(MADE_THEMES_STALE_EVENT, stale);
    act(() => {
      result.current.onReconnect?.();
    });
    window.removeEventListener(MADE_THEMES_STALE_EVENT, stale);
    expect(stale).toHaveBeenCalledTimes(1);
  });

  it('reconnect skips active-conversation reconcile while browsing mid-history', async () => {
    const contacts: Contact[] = [
      {
        public_key: 'bb'.repeat(32),
        name: 'Bob',
        type: 1,
        flags: 0,
        direct_path: null,
        direct_path_len: 0,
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

    const { args, fns } = createRealtimeArgs({
      fetchAllContacts: vi.fn(async () => contacts),
    });

    const { result } = renderHook(() => useRealtimeAppState(args));

    seedRawPacketStore({ packets: [rawPacketFixture] });

    act(() => {
      result.current.onReconnect?.();
    });

    await waitFor(() => {
      expect(args.reconcileOnReconnect).toHaveBeenCalledTimes(1);
      expect(args.refreshUnreads).toHaveBeenCalledTimes(1);
      expect(mocks.api.getChannels).toHaveBeenCalledTimes(1);
      expect(args.fetchAllContacts).toHaveBeenCalledTimes(1);
      expect(getRawPackets()).toEqual([]);
      expect(fns.setChannels).toHaveBeenCalledWith([publicChannel]);
      expect(fns.setContacts).toHaveBeenCalledWith(contacts);
    });
  });

  it('tracks unread state for a new non-active incoming message', () => {
    const { args } = createRealtimeArgs({
      checkMention: vi.fn(() => true),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
    });

    const { result } = renderHook(() => useRealtimeAppState(args));

    act(() => {
      result.current.onMessage?.(incomingDm);
    });

    expect(args.observeMessage).toHaveBeenCalledWith(incomingDm);
    expect(args.recordMessageEvent).toHaveBeenCalledWith({
      msg: incomingDm,
      activeConversation: false,
      isNewMessage: true,
      hasMention: true,
    });
    expect(args.notifyIncomingMessage).toHaveBeenCalledWith(incomingDm);
  });

  it('forwards a new_node WS event to notifyNewNode', () => {
    const notifyNewNode = vi.fn();
    const { args } = createRealtimeArgs({ notifyNewNode });
    const { result } = renderHook(() => useRealtimeAppState(args));

    const payload = {
      batched: false,
      count: 1,
      public_key: 'aa'.repeat(32),
      name: 'Alice',
      type: 2,
      types: { '2': 1 },
    };

    act(() => {
      result.current.onNewNode?.(payload);
    });

    expect(notifyNewNode).toHaveBeenCalledWith(payload);
  });

  it('deleting the active contact clears it and marks fallback recovery pending', () => {
    const pendingDeleteFallbackRef = { current: false };
    const activeConversationRef = {
      current: {
        type: 'contact',
        id: incomingDm.conversation_key,
        name: 'Alice',
      } satisfies Conversation,
    };
    const { args, fns } = createRealtimeArgs({
      activeConversationRef,
      pendingDeleteFallbackRef,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));

    act(() => {
      result.current.onContactDeleted?.(incomingDm.conversation_key);
    });

    expect(fns.setContacts).toHaveBeenCalledWith(expect.any(Function));
    expect(args.removeConversationMessages).toHaveBeenCalledWith(incomingDm.conversation_key);
    expect(args.setActiveConversation).toHaveBeenCalledWith(null);
    expect(pendingDeleteFallbackRef.current).toBe(true);
  });

  it('a contact deleted with its messages also drops its channel posts', () => {
    const { args } = createRealtimeArgs();
    const { result } = renderHook(() => useRealtimeAppState(args));

    act(() => {
      result.current.onContactDeleted?.(incomingDm.conversation_key, true);
    });

    expect(args.removeConversationMessages).toHaveBeenCalledWith(incomingDm.conversation_key);
    expect(args.removeMessagesFromSender).toHaveBeenCalledWith(incomingDm.conversation_key);
  });

  it('a plain contact delete keeps its channel posts', () => {
    const { args } = createRealtimeArgs();
    const { result } = renderHook(() => useRealtimeAppState(args));

    act(() => {
      result.current.onContactDeleted?.(incomingDm.conversation_key);
    });

    expect(args.removeMessagesFromSender).not.toHaveBeenCalled();
  });

  it('a deleted message is removed locally and unread totals are re-fetched', () => {
    const { args } = createRealtimeArgs();
    const { result } = renderHook(() => useRealtimeAppState(args));

    act(() => {
      result.current.onMessageDeleted?.(incomingDm.id);
    });

    expect(args.removeMessage).toHaveBeenCalledWith(incomingDm.id);
    expect(args.refreshUnreads).toHaveBeenCalledTimes(1);
  });

  it('a read_state event is handed to the unread state without a refetch', () => {
    const applyRemoteReadState = vi.fn();
    const { args } = createRealtimeArgs({ applyRemoteReadState });
    const { result } = renderHook(() => useRealtimeAppState(args));
    const payload = {
      type: 'contact' as const,
      key: incomingDm.conversation_key,
      last_read_at: 1700000400,
      has_unread: false,
    };

    act(() => {
      result.current.onReadState?.(payload);
    });

    expect(applyRemoteReadState).toHaveBeenCalledWith(payload);
    expect(args.refreshUnreads).not.toHaveBeenCalled();
  });

  it('resolves a prefix-only contact into a full key and updates active conversation state', () => {
    const previousPublicKey = 'abc123def456';
    const resolvedContact: Contact = {
      public_key: 'aa'.repeat(32),
      name: null,
      type: 0,
      flags: 0,
      direct_path: null,
      direct_path_len: -1,
      direct_path_hash_mode: -1,
      last_advert: null,
      lat: null,
      lon: null,
      last_seen: null,
      on_radio: false,
      favorite: false,
      radio_policy: 'auto',
      last_contacted: 1700000000,
      last_read_at: null,
      first_seen: 1700000000,
    };
    const activeConversationRef = {
      current: {
        type: 'contact',
        id: previousPublicKey,
        name: 'abc123def456',
      } satisfies Conversation,
    };
    const { args, fns } = createRealtimeArgs({
      activeConversationRef,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));

    act(() => {
      result.current.onContactResolved?.(previousPublicKey, resolvedContact);
    });

    expect(fns.setContacts).toHaveBeenCalledWith(expect.any(Function));
    expect(args.renameConversationMessages).toHaveBeenCalledWith(
      previousPublicKey,
      resolvedContact.public_key
    );
    expect(args.renameConversationState).toHaveBeenCalledWith(
      `contact-${previousPublicKey}`,
      `contact-${resolvedContact.public_key}`
    );
    expect(args.setActiveConversation).toHaveBeenCalledWith({
      type: 'contact',
      id: resolvedContact.public_key,
      name: '[unknown sender]',
    });
  });

  const incomingChan: Message = {
    id: 42,
    type: 'CHAN',
    conversation_key: publicChannel.key,
    text: 'hey @me look at this',
    sender_timestamp: 1700000000,
    received_at: 1700000001,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: 'cc'.repeat(32),
    outgoing: false,
    acked: 0,
    sender_name: 'Carol',
  };

  it('fires onChannelMention for a new non-active channel mention', () => {
    const onChannelMention = vi.fn();
    const { args } = createRealtimeArgs({
      checkMention: vi.fn(() => true),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      onChannelMention,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingChan);
    });

    expect(onChannelMention).toHaveBeenCalledWith(incomingChan);
  });

  it('does not fire onChannelMention when the channel is the active conversation', () => {
    const onChannelMention = vi.fn();
    const { args } = createRealtimeArgs({
      checkMention: vi.fn(() => true),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: true })),
      onChannelMention,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingChan);
    });

    expect(onChannelMention).not.toHaveBeenCalled();
  });

  it('does not fire onChannelMention for a muted channel', () => {
    const onChannelMention = vi.fn();
    const { args } = createRealtimeArgs({
      channelsRef: { current: [{ ...publicChannel, muted: true }] },
      checkMention: vi.fn(() => true),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      onChannelMention,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingChan);
    });

    expect(onChannelMention).not.toHaveBeenCalled();
  });

  it('does not fire onChannelMention when the message does not mention the user', () => {
    const onChannelMention = vi.fn();
    const { args } = createRealtimeArgs({
      checkMention: vi.fn(() => false),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      onChannelMention,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingChan);
    });

    expect(onChannelMention).not.toHaveBeenCalled();
  });

  it("does not fire onChannelMention for the user's own outgoing message", () => {
    const onChannelMention = vi.fn();
    const { args } = createRealtimeArgs({
      checkMention: vi.fn(() => true),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      onChannelMention,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.({ ...incomingChan, outgoing: true });
    });

    expect(onChannelMention).not.toHaveBeenCalled();
  });

  it('fires notifyMentionSound for a new incoming DM with context', () => {
    const notifyMentionSound = vi.fn();
    const { args } = createRealtimeArgs({
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      notifyMentionSound,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingDm);
    });

    expect(notifyMentionSound).toHaveBeenCalledWith(incomingDm, {
      isForActiveConversation: false,
      hasMention: false,
    });
  });

  it('passes hasMention=true to notifyMentionSound for a mentioning channel message', () => {
    const notifyMentionSound = vi.fn();
    const { args } = createRealtimeArgs({
      checkMention: vi.fn(() => true),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      notifyMentionSound,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingChan);
    });

    expect(notifyMentionSound).toHaveBeenCalledWith(incomingChan, {
      isForActiveConversation: false,
      hasMention: true,
    });
  });

  describe('hop-size filter', () => {
    // Two 1-byte hops.
    const oneByteChan: Message = {
      ...incomingChan,
      paths: [{ path: '1a2b', path_len: 2, received_at: 1700000001 }],
    };

    function run(msg: Message, hidden: number[]) {
      const fns = {
        recordMessageEvent: vi.fn(),
        notifyIncomingMessage: vi.fn(),
        notifyMentionSound: vi.fn(),
        onChannelMention: vi.fn(),
      };
      const { args } = createRealtimeArgs({
        ...fns,
        hiddenHopWidthsRef: { current: new Set(hidden) },
        checkMention: vi.fn(() => true),
        observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      });
      const { result } = renderHook(() => useRealtimeAppState(args));
      act(() => {
        result.current.onMessage?.(msg);
      });
      return { ...fns, observeMessage: args.observeMessage };
    }

    it('stores but does not count or notify a message hidden by hop width', () => {
      const fns = run(oneByteChan, [1]);
      // Still stored, so it is there if the filter is switched off again.
      expect(fns.observeMessage).toHaveBeenCalledWith(oneByteChan);
      expect(fns.recordMessageEvent).not.toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).not.toHaveBeenCalled();
      expect(fns.notifyMentionSound).not.toHaveBeenCalled();
      expect(fns.onChannelMention).not.toHaveBeenCalled();
    });

    it('still counts and notifies a message of another width', () => {
      const fns = run(oneByteChan, [2]);
      expect(fns.recordMessageEvent).toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).toHaveBeenCalledWith(oneByteChan);
      expect(fns.notifyMentionSound).toHaveBeenCalled();
      expect(fns.onChannelMention).toHaveBeenCalledWith(oneByteChan);
    });
  });

  describe('SF filter', () => {
    const sf8Chan: Message = {
      ...incomingChan,
      radio_stamp: { freq: 869.618, bw: 62.5, sf: 8, cr: 8 },
    };

    function run(msg: Message, hidden: number[]) {
      const fns = {
        recordMessageEvent: vi.fn(),
        notifyIncomingMessage: vi.fn(),
      };
      const { args } = createRealtimeArgs({
        ...fns,
        hiddenRadioSfsRef: { current: new Set(hidden) },
        observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      });
      const { result } = renderHook(() => useRealtimeAppState(args));
      act(() => {
        result.current.onMessage?.(msg);
      });
      return fns;
    }

    it('does not count or notify a message on a hidden SF', () => {
      const fns = run(sf8Chan, [8]);
      expect(fns.recordMessageEvent).not.toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).not.toHaveBeenCalled();
    });

    it('counts a message on another SF and an unstamped one unless Unknown is hidden', () => {
      expect(run(sf8Chan, [7]).recordMessageEvent).toHaveBeenCalled();
      expect(run(incomingChan, [8]).recordMessageEvent).toHaveBeenCalled();
      expect(run(incomingChan, [0]).recordMessageEvent).not.toHaveBeenCalled();
    });
  });

  describe('malformed filter', () => {
    const malformedChan: Message = { ...incomingChan, malformed: true };

    function run(msg: Message, hideMalformed: boolean) {
      const fns = {
        recordMessageEvent: vi.fn(),
        notifyIncomingMessage: vi.fn(),
        notifyMentionSound: vi.fn(),
        onChannelMention: vi.fn(),
      };
      const { args } = createRealtimeArgs({
        ...fns,
        hideMalformedRef: { current: hideMalformed },
        checkMention: vi.fn(() => true),
        observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      });
      const { result } = renderHook(() => useRealtimeAppState(args));
      act(() => {
        result.current.onMessage?.(msg);
      });
      return { ...fns, observeMessage: args.observeMessage };
    }

    it('stores but does not count or notify a malformed message when hidden', () => {
      const fns = run(malformedChan, true);
      // Still stored, so it is there if the filter is switched off again.
      expect(fns.observeMessage).toHaveBeenCalledWith(malformedChan);
      expect(fns.recordMessageEvent).not.toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).not.toHaveBeenCalled();
      expect(fns.notifyMentionSound).not.toHaveBeenCalled();
      expect(fns.onChannelMention).not.toHaveBeenCalled();
    });

    it('counts and notifies a malformed message while the filter is off', () => {
      const fns = run(malformedChan, false);
      expect(fns.recordMessageEvent).toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).toHaveBeenCalledWith(malformedChan);
    });

    it('counts and notifies an unflagged message while the filter is on', () => {
      const fns = run(incomingChan, true);
      expect(fns.recordMessageEvent).toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).toHaveBeenCalledWith(incomingChan);
    });
  });

  describe('name filter', () => {
    const filteredChan: Message = { ...incomingChan, name_filtered: true };

    function run(msg: Message, hideNameFiltered: boolean) {
      const fns = {
        recordMessageEvent: vi.fn(),
        notifyIncomingMessage: vi.fn(),
      };
      const { args } = createRealtimeArgs({
        ...fns,
        hideNameFilteredRef: { current: hideNameFiltered },
        observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      });
      const { result } = renderHook(() => useRealtimeAppState(args));
      act(() => {
        result.current.onMessage?.(msg);
      });
      return { ...fns, observeMessage: args.observeMessage };
    }

    it('stores but does not count or notify a matching message when hidden', () => {
      const fns = run(filteredChan, true);
      expect(fns.observeMessage).toHaveBeenCalledWith(filteredChan);
      expect(fns.recordMessageEvent).not.toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).not.toHaveBeenCalled();
    });

    it('counts and notifies a matching message while the filter is off', () => {
      const fns = run(filteredChan, false);
      expect(fns.recordMessageEvent).toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).toHaveBeenCalledWith(filteredChan);
    });

    it('reloads when new patterns changed stored messages', () => {
      const reloadForNameFilter = vi.fn();
      const { args } = createRealtimeArgs({ reloadForNameFilter });
      const { result } = renderHook(() => useRealtimeAppState(args));
      act(() => {
        result.current.onNameFilterApplied?.();
      });
      expect(reloadForNameFilter).toHaveBeenCalledOnce();
    });
  });

  describe('spam filter', () => {
    const spamChan: Message = { ...incomingChan, spam: true };

    function run(msg: Message, hideSpam: boolean) {
      const fns = {
        recordMessageEvent: vi.fn(),
        notifyIncomingMessage: vi.fn(),
      };
      const { args } = createRealtimeArgs({
        ...fns,
        hideSpamRef: { current: hideSpam },
        observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      });
      const { result } = renderHook(() => useRealtimeAppState(args));
      act(() => {
        result.current.onMessage?.(msg);
      });
      return { ...fns, observeMessage: args.observeMessage };
    }

    it('stores but does not count or notify a spam message when hidden', () => {
      const fns = run(spamChan, true);
      expect(fns.observeMessage).toHaveBeenCalledWith(spamChan);
      expect(fns.recordMessageEvent).not.toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).not.toHaveBeenCalled();
    });

    it('counts and notifies a spam message while the filter is off', () => {
      const fns = run(spamChan, false);
      expect(fns.recordMessageEvent).toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).toHaveBeenCalledWith(spamChan);
    });

    it('applies a message_spam event and refreshes unread counts only when hiding', () => {
      for (const hideSpam of [false, true]) {
        const receiveMessageSpam = vi.fn();
        const { args } = createRealtimeArgs({
          receiveMessageSpam,
          hideSpamRef: { current: hideSpam },
        });
        const { result } = renderHook(() => useRealtimeAppState(args));
        act(() => {
          result.current.onMessageSpam?.([4, 5], true);
        });
        expect(receiveMessageSpam).toHaveBeenCalledWith([4, 5], true);
        expect(args.refreshUnreads).toHaveBeenCalledTimes(hideSpam ? 1 : 0);
      }
    });
  });

  it.each([
    [true, 1],
    [false, 0],
  ])('on a muted channel, mention=%s reaches notifyMentionSound %i times', (mentions, times) => {
    const notifyMentionSound = vi.fn();
    const notifyIncomingMessage = vi.fn();
    const { args } = createRealtimeArgs({
      channelsRef: { current: [{ ...publicChannel, muted: true }] },
      checkMention: vi.fn(() => mentions),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      notifyMentionSound,
      notifyIncomingMessage,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingChan);
    });

    expect(notifyMentionSound).toHaveBeenCalledTimes(times);
    if (times) {
      expect(notifyMentionSound).toHaveBeenCalledWith(incomingChan, {
        isForActiveConversation: false,
        hasMention: true,
        isMutedChannel: true,
      });
    }
    expect(notifyIncomingMessage).not.toHaveBeenCalled();
  });

  it('keeps a blocked sender silent, muted channel or not', () => {
    const notifyMentionSound = vi.fn();
    const { args } = createRealtimeArgs({
      channelsRef: { current: [{ ...publicChannel, muted: true }] },
      blockedNamesRef: { current: [incomingChan.sender_name as string] },
      checkMention: vi.fn(() => true),
      observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      notifyMentionSound,
    });

    const { result } = renderHook(() => useRealtimeAppState(args));
    act(() => {
      result.current.onMessage?.(incomingChan);
    });

    expect(notifyMentionSound).not.toHaveBeenCalled();
  });

  it('appends raw packets using observation identity dedup', () => {
    const { args } = createRealtimeArgs();
    const packet = rawPacketFixture;

    const { result } = renderHook(() => useRealtimeAppState(args));

    act(() => {
      result.current.onRawPacket?.(packet);
    });

    expect(getRawPackets()).toEqual([packet]);
    expect(getRawPacketStatsSession().totalObservedPackets).toBe(1);
  });

  describe('remote CLI commands (txt_type 3)', () => {
    it('stores but never counts or notifies a command another companion sent us', () => {
      const cliCommand: Message = { ...incomingDm, id: 99, text: 'get name', txt_type: 3 };
      const fns = {
        recordMessageEvent: vi.fn(),
        notifyIncomingMessage: vi.fn(),
        notifyMentionSound: vi.fn(),
      };
      const { args } = createRealtimeArgs({
        ...fns,
        observeMessage: vi.fn(() => ({ added: true, activeConversation: false })),
      });
      const { result } = renderHook(() => useRealtimeAppState(args));
      act(() => {
        result.current.onMessage?.(cliCommand);
      });
      expect(args.observeMessage).toHaveBeenCalledWith(cliCommand);
      expect(fns.recordMessageEvent).not.toHaveBeenCalled();
      expect(fns.notifyIncomingMessage).not.toHaveBeenCalled();
      expect(fns.notifyMentionSound).not.toHaveBeenCalled();
    });
  });
});

describe('useRealtimeAppState: failed sends for the desktop buddy', () => {
  const OTHER_KEY = 'cc'.repeat(32);
  const sent = (id: number, conversationKey: string, acked = 0): Message =>
    ({
      id,
      type: 'PRIV',
      conversation_key: conversationKey,
      text: 'ping',
      outgoing: true,
      acked,
    }) as Message;

  function capture(run: () => void): BuddyEvent[] {
    const events: BuddyEvent[] = [];
    const unsubscribe = subscribeBuddyEvents((event) => events.push(event));
    run();
    unsubscribe();
    return events;
  }

  it('reports a failed message of a chat that is not on screen', () => {
    conversationMessageCache.set(OTHER_KEY, {
      messages: [sent(901, OTHER_KEY)],
      hasOlderMessages: false,
    });
    const { args } = createRealtimeArgs();
    const { result } = renderHook(() => useRealtimeAppState(args));
    const events = capture(() => result.current.onMessageFailed?.(901, 1700000100));
    expect(events).toEqual([{ kind: 'send-failed', publicKey: OTHER_KEY, name: null }]);
  });

  it('stays silent for the chat on screen, an acked message and an unknown message', () => {
    conversationMessageCache.set(OTHER_KEY, {
      messages: [sent(902, OTHER_KEY), sent(903, OTHER_KEY, 1)],
      hasOlderMessages: false,
    });
    const active: Conversation = { type: 'contact', id: OTHER_KEY, name: 'Other' };
    const { args: onScreenArgs } = createRealtimeArgs({
      activeConversationRef: { current: active },
    });
    const onScreen = renderHook(() => useRealtimeAppState(onScreenArgs));
    expect(capture(() => onScreen.result.current.onMessageFailed?.(902, 1))).toEqual([]);

    const { args: elsewhereArgs } = createRealtimeArgs();
    const elsewhere = renderHook(() => useRealtimeAppState(elsewhereArgs));
    expect(capture(() => elsewhere.result.current.onMessageFailed?.(903, 1))).toEqual([]);
    expect(capture(() => elsewhere.result.current.onMessageFailed?.(999, 1))).toEqual([]);
  });
});
