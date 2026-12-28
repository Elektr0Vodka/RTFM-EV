import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../components/Sidebar';
import type { Channel, Contact } from '../types';

type Props = ComponentProps<typeof Sidebar>;

const channel = (key: string, name: string, favorite = false): Channel => ({
  key: key.repeat(32),
  name,
  is_hashtag: false,
  on_radio: false,
  last_read_at: null,
  favorite,
  muted: false,
});
const contact = (key: string, name: string, type: number, extra: Partial<Contact> = {}) =>
  ({
    public_key: key.repeat(64),
    name,
    type,
    flags: 0,
    direct_path: null,
    direct_path_len: -1,
    direct_path_hash_mode: 0,
    last_advert: null,
    last_seen: null,
    favorite: false,
    radio_policy: 'auto',
    ...extra,
  }) as Contact;

const OWN = 'f'.repeat(64);

function renderSidebar(props: Partial<Props> = {}) {
  const onSaveSidebarOrder = vi.fn();
  render(
    <Sidebar
      contacts={[
        contact('1', 'Alice', 1),
        contact('2', 'Relay', 2, { owner_key: OWN }),
        contact('3', 'Board', 3, { owner_key: OWN }),
        contact('4', 'Bob', 1, { favorite: true }),
        contact('5', 'Team mate', 1),
      ]}
      channels={[channel('a', 'Public'), channel('b', '#flight', true)]}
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
      ownPublicKey={OWN}
      contactGroups={[
        { id: 'g1', name: 'Field', contact_keys: ['5'.repeat(64)], channel_keys: [] },
      ]}
      onSaveSidebarOrder={onSaveSidebarOrder}
      forceExpanded
      {...props}
    />
  );
  return { onSaveSidebarOrder };
}

const headings = (level: number) =>
  screen.getAllByRole('heading', { level }).map((h) => h.textContent);
const headingRow = (name: string) =>
  screen
    .getAllByRole('heading', { name })[0]
    .closest<HTMLElement>('.sidebar-heading-1, .sidebar-heading-2')!;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('remoteterm-sidebar-collapse-state', JSON.stringify({ tools: false }));
});

