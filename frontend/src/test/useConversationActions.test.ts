import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useConversationActions } from '../hooks/useConversationActions';
import { REPLY_QUOTE_KEY } from '../utils/chatMarkupPreference';
import type { Channel, Contact, Conversation, Message, PathDiscoveryResponse } from '../types';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const mocks = vi.hoisted(() => ({
  api: {
    reactToMessage: vi.fn(),
    deleteMessage: vi.fn(),
    requestPathDiscovery: vi.fn(),
    requestTrace: vi.fn(),
    resendChannelMessage: vi.fn(),
    resendDirectMessage: vi.fn(),
    sendChannelMessage: vi.fn(),
    sendDirectMessage: vi.fn(),
    setChannelFloodScopeOverride: vi.fn(),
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

const sentMessage: Message = {
  id: 42,
  type: 'CHAN',
  conversation_key: publicChannel.key,
  text: 'hello mesh',
  sender_timestamp: 1700000000,
  received_at: 1700000001,
  paths: null,
  txt_type: 0,
  signature: null,
  sender_key: null,
  outgoing: true,
  acked: 0,
  sender_name: 'Radio',
};

function createArgs(overrides: Partial<Parameters<typeof useConversationActions>[0]> = {}) {
  const activeConversation: Conversation = {
    type: 'channel',
    id: publicChannel.key,
    name: publicChannel.name,
  };

  return {
    activeConversation,
    activeConversationRef: { current: activeConversation },
    setContacts: vi.fn(),
    setChannels: vi.fn(),
    observeMessage: vi.fn(() => ({ added: true, activeConversation: true })),
    messageInputRef: { current: { appendText: vi.fn(), focus: vi.fn() } },
    removeMessage: vi.fn(),
    markConversationUnreadFromMessage: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('useConversationActions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('appends a sent message when the user is still in the same conversation', async () => {
    mocks.api.sendChannelMessage.mockResolvedValue(sentMessage);
    const args = createArgs();

    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleSendMessage(sentMessage.text);
    });

    expect(mocks.api.sendChannelMessage).toHaveBeenCalledWith(
      publicChannel.key,
      sentMessage.text,
      false
    );
    expect(args.observeMessage).toHaveBeenCalledWith(sentMessage);
  });

  it('passes the SMAZ choice on to the send request', async () => {
    mocks.api.sendChannelMessage.mockResolvedValue(sentMessage);
    const { result } = renderHook(() => useConversationActions(createArgs()));

    await act(async () => {
      await result.current.handleSendMessage(sentMessage.text, true);
    });

    expect(mocks.api.sendChannelMessage).toHaveBeenCalledWith(
      publicChannel.key,
      sentMessage.text,
      true
    );
  });

  it('does not append a sent message after the active conversation changes', async () => {
    let resolveSend: ((message: Message) => void) | null = null;
    mocks.api.sendChannelMessage.mockImplementation(
      () =>
        new Promise<Message>((resolve) => {
          resolveSend = resolve;
        })
    );

    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      const sendPromise = result.current.handleSendMessage(sentMessage.text);
      args.activeConversationRef.current = {
        type: 'contact',
        id: 'aa'.repeat(32),
        name: 'Alice',
      };
      resolveSend?.(sentMessage);
      await sendPromise;
    });

    expect(args.observeMessage).not.toHaveBeenCalled();
  });

  it('retrying a failed DM replaces the failed bubble with the new copy', async () => {
    const dmKey = 'aa'.repeat(32);
    const newCopy: Message = { ...sentMessage, id: 43, type: 'PRIV', conversation_key: dmKey };
    mocks.api.resendDirectMessage.mockResolvedValue({
      status: 'ok',
      message_id: 43,
      message: newCopy,
      replaced_message_id: 41,
    });
    const contactConversation: Conversation = { type: 'contact', id: dmKey, name: 'Alice' };
    const removeMessage = vi.fn();
    const args = createArgs({
      activeConversation: contactConversation,
      activeConversationRef: { current: contactConversation },
      removeMessage,
    });
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleRetryDirectMessage(41);
    });

    expect(mocks.api.resendDirectMessage).toHaveBeenCalledWith(41);
    expect(removeMessage).toHaveBeenCalledWith(41);
    expect(args.observeMessage).toHaveBeenCalledWith(newCopy);
    expect(mocks.toast.success).toHaveBeenCalledWith('Message sent again');
  });

  it('a failed retry keeps the failed bubble and shows the error', async () => {
    mocks.api.resendDirectMessage.mockRejectedValue(new Error('Radio not connected'));
    const removeMessage = vi.fn();
    const args = createArgs({ removeMessage });
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleRetryDirectMessage(41);
    });

    expect(removeMessage).not.toHaveBeenCalled();
    expect(args.observeMessage).not.toHaveBeenCalled();
    expect(mocks.toast.error).toHaveBeenCalledWith('Retry failed', {
      description: 'Radio not connected',
    });
  });

  it('appends sender mentions into the message input', () => {
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleSenderClick('Alice');
    });

    expect(args.messageInputRef.current?.appendText).toHaveBeenCalledWith('@[Alice] ');
  });

  it('inserts a picked location as a meshcore-open marker', () => {
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleInsertLocation(52.0907, 5.1214, 'Dom');
    });

    expect(args.messageInputRef.current?.appendText).toHaveBeenCalledWith(
      'm:52.090700,5.121400|Dom|poi '
    );
  });

  it('inserts a picked location as a MeshCore TEAM waypoint when asked', () => {
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleInsertLocation(52.0907, 5.1214, 'Spring', {
        teamWaypointType: 'water',
      });
    });

    expect(args.messageInputRef.current?.appendText).toHaveBeenCalledWith(
      expect.stringMatching(/^#WAY:[0-9a-f]{8}\|Spring\|52\.090700\|5\.121400\|\|WATER\| $/)
    );
  });

  it('inserts a picked location as a MeshCore TEAM beacon with the radio battery', () => {
    const args = createArgs({ radioBatteryMv: 3998 });
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleInsertLocation(52.0907, 5.1214, 'ignored', { teamBeacon: true });
    });

    // Only composer text: nothing is sent until the user presses Send.
    expect(args.messageInputRef.current?.appendText).toHaveBeenCalledWith('#TEL:Hwxo+AMNdrDSAQE ');
    expect(mocks.api.sendChannelMessage).not.toHaveBeenCalled();
  });

  it('builds the TEAM beacon with an unknown battery when no reading is known', () => {
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleInsertLocation(52.0907, 5.1214, '', { teamBeacon: true });
    });

    expect(args.messageInputRef.current?.appendText).toHaveBeenCalledWith('#TEL:Hwxo+AMNdrABAQE ');
  });

  it('appends a new-timestamp resend immediately for the active channel', async () => {
    const resentMessage: Message = {
      ...sentMessage,
      id: 99,
      sender_timestamp: 1700000100,
      received_at: 1700000100,
    };
    mocks.api.resendChannelMessage.mockResolvedValue({
      status: 'ok',
      message_id: resentMessage.id,
      message: resentMessage,
    });
    const args = createArgs();

    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleResendChannelMessage(sentMessage.id, true);
    });

    expect(mocks.api.resendChannelMessage).toHaveBeenCalledWith(sentMessage.id, true);
    expect(args.observeMessage).toHaveBeenCalledWith(resentMessage);
  });

  it('does not append a byte-perfect resend locally', async () => {
    mocks.api.resendChannelMessage.mockResolvedValue({
      status: 'ok',
      message_id: sentMessage.id,
    });
    const args = createArgs();

    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleResendChannelMessage(sentMessage.id, false);
    });

    expect(args.observeMessage).not.toHaveBeenCalled();
  });

  it('does not append a resend if the user has switched conversations', async () => {
    const resentMessage: Message = {
      ...sentMessage,
      id: 100,
      sender_timestamp: 1700000200,
      received_at: 1700000200,
    };
    mocks.api.resendChannelMessage.mockResolvedValue({
      status: 'ok',
      message_id: resentMessage.id,
      message: resentMessage,
    });
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      const resendPromise = result.current.handleResendChannelMessage(sentMessage.id, true);
      args.activeConversationRef.current = {
        type: 'channel',
        id: 'AA'.repeat(16),
        name: 'Other',
      };
      await resendPromise;
    });

    expect(args.observeMessage).not.toHaveBeenCalled();
  });

  it('merges returned contact data after path discovery', async () => {
    const contactKey = 'aa'.repeat(32);
    const discoveredContact: Contact = {
      public_key: contactKey,
      name: 'Alice',
      type: 1,
      flags: 0,
      direct_path: 'AABB',
      direct_path_len: 2,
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
    const response: PathDiscoveryResponse = {
      contact: discoveredContact,
      forward_path: { path: 'AABB', path_len: 2, path_hash_mode: 0 },
      return_path: { path: 'CC', path_len: 1, path_hash_mode: 0 },
    };
    mocks.api.requestPathDiscovery.mockResolvedValue(response);
    const setContacts = vi.fn();
    const args = createArgs({
      activeConversation: { type: 'contact', id: contactKey, name: 'Alice' },
      activeConversationRef: { current: { type: 'contact', id: contactKey, name: 'Alice' } },
      setContacts,
    });

    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handlePathDiscovery(contactKey);
    });

    expect(mocks.api.requestPathDiscovery).toHaveBeenCalledWith(contactKey);
    expect(setContacts).toHaveBeenCalledTimes(1);
    const updater = setContacts.mock.calls[0][0] as (contacts: Contact[]) => Contact[];
    expect(updater([])).toEqual([discoveredContact]);
  });
});

