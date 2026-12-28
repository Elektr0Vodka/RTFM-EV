import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { scrollToIndex, ROWS } = vi.hoisted(() => ({ scrollToIndex: vi.fn(), ROWS: 60 }));
// jsdom has no layout: mount the first rows only. Rows here are 60 px, more than
// the column's estimate, so a jump has to go by the measured starts.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getVirtualItems: () =>
      Array.from({ length: Math.min(count, 5) }, (_, index) => ({
        index,
        key: index,
        start: index * ROWS,
        size: ROWS,
      })),
    measurementsCache: Array.from({ length: count }, (_, index) => ({ start: index * ROWS })),
    getTotalSize: () => count * ROWS,
    measure: () => {},
    measureElement: () => {},
    scrollToIndex,
  }),
}));
vi.mock('../api', () => ({
  api: { getConversationPreviews: () => Promise.resolve({ previews: {} }) },
}));

import { ChatListColumn } from '../components/chatlist/ChatListColumn';
import { LIST_RAIL_QUERY } from '../map/controls/breakpoints';
import type { Contact } from '../types';
import { setSavedChatListCollapsed } from '../utils/chatListPreference';
import { setSavedListRail } from '../utils/listRailPreference';

const now = Math.floor(Date.now() / 1000);
const contacts = Array.from({ length: 200 }, (_, i) => ({
  public_key: i.toString(16).padStart(4, '0').padEnd(64, 'a'),
  name: `${String.fromCharCode(65 + Math.floor(i / 10))} node ${i}`,
  type: 1,
  favorite: i < 5,
  last_seen: null,
  last_advert: null,
})) as Contact[];
/** The first 50 chats have a message. */
const times = Object.fromEntries(
  contacts.slice(0, 50).map((c) => [`contact-${c.public_key}`, now])
);

const column = () => (
  <ChatListColumn
    contacts={contacts}
    channels={[]}
    activeConversation={null}
    onSelectConversation={() => {}}
    lastMessageTimes={times}
    unreadCounts={{}}
    mentions={{}}
    onMarkAllRead={() => {}}
  />
);

let matching: Set<string>;
const realMatchMedia = globalThis.matchMedia;
const strip = () => document.querySelector('[data-slot="list-rail-strip"]');
const names = () =>
  within(screen.getByRole('navigation', { name: 'Jump in the chat list' }))
    .getAllByRole('button')
    .map((b) => b.getAttribute('aria-label')!);

beforeEach(() => {
  scrollToIndex.mockClear();
  localStorage.clear();
  matching = new Set([LIST_RAIL_QUERY]);
  globalThis.matchMedia = ((query: string) => ({
    matches: matching.has(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof globalThis.matchMedia;
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(200 * ROWS);
});
afterEach(() => {
  act(() => {
    setSavedListRail(true);
    setSavedChatListCollapsed(false);
  });
  vi.restoreAllMocks();
  globalThis.matchMedia = realMatchMedia;
});

describe('Chat list jump rail', () => {
  it('follows the sort and the search', () => {
    render(column());
    expect(names()).toEqual(['Favorites, 5 chats', 'Today, 45 chats', 'No messages, 150 chats']);
    fireEvent.click(screen.getByRole('button', { name: /^Sort/ }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Name' }));
    expect(names()[0]).toBe('Favorites, 5 chats');
    expect(names()[1]).toMatch(/^A, /);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'node 199' } });
    expect(screen.queryByRole('navigation', { name: 'Jump in the chat list' })).toBeNull();
  });

  it('jumps by where the rows really start', () => {
    render(column());
    fireEvent.click(screen.getByRole('button', { name: 'No messages, 150 chats' }));
    expect(screen.getByTestId('chat-list').scrollTop).toBe(50 * ROWS - 2 * 600);
    expect(scrollToIndex).toHaveBeenLastCalledWith(50, { align: 'start', behavior: 'smooth' });
  });

  it('takes no width and keeps the group name out of the narrow column', () => {
    render(column());
    expect(strip()).toHaveClass('absolute', 'pointer-events-none');
    expect(document.querySelector('[data-slot="list-rail-current"]')).toBeNull();
  });

  it('goes away with the switch, on the folded strip and on a touch screen', () => {
    const view = render(column());
    expect(strip()).not.toBeNull();
    act(() => setSavedListRail(false));
    expect(strip()).toBeNull();
    act(() => setSavedListRail(true));
    expect(strip()).not.toBeNull();
    act(() => setSavedChatListCollapsed(true));
    expect(strip()).toBeNull();
    act(() => setSavedChatListCollapsed(false));
    view.unmount();
    matching.clear();
    render(column());
    expect(strip()).toBeNull();
  });
});
