import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { getMessages, getMessagesAround, toastError } = vi.hoisted(() => ({
  getMessages: vi.fn(),
  getMessagesAround: vi.fn(),
  toastError: vi.fn(),
}));
vi.mock('../api', () => ({
  api: { getMessages, getMessagesAround },
  isAbortError: (err: unknown) => err instanceof DOMException && err.name === 'AbortError',
}));
vi.mock('../components/ui/sonner', () => ({ toast: { error: toastError } }));

import {
  conversationMessageCache,
  useConversationMessages,
} from '../hooks/useConversationMessages';
import type { Conversation, Message } from '../types';

const conversation: Conversation = { type: 'channel', id: 'CHAN1', name: '#test' };
const message = (id: number): Message =>
  ({
    id,
    type: 'CHAN',
    conversation_key: 'CHAN1',
    text: `message ${id}`,
    sender_timestamp: 1000 + id,
    received_at: 1000 + id,
    outgoing: false,
    acked: 0,
    paths: null,
  }) as Message;
const ids = (messages: Message[]) => messages.map((m) => m.id).sort((a, b) => a - b);
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

async function open(chat = conversation) {
  const view = renderHook(({ chat }) => useConversationMessages(chat), { initialProps: { chat } });
  await waitFor(() => expect(view.result.current.messages).toHaveLength(2));
  return view;
}

beforeEach(() => {
  conversationMessageCache.clear();
  getMessages.mockReset().mockResolvedValue([message(101), message(100)]);
  getMessagesAround.mockReset();
  toastError.mockReset();
});

describe('loadMessagesAround', () => {
  it('keeps the old part until the new one is there', async () => {
    const answer = deferred<unknown>();
    getMessagesAround.mockReturnValueOnce(answer.promise);
    const { result } = await open();
    let done!: Promise<boolean>;
    act(() => void (done = result.current.loadMessagesAround(10)));
    expect(getMessagesAround).toHaveBeenCalledWith(10, 'CHAN', 'CHAN1', expect.anything());
    expect(ids(result.current.messages)).toEqual([100, 101]);
    await act(async () => {
      answer.resolve({ messages: [message(9), message(10)], has_older: true, has_newer: true });
      expect(await done).toBe(true);
    });
    expect(ids(result.current.messages)).toEqual([9, 10]);
    expect(result.current.hasNewerMessages).toBe(true);
    expect(result.current.hasOlderMessages).toBe(true);
  });

  it.each([
    [false, [99, 100, 102]],
    [true, [99, 100]],
  ])(
    'with newer ones left = %s keeps a message that came in only when it fits',
    async (has_newer, expected) => {
      const answer = deferred<unknown>();
      getMessagesAround.mockReturnValueOnce(answer.promise);
      const { result } = await open();
      act(() => void result.current.loadMessagesAround(99));
      act(() => void result.current.observeMessage(message(102)));
      await act(async () => {
        answer.resolve({ messages: [message(99), message(100)], has_older: false, has_newer });
      });
      expect(ids(result.current.messages)).toEqual(expected);
    }
  );

  it('keeps what is shown and says so when it fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    getMessagesAround.mockRejectedValueOnce(new Error('gone'));
    const { result } = await open();
    await act(async () => expect(await result.current.loadMessagesAround(10)).toBe(false));
    expect(ids(result.current.messages)).toEqual([100, 101]);
    expect(toastError).toHaveBeenCalledTimes(1);
  });

  it('drops the answer when another chat was opened meanwhile', async () => {
    const answer = deferred<unknown>();
    getMessagesAround.mockReturnValueOnce(answer.promise);
    const { result, rerender } = await open();
    act(() => void result.current.loadMessagesAround(10));
    rerender({ chat: { ...conversation, id: 'CHAN2' } });
    await act(async () => {
      answer.resolve({ messages: [message(10)], has_older: true, has_newer: true });
    });
    expect(ids(result.current.messages)).not.toContain(10);
    expect(toastError).not.toHaveBeenCalled();
  });
});