describe('useConversationActions reactions and replies', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sends a reaction and adds it to the active conversation', async () => {
    const reaction = { ...sentMessage, id: 77, text: 'Radio: @[Bob]👍\n3eykm5rn' };
    mocks.api.reactToMessage.mockResolvedValue(reaction);
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleReactToMessage(42, '👍');
    });

    expect(mocks.api.reactToMessage).toHaveBeenCalledWith(42, '👍');
    expect(args.observeMessage).toHaveBeenCalledWith(reaction);
  });

  it('shows an error toast when sending a reaction fails', async () => {
    mocks.api.reactToMessage.mockRejectedValue(new Error('radio busy'));
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleReactToMessage(42, '👍');
    });

    expect(mocks.toast.error).toHaveBeenCalled();
  });

  it('deletes a message after confirmation and removes it locally', async () => {
    const confirmSpy = confirmMock.mockReset().mockResolvedValue(true);
    mocks.api.deleteMessage.mockResolvedValue({ status: 'ok', deleted: 1 });
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleDeleteMessage(sentMessage);
    });

    expect(confirmSpy).toHaveBeenCalled();
    expect(mocks.api.deleteMessage).toHaveBeenCalledWith(sentMessage.id);
    expect(args.removeMessage).toHaveBeenCalledWith(sentMessage.id);
  });

  it('does not call the API when the delete confirmation is declined', async () => {
    confirmMock.mockReset().mockResolvedValue(false);
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleDeleteMessage(sentMessage);
    });

    expect(mocks.api.deleteMessage).not.toHaveBeenCalled();
    expect(args.removeMessage).not.toHaveBeenCalled();
  });

  it('shows an error toast and does not remove the message when delete fails', async () => {
    confirmMock.mockReset().mockResolvedValue(true);
    mocks.api.deleteMessage.mockRejectedValue(new Error('radio busy'));
    const args = createArgs();
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleDeleteMessage(sentMessage);
    });

    expect(mocks.toast.error).toHaveBeenCalled();
    expect(args.removeMessage).not.toHaveBeenCalled();
  });

  it('prefills a channel reply with the sender mention and a quote', () => {
    const appendText = vi.fn();
    const args = createArgs({
      messageInputRef: { current: { appendText, focus: vi.fn() } },
    });
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleReplyToMessage({ ...sentMessage, text: 'Bob: hello mesh' });
    });

    expect(appendText).toHaveBeenCalledWith('@[Bob] >hello mesh\n');
  });

  it('cuts a long quote to 10 characters with "..."', () => {
    const appendText = vi.fn();
    const args = createArgs({ messageInputRef: { current: { appendText, focus: vi.fn() } } });
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleReplyToMessage({ ...sentMessage, text: 'Bob: Ik ben er om 8 uur' });
    });

    expect(appendText).toHaveBeenCalledWith('@[Bob] >Ik ben er...\n');
  });

  it('sends only the mention when reply quoting is off', () => {
    localStorage.setItem(REPLY_QUOTE_KEY, 'false');
    try {
      const appendText = vi.fn();
      const args = createArgs({ messageInputRef: { current: { appendText, focus: vi.fn() } } });
      const { result } = renderHook(() => useConversationActions(args));

      act(() => {
        result.current.handleReplyToMessage({ ...sentMessage, text: 'Bob: hello mesh' });
      });

      expect(appendText).toHaveBeenCalledWith('@[Bob] ');
    } finally {
      localStorage.removeItem(REPLY_QUOTE_KEY);
    }
  });

  it('quotes in a DM and mentions the contact', () => {
    const appendText = vi.fn();
    const dm: Conversation = { type: 'contact', id: 'ab'.repeat(32), name: 'Carol' };
    const args = createArgs({
      activeConversation: dm,
      activeConversationRef: { current: dm },
      messageInputRef: { current: { appendText, focus: vi.fn() } },
    });
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleReplyToMessage({
        ...sentMessage,
        type: 'PRIV',
        conversation_key: dm.id,
        text: 'see you: at 8',
        outgoing: false,
        sender_name: 'Carol',
      });
    });

    expect(appendText).toHaveBeenCalledWith('@[Carol] >see you: a...\n');
  });

  it('replies to my own DM with the advertised name, never the local nickname', () => {
    const appendText = vi.fn();
    const key = 'ef'.repeat(32);
    // The conversation is named by the nickname, as the sidebar shows it.
    const dm: Conversation = { type: 'contact', id: key, name: 'Mum' };
    const contact = {
      public_key: key,
      name: 'Alice',
      nickname: 'Mum',
      last_advert: 1700000000,
    } as Contact;
    const args = createArgs({
      activeConversation: dm,
      activeConversationRef: { current: dm },
      contactsRef: { current: [contact] },
      messageInputRef: { current: { appendText, focus: vi.fn() } },
    });
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleReplyToMessage({
        ...sentMessage,
        type: 'PRIV',
        conversation_key: key,
        text: 'on my way',
        outgoing: true,
        sender_name: null,
      });
    });

    expect(appendText).toHaveBeenCalledWith('@[Alice] >on my way\n');
    expect(appendText.mock.calls[0][0]).not.toContain('Mum');
  });

  it('mentions the author of a room post, not the room', () => {
    const appendText = vi.fn();
    const room: Conversation = { type: 'contact', id: 'cd'.repeat(32), name: 'Room server' };
    const args = createArgs({
      activeConversation: room,
      activeConversationRef: { current: room },
      messageInputRef: { current: { appendText, focus: vi.fn() } },
    });
    const { result } = renderHook(() => useConversationActions(args));

    act(() => {
      result.current.handleReplyToMessage({
        ...sentMessage,
        type: 'PRIV',
        conversation_key: room.id,
        text: 'meeting moved',
        outgoing: false,
        sender_name: 'Dave',
      });
    });

    expect(appendText).toHaveBeenCalledWith('@[Dave] >meeting mo...\n');
  });

  it('marks a channel message unread from here', async () => {
    const markConversationUnreadFromMessage = vi.fn().mockResolvedValue(undefined);
    const args = createArgs({ markConversationUnreadFromMessage });
    const { result } = renderHook(() => useConversationActions(args));

    const incoming = { ...sentMessage, id: 55, outgoing: false };

    await act(async () => {
      await result.current.handleMarkUnreadFromMessage(incoming);
    });

    expect(markConversationUnreadFromMessage).toHaveBeenCalledWith({
      type: 'channel',
      id: publicChannel.key,
      messageId: 55,
    });
    expect(mocks.toast.success).toHaveBeenCalled();
  });

  it('marks a contact (PRIV) message unread from here', async () => {
    const markConversationUnreadFromMessage = vi.fn().mockResolvedValue(undefined);
    const args = createArgs({ markConversationUnreadFromMessage });
    const { result } = renderHook(() => useConversationActions(args));

    const incoming: Message = {
      ...sentMessage,
      id: 56,
      type: 'PRIV',
      conversation_key: 'aa'.repeat(32),
      outgoing: false,
    };

    await act(async () => {
      await result.current.handleMarkUnreadFromMessage(incoming);
    });

    expect(markConversationUnreadFromMessage).toHaveBeenCalledWith({
      type: 'contact',
      id: 'aa'.repeat(32),
      messageId: 56,
    });
  });

  it('shows an error toast when marking unread fails', async () => {
    const markConversationUnreadFromMessage = vi.fn().mockRejectedValue(new Error('nope'));
    const args = createArgs({ markConversationUnreadFromMessage });
    const { result } = renderHook(() => useConversationActions(args));

    await act(async () => {
      await result.current.handleMarkUnreadFromMessage({ ...sentMessage, outgoing: false });
    });

    expect(mocks.toast.error).toHaveBeenCalled();
  });
});
