import { act, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../components/Sidebar';
import { SIDEBAR_AUTO_RAIL_QUERY, SIDEBAR_DRAWER_QUERY } from '../map/controls/breakpoints';
import { CONTACT_TYPE_REPEATER, type Channel, type Contact, type Conversation } from '../types';
import { getStateKey } from '../utils/conversationState';

const RAIL_KEY = 'remoteterm-sidebar-rail-collapsed';

function makeChannel(key: string, name: string, overrides: Partial<Channel> = {}): Channel {
  return {
    key,
    name,
    is_hashtag: false,
    on_radio: false,
    last_read_at: null,
    favorite: false,
    muted: false,
    ...overrides,
  };
}

function makeContact(public_key: string, name: string, overrides: Partial<Contact> = {}): Contact {
  return {
    public_key,
    name,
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
    ...overrides,
  };
}

const originalMatchMedia = globalThis.matchMedia;

/** Make matchMedia report the given queries as matching. */
function mockMedia(matching: string[]) {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches: matching.includes(query),
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

const flight = makeChannel('BB'.repeat(16), '#flight', { favorite: true });
const ops = makeChannel('CC'.repeat(16), '#ops');
const quiet = makeChannel('DD'.repeat(16), '#quiet', { muted: true });
const alice = makeContact('11'.repeat(32), 'Alice');
const bob = makeContact('44'.repeat(32), 'Bob');
const relay = makeContact('22'.repeat(32), 'Relay', { type: CONTACT_TYPE_REPEATER });

function renderSidebar(
  overrides: {
    activeConversation?: Conversation | null;
    unreadCounts?: Record<string, number>;
    mentions?: Record<string, boolean>;
    forceExpanded?: boolean;
    shellHead?: (rail: boolean, railToggle: ReactNode) => ReactNode;
  } = {}
) {
  const onSelectConversation = vi.fn();
  const view = render(
    <Sidebar
      contacts={[alice, bob, relay]}
      channels={[flight, ops, quiet]}
      activeConversation={overrides.activeConversation ?? null}
      onSelectConversation={onSelectConversation}
      onNewMessage={vi.fn()}
      lastMessageTimes={{
        [getStateKey('channel', ops.key)]: 300,
        [getStateKey('contact', alice.public_key)]: 200,
        [getStateKey('contact', bob.public_key)]: 100,
        [getStateKey('channel', quiet.key)]: 400,
      }}
      unreadCounts={
        overrides.unreadCounts ?? {
          [getStateKey('contact', alice.public_key)]: 3,
          [getStateKey('channel', ops.key)]: 1,
        }
      }
      mentions={overrides.mentions ?? {}}
      showCracker={false}
      crackerRunning={false}
      onToggleCracker={vi.fn()}
      onMarkAllRead={vi.fn()}
      forceExpanded={overrides.forceExpanded}
      shellHead={overrides.shellHead}
    />
  );
  return { ...view, onSelectConversation };
}

beforeEach(() => {
  localStorage.clear();
  mockMedia([]);
});

afterEach(() => {
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});

describe('Sidebar rail chats', () => {
  it('shows favourites, then recent conversations, in the rail', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar();

    const rail = screen.getByTestId('rail-conversations');
    const favorites = within(rail).getByRole('list', { name: 'Favorites' });
    const recent = within(rail).getByRole('list', { name: 'Recent' });
    expect(
      within(favorites)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'))
    ).toEqual(['#flight']);
    // Newest first; the muted channel and the never-messaged repeater stay out.
    expect(
      within(recent)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'))
    ).toEqual(['#ops, 1 unread message', 'Alice, 3 unread messages', 'Bob']);
    // Tools come first in the rail, the chats below them.
    const mapTool = screen.getByRole('button', { name: 'Map' });
    expect(mapTool.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('opens the conversation when a rail avatar is clicked and marks the active one', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    const { onSelectConversation } = renderSidebar({
      activeConversation: { type: 'contact', id: bob.public_key, name: 'Bob' },
    });

    expect(screen.getByRole('button', { name: 'Bob' })).toHaveAttribute('aria-current', 'page');
    fireEvent.click(screen.getByRole('button', { name: 'Alice, 3 unread messages' }));
    expect(onSelectConversation).toHaveBeenCalledWith({
      type: 'contact',
      id: alice.public_key,
      name: 'Alice',
    });
  });

  it('shows the unread count as a badge, red for a direct message or mention', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar({ mentions: { [getStateKey('channel', ops.key)]: true } });

    const aliceBadge = within(
      screen.getByRole('button', { name: 'Alice, 3 unread messages' })
    ).getByTestId('quick-conversation-badge');
    expect(aliceBadge).toHaveTextContent('3');
    expect(aliceBadge.className).toContain('bg-badge-mention');

    const opsButton = screen.getByRole('button', {
      name: '#ops, 1 unread message, mentions you',
    });
    expect(within(opsButton).getByTestId('quick-conversation-badge').className).toContain(
      'bg-badge-mention'
    );
    expect(
      within(screen.getByRole('button', { name: 'Bob' })).queryByTestId('quick-conversation-badge')
    ).toBeNull();
  });

  it('shows the name next to the rail on hover and on keyboard focus', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar();
    const bobButton = screen.getByRole('button', { name: 'Bob' });

    fireEvent.mouseEnter(bobButton);
    expect(document.body.querySelector('.fixed.z-rail-tooltip')).toHaveTextContent('Bob');
    fireEvent.mouseLeave(bobButton);
    expect(document.body.querySelector('.fixed.z-rail-tooltip')).toBeNull();

    fireEvent.focus(bobButton);
    expect(document.body.querySelector('.fixed.z-rail-tooltip')).toHaveTextContent('Bob');
    fireEvent.blur(bobButton);
    expect(document.body.querySelector('.fixed.z-rail-tooltip')).toBeNull();
  });

  it('keeps the name beside a focused entry when the rail scrolls, hides it for hover', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar();
    const rail = screen.getByTestId('rail-conversations');
    const tipNode = () => document.body.querySelector('.fixed.z-rail-tooltip');
    const bobButton = screen.getByRole('button', { name: 'Bob' });

    act(() => bobButton.focus());
    expect(tipNode()).toHaveTextContent('Bob');
    fireEvent.scroll(rail);
    expect(tipNode()).toHaveTextContent('Bob');

    act(() => bobButton.blur());
    fireEvent.mouseEnter(bobButton);
    expect(tipNode()).toHaveTextContent('Bob');
    fireEvent.scroll(rail);
    expect(tipNode()).toBeNull();
  });

  it('puts the collapse toggle at the top of the expanded sidebar', () => {
    renderSidebar();
    const toggle = screen.getByRole('button', { name: 'Collapse sidebar' });
    const search = screen.getByLabelText('Search conversations');
    expect(toggle.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(toggle).toHaveAttribute('aria-keyshortcuts', '[');
  });
});

describe('Sidebar rail default by width', () => {
  it('starts as the rail on a tablet width when the user never chose', () => {
    mockMedia([SIDEBAR_AUTO_RAIL_QUERY]);
    renderSidebar();
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Search conversations')).not.toBeInTheDocument();
    expect(localStorage.getItem(RAIL_KEY)).toBeNull();
  });

  it('starts expanded on a desktop width when the user never chose', () => {
    renderSidebar();
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(screen.getByLabelText('Search conversations')).toBeInTheDocument();
  });

  it('keeps an explicit expanded choice on a tablet width', () => {
    mockMedia([SIDEBAR_AUTO_RAIL_QUERY]);
    localStorage.setItem(RAIL_KEY, 'false');
    renderSidebar();
    expect(screen.getByLabelText('Search conversations')).toBeInTheDocument();
  });

  it('keeps an explicit rail choice on a desktop width', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar();
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });

  it('remembers the choice made with the toggle on a tablet width', () => {
    mockMedia([SIDEBAR_AUTO_RAIL_QUERY]);
    const { unmount } = renderSidebar();
    fireEvent.click(screen.getByRole('button', { name: 'Expand sidebar' }));
    expect(localStorage.getItem(RAIL_KEY)).toBe('false');
    unmount();

    renderSidebar();
    expect(screen.getByLabelText('Search conversations')).toBeInTheDocument();
  });

  it('marks the expand button for the buddy tour, only while collapsed', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar();
    const expand = screen.getByRole('button', { name: 'Expand sidebar' });
    expect(expand).toHaveAttribute('data-buddy-anchor', 'sidebar-expand');

    fireEvent.click(expand);
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).not.toHaveAttribute(
      'data-buddy-anchor'
    );
  });

  it('never shows the rail or the toggle in the phone drawer', () => {
    mockMedia([SIDEBAR_AUTO_RAIL_QUERY]);
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar({ forceExpanded: true });
    expect(screen.getByLabelText('Search conversations')).toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-rail-toggle')).toBeNull();
  });
});

