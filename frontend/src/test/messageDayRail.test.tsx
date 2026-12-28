/** The jump rail inside a chat: days counted by the server, only part of them loaded. */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { scrollToIndex, getMessageDays } = vi.hoisted(() => ({
  scrollToIndex: vi.fn(),
  getMessageDays: vi.fn(),
}));
// jsdom has no layout: every row is 50 px.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: Math.min(count, 5) }, (_, index) => ({
        index,
        key: index,
        start: index * 50,
      })),
    getVirtualItemForOffset: (offset: number) => ({
      index: Math.min(count - 1, Math.floor(offset / 50)),
    }),
    getTotalSize: () => count * 50,
    scrollToIndex: (index: number, options: unknown) => scrollToIndex(index, options),
    measureElement: () => {},
    measure: () => {},
    scrollRect: { width: 400, height: 600 },
  }),
}));
vi.mock('../api', async (original) => {
  const actual = await original<typeof import('../api')>();
  return { ...actual, api: { ...actual.api, getMessageDays } };
});

import { MessageList } from '../components/MessageList';
import { LIST_RAIL_QUERY } from '../map/controls/breakpoints';
import type { Message, MessageDaysResponse } from '../types';
import { setSavedListRail } from '../utils/listRailPreference';

/** 100 messages on each of 20, 24 and 28 December 2026, ids 1 to 300. */
const DAYS = [20, 24, 28].map((d) => new Date(2026, 11, d, 9).getTime() / 1000);
const message = (id: number, over: Partial<Message> = {}): Message =>
  ({
    id,
    type: 'CHAN',
    conversation_key: 'CHAN1',
    text: `Alice: message ${id}`,
    sender_timestamp: null,
    received_at: DAYS[Math.floor((id - 1) / 100)] + ((id - 1) % 100),
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Alice',
    ...over,
  }) as Message;
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => message(from + i));
const response: MessageDaysResponse = {
  days: DAYS.map((first_at, i) => ({ first_id: i * 100 + 1, first_at, count: 100 })),
  last_id: 300,
};

let wide: boolean;
let scrollTop: number;
const realMatchMedia = globalThis.matchMedia;
const nav = () => screen.queryByRole('navigation', { name: 'Jump to a day' });
const ticks = () => within(nav()!).getAllByRole('button');
const names = () => ticks().map((tick) => tick.getAttribute('aria-label'));
const current = () => ticks().findIndex((tick) => tick.getAttribute('aria-current') !== null);
const settle = () => act(() => vi.advanceTimersByTimeAsync(50));

type Props = Partial<React.ComponentProps<typeof MessageList>>;
const list = (messages: Message[], props: Props = {}) => (
  <MessageList messages={messages} contacts={[]} loading={false} {...props} />
);
async function show(messages: Message[], props: Props = {}) {
  const view = render(list(messages, props));
  await settle();
  return view;
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 11, 28, 15) });
  localStorage.clear();
  scrollToIndex.mockReset();
  getMessageDays.mockReset().mockResolvedValue(response);
  wide = true;
  scrollTop = 0;
  globalThis.matchMedia = ((query: string) => ({
    matches: query === LIST_RAIL_QUERY && wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof globalThis.matchMedia;
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100 * 50);
  vi.spyOn(HTMLElement.prototype, 'scrollTop', 'get').mockImplementation(() => scrollTop);
  vi.spyOn(HTMLElement.prototype, 'scrollTop', 'set').mockImplementation((value) => {
    scrollTop = value;
  });
});
afterEach(() => {
  act(() => setSavedListRail(true));
  vi.restoreAllMocks();
  vi.useRealTimers();
  globalThis.matchMedia = realMatchMedia;
});

