/** The ways to the Blocked view of the Contact Manager: sidebar, rail, Ctrl+K. */
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CommandPalette } from '../components/CommandPalette';
import { Sidebar } from '../components/Sidebar';
import { CONTACT_TYPE_REPEATER, type Contact } from '../types';
import { blockedContactKeys } from '../utils/blockedContacts';
import { takeBlockedViewRequest } from '../utils/blockedViewNavigation';
import { buildContactRows } from '../utils/contactsTable';

const ALICE = '11'.repeat(32);
const BOB = '22'.repeat(32);
const RELAY = '33'.repeat(32);
const DAVE = '44'.repeat(32);

function contact(public_key: string, name: string, type = 1): Contact {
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
  };
}

const contacts = [
  contact(ALICE, 'Alice'),
  // Stored with a no-break space; blocked by the name as typed.
  contact(BOB, 'Bob\u00a0Smith'),
  contact(RELAY, 'Relay', CONTACT_TYPE_REPEATER),
  contact(DAVE, 'Dave'),
];

// Relay by key (upper case), Bob by name, Dave by both, one entry for nobody.
const blockedKeys = [RELAY.toUpperCase(), DAVE];
const blockedNames = ['Bob Smith', 'Dave', 'Ghost'];

beforeEach(() => {
  // cmdk scrolls the highlighted row into view; jsdom has no layout.
  Element.prototype.scrollIntoView = vi.fn();
  localStorage.clear();
  takeBlockedViewRequest();
});

describe('blockedContactKeys', () => {
  it('counts what the Blocked view lists: by key, by cleaned name, both once', () => {
    const inView = buildContactRows(contacts, blockedKeys, blockedNames, [])
      .filter((row) => row.blocked)
      .map((row) => row.key);
    expect([...blockedContactKeys(contacts, blockedKeys, blockedNames)]).toEqual(inView);
    expect(inView).toEqual([BOB, RELAY, DAVE]);
  });
});

function renderSidebar(props: Partial<ComponentProps<typeof Sidebar>> = {}) {
  const onSelectConversation = vi.fn();
  render(
    <Sidebar
      contacts={contacts}
      channels={[]}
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
      isConversationNotificationsEnabled={() => false}
      blockedKeys={blockedKeys.map((k) => k.toLowerCase())}
      blockedNames={blockedNames}
      {...props}
    />
  );
  return { onSelectConversation };
}

const entry = () => screen.queryByRole('button', { name: /^Blocked \(/ });

describe('sidebar Blocked entry', () => {
  it('is absent while no contact is blocked', () => {
    renderSidebar({ blockedKeys: [], blockedNames: ['Ghost'] });
    expect(entry()).toBeNull();
  });

  it('shows the count and opens the Contact Manager on its Blocked view', () => {
    const { onSelectConversation } = renderSidebar();
    expect(entry()).toHaveTextContent('Blocked (3)');
    fireEvent.click(entry()!);
    expect(onSelectConversation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'contacts', id: 'contacts' })
    );
    expect(takeBlockedViewRequest()).toBe(true);
  });

  it('stays when every contact is blocked', () => {
    renderSidebar({ contacts: [contacts[2]] });
    expect(entry()).toHaveTextContent('Blocked (1)');
  });

  it('goes with the Contacts section when that is hidden', () => {
    renderSidebar({ sidebarHidden: { sections: ['contacts'], tools: [], favorites: [] } });
    expect(entry()).toBeNull();
  });

  it('is on the collapsed rail', () => {
    renderSidebar();
    fireEvent.click(screen.getByTestId('sidebar-rail-toggle'));
    fireEvent.click(screen.getByRole('button', { name: 'Blocked (3)' }));
    expect(takeBlockedViewRequest()).toBe(true);
  });
});

function renderPalette() {
  const onSelectConversation = vi.fn();
  render(
    <CommandPalette
      contacts={contacts}
      channels={[]}
      onSelectConversation={onSelectConversation}
      onOpenSettings={vi.fn()}
      showCracker={false}
      onToggleCracker={vi.fn()}
      blockedKeys={blockedKeys}
      blockedNames={blockedNames}
    />
  );
  fireEvent.keyDown(document, { key: 'k', ctrlKey: true });
  return { onSelectConversation };
}

describe('command palette', () => {
  it('marks a blocked contact in words, and no other one', () => {
    renderPalette();
    const option = (name: string) =>
      screen.getAllByRole('option').find((o) => o.textContent?.startsWith(name))!;
    expect(within(option('Relay')).getByText('Blocked')).toBeInTheDocument();
    expect(within(option('Alice')).queryByText('Blocked')).toBeNull();
  });

  it('offers the Blocked view when "blocked" is typed', () => {
    const { onSelectConversation } = renderPalette();
    expect(screen.queryByRole('option', { name: /Blocked contacts/ })).toBeNull();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'blocked' } });
    fireEvent.click(screen.getByRole('option', { name: /Blocked contacts \(3\)/ }));
    expect(onSelectConversation).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'contacts' })
    );
    expect(takeBlockedViewRequest()).toBe(true);
  });
});
