import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// jsdom has no layout, so the real virtualizer mounts no rows: render them all.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({
    count,
    estimateSize,
    getItemKey,
  }: {
    count: number;
    estimateSize: () => number;
    getItemKey: (i: number) => string;
  }) => ({
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: getItemKey(index),
        start: index * estimateSize(),
        size: estimateSize(),
      })),
    getTotalSize: () => count * estimateSize(),
    measure: () => {},
    measureElement: () => {},
    scrollToIndex: () => {},
  }),
}));

const getConversationPreviews = vi.fn();
vi.mock('../api', () => ({ api: { getConversationPreviews: () => getConversationPreviews() } }));

import { ChatListColumn } from '../components/chatlist/ChatListColumn';
import { resetConversationPreviewsForTests } from '../stores/conversationPreviewStore';
import type { Channel, Contact, ContactGroup } from '../types';
import {
  CHAT_LIST_COLLAPSED_KEY,
  CHAT_LIST_FILTER_KEY,
  CHAT_LIST_SORT_KEY,
} from '../utils/chatListPreference';
import { emitLiveMessageEvent } from '../utils/messageEvents';

const ALICE = 'aa'.repeat(32);
const BOB = 'bb'.repeat(32);
const PUBLIC = 'A1'.repeat(16);
const TEAM = 'C3'.repeat(16);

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

function channel(key: string, name: string): Channel {
  return {
    key,
    name,
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
  } as Channel;
}

const contacts = [contact(ALICE, 'Alice', { nickname: 'Ali' }), contact(BOB, 'Bob')];
const channels = [channel(PUBLIC, 'Public'), channel(TEAM, '#team')];
const groups: ContactGroup[] = [{ id: 'g1', name: 'Crew', contact_keys: [BOB], channel_keys: [] }];
const now = Math.floor(Date.now() / 1000);

function renderColumn(extra: Partial<Parameters<typeof ChatListColumn>[0]> = {}) {
  const props = {
    contacts,
    channels,
    activeConversation: null,
    onSelectConversation: vi.fn(),
    lastMessageTimes: {
      [`channel-${PUBLIC}`]: now - 60,
      [`contact-${ALICE}`]: now - 600,
      [`channel-${TEAM}`]: now - 3600,
    },
    unreadCounts: { [`contact-${ALICE}`]: 3 },
    mentions: {},
    onMarkAllRead: vi.fn(),
    contactGroups: groups,
    ...extra,
  };
  const view = render(<ChatListColumn {...props} />);
  return { ...view, props };
}

const rowNames = () =>
  screen.getAllByTestId('chat-list-row').map((row) => row.querySelector('.truncate')!.textContent);

async function flush() {
  await act(async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
  });
}