describe('Jump rail in a chat', () => {
  it('has a tick per day of the whole chat, also for days that are not loaded', async () => {
    await show(range(201, 300), { hasOlderMessages: true });
    expect(getMessageDays).toHaveBeenCalledWith('CHAN', 'CHAN1', expect.anything());
    expect(names()).toHaveLength(3);
    expect(names()[0]).toMatch(/20.*, 100 messages$/);
    expect(names()[2]).toBe('Today, 100 messages');
  });

  it('scrolls to the first message of a loaded day', async () => {
    const onLoadAround = vi.fn(async () => true);
    await show(range(151, 300), { hasOlderMessages: true, onLoadAround });
    scrollToIndex.mockReset();
    fireEvent.click(ticks()[2]);
    expect(scrollToIndex).toHaveBeenLastCalledWith(50, { align: 'start' });
    expect(onLoadAround).not.toHaveBeenCalled();
  });

  it('loads a day that is not there and then scrolls to its first message', async () => {
    const onLoadAround = vi.fn(async () => true);
    const { rerender } = await show(range(201, 300), { hasOlderMessages: true, onLoadAround });
    scrollToIndex.mockReset();
    fireEvent.click(ticks()[1]);
    await settle();
    expect(onLoadAround).toHaveBeenCalledWith(101);
    expect(scrollToIndex).not.toHaveBeenCalledWith(expect.anything(), { align: 'start' });
    rerender(
      list(range(51, 200), { hasOlderMessages: true, hasNewerMessages: true, onLoadAround })
    );
    await settle();
    expect(scrollToIndex).toHaveBeenLastCalledWith(50, { align: 'start' });
  });

  it('forgets the jump when the day could not be loaded', async () => {
    const onLoadAround = vi.fn(async () => false);
    const { rerender } = await show(range(201, 300), { hasOlderMessages: true, onLoadAround });
    scrollTop = 2000;
    fireEvent.click(ticks()[0]);
    await settle();
    scrollToIndex.mockReset();
    rerender(list(range(1, 300), { onLoadAround }));
    await settle();
    expect(scrollToIndex).not.toHaveBeenCalledWith(0, { align: 'start' });
  });

  it('marks the day in view, and the last one only at the real end of the chat', async () => {
    scrollTop = 100 * 50 - 600;
    const { container, rerender } = await show(range(51, 150), {
      hasOlderMessages: true,
      hasNewerMessages: true,
    });
    const pane = container.querySelector('.overflow-y-auto')!;
    fireEvent.scroll(pane);
    await settle();
    expect(current()).toBe(1);
    scrollTop = 0;
    fireEvent.scroll(pane);
    await settle();
    expect(current()).toBe(0);
    rerender(list(range(201, 300), { hasOlderMessages: true }));
    scrollTop = 100 * 50 - 600;
    fireEvent.scroll(pane);
    await settle();
    expect(current()).toBe(2);
  });

  it('counts a new message that is shown, not one that a filter hides', async () => {
    const { rerender } = await show(range(201, 300), {
      hasOlderMessages: true,
      hideSpam: true,
      spamGuardEnabled: true,
    });
    const received_at = DAYS[2] + 200;
    const more = [...range(201, 300), message(301, { received_at })];
    rerender(list(more, { hasOlderMessages: true, hideSpam: true, spamGuardEnabled: true }));
    expect(names()[2]).toBe('Today, 101 messages');
    rerender(
      list([...more, message(302, { received_at, spam: true })], {
        hasOlderMessages: true,
        hideSpam: true,
        spamGuardEnabled: true,
      })
    );
    expect(names()[2]).toBe('Today, 101 messages');
  });

  it('counts again after a filter change and after a deletion', async () => {
    const { rerender } = await show(range(201, 300), { hasOlderMessages: true });
    expect(getMessageDays).toHaveBeenCalledTimes(1);
    rerender(
      list(range(201, 300), { hasOlderMessages: true, hideSpam: true, spamGuardEnabled: true })
    );
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(getMessageDays).toHaveBeenCalledTimes(2);
    rerender(
      list(range(201, 299), { hasOlderMessages: true, hideSpam: true, spamGuardEnabled: true })
    );
    await act(() => vi.advanceTimersByTimeAsync(1100));
    expect(getMessageDays).toHaveBeenCalledTimes(3);
  });

  it('is not over the list of bookmarks', async () => {
    await show(range(201, 300));
    expect(nav()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Filter messages' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Bookmarked only/ }));
    expect(nav()).toBeNull();
  });

  it('stays away on a small screen, when switched off, in a room and when the count fails', async () => {
    wide = false;
    (await show(range(201, 300))).unmount();
    wide = true;
    (await show(range(201, 300), { preSorted: true })).unmount();
    act(() => setSavedListRail(false));
    (await show(range(201, 300))).unmount();
    expect(getMessageDays).not.toHaveBeenCalled();
    act(() => setSavedListRail(true));
    vi.spyOn(console, 'debug').mockImplementation(() => {});
    getMessageDays.mockRejectedValue(new Error('no'));
    await show(range(201, 300));
    expect(getMessageDays).toHaveBeenCalledTimes(1);
    expect(nav()).toBeNull();
  });
});
