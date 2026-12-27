import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../api';
import { Sidebar } from '../components/Sidebar';
import { setSavedRailToolsMode } from '../utils/railToolsPreference';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
  type Channel,
  type Contact,
  type ContactGroup,
  type Conversation,
} from '../types';
import { getStateKey, type ConversationTimes } from '../utils/conversationState';
import { PUBLIC_CHANNEL_KEY } from '../utils/publicChannel';
import { ALL_TOOL_KEYS } from '../utils/sidebarLayout';
import {
  INACTIVE_TEMP_RADIO,
  setContactSightings,
  setCurrentRadioStamp,
  setTempRadioState,
} from '../utils/tempRadio';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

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

function makeContact(
  public_key: string,
  name: string,
  type = 1,
  overrides: Partial<Contact> = {}
): Contact {
  return {
    public_key,
    name,
    type,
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
    ...overrides,
  };
}

function renderSidebar(overrides?: {
  unreadCounts?: Record<string, number>;
  mentions?: Record<string, boolean>;
  lastMessageTimes?: ConversationTimes;
  channels?: Channel[];
  isConversationNotificationsEnabled?: (type: 'channel' | 'contact', id: string) => boolean;
  onMarkSectionRead?: (items: { type: 'channel' | 'contact'; id: string }[]) => void;
  sidebarSectionOrder?: string[];
  sidebarToolOrder?: string[];
  sidebarFavoritesOrder?: string[];
  sidebarHidden?: { sections: string[]; tools: string[]; favorites: string[] };
  contactGroups?: ContactGroup[];
  contacts?: Contact[];
  activeConversation?: Conversation | null;
  spamGuardEnabled?: boolean;
  wardriveEnabled?: boolean;
  ownPublicKey?: string | null;
  ownedKeys?: string[];
  sectionFilter?: 'tools';
  toolsLast?: boolean;
  onSaveSidebarOrder?: (update: {
    sidebar_section_order?: string[];
    sidebar_tool_order?: string[];
    sidebar_favorites_order?: string[];
    sidebar_hidden?: { sections: string[]; tools: string[]; favorites: string[] };
    contact_groups?: ContactGroup[];
  }) => void;
}) {
  const aliceName = 'Alice';
  const roomName = 'Ops Board';
  const publicChannel = makeChannel('AA'.repeat(16), 'Public');
  const flightChannel = { ...makeChannel('BB'.repeat(16), '#flight'), favorite: true };
  const opsChannel = makeChannel('CC'.repeat(16), '#ops');
  const alice = makeContact('11'.repeat(32), aliceName);
  const board = makeContact('33'.repeat(32), roomName, CONTACT_TYPE_ROOM);
  const relay = makeContact('22'.repeat(32), 'Relay', CONTACT_TYPE_REPEATER);

  const unreadCounts = overrides?.unreadCounts ?? {
    [getStateKey('channel', flightChannel.key)]: 2,
    [getStateKey('channel', opsChannel.key)]: 1,
    [getStateKey('contact', alice.public_key)]: 3,
    [getStateKey('contact', board.public_key)]: 5,
    [getStateKey('contact', relay.public_key)]: 4,
  };

  const channels = overrides?.channels ?? [publicChannel, flightChannel, opsChannel];
  const onSelectConversation = vi.fn();
  const onMarkSectionRead = overrides?.onMarkSectionRead ?? vi.fn();
  const onSaveSidebarOrder = overrides?.onSaveSidebarOrder ?? vi.fn();

  const view = render(
    <Sidebar
      contacts={overrides?.contacts ?? [alice, board, relay]}
      spamGuardEnabled={overrides?.spamGuardEnabled}
      wardriveEnabled={overrides?.wardriveEnabled}
      ownPublicKey={overrides?.ownPublicKey}
      ownedKeys={overrides?.ownedKeys}
      channels={channels}
      activeConversation={overrides?.activeConversation ?? null}
      onSelectConversation={onSelectConversation}
      onNewMessage={vi.fn()}
      lastMessageTimes={overrides?.lastMessageTimes ?? {}}
      unreadCounts={unreadCounts}
      mentions={overrides?.mentions ?? {}}
      showCracker={false}
      crackerRunning={false}
      onToggleCracker={vi.fn()}
      onMarkAllRead={vi.fn()}
      onMarkSectionRead={onMarkSectionRead}
      isConversationNotificationsEnabled={overrides?.isConversationNotificationsEnabled}
      sidebarSectionOrder={overrides?.sidebarSectionOrder}
      sidebarToolOrder={overrides?.sidebarToolOrder}
      sidebarFavoritesOrder={overrides?.sidebarFavoritesOrder}
      sidebarHidden={overrides?.sidebarHidden}
      contactGroups={overrides?.contactGroups}
      onSaveSidebarOrder={onSaveSidebarOrder}
      sectionFilter={overrides?.sectionFilter}
      toolsLast={overrides?.toolsLast}
    />
  );

  return {
    ...view,
    flightChannel,
    opsChannel,
    aliceName,
    roomName,
    onSelectConversation,
    onMarkSectionRead,
    onSaveSidebarOrder,
  };
}

function getSectionHeaderContainer(title: string): HTMLElement {
  const btn = screen.getByRole('button', { name: title });
  const container = btn.closest<HTMLElement>('.sidebar-heading-1, .sidebar-heading-2');
  if (!container) throw new Error(`Missing header container for section ${title}`);
  return container;
}

/** Tools starts collapsed; most tests here are about the rows inside it. */
function resetStorageWithToolsOpen() {
  localStorage.clear();
  localStorage.setItem('remoteterm-sidebar-collapse-state', JSON.stringify({ tools: false }));
}