describe('ChatListColumn', () => {
  beforeEach(() => {
    localStorage.clear();
    resetConversationPreviewsForTests();
    getConversationPreviews.mockReset().mockResolvedValue({
      previews: {
        [`channel-${PUBLIC}`]: {
          message_id: 1,
          text: 'Ann: hello @[Ali] **there**',
          sender_name: 'Ann',
          outgoing: false,
          received_at: now - 60,
        },
        [`contact-${ALICE}`]: {
          message_id: 2,
          text: 'see you',
          sender_name: null,
          outgoing: true,
          received_at: now - 600,
        },
      },
    });
  });
  afterEach(() => resetConversationPreviewsForTests());

  it('lists every chat newest first with a readable preview, time and unread badge', async () => {
    renderColumn();
    await flush();

    expect(rowNames()).toEqual(['Public', 'Ali', '#team', 'Bob']);
    const [publicRow, aliRow, teamRow] = screen.getAllByTestId('chat-list-row');
    expect(within(publicRow).getByTestId('chat-list-preview')).toHaveTextContent(
      'Ann: hello @Ali there'
    );
    expect(within(publicRow).getByText('1m')).toBeInTheDocument();
    expect(within(aliRow).getByTestId('chat-list-preview')).toHaveTextContent('You: see you');
    expect(within(aliRow).getByTestId('chat-list-unread')).toHaveTextContent('3');
    expect(within(teamRow).getByTestId('chat-list-preview')).toHaveTextContent('No messages yet');
    expect(within(teamRow).getByTestId('chat-list-channel-tile')).toHaveTextContent('TE');
  });

  it('updates a preview from a live message', async () => {
    renderColumn();
    await flush();
    act(() => {
      emitLiveMessageEvent({
        kind: 'message',
        message: {
          id: 9,
          type: 'CHAN',
          conversation_key: PUBLIC,
          text: 'Bob: fresh news',
          sender_timestamp: now,
          received_at: now,
          paths: null,
          txt_type: 0,
          signature: null,
          sender_key: null,
          outgoing: false,
          acked: 0,
          sender_name: 'Bob',
        },
      });
    });
    const publicRow = screen.getAllByTestId('chat-list-row')[0];
    expect(within(publicRow).getByTestId('chat-list-preview')).toHaveTextContent('Bob: fresh news');
  });

  it('filters with the pills, including contact groups, and remembers the choice', async () => {
    renderColumn();
    await flush();
    const pills = screen.getByRole('radiogroup', { name: 'Filter chats' });

    fireEvent.click(within(pills).getByRole('radio', { name: /Channels/ }));
    expect(rowNames()).toEqual(['Public', '#team']);
    fireEvent.click(within(pills).getByRole('radio', { name: /Contacts/ }));
    expect(rowNames()).toEqual(['Ali', 'Bob']);
    fireEvent.click(within(pills).getByRole('radio', { name: /Crew/ }));
    expect(rowNames()).toEqual(['Bob']);
    expect(localStorage.getItem(CHAT_LIST_FILTER_KEY)).toBe('group:g1');
  });

  it('searches by name, nickname and key', async () => {
    renderColumn();
    await flush();
    const search = screen.getByRole('textbox', { name: 'Search conversations' });
    fireEvent.change(search, { target: { value: 'alice' } });
    expect(rowNames()).toEqual(['Ali']);
    fireEvent.change(search, { target: { value: 'bbbb' } });
    expect(rowNames()).toEqual(['Bob']);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.queryAllByTestId('chat-list-row')).toHaveLength(0);
    expect(screen.getByText('No matches found')).toBeInTheDocument();
  });

  it('sorts by name from the sort menu', async () => {
    renderColumn();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Sort: Recent activity' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Name' }));
    expect(rowNames()).toEqual(['#team', 'Ali', 'Bob', 'Public']);
    expect(localStorage.getItem(CHAT_LIST_SORT_KEY)).toBe('name');
  });

  it('moves with the arrow keys and opens a chat with Enter or a click', async () => {
    const { props } = renderColumn();
    await flush();
    const search = screen.getByRole('textbox', { name: 'Search conversations' });
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    const rows = screen.getAllByTestId('chat-list-row');
    expect(document.activeElement).toBe(rows[0]);
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows[1]);
    fireEvent.keyDown(rows[1], { key: 'End' });
    expect(document.activeElement).toBe(rows[3]);
    fireEvent.keyDown(rows[3], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(rows[2]);
    // Rows are buttons: Enter activates them as a click.
    fireEvent.click(rows[2]);
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'channel',
      id: TEAM,
      name: '#team',
    });
    // One tab stop for the whole list.
    expect(rows.filter((r) => r.tabIndex === 0)).toHaveLength(1);
  });

  it('marks the open chat and offers Mark all as read only with unread chats', async () => {
    const { props, rerender } = renderColumn({
      activeConversation: { type: 'contact', id: ALICE, name: 'Ali' },
    });
    await flush();
    expect(screen.getAllByTestId('chat-list-row')[1]).toHaveAttribute('aria-current', 'page');
    const markAll = screen.getByRole('button', { name: 'Mark all as read' });
    fireEvent.click(markAll);
    expect(props.onMarkAllRead).toHaveBeenCalledTimes(1);
    rerender(<ChatListColumn {...props} unreadCounts={{}} />);
    expect(screen.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
  });

  it('collapses to a strip of tiles with unread dots, remembered in the browser', async () => {
    renderColumn();
    await flush();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse chat list' }));
    expect(localStorage.getItem(CHAT_LIST_COLLAPSED_KEY)).toBe('true');
    expect(screen.getByTestId('chat-list-column')).toHaveAttribute('data-collapsed', 'true');
    const tiles = screen.getAllByTestId('chat-list-tile');
    expect(tiles).toHaveLength(4);
    expect(tiles[1]).toHaveAccessibleName('Ali, 3 unread messages');
    expect(within(tiles[1]).getByTestId('chat-list-tile-dot')).toBeInTheDocument();
    expect(screen.queryByTestId('chat-list-row')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Expand chat list' }));
    expect(screen.getAllByTestId('chat-list-row')).toHaveLength(4);
  });

  it('starts collapsed when the browser remembers it', async () => {
    localStorage.setItem(CHAT_LIST_COLLAPSED_KEY, 'true');
    renderColumn();
    await flush();
    expect(screen.getAllByTestId('chat-list-tile')).toHaveLength(4);
  });
});