describe('Sidebar with a shell head (Atlas layout)', () => {
  const shellHead = (rail: boolean, railToggle: ReactNode) => (
    <div data-testid="shell-head" data-rail={rail}>
      {railToggle}
    </div>
  );

  it('hands the toggle to the head, and keeps Add and Customize in the row below', () => {
    renderSidebar({ shellHead });

    const head = screen.getByTestId('shell-head');
    const row = document.querySelector('[data-buddy-anchor="sidebar-head"]') as HTMLElement;
    expect(within(head).getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(screen.getAllByTestId('sidebar-rail-toggle')).toHaveLength(1);
    expect(
      within(row)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label'))
    ).toEqual(['Add channel or contact', 'Customize sidebar']);
  });

  it('keeps one toggle in the head of a wider rail, with the buddy tour anchor', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar({ shellHead });

    const expand = within(screen.getByTestId('shell-head')).getByRole('button', {
      name: 'Expand sidebar',
    });
    expect(expand).toHaveAttribute('data-buddy-anchor', 'sidebar-expand');
    expect(screen.getAllByTestId('sidebar-rail-toggle')).toHaveLength(1);
    expect(screen.getByRole('navigation')).toHaveClass('w-14');

    fireEvent.click(expand);
    expect(screen.getByLabelText('Search conversations')).toBeInTheDocument();
  });

  it('leaves the classic rail at its own width', () => {
    localStorage.setItem(RAIL_KEY, 'true');
    renderSidebar();
    expect(screen.getByRole('navigation')).toHaveClass('w-12');
  });
});

describe('Sidebar rail keyboard shortcut', () => {
  it('toggles the rail with [ and stores the choice', () => {
    renderSidebar();
    act(() => {
      fireEvent.keyDown(document.body, { key: '[' });
    });
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem(RAIL_KEY)).toBe('true');

    act(() => {
      fireEvent.keyDown(document.body, { key: '[' });
    });
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem(RAIL_KEY)).toBe('false');
  });

  it('ignores [ typed in a text field', () => {
    renderSidebar();
    const search = screen.getByLabelText('Search conversations');
    fireEvent.keyDown(search, { key: '[' });
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();
    expect(localStorage.getItem(RAIL_KEY)).toBeNull();
  });

  it('ignores [ with Ctrl and on phone widths', () => {
    renderSidebar();
    fireEvent.keyDown(document.body, { key: '[', ctrlKey: true });
    expect(screen.getByRole('button', { name: 'Collapse sidebar' })).toBeInTheDocument();

    mockMedia([SIDEBAR_DRAWER_QUERY, SIDEBAR_AUTO_RAIL_QUERY]);
    fireEvent.keyDown(document.body, { key: '[' });
    expect(localStorage.getItem(RAIL_KEY)).toBeNull();
  });
});