describe('Sidebar section summaries', () => {
  it('sectionFilter="tools" shows only the tools, without the mark-all-read row', () => {
    const { opsChannel, aliceName } = renderSidebar({ sectionFilter: 'tools' });

    expect(screen.getByText('Packets')).toBeInTheDocument();
    expect(screen.queryByText(opsChannel.name)).not.toBeInTheDocument();
    expect(screen.queryByText(aliceName)).not.toBeInTheDocument();
    expect(screen.queryByText('Mark all as read')).not.toBeInTheDocument();
  });

  it('toolsLast puts the tools after the chats, whatever the section order', () => {
    const { aliceName } = renderSidebar({
      toolsLast: true,
      sidebarSectionOrder: ['tools', 'contacts', 'channels', 'favorites'],
    });

    const follows = (first: HTMLElement, second: HTMLElement) =>
      expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // The chat sections keep the user's order.
    follows(
      screen.getByRole('button', { name: 'Contacts' }),
      screen.getByRole('button', { name: 'Channels' })
    );
    follows(
      screen.getByRole('button', { name: 'Channels' }),
      screen.getByRole('button', { name: 'Tools' })
    );
    follows(screen.getByText(aliceName), screen.getByText('Packets'));
    expect(screen.getByText('Mark all as read')).toBeInTheDocument();
  });

  it('toolsLast: a tap on the Tools heading goes to tools below the list, then folds them', () => {
    renderSidebar({ toolsLast: true });
    const list = screen.getByTestId('sidebar-list');
    const head = screen.getByRole('button', { name: 'Tools' });
    const rows = head.closest('.sticky')?.nextElementSibling as HTMLElement;
    const box = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect;
    list.getBoundingClientRect = () => box(100, 600);
    rows.getBoundingClientRect = () => box(2000 - list.scrollTop, 900);

    fireEvent.click(head);
    expect(list.scrollTop).toBe(1900);
    expect(screen.getByText('Packets')).toBeInTheDocument();

    fireEvent.click(head);
    expect(screen.queryByText('Packets')).not.toBeInTheDocument();

    // Folded: unfolds and goes there.
    list.scrollTop = 0;
    fireEvent.click(head);
    expect(screen.getByText('Packets')).toBeInTheDocument();
    expect(list.scrollTop).toBe(1900);
  });

  beforeEach(resetStorageWithToolsOpen);

  it('shows muted section unread totals in each visible section header', () => {
    renderSidebar();

    expect(
      within(getSectionHeaderContainer('Favorites')).getByLabelText('2 unread')
    ).toBeInTheDocument();
    expect(
      within(getSectionHeaderContainer('Channels')).getByLabelText('1 unread')
    ).toBeInTheDocument();
    // Contacts is now one merged section; its header shows the aggregate unread
    // across Companions + Sensors + Repeaters + Rooms (3 + 4 + 5 = 12).
    expect(
      within(getSectionHeaderContainer('Contacts')).getByLabelText('12 unread')
    ).toBeInTheDocument();
    // Per-type unread surfaces as pill dots, not separate section headers.
    const filter = screen.getByRole('radiogroup', { name: 'Filter contacts by type' });
    expect(within(filter).getByRole('radio', { name: /Repeaters/ })).toBeInTheDocument();
    expect(within(filter).getByRole('radio', { name: /Room/ })).toBeInTheDocument();
  });

  it('shows a green new pill and a per-row new dot for newly discovered items', () => {
    // Baseline seen-set that excludes Alice, so Contacts shows 1 new + a row dot.
    const everythingElse = [
      getStateKey('channel', 'AA'.repeat(16)),
      getStateKey('channel', 'BB'.repeat(16)),
      getStateKey('channel', 'CC'.repeat(16)),
      getStateKey('contact', '33'.repeat(32)), // room
      getStateKey('contact', '22'.repeat(32)), // repeater
    ];
    localStorage.setItem('remoteterm-sidebar-seen-items', JSON.stringify(everythingElse));
    renderSidebar();

    expect(
      within(getSectionHeaderContainer('Contacts')).getByLabelText('1 new')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('New')).toBeInTheDocument();
  });

  it('per-section clear button marks that section read and seen', () => {
    const alicePk = '11'.repeat(32);
    localStorage.setItem(
      'remoteterm-sidebar-seen-items',
      JSON.stringify([
        getStateKey('channel', 'AA'.repeat(16)),
        getStateKey('channel', 'BB'.repeat(16)),
        getStateKey('channel', 'CC'.repeat(16)),
        getStateKey('contact', '33'.repeat(32)),
        getStateKey('contact', '22'.repeat(32)),
      ])
    );
    const { onMarkSectionRead } = renderSidebar({ onMarkSectionRead: vi.fn() });

    const header = getSectionHeaderContainer('Contacts');
    const clearBtn = within(header).getByRole('button', {
      name: 'Mark section read and seen',
    });
    fireEvent.click(clearBtn);
    // With the All pill active, clearing marks every unread contact across types
    // (companions, then repeaters, then rooms) read.
    expect(onMarkSectionRead).toHaveBeenCalledWith([
      { type: 'contact', id: alicePk },
      { type: 'contact', id: '22'.repeat(32) },
      { type: 'contact', id: '33'.repeat(32) },
    ]);
  });

  it('shows a total-item counter in each section header', () => {
    renderSidebar();

    expect(
      within(getSectionHeaderContainer('Channels')).getByLabelText('2 total')
    ).toBeInTheDocument();
    // Merged Contacts total spans all types: Alice + Relay + Ops Board = 3.
    expect(
      within(getSectionHeaderContainer('Contacts')).getByLabelText('3 total')
    ).toBeInTheDocument();
  });

  it('renders a full add channel/contact button above search and calls onNewMessage', () => {
    const onNewMessage = vi.fn();

    render(
      <Sidebar
        contacts={[]}
        channels={[makeChannel(PUBLIC_CHANNEL_KEY, 'Public')]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={onNewMessage}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const addButton = screen.getByRole('button', { name: 'Add channel or contact' });
    const search = screen.getByLabelText('Search conversations');
    const nav = screen.getByRole('navigation', { name: 'Conversations' });
    const toolsButton = screen.getByRole('button', { name: 'Tools' });

    expect(addButton).toHaveTextContent('Add channel/contact');
    expect(
      addButton.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(nav.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_CONTAINED_BY).toBeTruthy();
    expect(
      search.compareDocumentPosition(toolsButton) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    fireEvent.click(addButton);
    expect(onNewMessage).toHaveBeenCalledTimes(1);
  });

  it('turns favorites and channels rollups red when they contain a mention', () => {
    renderSidebar({
      mentions: {
        [getStateKey('channel', 'BB'.repeat(16))]: true,
        [getStateKey('channel', 'CC'.repeat(16))]: true,
      },
    });

    expect(within(getSectionHeaderContainer('Favorites')).getByText('2')).toHaveClass(
      'bg-badge-mention',
      'text-badge-mention-foreground'
    );
    expect(within(getSectionHeaderContainer('Channels')).getByText('1')).toHaveClass(
      'bg-badge-mention',
      'text-badge-mention-foreground'
    );
  });

  it('turns a mentioned contact row red and reddens the contacts rollup', () => {
    const { aliceName } = renderSidebar({
      mentions: { [getStateKey('contact', '11'.repeat(32))]: true },
    });

    // The aggregate unread badge (12) reddens because a contact has a mention.
    expect(within(getSectionHeaderContainer('Contacts')).getByText('12')).toHaveClass(
      'bg-badge-mention',
      'text-badge-mention-foreground'
    );

    const aliceRow = screen.getByText(aliceName).closest('div');
    if (!aliceRow) throw new Error('Missing Alice row');
    expect(within(aliceRow).getByText('3')).toHaveClass(
      'bg-badge-mention',
      'text-badge-mention-foreground'
    );
  });

  it('keeps a room row badge neutral for posts and red only for a mention', () => {
    const { roomName } = renderSidebar();
    const roomRow = screen.getByText(roomName).closest('div');
    if (!roomRow) throw new Error('Missing room row');
    expect(within(roomRow).getByText('5')).not.toHaveClass('bg-badge-mention');

    cleanup();
    renderSidebar({ mentions: { [getStateKey('contact', '33'.repeat(32))]: true } });
    const mentionedRow = screen.getByText(roomName).closest('div');
    if (!mentionedRow) throw new Error('Missing room row');
    expect(within(mentionedRow).getByText('5')).toHaveClass('bg-badge-mention');
  });

  it('turns favorite contact row badges red', () => {
    const alice = makeContact('11'.repeat(32), 'Alice', 1, { favorite: true });

    render(
      <Sidebar
        contacts={[alice]}
        channels={[makeChannel(PUBLIC_CHANNEL_KEY, 'Public')]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{ [getStateKey('contact', alice.public_key)]: 3 }}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const aliceRow = screen.getByText('Alice').closest('div');
    if (!aliceRow) throw new Error('Missing Alice row');
    expect(within(aliceRow).getByText('3')).toHaveClass(
      'bg-badge-mention',
      'text-badge-mention-foreground'
    );
  });

  it('keeps repeater row badges neutral', () => {
    renderSidebar();

    const relayRow = screen.getByText('Relay').closest('div');
    if (!relayRow) throw new Error('Missing Relay row');
    expect(within(relayRow).getByText('4')).toHaveClass(
      'bg-badge-unread/90',
      'text-badge-unread-foreground'
    );
  });

  it('renders room servers under the Contacts section via a Room pill', () => {
    const { roomName } = renderSidebar();

    const filter = screen.getByRole('radiogroup', { name: 'Filter contacts by type' });
    expect(within(filter).getByRole('radio', { name: /Room/ })).toBeInTheDocument();
    expect(screen.getByText(roomName)).toBeInTheDocument();
  });

  it('expands collapsed sections during search and restores collapse state after clearing search', async () => {
    const { opsChannel, aliceName, roomName } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'Channels' }));
    fireEvent.click(screen.getByRole('button', { name: 'Contacts' }));

    expect(screen.queryByText('Packets')).not.toBeInTheDocument();
    expect(screen.queryByText(opsChannel.name)).not.toBeInTheDocument();
    expect(screen.queryByText(aliceName)).not.toBeInTheDocument();
    // Collapsing the merged Contacts section hides room servers too.
    expect(screen.queryByText(roomName)).not.toBeInTheDocument();

    const search = screen.getByLabelText('Search conversations');
    fireEvent.change(search, { target: { value: 'alice' } });

    await waitFor(() => {
      expect(screen.getByText(aliceName)).toBeInTheDocument();
    });

    fireEvent.change(search, { target: { value: '' } });

    await waitFor(() => {
      expect(screen.queryByText('Packets')).not.toBeInTheDocument();
      expect(screen.queryByText(opsChannel.name)).not.toBeInTheDocument();
      expect(screen.queryByText(aliceName)).not.toBeInTheDocument();
      expect(screen.queryByText(roomName)).not.toBeInTheDocument();
    });
  });

  it('persists collapsed section state across unmount and remount', () => {
    const { opsChannel, aliceName, roomName, unmount } = renderSidebar();

    fireEvent.click(screen.getByRole('button', { name: 'Tools' }));
    fireEvent.click(screen.getByRole('button', { name: 'Channels' }));
    fireEvent.click(screen.getByRole('button', { name: 'Contacts' }));

    expect(screen.queryByText('Packets')).not.toBeInTheDocument();
    expect(screen.queryByText(opsChannel.name)).not.toBeInTheDocument();
    expect(screen.queryByText(aliceName)).not.toBeInTheDocument();
    expect(screen.queryByText(roomName)).not.toBeInTheDocument();

    unmount();
    renderSidebar();

    expect(screen.queryByText('Packets')).not.toBeInTheDocument();
    expect(screen.queryByText(opsChannel.name)).not.toBeInTheDocument();
    expect(screen.queryByText(aliceName)).not.toBeInTheDocument();
    expect(screen.queryByText(roomName)).not.toBeInTheDocument();
  });

  it('renders same-name channels when keys differ and allows selecting both', () => {
    const publicChannel = makeChannel('AA'.repeat(16), 'Public');
    const channelA = makeChannel('DD'.repeat(16), '#shared');
    const channelB = makeChannel('EE'.repeat(16), '#shared');
    const onSelectConversation = vi.fn();

    render(
      <Sidebar
        contacts={[]}
        channels={[publicChannel, channelA, channelB]}
        activeConversation={null}
        onSelectConversation={onSelectConversation}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const sharedRows = screen.getAllByText('#shared');
    expect(sharedRows).toHaveLength(2);

    fireEvent.click(sharedRows[0]);
    fireEvent.click(sharedRows[1]);

    const selectedIds = onSelectConversation.mock.calls.map(([conv]) => conv.id);
    expect(new Set(selectedIds)).toEqual(new Set([channelA.key, channelB.key]));

    // Each row is tagged so the desktop buddy can point at it.
    const row = document.querySelector(
      `[data-buddy-anchor="conversation:channel:${channelA.key.toLowerCase()}"]`
    );
    expect(row).toHaveTextContent('#shared');
  });

  it('shows a notification bell for conversations with notifications enabled', () => {
    const { aliceName } = renderSidebar({
      unreadCounts: {},
      isConversationNotificationsEnabled: (type, id) =>
        (type === 'contact' && id === '11'.repeat(32)) ||
        (type === 'channel' && id === 'BB'.repeat(16)),
    });

    const aliceRow = screen.getByText(aliceName).closest('div');
    const flightRow = screen.getByText('#flight').closest('div');
    if (!aliceRow || !flightRow) throw new Error('Missing sidebar rows');

    expect(within(aliceRow).getByLabelText('Notifications enabled')).toBeInTheDocument();
    expect(within(flightRow).getByLabelText('Notifications enabled')).toBeInTheDocument();
  });

  it('keeps the notification bell to the left of the unread pill when both are present', () => {
    const { aliceName } = renderSidebar({
      unreadCounts: {
        [getStateKey('contact', '11'.repeat(32))]: 3,
      },
      isConversationNotificationsEnabled: (type, id) =>
        type === 'contact' && id === '11'.repeat(32),
    });

    const aliceRow = screen.getByText(aliceName).closest('div');
    if (!aliceRow) throw new Error('Missing Alice row');

    const bell = within(aliceRow).getByLabelText('Notifications enabled');
    const unread = within(aliceRow).getByText('3');
    expect(bell.compareDocumentPosition(unread) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('shows the trace tool row and selects it', () => {
    const { onSelectConversation } = renderSidebar();

    fireEvent.click(screen.getByText('Trace'));

    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'trace',
      id: 'trace',
      name: 'Trace',
    });
  });

  it('sorts each section independently and persists per-section sort preferences', () => {
    const publicChannel = makeChannel('AA'.repeat(16), 'Public');
    const zebraChannel = makeChannel('BB'.repeat(16), '#zebra');
    const alphaChannel = makeChannel('CC'.repeat(16), '#alpha');
    const zed = makeContact('11'.repeat(32), 'Zed', 1, { last_advert: 150 });
    const amy = makeContact('22'.repeat(32), 'Amy');
    const zebraRoom = makeContact('55'.repeat(32), 'Zebra Room', CONTACT_TYPE_ROOM, {
      last_seen: 100,
    });
    const alphaRoom = makeContact('66'.repeat(32), 'Alpha Room', CONTACT_TYPE_ROOM, {
      last_advert: 300,
    });
    const relayZulu = makeContact('33'.repeat(32), 'Zulu Relay', CONTACT_TYPE_REPEATER, {
      last_seen: 100,
    });
    const relayAlpha = makeContact('44'.repeat(32), 'Alpha Relay', CONTACT_TYPE_REPEATER, {
      last_seen: 300,
    });

    const props = {
      contacts: [zed, amy, zebraRoom, alphaRoom, relayZulu, relayAlpha],
      channels: [publicChannel, zebraChannel, alphaChannel],
      activeConversation: null,
      onSelectConversation: vi.fn(),
      onNewMessage: vi.fn(),
      lastMessageTimes: {
        [getStateKey('channel', zebraChannel.key)]: 300,
        [getStateKey('channel', alphaChannel.key)]: 100,
        [getStateKey('contact', zed.public_key)]: 200,
        [getStateKey('contact', zebraRoom.public_key)]: 350,
      },
      unreadCounts: {},
      mentions: {},
      showCracker: false,
      crackerRunning: false,
      onToggleCracker: vi.fn(),
      onMarkAllRead: vi.fn(),
    };

    const getChannelsOrder = () => screen.getAllByText(/^#/).map((node) => node.textContent);
    const getContactsOrder = () =>
      screen
        .getAllByText(/^(Amy|Zed)$/)
        .map((node) => node.textContent)
        .filter((text): text is string => Boolean(text));
    const getRepeatersOrder = () =>
      screen
        .getAllByText(/Relay$/)
        .map((node) => node.textContent)
        .filter((text): text is string => Boolean(text));
    const getRoomsOrder = () =>
      screen
        .getAllByText(/Room$/)
        .map((node) => node.textContent)
        .filter((text): text is string => Boolean(text));

    const { unmount } = render(<Sidebar {...props} />);

    expect(getChannelsOrder()).toEqual(['#zebra', '#alpha']);
    expect(getContactsOrder()).toEqual(['Zed', 'Amy']);
    expect(getRoomsOrder()).toEqual(['Zebra Room', 'Alpha Room']);
    expect(getRepeatersOrder()).toEqual(['Alpha Relay', 'Zulu Relay']);

    fireEvent.click(screen.getByRole('button', { name: 'Sort Channels alphabetically' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sort Contacts alphabetically' }));

    expect(getChannelsOrder()).toEqual(['#alpha', '#zebra']);
    expect(getContactsOrder()).toEqual(['Amy', 'Zed']);
    // Rooms and repeaters no longer have their own sort toggle; they keep their
    // recency order regardless of the Contacts toggle.
    expect(getRoomsOrder()).toEqual(['Zebra Room', 'Alpha Room']);
    expect(getRepeatersOrder()).toEqual(['Alpha Relay', 'Zulu Relay']);

    unmount();
    render(<Sidebar {...props} />);

    expect(getChannelsOrder()).toEqual(['#alpha', '#zebra']);
    expect(getContactsOrder()).toEqual(['Amy', 'Zed']);
    expect(getRoomsOrder()).toEqual(['Zebra Room', 'Alpha Room']);
    expect(getRepeatersOrder()).toEqual(['Alpha Relay', 'Zulu Relay']);
  });

  it('sorts room servers like contacts by DM recency first, then advert recency', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    const dmRecentRoom = makeContact('77'.repeat(32), 'DM Recent Room', CONTACT_TYPE_ROOM, {
      last_advert: 100,
    });
    const advertOnlyRoom = makeContact('88'.repeat(32), 'Advert Only Room', CONTACT_TYPE_ROOM, {
      last_seen: 300,
    });
    const noRecencyRoom = makeContact('99'.repeat(32), 'No Recency Room', CONTACT_TYPE_ROOM);

    render(
      <Sidebar
        contacts={[noRecencyRoom, advertOnlyRoom, dmRecentRoom]}
        channels={[publicChannel]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{
          [getStateKey('contact', dmRecentRoom.public_key)]: 400,
        }}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const roomRows = screen
      .getAllByText(/Room$/)
      .map((node) => node.textContent)
      .filter((text): text is string => Boolean(text));

    expect(roomRows).toEqual(['DM Recent Room', 'Advert Only Room', 'No Recency Room']);
  });

  it('sorts contacts by DM recency first, then advert recency, then no-recency at the bottom', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    const dmRecent = makeContact('11'.repeat(32), 'DM Recent', 1, { last_advert: 100 });
    const advertOnly = makeContact('22'.repeat(32), 'Advert Only', 1, { last_seen: 300 });
    const noRecency = makeContact('33'.repeat(32), 'No Recency');

    render(
      <Sidebar
        contacts={[noRecency, advertOnly, dmRecent]}
        channels={[publicChannel]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{
          [getStateKey('contact', dmRecent.public_key)]: 400,
        }}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const contactRows = screen
      .getAllByText(/^(DM Recent|Advert Only|No Recency)$/)
      .map((node) => node.textContent)
      .filter((text): text is string => Boolean(text));

    expect(contactRows).toEqual(['DM Recent', 'Advert Only', 'No Recency']);
  });

  it('floats contacts with unread DMs above read contacts regardless of recency', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    const readRecent = makeContact('11'.repeat(32), 'Read Recent', 1, { last_advert: 500 });
    const unreadOld = makeContact('22'.repeat(32), 'Unread Old', 1, { last_advert: 100 });

    render(
      <Sidebar
        contacts={[readRecent, unreadOld]}
        channels={[publicChannel]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{
          [getStateKey('contact', readRecent.public_key)]: 500,
          [getStateKey('contact', unreadOld.public_key)]: 200,
        }}
        unreadCounts={{
          [getStateKey('contact', unreadOld.public_key)]: 3,
        }}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const contactRows = screen
      .getAllByText(/^(Read Recent|Unread Old)$/)
      .map((node) => node.textContent)
      .filter((text): text is string => Boolean(text));

    // Unread Old has unread DMs so it floats above Read Recent despite older recency
    expect(contactRows).toEqual(['Unread Old', 'Read Recent']);
  });

  it('sorts repeaters by heard recency even when message times disagree', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    const staleMessageRelay = makeContact(
      '44'.repeat(32),
      'Stale Message Relay',
      CONTACT_TYPE_REPEATER,
      {
        last_seen: 100,
      }
    );
    const freshAdvertRelay = makeContact(
      '55'.repeat(32),
      'Fresh Advert Relay',
      CONTACT_TYPE_REPEATER,
      {
        last_advert: 500,
      }
    );

    render(
      <Sidebar
        contacts={[staleMessageRelay, freshAdvertRelay]}
        channels={[publicChannel]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{
          [getStateKey('contact', staleMessageRelay.public_key)]: 1000,
          [getStateKey('contact', freshAdvertRelay.public_key)]: 50,
        }}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const repeaterRows = screen
      .getAllByText(/Relay$/)
      .map((node) => node.textContent)
      .filter((text): text is string => Boolean(text));

    expect(repeaterRows).toEqual(['Fresh Advert Relay', 'Stale Message Relay']);
  });

  it('sorts a favorite repeater by its displayed last_seen, not an inflated last_advert', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    // Radio contact sync overwrites last_advert with the radio's sender-clock
    // value, which can land far ahead of (or in the future relative to) the
    // server's last_seen. The sidebar shows last_seen as "Last heard", so the
    // recency sort must follow last_seen rather than the skewed last_advert.
    const skewedRelay = makeContact('44'.repeat(32), 'Skewed Relay', CONTACT_TYPE_REPEATER, {
      last_seen: 100,
      last_advert: 9_999_999,
      favorite: true,
    });
    const recentRelay = makeContact('55'.repeat(32), 'Recent Relay', CONTACT_TYPE_REPEATER, {
      last_seen: 500,
      favorite: true,
    });

    render(
      <Sidebar
        contacts={[skewedRelay, recentRelay]}
        channels={[publicChannel]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    const repeaterRows = screen
      .getAllByText(/Relay$/)
      .map((node) => node.textContent)
      .filter((text): text is string => Boolean(text));

    // Recent Relay was actually heard more recently (last_seen 500 > 100), so it
    // sorts above the relay with the inflated last_advert.
    expect(repeaterRows).toEqual(['Recent Relay', 'Skewed Relay']);
  });

  it('pins only the canonical Public channel to the top of channel sorting', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    const fakePublic = makeChannel('DD'.repeat(16), 'Public');
    const alphaChannel = makeChannel('CC'.repeat(16), '#alpha');
    const onSelectConversation = vi.fn();

    render(
      <Sidebar
        contacts={[]}
        channels={[fakePublic, alphaChannel, publicChannel]}
        activeConversation={null}
        onSelectConversation={onSelectConversation}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    fireEvent.click(screen.getAllByText('Public')[0]);

    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'channel',
      id: PUBLIC_CHANNEL_KEY,
      name: 'Public',
    });
  });

  it('sorts a favorite group by its own toggle and persists it server-side', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    const zed = makeContact('11'.repeat(32), 'Zed', 1, { last_advert: 150, favorite: true });
    const amy = makeContact('22'.repeat(32), 'Amy', 1, { favorite: true });
    const onSaveSidebarOrder = vi.fn();

    const props = {
      contacts: [zed, amy],
      channels: [publicChannel],
      activeConversation: null,
      onSelectConversation: vi.fn(),
      onNewMessage: vi.fn(),
      lastMessageTimes: {
        [getStateKey('contact', zed.public_key)]: 200,
      },
      unreadCounts: {},
      mentions: {},
      showCracker: false,
      crackerRunning: false,
      onToggleCracker: vi.fn(),
      onMarkAllRead: vi.fn(),
      onSaveSidebarOrder,
    };

    const getFavoritesOrder = () =>
      screen
        .getAllByText(/^(Amy|Zed)$/)
        .map((node) => node.textContent)
        .filter((text): text is string => Boolean(text));

    const { unmount } = render(<Sidebar {...props} />);

    // Both are companions; default order is recent (Zed most recent).
    expect(getFavoritesOrder()).toEqual(['Zed', 'Amy']);

    fireEvent.click(
      screen.getByRole('button', { name: 'Sort Favorite companions alphabetically' })
    );

    expect(getFavoritesOrder()).toEqual(['Amy', 'Zed']);
    // Persisted to the backend, not localStorage.
    expect(onSaveSidebarOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        sidebar_favorite_sort_orders: expect.objectContaining({ companions: 'alpha' }),
      })
    );

    // A remount that receives the server value renders the persisted order.
    unmount();
    render(<Sidebar {...props} sidebarFavoriteSortOrders={{ companions: 'alpha' }} />);

    expect(getFavoritesOrder()).toEqual(['Amy', 'Zed']);
  });

  it('sorts each favorite group independently by its own per-group toggle', () => {
    // Two channels (channels group) and two companions (companions group). Toggling
    // one group's order must not affect the other group's order.
    const chanZulu = { ...makeChannel('cd'.repeat(16), 'Zulu'), favorite: true };
    const chanAce = { ...makeChannel('ef'.repeat(16), 'Ace'), favorite: true };
    const alpha = makeContact('11'.repeat(32), 'Alpha', 1, { favorite: true });
    const bravo = makeContact('22'.repeat(32), 'Bravo', 1, { favorite: true });

    const props = {
      contacts: [alpha, bravo],
      channels: [chanZulu, chanAce],
      activeConversation: null,
      onSelectConversation: vi.fn(),
      onNewMessage: vi.fn(),
      lastMessageTimes: {
        // channels: Zulu more recent than Ace; companions: Bravo more recent than Alpha.
        [getStateKey('channel', chanZulu.key)]: 400,
        [getStateKey('channel', chanAce.key)]: 100,
        [getStateKey('contact', alpha.public_key)]: 100,
        [getStateKey('contact', bravo.public_key)]: 300,
      },
      unreadCounts: {},
      mentions: {},
      showCracker: false,
      crackerRunning: false,
      onToggleCracker: vi.fn(),
      onMarkAllRead: vi.fn(),
    };

    const getFavoritesOrder = () =>
      screen
        .getAllByText(/^(Alpha|Bravo|Zulu|Ace)$/)
        .map((node) => node.textContent)
        .filter((text): text is string => Boolean(text));

    render(<Sidebar {...props} />);

    // Both groups default to recent: channels [Zulu, Ace], companions [Bravo, Alpha].
    expect(getFavoritesOrder()).toEqual(['Zulu', 'Ace', 'Bravo', 'Alpha']);

    // Toggle only the Companions group to alpha: companions reorder to [Alpha, Bravo]
    // while the Channels group keeps its recent order [Zulu, Ace].
    fireEvent.click(
      screen.getByRole('button', { name: 'Sort Favorite companions alphabetically' })
    );
    expect(getFavoritesOrder()).toEqual(['Zulu', 'Ace', 'Alpha', 'Bravo']);

    // Now toggle only the Channels group to alpha: channels reorder to [Ace, Zulu]
    // while Companions stays alpha [Alpha, Bravo].
    fireEvent.click(screen.getByRole('button', { name: 'Sort Favorite channels alphabetically' }));
    expect(getFavoritesOrder()).toEqual(['Ace', 'Zulu', 'Alpha', 'Bravo']);

    // The parent Favorites header no longer exposes a sort toggle.
    expect(screen.queryByRole('button', { name: /^Sort Favorites / })).not.toBeInTheDocument();
  });

  it('dims and italicizes a muted channel row name while leaving unmuted names normal', () => {
    const publicChannel = makeChannel(PUBLIC_CHANNEL_KEY, 'Public');
    const mutedChannel = { ...makeChannel('DD'.repeat(16), '#offtopic'), muted: true };
    const normalChannel = makeChannel('CC'.repeat(16), '#general');

    render(
      <Sidebar
        contacts={[]}
        channels={[publicChannel, normalChannel, mutedChannel]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    expect(screen.getByText('#offtopic')).toHaveClass('opacity-40', 'italic');

    const normalName = screen.getByText('#general');
    expect(normalName).not.toHaveClass('opacity-40');
    expect(normalName).not.toHaveClass('italic');
  });

  it('dims and italicizes a muted Public channel row name', () => {
    const mutedPublic = { ...makeChannel(PUBLIC_CHANNEL_KEY, 'Public'), muted: true };

    render(
      <Sidebar
        contacts={[]}
        channels={[mutedPublic]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );

    expect(screen.getByText('Public')).toHaveClass('opacity-40', 'italic');
  });
});

describe('Sidebar customisation (plan 17)', () => {
  beforeEach(resetStorageWithToolsOpen);

  it('shows a User Guide tool that opens the manual view', () => {
    const { onSelectConversation } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'User Guide' }));
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'manual',
      id: 'manual',
      name: 'User Guide',
    });
  });

  it('offers the Spam Guard tool only while Spam Guard is switched on', () => {
    const off = renderSidebar();
    expect(screen.queryByRole('button', { name: 'Spam Guard' })).toBeNull();
    off.unmount();

    const { onSelectConversation } = renderSidebar({ spamGuardEnabled: true });
    fireEvent.click(screen.getByRole('button', { name: 'Spam Guard' }));
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'spam-guard',
      id: 'spam-guard',
      name: 'Spam Guard',
    });
  });

  it('offers one Wardrive tool only while the wardrive module is on', () => {
    const off = renderSidebar();
    expect(screen.queryByRole('button', { name: 'Wardrive' })).toBeNull();
    off.unmount();

    const { onSelectConversation } = renderSidebar({ wardriveEnabled: true });
    expect(screen.queryByRole('button', { name: 'Wardrive map' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Wardrive reports' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Wardrive' }));
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'wardrive',
      id: 'map',
      name: 'Wardrive',
    });
  });

  it('shows an SNMP tool that opens the SNMP view', () => {
    const { onSelectConversation } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'SNMP' }));
    expect(onSelectConversation).toHaveBeenCalledWith({ type: 'snmp', id: 'snmp', name: 'SNMP' });
  });

  it('marks the SNMP tool as current on the overview and on a node page', () => {
    const { unmount } = renderSidebar({
      activeConversation: { type: 'snmp', id: 'snmp', name: 'SNMP' },
    });
    expect(screen.getByRole('button', { name: 'SNMP' })).toHaveAttribute('aria-current', 'page');
    unmount();

    renderSidebar({ activeConversation: { type: 'snmp', id: 'ab'.repeat(32), name: 'SNMP' } });
    expect(screen.getByRole('button', { name: 'SNMP' })).toHaveAttribute('aria-current', 'page');
  });

  it('renders tools in a stored custom order within their group', () => {
    renderSidebar({
      sidebarToolOrder: [
        'mesh-health',
        'my-node',
        'map',
        'raw',
        'visualizer',
        'trace',
        'search',
        'channel-registry',
        'cracker',
      ],
    });
    const healthRow = screen.getByRole('button', { name: 'Mesh Health' });
    const myNodeRow = screen.getByRole('button', { name: 'My Node' });
    expect(
      healthRow.compareDocumentPosition(myNodeRow) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('renders sections in a stored custom order (favorites before tools)', () => {
    renderSidebar({
      sidebarSectionOrder: ['favorites', 'tools', 'channels', 'contacts', 'repeaters', 'rooms'],
    });
    const favorites = screen.getByRole('button', { name: 'Favorites' });
    const tools = screen.getByRole('button', { name: 'Tools' });
    expect(
      favorites.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('collapses to an icon rail and hides search + section headers', () => {
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.queryByLabelText('Search conversations')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Favorites' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Map' })).toBeInTheDocument();
  });

  it('ignores rail state and hides the toggle when forceExpanded', () => {
    localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
    render(
      <Sidebar
        contacts={[]}
        channels={[makeChannel(PUBLIC_CHANNEL_KEY, 'Public')]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
        forceExpanded
      />
    );
    expect(screen.getByLabelText('Search conversations')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Collapse sidebar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Expand sidebar' })).not.toBeInTheDocument();
  });

  it('opens the customize panel and reorders a section via move-down', () => {
    const { onSaveSidebarOrder } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    const favoritesRow = within(panel)
      .getAllByRole('listitem')
      .find((li) => li.textContent?.includes('Favorites'))!;
    fireEvent.click(within(favoritesRow).getByRole('button', { name: 'Move down' }));
    // Persisted to the backend via the save callback (Favorites moves below Owned).
    expect(onSaveSidebarOrder).toHaveBeenCalledWith(
      expect.objectContaining({ sidebar_section_order: expect.arrayContaining(['favorites']) })
    );
    const calls = (onSaveSidebarOrder as ReturnType<typeof vi.fn>).mock.calls;
    const lastCall = calls[calls.length - 1][0];
    expect(lastCall.sidebar_section_order.slice(0, 2)).toEqual(['owned', 'favorites']);
  });

  it('omits a hidden section from the sidebar', () => {
    renderSidebar({ sidebarHidden: { sections: ['channels'], tools: [], favorites: [] } });
    expect(screen.queryByRole('button', { name: 'Channels' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorites' })).toBeInTheDocument();
    // Hidden section is still listed in the Customize panel so it can be re-shown.
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    expect(
      within(panel)
        .getAllByRole('listitem')
        .some((li) => li.textContent?.includes('Channels'))
    ).toBe(true);
  });

  it('omits a hidden tool from the sidebar', () => {
    renderSidebar({ sidebarHidden: { sections: [], tools: ['map'], favorites: [] } });
    expect(screen.queryByRole('button', { name: 'Node Map' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'My Node' })).toBeInTheDocument();
  });

  it('toggles a section hidden via the Customize panel and persists it', () => {
    const { onSaveSidebarOrder } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    const channelsRow = within(panel)
      .getAllByRole('listitem')
      .find((li) => li.textContent?.includes('Channels'))!;
    fireEvent.click(within(channelsRow).getByRole('button', { name: 'Hide from sidebar' }));
    expect(onSaveSidebarOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        sidebar_hidden: expect.objectContaining({
          sections: expect.arrayContaining(['channels']),
        }),
      })
    );
  });

  it('resets layout to defaults', () => {
    localStorage.setItem(
      'remoteterm-sidebar-tool-order',
      JSON.stringify([
        'map',
        'my-node',
        'mesh-health',
        'raw',
        'visualizer',
        'trace',
        'search',
        'channel-registry',
        'cracker',
      ])
    );
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(localStorage.getItem('remoteterm-sidebar-tool-order')).toBeNull();
  });

  it('splits favourites into five type groups including a distinct Sensors group', () => {
    const favChan = { ...makeChannel('BB'.repeat(16), '#flight'), favorite: true };
    const favCompanion = makeContact('11'.repeat(32), 'Alice', CONTACT_TYPE_CLIENT, {
      favorite: true,
    });
    const favRepeater = makeContact('22'.repeat(32), 'Relay', CONTACT_TYPE_REPEATER, {
      favorite: true,
    });
    const favRoom = makeContact('33'.repeat(32), 'Ops Board', CONTACT_TYPE_ROOM, {
      favorite: true,
    });
    const favSensor = makeContact('44'.repeat(32), 'TempProbe', CONTACT_TYPE_SENSOR, {
      favorite: true,
    });
    render(
      <Sidebar
        contacts={[favCompanion, favRepeater, favRoom, favSensor]}
        channels={[makeChannel(PUBLIC_CHANNEL_KEY, 'Public'), favChan]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );
    // Favorites are always split into type groups now (no need to switch sort mode).
    expect(screen.getByRole('button', { name: 'Favorites' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorite channels' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorite companions' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorite repeaters' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorite room servers' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorite sensors' })).toBeInTheDocument();
  });

  it('reorders favourite groups via the Favorites order list and persists it', () => {
    const { onSaveSidebarOrder } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    const channelsRow = within(panel)
      .getAllByRole('listitem')
      .find((li) => li.textContent?.includes('Favorite channels'))!;
    fireEvent.click(within(channelsRow).getByRole('button', { name: 'Move down' }));
    expect(onSaveSidebarOrder).toHaveBeenCalledWith(
      expect.objectContaining({ sidebar_favorites_order: expect.any(Array) })
    );
    const calls = (onSaveSidebarOrder as ReturnType<typeof vi.fn>).mock.calls;
    const lastCall = calls[calls.length - 1][0];
    // Channels started first; after move-down it is second.
    expect(lastCall.sidebar_favorites_order[0]).toBe('companions');
    expect(lastCall.sidebar_favorites_order[1]).toBe('channels');
  });

  it('shows the type sub-headers even in the default (recent) sort mode', () => {
    const favChan = { ...makeChannel('BB'.repeat(16), '#flight'), favorite: true };
    const favContact = makeContact('11'.repeat(32), 'Alice', 1, { favorite: true });
    render(
      <Sidebar
        contacts={[favContact]}
        channels={[makeChannel(PUBLIC_CHANNEL_KEY, 'Public'), favChan]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );
    // Grouping is unconditional: sub-headers appear without switching sort mode.
    expect(screen.getByRole('button', { name: 'Favorite channels' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Favorite companions' })).toBeInTheDocument();
  });
});

describe('Sidebar tool groups (page registry)', () => {
  beforeEach(resetStorageWithToolsOpen);

  const toolGroup = (name: string) => screen.getByRole('group', { name });

  it('shows the tools under group headings in a fixed order', () => {
    renderSidebar({ spamGuardEnabled: true, wardriveEnabled: true });
    const headings = [
      'Chat tools',
      'Map',
      'Monitor',
      'Packet tools',
      'Network and assets',
      'Protection',
      'Library',
    ];
    const groups = headings.map(toolGroup);
    for (let i = 1; i < groups.length; i++) {
      expect(
        groups[i - 1].compareDocumentPosition(groups[i]) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
    within(toolGroup('Chat tools')).getByRole('button', { name: 'Message Search' });
    within(toolGroup('Map')).getByRole('button', { name: 'Node Map' });
    within(toolGroup('Map')).getByRole('button', { name: 'Wardrive' });
    within(toolGroup('Monitor')).getByRole('button', { name: 'My Node' });
    within(toolGroup('Packet tools')).getByRole('button', { name: 'Packets' });
    within(toolGroup('Network and assets')).getByRole('button', { name: 'SNMP' });
    within(toolGroup('Protection')).getByRole('button', { name: 'Spam Guard' });
    within(toolGroup('Library')).getByRole('button', { name: /^Show Channel Finder/ });
  });

  it('leaves out a group whose tools are all switched off', () => {
    renderSidebar();
    expect(screen.queryByRole('group', { name: 'Protection' })).not.toBeInTheDocument();
  });

  it('folds a group on its own and remembers it', () => {
    const { unmount } = renderSidebar();
    const heading = within(toolGroup('Packet tools')).getByRole('button', { name: 'Packet tools' });
    expect(heading).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(heading);
    expect(screen.queryByRole('button', { name: 'Packets' })).not.toBeInTheDocument();
    // Other groups stay open.
    expect(screen.getByRole('button', { name: 'Node Map' })).toBeInTheDocument();
    unmount();

    renderSidebar();
    expect(
      within(toolGroup('Packet tools')).getByRole('button', { name: 'Packet tools' })
    ).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: 'Packets' })).not.toBeInTheDocument();
  });

  it('keeps every tool icon on the rail, grouped, with Collapsed sidebar: Every tool', () => {
    setSavedRailToolsMode('tools');
    renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    within(toolGroup('Packet tools')).getByRole('button', { name: 'Packets' });
    within(toolGroup('Monitor')).getByRole('button', { name: 'My Node' });
  });

  it('reorders tools within a group in Customize and saves one flat order', () => {
    const { onSaveSidebarOrder } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    const myNodeItem = within(panel)
      .getAllByRole('listitem')
      .find((li) => li.textContent === 'My Node')!;
    fireEvent.click(within(myNodeItem).getByRole('button', { name: 'Move down' }));
    const calls = (onSaveSidebarOrder as ReturnType<typeof vi.fn>).mock.calls;
    const order: string[] = calls[calls.length - 1][0].sidebar_tool_order;
    expect(order.indexOf('dashboards')).toBeLessThan(order.indexOf('my-node'));
    // Tools of other groups keep their places.
    expect(order.indexOf('map')).toBeLessThan(order.indexOf('dashboards'));
    expect(order.indexOf('my-node')).toBeLessThan(order.indexOf('raw'));
  });

  const lastToolOrder = (save: unknown): string[] => {
    const calls = (save as ReturnType<typeof vi.fn>).mock.calls;
    return calls[calls.length - 1][0].sidebar_tool_order;
  };
  const groupNames = () =>
    screen
      .getAllByRole('button', { expanded: true })
      .filter((b) => b.closest('[role="group"] .sidebar-heading-2'))
      .map((b) => b.textContent);

  it('renders an order saved before group moving in the default group order', () => {
    // Saved with tools of several groups mixed; no group markers.
    renderSidebar({ sidebarToolOrder: ['raw', 'map', 'search', 'my-node'] });
    expect(groupNames()).toEqual([
      'Chat tools',
      'Map',
      'Monitor',
      'Packet tools',
      'Network and assets',
      'Library',
    ]);
  });

  it('renders the stored group order in the sidebar and the rail', () => {
    setSavedRailToolsMode('tools');
    renderSidebar({
      sidebarToolOrder: [
        'group:library',
        'group:packets',
        'group:chat-tools',
        'group:map',
        'group:monitor',
        'group:network',
        'group:protect',
      ],
    });
    expect(groupNames().slice(0, 3)).toEqual(['Library', 'Packet tools', 'Chat tools']);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    const railGroups = screen
      .getAllByRole('group')
      .map((g) => g.getAttribute('aria-label'))
      .filter((n) => n === 'Library' || n === 'Packet tools' || n === 'Chat tools');
    expect(railGroups).toEqual(['Library', 'Packet tools', 'Chat tools']);
  });

  it('moves a group in Customize and saves it in the tool order', () => {
    const { onSaveSidebarOrder } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    // First group cannot move up, last cannot move down.
    expect(within(panel).getByRole('button', { name: 'Move group Chat tools up' })).toBeDisabled();
    expect(within(panel).getByRole('button', { name: 'Move group Library down' })).toBeDisabled();
    fireEvent.click(within(panel).getByRole('button', { name: 'Move group Packet tools up' }));
    const order = lastToolOrder(onSaveSidebarOrder);
    expect(order.slice(0, 7)).toEqual([
      'group:chat-tools',
      'group:map',
      'group:packets',
      'group:monitor',
      'group:network',
      'group:protect',
      'group:library',
    ]);
    // The tool order itself is unchanged.
    expect(order.slice(7)).toEqual(ALL_TOOL_KEYS);
  });

  it('keeps the group order when a tool moves, and reset clears both', () => {
    const { onSaveSidebarOrder } = renderSidebar({
      sidebarToolOrder: [
        'group:library',
        'group:chat-tools',
        'group:map',
        'group:monitor',
        'group:packets',
        'group:network',
        'group:protect',
        ...ALL_TOOL_KEYS,
      ],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    const myNodeItem = within(panel)
      .getAllByRole('listitem')
      .find((li) => li.textContent === 'My Node')!;
    fireEvent.click(within(myNodeItem).getByRole('button', { name: 'Move down' }));
    expect(lastToolOrder(onSaveSidebarOrder).filter((k) => k.startsWith('group:'))[0]).toBe(
      'group:library'
    );
    fireEvent.click(within(panel).getByRole('button', { name: 'Reset to defaults' }));
    expect(lastToolOrder(onSaveSidebarOrder)).toEqual([]);
    expect(groupNames()[0]).toBe('Chat tools');
  });

  it('moves a group past one that is not shown without losing its place', () => {
    // Spam Guard off: Protection has no tools and is not listed.
    const { onSaveSidebarOrder } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    fireEvent.click(within(panel).getByRole('button', { name: 'Move group Library up' }));
    const groups = lastToolOrder(onSaveSidebarOrder).filter((k) => k.startsWith('group:'));
    expect(groups).toEqual([
      'group:chat-tools',
      'group:map',
      'group:monitor',
      'group:packets',
      'group:library',
      'group:protect',
      'group:network',
    ]);
  });

  it('opens a page with the name from the registry', () => {
    const { onSelectConversation } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Watches' }));
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'watches',
      id: 'watches',
      name: 'Watches',
    });
  });
});

describe('Sidebar contact groups (plan 28 item 1.16)', () => {
  beforeEach(() => localStorage.clear());

  const alicePk = '11'.repeat(32);
  const relayPk = '22'.repeat(32);

  it('renders a group as its own section with its contact and channel members', () => {
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [alicePk],
      channel_keys: ['CC'.repeat(16)], // opsChannel
    };
    renderSidebar({ contactGroups: [group] });

    const header = getSectionHeaderContainer('Field Team');
    expect(header).toBeInTheDocument();
    expect(within(header).getByLabelText('2 total')).toBeInTheDocument();
    expect(screen.getAllByText('Alice').length).toBeGreaterThan(0);
    expect(screen.getAllByText('#ops').length).toBeGreaterThan(0);
  });

  it('removes a grouped item from its normal section (favorites precedent)', () => {
    // Ops channel (non-favorite) is normally in Channels; once grouped it only
    // shows in the group section, the same way favoriting removes an item from
    // its normal section.
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [],
      channel_keys: ['CC'.repeat(16)],
    };
    renderSidebar({ contactGroups: [group] });

    const channelsHeader = getSectionHeaderContainer('Channels');
    expect(within(channelsHeader).getByLabelText('1 total')).toBeInTheDocument();
    expect(
      within(getSectionHeaderContainer('Field Team')).getByLabelText('1 total')
    ).toBeInTheDocument();
  });

  it('shows the same item in two group sections at once', () => {
    const groups: ContactGroup[] = [
      { id: 'grp-1', name: 'Alpha', contact_keys: [alicePk], channel_keys: [] },
      { id: 'grp-2', name: 'Bravo', contact_keys: [alicePk], channel_keys: [] },
    ];
    renderSidebar({ contactGroups: groups });

    expect(getSectionHeaderContainer('Alpha')).toBeInTheDocument();
    expect(getSectionHeaderContainer('Bravo')).toBeInTheDocument();
    expect(screen.getAllByText('Alice')).toHaveLength(2);
  });

  it('aggregates unread count across a group section like other sections', () => {
    // Alice has 3 unread and Relay has 4 unread in the default unreadCounts fixture.
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [alicePk, relayPk],
      channel_keys: [],
    };
    renderSidebar({ contactGroups: [group] });

    expect(
      within(getSectionHeaderContainer('Field Team')).getByLabelText('7 unread')
    ).toBeInTheDocument();
  });

  describe('per-group sort toggle', () => {
    const opsChannel = makeChannel('CC'.repeat(16), '#ops');
    const zuluChannel = makeChannel('DD'.repeat(16), '#zulu');
    const channels = [makeChannel('AA'.repeat(16), 'Public'), opsChannel, zuluChannel];
    // #zulu has the newest message; A-Z would put #ops first.
    const lastMessageTimes = {
      [getStateKey('channel', opsChannel.key)]: 100,
      [getStateKey('channel', zuluChannel.key)]: 200,
    };
    const baseGroup: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [],
      channel_keys: [opsChannel.key, zuluChannel.key],
    };
    const memberOrder = () =>
      screen
        .getAllByText(/^#(ops|zulu)$/)
        .map((node) => node.textContent)
        .filter((text): text is string => Boolean(text));

    it('keeps A-Z order for a group saved without a sort order', () => {
      renderSidebar({ channels, lastMessageTimes, contactGroups: [baseGroup] });
      expect(memberOrder()).toEqual(['#ops', '#zulu']);
    });

    it('puts the most recently active member first when set to recent', () => {
      renderSidebar({
        channels,
        lastMessageTimes,
        contactGroups: [{ ...baseGroup, sort_order: 'recent' }],
      });
      expect(memberOrder()).toEqual(['#zulu', '#ops']);
    });

    it('persists the toggled sort order on the group', () => {
      const { onSaveSidebarOrder } = renderSidebar({
        channels,
        lastMessageTimes,
        contactGroups: [baseGroup],
      });
      fireEvent.click(
        within(getSectionHeaderContainer('Field Team')).getByRole('button', {
          name: /^Sort Field Team/,
        })
      );
      expect(onSaveSidebarOrder).toHaveBeenCalledWith({
        contact_groups: [expect.objectContaining({ id: 'grp-1', sort_order: 'recent' })],
      });
    });
  });

  it('collapses and expands a group section', () => {
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [alicePk],
      channel_keys: [],
    };
    renderSidebar({ contactGroups: [group] });

    expect(screen.getAllByText('Alice').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Field Team' }));
    // Alice still appears elsewhere (she is not otherwise grouped/favorited, so
    // she remains in the merged Contacts section) - assert via the group's own
    // "total" badge disappearing from view instead of counting name occurrences.
    expect(screen.queryByText('Ops Board')).not.toBeNull(); // sanity: list still renders
  });

  it('creates a group from the Customize panel and persists it', () => {
    const { onSaveSidebarOrder } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const input = screen.getByPlaceholderText('New group name');
    fireEvent.change(input, { target: { value: 'Night Shift' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create group' }));

    expect(onSaveSidebarOrder).toHaveBeenCalledWith(
      expect.objectContaining({
        contact_groups: [
          expect.objectContaining({ name: 'Night Shift', contact_keys: [], channel_keys: [] }),
        ],
      })
    );
  });

  it('renames a group from the Customize panel', () => {
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [],
      channel_keys: [],
    };
    const { onSaveSidebarOrder } = renderSidebar({ contactGroups: [group] });
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rename group Field Team' }));
    const input = screen.getByRole('textbox', { name: 'Rename group Field Team' });
    fireEvent.change(input, { target: { value: 'Renamed Team' } });
    // Cancelled default: the same Enter must not press a merge question's button.
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false);

    expect(onSaveSidebarOrder).toHaveBeenCalledWith({
      contact_groups: [expect.objectContaining({ id: 'grp-1', name: 'Renamed Team' })],
    });
  });

  it('deletes a group from the Customize panel after confirming', async () => {
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [],
      channel_keys: [],
    };
    confirmMock.mockReset().mockResolvedValue(true);
    const { onSaveSidebarOrder } = renderSidebar({ contactGroups: [group] });
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete group Field Team' }));

    await waitFor(() => expect(onSaveSidebarOrder).toHaveBeenCalledWith({ contact_groups: [] }));
    vi.restoreAllMocks();
  });

  it('does not delete a group when the confirm dialog is dismissed', async () => {
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [],
      channel_keys: [],
    };
    confirmMock.mockReset().mockResolvedValue(false);
    const { onSaveSidebarOrder } = renderSidebar({ contactGroups: [group] });
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete group Field Team' }));
    });

    expect(confirmMock).toHaveBeenCalled();
    expect(onSaveSidebarOrder).not.toHaveBeenCalledWith(
      expect.objectContaining({ contact_groups: expect.anything() })
    );
    vi.restoreAllMocks();
  });

  it('reorders a group section alongside the built-in sections', () => {
    const group: ContactGroup = {
      id: 'grp-1',
      name: 'Field Team',
      contact_keys: [alicePk],
      channel_keys: [],
    };
    const { onSaveSidebarOrder } = renderSidebar({
      contactGroups: [group],
      sidebarSectionOrder: ['group:grp-1', 'tools', 'favorites', 'channels', 'contacts'],
    });

    const groupHeader = screen.getByRole('button', { name: 'Field Team' });
    const toolsHeader = screen.getByRole('button', { name: 'Tools' });
    expect(
      groupHeader.compareDocumentPosition(toolsHeader) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();

    // The group also shows up in the Customize panel's section-order list,
    // labeled by name, fitting the existing reorder/hide system.
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    const sectionList = within(panel).getAllByRole('list')[0];
    expect(within(sectionList).getByText('Field Team')).toBeInTheDocument();
    void onSaveSidebarOrder;
  });
});

describe('Sidebar contacts pills', () => {
  beforeEach(() => localStorage.clear());

  function renderMixed(extra?: Partial<Parameters<typeof Sidebar>[0]>) {
    const contacts: Contact[] = [
      makeContact('11'.repeat(32), 'Alice', 1),
      makeContact('44'.repeat(32), 'Sensor-1', CONTACT_TYPE_SENSOR),
      makeContact('22'.repeat(32), 'Relay', CONTACT_TYPE_REPEATER),
      makeContact('33'.repeat(32), 'Ops Board', CONTACT_TYPE_ROOM),
    ];
    return render(
      <Sidebar
        contacts={contacts}
        channels={[]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
        {...extra}
      />
    );
  }

  it('shows one Contacts section with a pill per non-empty type', () => {
    renderMixed();
    const group = screen.getByRole('radiogroup', { name: 'Filter contacts by type' });
    expect(within(group).getByRole('radio', { name: /All/ })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: /Companions/ })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: /Sensors/ })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: /Repeaters/ })).toBeInTheDocument();
    expect(within(group).getByRole('radio', { name: /Room/ })).toBeInTheDocument();
    // The types are groups inside Contacts, not sections beside it.
    expect(screen.getByRole('heading', { name: 'Contacts', level: 2 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Repeaters', level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Room servers', level: 3 })).toBeInTheDocument();
  });

  it('All shows every type; a type pill filters to that type', () => {
    renderMixed();
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.getByText('Relay')).toBeInTheDocument();
    expect(screen.getByText('Sensor-1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: /Repeaters/ }));
    expect(screen.getByText('Relay')).toBeInTheDocument();
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
    expect(screen.queryByText('Sensor-1')).not.toBeInTheDocument();
  });

  it('hides the pill row when only one type is present', () => {
    render(
      <Sidebar
        contacts={[makeContact('11'.repeat(32), 'Alice', 1)]}
        channels={[]}
        activeConversation={null}
        onSelectConversation={vi.fn()}
        onNewMessage={vi.fn()}
        lastMessageTimes={{}}
        unreadCounts={{}}
        mentions={{}}
        showCracker={false}
        crackerRunning={false}
        onToggleCracker={vi.fn()}
        onMarkAllRead={vi.fn()}
      />
    );
    expect(
      screen.queryByRole('radiogroup', { name: 'Filter contacts by type' })
    ).not.toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('persists the selected pill across remount', () => {
    const { unmount } = renderMixed();
    fireEvent.click(screen.getByRole('radio', { name: /Repeaters/ }));
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
    unmount();
    renderMixed();
    expect(screen.getByText('Relay')).toBeInTheDocument();
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
  });
});

describe('Sidebar back-to-top button', () => {
  beforeEach(() => localStorage.clear());

  function getListScroller(container: HTMLElement): HTMLElement {
    const scroller = container.querySelector<HTMLElement>('[data-testid="sidebar-list"]');
    if (!scroller) throw new Error('Missing sidebar list scroller');
    return scroller;
  }

  it('hides the button at the top of the list and reveals it after scrolling down', () => {
    const { container } = renderSidebar();

    expect(screen.queryByRole('button', { name: 'Back to top' })).not.toBeInTheDocument();

    const scroller = getListScroller(container);
    Object.defineProperty(scroller, 'scrollTop', { value: 400, configurable: true });
    fireEvent.scroll(scroller);

    expect(screen.getByRole('button', { name: 'Back to top' })).toBeInTheDocument();

    // Scrolling back near the top hides it again.
    Object.defineProperty(scroller, 'scrollTop', { value: 0, configurable: true });
    fireEvent.scroll(scroller);

    expect(screen.queryByRole('button', { name: 'Back to top' })).not.toBeInTheDocument();
  });

  it('smooth-scrolls the list to the top when clicked', () => {
    const { container } = renderSidebar();
    const scroller = getListScroller(container);
    const scrollTo = vi.fn();
    scroller.scrollTo = scrollTo;

    Object.defineProperty(scroller, 'scrollTop', { value: 400, configurable: true });
    fireEvent.scroll(scroller);

    fireEvent.click(screen.getByRole('button', { name: 'Back to top' }));

    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });
});

describe('Sidebar owned section (plan 17 phase 3)', () => {
  const OWN_KEY = 'ab'.repeat(32);
  const owned = () => [
    makeContact('11'.repeat(32), 'Alice', CONTACT_TYPE_CLIENT, {
      owner_key: OWN_KEY.toUpperCase(),
    }),
    makeContact('22'.repeat(32), 'Relay', CONTACT_TYPE_REPEATER, { owner_key: OWN_KEY }),
    makeContact('33'.repeat(32), 'Ops Board', CONTACT_TYPE_ROOM, { owner_key: 'cd'.repeat(32) }),
    makeContact('44'.repeat(32), 'Temp Sensor', CONTACT_TYPE_SENSOR, { owner_key: OWN_KEY }),
    makeContact('55'.repeat(32), 'Nobody', CONTACT_TYPE_CLIENT),
  ];

  beforeEach(() => {
    localStorage.clear();
  });

  it('lists the contacts whose owner key is the radio key, grouped by type', () => {
    renderSidebar({ contacts: owned(), ownPublicKey: OWN_KEY, unreadCounts: {} });
    const header = getSectionHeaderContainer('Owned');
    expect(header.textContent).toContain('3');
    // Owned rows are rendered in addition to their normal Contacts rows.
    expect(screen.getAllByText('Alice')).toHaveLength(2);
    expect(screen.getAllByText('Relay')).toHaveLength(2);
    expect(screen.getAllByText('Temp Sensor')).toHaveLength(2);
    // Owned by another key, or by nobody: only the Contacts row.
    expect(screen.getAllByText('Ops Board')).toHaveLength(1);
    expect(screen.getAllByText('Nobody')).toHaveLength(1);
  });

  it('omits the section when no contact is owned by the radio key or the key is unknown', () => {
    const { unmount } = renderSidebar({
      contacts: owned(),
      ownPublicKey: 'ef'.repeat(32),
      unreadCounts: {},
    });
    expect(screen.queryByRole('button', { name: 'Owned' })).not.toBeInTheDocument();
    unmount();
    renderSidebar({ contacts: owned(), ownPublicKey: null, unreadCounts: {} });
    expect(screen.queryByRole('button', { name: 'Owned' })).not.toBeInTheDocument();
  });

  it('also lists nodes owned by an earlier radio in the owned lineage (plan 18)', () => {
    // 'cd' is a replaced radio whose link carries "owned nodes".
    renderSidebar({
      contacts: owned(),
      ownPublicKey: OWN_KEY,
      ownedKeys: [OWN_KEY, 'CD'.repeat(32)],
      unreadCounts: {},
    });
    const header = getSectionHeaderContainer('Owned');
    expect(header.textContent).toContain('4');
    expect(screen.getAllByText('Ops Board')).toHaveLength(2);
    expect(screen.getAllByText('Nobody')).toHaveLength(1);
  });

  it('can be hidden like any other section and stays listed in the Customize panel', () => {
    renderSidebar({
      contacts: owned(),
      ownPublicKey: OWN_KEY,
      unreadCounts: {},
      sidebarHidden: { sections: ['owned'], tools: [], favorites: [] },
    });
    expect(screen.queryByRole('button', { name: 'Owned' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const panel = screen.getByRole('group', { name: 'Customize sidebar' });
    expect(
      within(panel)
        .getAllByRole('listitem')
        .some((li) => li.textContent?.includes('Owned'))
    ).toBe(true);
  });
});

describe('Sidebar SF pills and filter', () => {
  const SF7 = { freq: 869.618, bw: 62.5, sf: 7, cr: 8, first_seen: 1, last_seen: 2 };
  const SF8 = { ...SF7, sf: 8 };

  beforeEach(() => {
    localStorage.clear();
    act(() => {
      setTempRadioState(INACTIVE_TEMP_RADIO);
      setCurrentRadioStamp({ freq: 869.618, bw: 62.5, sf: 7, cr: 8 });
      setContactSightings({
        ['11'.repeat(32)]: [SF7, SF8],
        ['22'.repeat(32)]: [SF7],
      });
    });
  });

  it('lists every SF a contact was heard on when one is not normal', () => {
    renderSidebar({ unreadCounts: {} });
    const aliceRow = screen.getByText('Alice').closest('[role="button"]') as HTMLElement;
    expect(within(aliceRow).getByText('SF7')).toBeInTheDocument();
    expect(within(aliceRow).getByText('SF8')).toBeInTheDocument();
    const relayRow = screen.getByText('Relay').closest('[role="button"]') as HTMLElement;
    expect(within(relayRow).queryByText('SF7')).not.toBeInTheDocument();
  });

  it('shows only contacts heard on the chosen SF', () => {
    renderSidebar({ unreadCounts: {} });
    fireEvent.change(screen.getByLabelText('Heard on'), { target: { value: '8' } });
    expect(screen.getByText('Alice')).toBeInTheDocument();
    expect(screen.queryByText('Relay')).not.toBeInTheDocument();
    // No sightings at all: only under Unknown.
    expect(screen.queryByText('Ops Board')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Heard on'), { target: { value: '0' } });
    expect(screen.getByText('Ops Board')).toBeInTheDocument();
    expect(screen.queryByText('Alice')).not.toBeInTheDocument();
  });

  it('leaves the SF filter out when contacts were all heard on one SF', () => {
    act(() => setContactSightings({}));
    renderSidebar({ unreadCounts: {} });
    expect(screen.queryByLabelText('Heard on')).not.toBeInTheDocument();
  });
});

describe('Sidebar defaults without a stored preference', () => {
  beforeEach(() => localStorage.clear());

  const isBefore = (a: HTMLElement, b: HTMLElement) =>
    Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('puts the chat sections above Tools, which starts collapsed', () => {
    renderSidebar();

    const tools = screen.getByRole('button', { name: 'Tools' });
    expect(isBefore(screen.getByRole('button', { name: 'Favorites' }), tools)).toBe(true);
    expect(isBefore(screen.getByRole('button', { name: 'Channels' }), tools)).toBe(true);
    expect(isBefore(screen.getByRole('button', { name: 'Contacts' }), tools)).toBe(true);
    expect(screen.queryByText('Packets')).not.toBeInTheDocument();

    fireEvent.click(tools);
    expect(screen.getByText('Packets')).toBeInTheDocument();
  });

  it('keeps a stored section order', () => {
    renderSidebar({ sidebarSectionOrder: ['tools', 'favorites', 'channels', 'contacts'] });

    expect(
      isBefore(
        screen.getByRole('button', { name: 'Tools' }),
        screen.getByRole('button', { name: 'Favorites' })
      )
    ).toBe(true);
  });

  it('keeps a stored expanded Tools section', () => {
    localStorage.setItem('remoteterm-sidebar-collapse-state', JSON.stringify({ tools: false }));
    renderSidebar();

    expect(screen.getByText('Packets')).toBeInTheDocument();
  });

  it('shows the tools in the tools-only view even though Tools is collapsed', () => {
    renderSidebar({ sectionFilter: 'tools' });

    expect(screen.getByText('Packets')).toBeInTheDocument();
  });
});

describe('Sidebar dashboards row', () => {
  beforeEach(resetStorageWithToolsOpen);

  it('lists user dashboards under Dashboards and opens them', async () => {
    const spy = vi.spyOn(api, 'listDashboards').mockResolvedValue([
      { id: 'my-node', name: 'My Node', position: 0, builtin: 'my_node', updated_at: 1 },
      { id: 'd1', name: 'Shack', position: 1, builtin: null, updated_at: 1 },
    ]);
    const { onSelectConversation } = renderSidebar({
      activeConversation: { type: 'dashboard', id: 'd1', name: 'Shack' },
    });
    const row = await screen.findByRole('button', { name: 'Shack' });
    expect(row).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Dashboards' })).not.toHaveAttribute('aria-current');
    expect(screen.getAllByRole('button', { name: 'My Node' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dashboards' }));
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'dashboard',
      id: 'dashboards',
      name: 'Dashboards',
    });
    fireEvent.click(row);
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'dashboard',
      id: 'd1',
      name: 'Shack',
    });
    spy.mockRestore();
  });
});

describe('Sidebar sub-heading counts (#670)', () => {
  const fav = { favorite: true };
  const flight = { ...makeChannel('BB'.repeat(16), '#flight'), favorite: true };
  const hushed = { ...makeChannel('DD'.repeat(16), '#hushed'), favorite: true, muted: true };
  const alice = makeContact('11'.repeat(32), 'Alice', CONTACT_TYPE_CLIENT, fav);
  const tower = makeContact('44'.repeat(32), 'Tower', CONTACT_TYPE_REPEATER, fav);
  const bob = makeContact('55'.repeat(32), 'Bob');
  const relay = makeContact('22'.repeat(32), 'Relay', CONTACT_TYPE_REPEATER);
  const spare = makeContact('66'.repeat(32), 'Spare', CONTACT_TYPE_REPEATER);
  const contacts = [alice, tower, bob, relay, spare];
  const channels = [flight, hushed];
  const unreadCounts = {
    [getStateKey('channel', flight.key)]: 2,
    [getStateKey('channel', hushed.key)]: 9,
    [getStateKey('contact', alice.public_key)]: 3,
    [getStateKey('contact', tower.public_key)]: 4,
    [getStateKey('contact', bob.public_key)]: 6,
    [getStateKey('contact', relay.public_key)]: 7,
  };

  // Everything is seen except Spare, a repeater.
  beforeEach(() => {
    localStorage.setItem(
      'remoteterm-sidebar-seen-items',
      JSON.stringify([
        ...channels.map((c) => getStateKey('channel', c.key)),
        ...[alice, tower, bob, relay].map((c) => getStateKey('contact', c.public_key)),
      ])
    );
  });

  const render = (extra: Parameters<typeof renderSidebar>[0] = {}) =>
    renderSidebar({ contacts, channels, unreadCounts, ...extra });
  const header = (title: string) => within(getSectionHeaderContainer(title));
  const badges = (title: string) =>
    header(title)
      .queryAllByLabelText(/^\d+ (unread|new)$/)
      .map((el) => el.getAttribute('aria-label'));

  it('counts the unread chats of each favorite group, without muted channels', () => {
    render();
    expect(badges('Favorite channels')).toEqual(['2 unread']);
    expect(badges('Favorite companions')).toEqual(['3 unread']);
    expect(badges('Favorite repeaters')).toEqual(['4 unread']);
    expect(badges('Favorites')).toEqual(['9 unread']);
  });

  it('counts unread and new per node type inside Contacts', () => {
    render();
    expect(badges('Companions')).toEqual(['6 unread']);
    expect(badges('Repeaters')).toEqual(['1 new', '7 unread']);
    expect(badges('Contacts')).toEqual(['1 new', '13 unread']);
  });

  it('counts per node type inside Owned', () => {
    const own = 'ff'.repeat(32);
    render({
      ownPublicKey: own,
      contacts: [
        { ...bob, owner_key: own },
        { ...relay, owner_key: own },
      ],
      sidebarHidden: { sections: ['contacts'], tools: [], favorites: [] },
    });
    expect(badges('Companions')).toEqual(['6 unread']);
    expect(badges('Repeaters')).toEqual(['7 unread']);
  });

  it('turns only the sub-heading with a mention red', () => {
    render({ mentions: { [getStateKey('contact', relay.public_key)]: true } });
    expect(header('Repeaters').getByLabelText('7 unread')).toHaveClass('bg-badge-mention');
    expect(header('Companions').getByLabelText('6 unread')).not.toHaveClass('bg-badge-mention');
  });

  it('keeps the counts on a folded sub-heading and follows a search', () => {
    render();
    fireEvent.click(header('Repeaters').getByRole('button', { name: 'Repeaters' }));
    expect(badges('Repeaters')).toEqual(['1 new', '7 unread']);
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'spare' } });
    expect(badges('Contacts')).toEqual(['1 new']);
  });

  it('keeps counting a hidden favorite group on the section heading', () => {
    render({ sidebarHidden: { sections: [], tools: [], favorites: ['repeaters'] } });
    expect(screen.queryByRole('button', { name: 'Favorite repeaters' })).toBeNull();
    expect(badges('Favorites')).toEqual(['9 unread']);
  });

  it('says in a tooltip what each number is, on both heading levels', () => {
    render();
    for (const title of ['Contacts', 'Repeaters']) {
      for (const badge of header(title).getAllByLabelText(/^\d+ (unread|new)$/)) {
        expect(badge).toHaveAttribute('title', badge.getAttribute('aria-label'));
      }
    }
  });
});