describe('ChatListColumn Blocked filter', () => {
  const pill = () => screen.queryByRole('radio', { name: /^Blocked/ });
  const choose = () => fireEvent.click(pill()!);
  beforeEach(() => localStorage.clear());

  it('is absent while no contact is blocked', () => {
    renderColumn({ onOpenBlocked: vi.fn() });
    expect(pill()).toBeNull();
  });

  it('is absent without a Blocked view to lead to (observer viewpoint)', () => {
    renderColumn({ blockedKeys: [BOB] });
    expect(pill()).toBeNull();
    expect(screen.queryByRole('button', { name: /^Blocked \(/ })).toBeNull();
  });

  it('lists the blocked contacts, and the other filters leave them out', () => {
    renderColumn({ onOpenBlocked: vi.fn(), blockedKeys: [BOB] });
    expect(screen.queryByRole('button', { name: /^Blocked \(/ })).toBeNull();
    expect(pill()).toHaveTextContent('Blocked1');
    expect(rowNames()).not.toContain('Bob');
    choose();
    expect(rowNames()).toEqual(['Bob']);
    expect(localStorage.getItem(CHAT_LIST_FILTER_KEY)).toBe('blocked');
  });

  it('shows no message, time, unread count or new mark of a blocked contact', async () => {
    getConversationPreviews.mockReset().mockResolvedValue({
      previews: {
        [`contact-${ALICE}`]: {
          message_id: 2,
          text: 'secret words',
          sender_name: null,
          outgoing: false,
          received_at: now - 600,
        },
      },
    });
    resetConversationPreviewsForTests();
    renderColumn({
      onOpenBlocked: vi.fn(),
      blockedKeys: [ALICE],
      mentions: { [`contact-${ALICE}`]: true },
      isConversationNotificationsEnabled: () => true,
    });
    await flush();
    choose();
    const row = screen.getByTestId('chat-list-row');
    expect(row).not.toHaveTextContent('secret words');
    expect(within(row).getByTestId('chat-list-preview')).toHaveTextContent('Blocked');
    expect(row.querySelector('time')).toBeNull();
    expect(within(row).queryByTestId('chat-list-unread')).toBeNull();
    expect(within(row).queryByLabelText('New')).toBeNull();
    expect(within(row).queryByLabelText('Notifications enabled')).toBeNull();
    resetConversationPreviewsForTests();
  });

  it('opens the page of a blocked contact', () => {
    const { props } = renderColumn({ onOpenBlocked: vi.fn(), blockedKeys: [BOB] });
    choose();
    fireEvent.click(screen.getByTestId('chat-list-row'));
    expect(props.onSelectConversation).toHaveBeenCalledWith({
      type: 'contact',
      id: BOB,
      name: 'Bob',
    });
  });

  it('keeps a short way to the Contact Manager under the list', () => {
    const onOpenBlocked = vi.fn();
    renderColumn({ onOpenBlocked, blockedKeys: [BOB], blockedNames: ['Ghost'] });
    expect(screen.queryByTestId('chat-list-blocked-manage')).toBeNull();
    choose();
    const link = screen.getByTestId('chat-list-blocked-manage');
    expect(link).toHaveTextContent('1 block without a contact: see Contact Manager');
    fireEvent.click(link);
    expect(onOpenBlocked).toHaveBeenCalledTimes(1);
  });

  it('searches the blocked list, and goes back to All with nothing blocked', () => {
    const { rerender, props } = renderColumn({ onOpenBlocked: vi.fn(), blockedKeys: [BOB] });
    choose();
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'bo' } });
    expect(rowNames()).toEqual(['Bob']);
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: '' } });
    rerender(<ChatListColumn {...props} blockedKeys={[]} />);
    expect(pill()).toBeNull();
    expect(screen.getByRole('radio', { name: /^All/ })).toHaveAttribute('aria-checked', 'true');
    expect(rowNames()).toContain('Bob');
  });

  it('keeps an icon to the Contact Manager on the collapsed strip', () => {
    const onOpenBlocked = vi.fn();
    localStorage.setItem(CHAT_LIST_COLLAPSED_KEY, 'true');
    renderColumn({ onOpenBlocked, blockedKeys: [BOB] });
    fireEvent.click(screen.getByRole('button', { name: 'Blocked (1)' }));
    expect(onOpenBlocked).toHaveBeenCalledTimes(1);
  });
});
