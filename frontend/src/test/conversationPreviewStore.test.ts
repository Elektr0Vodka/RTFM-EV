import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const getConversationPreviews = vi.fn();
vi.mock('../api', () => ({ api: { getConversationPreviews: () => getConversationPreviews() } }));

import {
  getConversationPreview,
  requestConversationPreviewRefresh,
  resetConversationPreviewsForTests,
  retainConversationPreviews,
} from '../stores/conversationPreviewStore';
import type { Message } from '../types';
import { emitLiveMessageEvent } from '../utils/messageEvents';

const CHAN = 'A1'.repeat(16);
const DM = 'aa'.repeat(32);

function message(extra: Partial<Message>): Message {
  return {
    id: 1,
    type: 'CHAN',
    conversation_key: CHAN,
    text: 'Ann: hi',
    sender_timestamp: 100,
    received_at: 100,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Ann',
    ...extra,
  } as Message;
}

async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('conversation preview store', () => {
  beforeEach(() => {
    resetConversationPreviewsForTests();
    getConversationPreviews.mockReset();
  });
  afterEach(() => {
    resetConversationPreviewsForTests();
    vi.useRealTimers();
  });

  it('loads once when the first list mounts, then follows live messages', async () => {
    getConversationPreviews.mockResolvedValue({
      previews: {
        [`channel-${CHAN}`]: {
          message_id: 5,
          text: 'Ann: old',
          sender_name: 'Ann',
          outgoing: false,
          received_at: 50,
        },
      },
    });
    const release = retainConversationPreviews();
    const second = retainConversationPreviews();
    await flush();
    expect(getConversationPreviews).toHaveBeenCalledTimes(1);
    expect(getConversationPreview(`channel-${CHAN}`)?.text).toBe('Ann: old');

    emitLiveMessageEvent({ kind: 'message', message: message({ id: 6, received_at: 60 }) });
    expect(getConversationPreview(`channel-${CHAN}`)?.message_id).toBe(6);

    // Sent from here: an outgoing DM becomes that chat's preview.
    emitLiveMessageEvent({
      kind: 'message',
      message: message({
        id: 7,
        type: 'PRIV',
        conversation_key: DM,
        text: 'on my way',
        outgoing: true,
        sender_name: null,
      }),
    });
    expect(getConversationPreview(`contact-${DM}`)).toMatchObject({
      text: 'on my way',
      outgoing: true,
    });
    second();
    release();
  });

  it('ignores hidden and older messages but takes an update of the same message', async () => {
    getConversationPreviews.mockResolvedValue({ previews: {} });
    const release = retainConversationPreviews();
    await flush();

    emitLiveMessageEvent({ kind: 'message', message: message({ id: 10, received_at: 100 }) });
    emitLiveMessageEvent({
      kind: 'message',
      message: message({ id: 11, received_at: 200, text: 'Spam: buy' }),
      hidden: true,
    });
    emitLiveMessageEvent({ kind: 'message', message: message({ id: 9, received_at: 90 }) });
    expect(getConversationPreview(`channel-${CHAN}`)?.message_id).toBe(10);

    emitLiveMessageEvent({
      kind: 'message',
      message: message({ id: 10, received_at: 100, text: 'Ann: edited' }),
    });
    expect(getConversationPreview(`channel-${CHAN}`)?.text).toBe('Ann: edited');
    release();
  });

  it('refetches (debounced) on request, and not while no list is mounted', async () => {
    vi.useFakeTimers();
    getConversationPreviews.mockResolvedValue({ previews: {} });
    requestConversationPreviewRefresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(getConversationPreviews).not.toHaveBeenCalled();

    const release = retainConversationPreviews();
    await vi.advanceTimersByTimeAsync(0);
    expect(getConversationPreviews).toHaveBeenCalledTimes(1);

    requestConversationPreviewRefresh();
    requestConversationPreviewRefresh();
    requestConversationPreviewRefresh();
    await vi.advanceTimersByTimeAsync(1000);
    expect(getConversationPreviews).toHaveBeenCalledTimes(2);
    release();
  });

  it('a refetch drops a deleted preview but keeps a newer live one', async () => {
    getConversationPreviews.mockResolvedValueOnce({
      previews: {
        [`channel-${CHAN}`]: {
          message_id: 5,
          text: 'Ann: gone',
          sender_name: 'Ann',
          outgoing: false,
          received_at: 50,
        },
        [`contact-${DM}`]: {
          message_id: 3,
          text: 'hi',
          sender_name: null,
          outgoing: false,
          received_at: 30,
        },
      },
    });
    const release = retainConversationPreviews();
    await flush();

    // The refetch answers late: a live message arrives while it is out.
    let answer: (value: unknown) => void = () => {};
    getConversationPreviews.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    vi.useFakeTimers();
    requestConversationPreviewRefresh();
    await vi.advanceTimersByTimeAsync(300);
    emitLiveMessageEvent({
      kind: 'message',
      message: message({
        id: 8,
        type: 'PRIV',
        conversation_key: DM,
        text: 'newer',
        sender_name: null,
        received_at: 80,
      }),
    });
    answer({
      previews: {
        [`channel-${CHAN}`]: {
          message_id: 4,
          text: 'Ann: before',
          sender_name: 'Ann',
          outgoing: false,
          received_at: 40,
        },
        [`contact-${DM}`]: {
          message_id: 3,
          text: 'hi',
          sender_name: null,
          outgoing: false,
          received_at: 30,
        },
      },
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(getConversationPreview(`channel-${CHAN}`)?.message_id).toBe(4);
    expect(getConversationPreview(`contact-${DM}`)?.message_id).toBe(8);
    release();
  });
});