describe('sidebar heading levels', () => {
  it('has sections on level 2 and the groups inside them on level 3', () => {
    renderSidebar({ sidebarFavoritesOrder: ['tool:map'] });
    expect(headings(2)).toEqual(['Favorites', 'Owned', 'Channels', 'Contacts', 'Field', 'Tools']);
    expect(headings(3)).toEqual([
      'Favorite channels',
      'Favorite companions',
      'Favorite tools',
      'Repeaters',
      'Room servers',
      'Companions',
      'Repeaters',
      'Room servers',
      'Chat tools',
      'Map',
      'Monitor',
      'Packet tools',
      'Network and assets',
      'Library',
    ]);
  });

  it('draws every heading of a level with the same classes', () => {
    renderSidebar({ sidebarFavoritesOrder: ['tool:map'] });
    for (const level of [1, 2]) {
      const rows = [...document.querySelectorAll(`.sidebar-heading-${level}`)];
      expect(rows.length).toBeGreaterThan(3);
      expect(new Set(rows.map((r) => r.className)).size).toBe(1);
      expect(new Set(rows.map((r) => r.querySelector('button')!.className)).size).toBe(1);
    }
  });

  it('is a plain title, not a button, where the tools cannot be folded', () => {
    // The chats are in their own column. Folded in the browser that had them here.
    localStorage.setItem('remoteterm-sidebar-collapse-state', JSON.stringify({ tools: true }));
    renderSidebar({
      sectionFilter: 'tools',
      chatsInColumn: true,
      sidebarFavoritesOrder: ['tool:map'],
    });
    const row = headingRow('Tools');
    expect(within(row).queryByRole('button')).toBeNull();
    expect(row.querySelector('svg')).toBeNull();
    expect(row.className).not.toMatch(/hover:|\bbg-/);
    expect(headings(2)).toEqual(['Favorites', 'Tools']);
    expect(screen.getByRole('group', { name: 'Monitor' })).toBeInTheDocument();
    // The ones that do fold are still buttons.
    for (const name of ['Favorites', 'Monitor']) {
      expect(within(headingRow(name)).getByRole('button', { name })).toBeInTheDocument();
    }
  });

  it('is never smaller than what it holds', () => {
    renderSidebar();
    // The type scale, small to large (index.css; Tailwind's xs and sm).
    const scale = ['text-micro', 'text-tiny', 'text-xs', 'text-compact', 'text-sm', 'text-base'];
    const size = (el: Element) => scale.findIndex((c) => el.classList.contains(c));
    const section = size(
      within(headingRow('Favorites')).getByRole('button', { name: 'Favorites' })
    );
    const group = size(within(headingRow('Monitor')).getByRole('button', { name: 'Monitor' }));
    const entry = size(screen.getByRole('button', { name: 'My Node' }));
    expect(entry).toBeGreaterThan(0);
    // Level 1 is as large as level 2 and set apart by its weight (#617).
    expect(section).toBe(group);
    expect(within(headingRow('Favorites')).getByRole('button', { name: 'Favorites' })).toHaveClass(
      'font-bold'
    );
    expect(within(headingRow('Monitor')).getByRole('button', { name: 'Monitor' })).not.toHaveClass(
      'font-bold'
    );
    // A step or so larger than the entries, not more: 16px over 13px.
    expect(scale[group]).toBe('text-base');
    expect(group).toBeGreaterThan(entry);
    expect(within(headingRow('Monitor')).getByRole('button', { name: 'Monitor' })).toHaveClass(
      'font-medium'
    );
  });

  it('writes headings in small caps, never in faked ones (#617)', () => {
    renderSidebar({ sidebarFavoritesOrder: ['tool:map'] });
    for (const heading of screen.getAllByRole('heading')) {
      const button = within(heading).getByRole('button');
      // A font without small caps of its own shows the name as written, at the
      // same size, instead of thin shrunken capitals.
      expect(button).toHaveClass(
        '[font-variant-caps:small-caps]',
        '[font-synthesis-small-caps:none]'
      );
      expect(button).not.toHaveClass('uppercase');
      // Added spacing cuts off names that fit at the narrowest sidebar.
      expect(button.className).not.toContain('tracking-');
    }
  });

  it('keeps the capitals of DarkDutch, at the size of the entries', () => {
    // Vitest serves CSS imports empty, so read the file from disk.
    const css = readFileSync(resolve(__dirname, '../themes.css'), 'utf8');
    const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)];
    const onHeadings = rules.filter(([, selector]) =>
      /\.dd-section-label|\.sidebar-heading/.test(selector)
    );
    // No other theme in this file has headings of its own.
    for (const [, selector] of onHeadings) expect(selector).toContain("[data-theme='darkdutch']");
    const all = onHeadings.find(([, selector]) => selector.includes('.sidebar-heading-label'));
    expect(all?.[2]).toMatch(/text-transform: uppercase/);
    // Capitals at the larger size of the small caps do not fit the sidebar.
    expect(all?.[2]).toMatch(/font-size: var\(--text-compact\)/);
    expect(all?.[2]).toMatch(/font-variant-caps: normal/);
  });

  it('colours the unread count of a heading, and keeps red for mentions', () => {
    renderSidebar({ unreadCounts: { [`channel-${'a'.repeat(32)}`]: 7 } });
    const badge = () => within(headingRow('Channels')).getByLabelText('7 unread');
    // The same token as the counts of the rows under it (#617).
    expect(badge()).toHaveClass('bg-badge-unread/90', 'text-badge-unread-foreground');
    expect(badge()).not.toHaveClass('bg-badge-mention');
  });

  it('marks a mention count with more than its colour, for colourblind mode', () => {
    renderSidebar({
      unreadCounts: { [`channel-${'a'.repeat(32)}`]: 7 },
      mentions: { [`channel-${'a'.repeat(32)}`]: true },
    });
    for (const badge of [
      within(headingRow('Channels')).getByLabelText('7 unread'),
      screen.getByLabelText('7 unread messages'),
    ]) {
      const at = within(badge).getByText('@');
      expect(at).toHaveClass('hidden', 'cvd:inline');
      expect(at).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('keeps a long name on one line, cut off with an ellipsis', () => {
    const name = 'A very long name of a contact group';
    renderSidebar({
      contactGroups: [{ id: 'g1', name, contact_keys: ['5'.repeat(64)], channel_keys: [] }],
    });
    const button = within(headingRow(name)).getByRole('button', { name });
    expect(button.querySelector('span')).toHaveClass('truncate');
    expect(button).toHaveAttribute('title', expect.stringContaining(name));
  });

  it('folds every heading with a button that says its state', () => {
    renderSidebar({ sidebarFavoritesOrder: ['tool:map'] });
    for (const heading of screen.getAllByRole('heading')) {
      expect(within(heading).getByRole('button')).toHaveAttribute('aria-expanded', 'true');
    }
  });

  it('folds a node type inside Contacts apart from the one in Owned, and remembers it', () => {
    renderSidebar();
    expect(screen.getAllByText('Relay')).toHaveLength(2);
    const [owned, contacts] = screen.getAllByRole('button', { name: 'Repeaters' });
    fireEvent.click(contacts);
    expect(screen.getAllByText('Relay')).toHaveLength(1);
    expect(owned).toHaveAttribute('aria-expanded', 'true');
    expect(contacts).toHaveAttribute('aria-expanded', 'false');
    expect(JSON.parse(localStorage.getItem('rtfm-sidebar-type-group-collapse-state')!)).toEqual({
      'contacts:repeaters': true,
    });
    // A search opens it, like every other heading.
    fireEvent.change(screen.getByLabelText('Search conversations'), { target: { value: 'rel' } });
    expect(screen.getAllByText('Relay')).toHaveLength(2);
  });
});

describe('a sidebar customised before the heading levels', () => {
  // As v3.18.0-EV.0.2 stored them: every list complete, no favorite tools.
  const stored: Partial<Props> = {
    sidebarSectionOrder: ['channels', 'group:g1', 'tools', 'favorites', 'contacts', 'owned'],
    sidebarToolOrder: [
      'group:library',
      'group:monitor',
      'group:chat-tools',
      'group:map',
      'group:packets',
      'group:network',
      'group:protect',
      'manual',
      'contacts',
      'mesh-health',
      'my-node',
    ],
    sidebarFavoritesOrder: ['companions', 'channels', 'repeaters', 'rooms', 'sensors'],
    sidebarHidden: { sections: ['owned'], tools: ['snmp', 'trace'], favorites: ['channels'] },
  };

  it('keeps its order, hidden entries and folds, and saves nothing by itself', () => {
    localStorage.setItem(
      'remoteterm-sidebar-collapse-state',
      JSON.stringify({ tools: false, contacts: true, favChannels: false })
    );
    localStorage.setItem('rtfm-sidebar-tool-group-collapse-state', JSON.stringify({ map: true }));
    const { onSaveSidebarOrder } = renderSidebar(stored);
    expect(headings(2)).toEqual(['Channels', 'Field', 'Tools', 'Favorites', 'Contacts']);
    expect(headings(3)).toEqual([
      'Library',
      'Monitor',
      'Chat tools',
      'Map',
      'Packet tools',
      'Network and assets',
      'Favorite companions',
    ]);
    const library = screen.getByRole('group', { name: 'Library' });
    const names = [...library.querySelectorAll('.sidebar-tool-label')].map((el) => el.textContent);
    expect(names.indexOf('User Guide')).toBeLessThan(names.indexOf('Contact Manager'));
    expect(screen.queryByRole('button', { name: 'SNMP' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Trace' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Node Map' })).toBeNull();
    expect(screen.queryByText('Alice')).toBeNull();
    expect(screen.getByRole('button', { name: 'Contacts' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(onSaveSidebarOrder).not.toHaveBeenCalled();
  });
});
