import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../components/Sidebar';
import type { Channel, Contact, SidebarHidden } from '../types';
import { setSavedRailToolsMode } from '../utils/railToolsPreference';
import {
  ALL_FAVORITE_GROUP_KEYS,
  replaceShownFavoriteTools,
  resolveFavoriteTools,
  resolveFavoritesOrder,
  serializeFavoritesOrder,
} from '../utils/sidebarLayout';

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
const contact = (key: string, name: string, type: number, favorite = false) =>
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
    favorite,
    radio_policy: 'auto',
  }) as Contact;

const base: Props = {
  contacts: [contact('1', 'Alice', 1), contact('2', 'Relay', 2)],
  channels: [channel('a', 'Public'), channel('b', '#flight', true)],
  activeConversation: null,
  onSelectConversation: vi.fn(),
  onNewMessage: vi.fn(),
  lastMessageTimes: {},
  unreadCounts: {},
  mentions: {},
  showCracker: false,
  crackerRunning: false,
  onToggleCracker: vi.fn(),
  onMarkAllRead: vi.fn(),
  forceExpanded: true,
};

/** Stores what the sidebar saves and hands it back, as the settings round trip does. */
function StoredSidebar({
  onSave,
  ...props
}: Partial<Props> & { onSave: (update: Record<string, unknown>) => void }) {
  const [order, setOrder] = useState(props.sidebarFavoritesOrder ?? []);
  const [hidden, setHidden] = useState<SidebarHidden | undefined>(props.sidebarHidden);
  return (
    <Sidebar
      {...base}
      {...props}
      sidebarFavoritesOrder={order}
      sidebarHidden={hidden}
      onSaveSidebarOrder={(update) => {
        onSave(update);
        if (update.sidebar_favorites_order) setOrder(update.sidebar_favorites_order);
        if (update.sidebar_hidden) setHidden(update.sidebar_hidden);
      }}
    />
  );
}

function renderStored(props: Partial<Props> = {}) {
  const onSave = vi.fn();
  const onSelectConversation = vi.fn();
  const view = render(
    <StoredSidebar onSave={onSave} onSelectConversation={onSelectConversation} {...props} />
  );
  return { ...view, onSave, onSelectConversation };
}

/** The section div of Favorites, which also holds its groups. */
const favorites = () =>
  screen.getByRole('button', { name: 'Favorites' }).closest<HTMLElement>('.sidebar-heading-1')!
    .parentElement!;
const favoriteToolNames = () =>
  [...favorites().querySelectorAll('.sidebar-tool-label')].map((el) => el.textContent);
const toolGroup = (name: string) => screen.getByRole('group', { name });
const star = (within_: HTMLElement, name: string) => within(within_).getByRole('button', { name });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('remoteterm-sidebar-collapse-state', JSON.stringify({ tools: false }));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('favorite tools: the stored list', () => {
  it('keeps the groups and the entries apart in one list', () => {
    const stored = ['tools', 'channels', 'tool:snmp', 'tool:map'];
    expect(resolveFavoriteTools(stored)).toEqual(['snmp', 'map']);
    expect(resolveFavoritesOrder(stored).slice(0, 2)).toEqual(['tools', 'channels']);
    expect(serializeFavoritesOrder(resolveFavoritesOrder(stored), ['snmp', 'map'])).toEqual([
      'tools',
      'channels',
      'companions',
      'repeaters',
      'rooms',
      'sensors',
      'tool:snmp',
      'tool:map',
    ]);
  });

  it('writes no groups while their order is the default', () => {
    expect(serializeFavoritesOrder(ALL_FAVORITE_GROUP_KEYS, [])).toEqual([]);
    expect(serializeFavoritesOrder(ALL_FAVORITE_GROUP_KEYS, ['map'])).toEqual(['tool:map']);
  });

  it('drops an id that no longer exists and repeats, and follows a merged page', () => {
    expect(
      resolveFavoriteTools(['tool:gone', 'tool:map', 'tool:map', 'tool:mesh-trends', 7, 'map'])
    ).toEqual(['map', 'mesh-health']);
    expect(resolveFavoriteTools(undefined)).toEqual([]);
  });

  it('keeps the place of an entry that is not shown when the others move', () => {
    expect(replaceShownFavoriteTools(['map', 'spam-guard', 'snmp'], ['snmp', 'map'])).toEqual([
      'snmp',
      'spam-guard',
      'map',
    ]);
  });
});

describe('favorite tools in the sidebar', () => {
  it('marks a tool with its star, shows it under Favorites and keeps it in Tools', () => {
    const { onSave, onSelectConversation } = renderStored();
    expect(screen.queryByRole('button', { name: 'Favorite tools' })).toBeNull();

    fireEvent.click(star(toolGroup('Map'), 'Add Node Map to favorites'));
    expect(onSave).toHaveBeenLastCalledWith({ sidebar_favorites_order: ['tool:map'] });
    expect(favoriteToolNames()).toEqual(['Node Map']);
    within(toolGroup('Map')).getByRole('button', { name: 'Node Map' });

    fireEvent.click(within(favorites()).getByRole('button', { name: 'Node Map' }));
    expect(onSelectConversation).toHaveBeenCalledWith(expect.objectContaining({ type: 'map' }));

    fireEvent.click(star(favorites(), 'Remove Node Map from favorites'));
    expect(onSave).toHaveBeenLastCalledWith({ sidebar_favorites_order: [] });
    expect(screen.queryByRole('button', { name: 'Favorite tools' })).toBeNull();
  });

  it('shows Favorites for a favorite tool alone, and counts it', () => {
    renderStored({ channels: [channel('a', 'Public')], sidebarFavoritesOrder: ['tool:map'] });
    expect(within(favorites()).getByLabelText('1 total')).toBeInTheDocument();
    expect(favoriteToolNames()).toEqual(['Node Map']);
  });

  it('offers no star on the sections and groups themselves', () => {
    renderStored({ sidebarFavoritesOrder: ['tool:map'] });
    for (const name of ['Favorites', 'Favorite tools', 'Tools', 'Map']) {
      expect(screen.queryByRole('button', { name: `Add ${name} to favorites` })).toBeNull();
    }
  });

  it('still shows a favorite that is hidden in Tools', () => {
    renderStored({
      sidebarFavoritesOrder: ['tool:map'],
      sidebarHidden: { sections: [], tools: ['map'], favorites: [] },
    });
    expect(within(toolGroup('Map')).queryByRole('button', { name: 'Node Map' })).toBeNull();
    expect(favoriteToolNames()).toEqual(['Node Map']);
  });

  it('shows favorites while the whole Tools section is hidden', () => {
    renderStored({
      sidebarFavoritesOrder: ['tool:map'],
      sidebarHidden: { sections: ['tools'], tools: [], favorites: [] },
    });
    expect(screen.queryByRole('button', { name: 'Tools' })).toBeNull();
    expect(favoriteToolNames()).toEqual(['Node Map']);
  });

  it('leaves out a page whose feature is off and brings it back with the feature', () => {
    const order = ['tool:spam-guard', 'tool:map'];
    const { onSave, rerender } = renderStored({ sidebarFavoritesOrder: order });
    expect(favoriteToolNames()).toEqual(['Node Map']);
    // Adding another one keeps the mark of the page that is off.
    fireEvent.click(star(toolGroup('Network and assets'), 'Add SNMP to favorites'));
    expect(onSave).toHaveBeenLastCalledWith({
      sidebar_favorites_order: ['tool:spam-guard', 'tool:map', 'tool:snmp'],
    });
    rerender(<StoredSidebar onSave={onSave} spamGuardEnabled />);
    expect(favoriteToolNames()).toEqual(['Spam Guard', 'Node Map', 'SNMP']);
  });

  it('gives the buddy one anchor per tool, in Tools', () => {
    renderStored({ sidebarFavoritesOrder: ['tool:my-node', 'tool:manual'] });
    for (const anchor of ['tool-my-node', 'tool-manual']) {
      const tagged = document.querySelectorAll(`[data-buddy-anchor="${anchor}"]`);
      expect(tagged).toHaveLength(1);
      expect(favorites().contains(tagged[0])).toBe(false);
    }
  });

  it('shows the favorite tools, but no favorite chats, in the tools-only sidebar', () => {
    renderStored({
      sectionFilter: 'tools',
      chatsInColumn: true,
      sidebarFavoritesOrder: ['tool:map'],
    });
    expect(favoriteToolNames()).toEqual(['Node Map']);
    expect(screen.queryByRole('button', { name: 'Favorite channels' })).toBeNull();
    expect(screen.queryByText('#flight')).toBeNull();
    expect(within(favorites()).getByLabelText('1 total')).toBeInTheDocument();
  });

  it('has no Favorites in the tools-only sidebar without a favorite tool', () => {
    renderStored({ sectionFilter: 'tools', chatsInColumn: true });
    expect(screen.queryByRole('button', { name: 'Favorites' })).toBeNull();
  });

  it('folds the group on its own and remembers it', () => {
    const { unmount } = renderStored({ sidebarFavoritesOrder: ['tool:map'] });
    fireEvent.click(screen.getByRole('button', { name: 'Favorite tools' }));
    expect(favoriteToolNames()).toEqual([]);
    unmount();
    renderStored({ sidebarFavoritesOrder: ['tool:map'] });
    expect(screen.getByRole('button', { name: 'Favorite tools' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
  });

  it('is there in the phone drawer, with the chats before the tools', () => {
    renderStored({ toolsLast: true, sidebarFavoritesOrder: ['tool:map'] });
    expect(favoriteToolNames()).toEqual(['Node Map']);
  });
});

describe('favorite tools by touch', () => {
  const press = (el: HTMLElement) =>
    fireEvent.pointerDown(el, { pointerType: 'touch', clientX: 20, clientY: 20 });

  it('a long press offers the choice instead of opening the page', () => {
    vi.useFakeTimers();
    const { onSave, onSelectConversation } = renderStored();
    const row = within(toolGroup('Map')).getByRole('button', { name: 'Node Map' });
    press(row);
    act(() => void vi.advanceTimersByTime(600));
    fireEvent.pointerUp(row, { pointerType: 'touch' });
    fireEvent.click(row);
    expect(onSelectConversation).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('menuitem', { name: 'Add to favorites' }));
    expect(onSave).toHaveBeenLastCalledWith({ sidebar_favorites_order: ['tool:map'] });
    expect(screen.queryByRole('menuitem')).toBeNull();
    // The next tap opens the page again.
    fireEvent.click(row);
    expect(onSelectConversation).toHaveBeenCalledTimes(1);
  });

  it('letting go does not choose from the menu that came up under the finger', () => {
    vi.useFakeTimers();
    const { onSave } = renderStored();
    const row = within(toolGroup('Map')).getByRole('button', { name: 'Node Map' });
    press(row);
    act(() => void vi.advanceTimersByTime(600));
    fireEvent.pointerUp(row, { pointerType: 'touch' });
    const item = screen.getByRole('menuitem', { name: 'Add to favorites' });
    fireEvent.click(item);
    expect(onSave).not.toHaveBeenCalled();
    press(item);
    fireEvent.click(item);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('a short tap opens the page, and a scroll is no long press', () => {
    vi.useFakeTimers();
    const { onSelectConversation } = renderStored();
    const row = within(toolGroup('Map')).getByRole('button', { name: 'Node Map' });
    press(row);
    fireEvent.pointerUp(row, { pointerType: 'touch' });
    fireEvent.click(row);
    expect(onSelectConversation).toHaveBeenCalledTimes(1);

    press(row);
    fireEvent.pointerMove(row, { pointerType: 'touch', clientX: 20, clientY: 60 });
    act(() => void vi.advanceTimersByTime(600));
    expect(screen.queryByRole('menuitem')).toBeNull();
  });
});

describe('favorite tools in Customize sidebar', () => {
  const panel = () => screen.getByRole('group', { name: 'Customize sidebar' });

  it('has a star per tool and an order of its own', () => {
    const { onSave } = renderStored({ sidebarFavoritesOrder: ['tool:map', 'tool:snmp'] });
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const rows = within(panel())
      .getAllByRole('listitem')
      .filter((li) => li.textContent === 'SNMP');
    // Once under Tool order, once under Favorite tools.
    expect(rows).toHaveLength(2);
    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Move up' }));
    expect(onSave).toHaveBeenLastCalledWith({
      sidebar_favorites_order: ['tool:snmp', 'tool:map'],
    });
    expect(favoriteToolNames()).toEqual(['SNMP', 'Node Map']);

    const node = within(panel())
      .getAllByRole('listitem')
      .find((li) => li.textContent === 'My Node')!;
    fireEvent.click(within(node).getByRole('button', { name: 'Add My Node to favorites' }));
    expect(favoriteToolNames()).toEqual(['SNMP', 'Node Map', 'My Node']);
  });

  it('moves and hides the group like the other favorite groups', () => {
    const { onSave } = renderStored({ sidebarFavoritesOrder: ['tool:map'] });
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    const row = within(panel())
      .getAllByRole('listitem')
      .find((li) => li.textContent === 'Favorite tools')!;
    fireEvent.click(within(row).getByRole('button', { name: 'Move up' }));
    expect(onSave).toHaveBeenLastCalledWith({
      sidebar_favorites_order: [
        'channels',
        'companions',
        'repeaters',
        'rooms',
        'tools',
        'sensors',
        'tool:map',
      ],
    });
    fireEvent.click(within(row).getByRole('button', { name: 'Hide from sidebar' }));
    expect(favoriteToolNames()).toEqual([]);
  });

  it('keeps the favorites on Reset to defaults', () => {
    const { onSave } = renderStored({
      sidebarFavoritesOrder: ['tools', 'channels', 'tool:map'],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Customize sidebar' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reset to defaults' }));
    expect(onSave).toHaveBeenLastCalledWith(
      expect.objectContaining({ sidebar_favorites_order: ['tool:map'], sidebar_tool_order: [] })
    );
    expect(favoriteToolNames()).toEqual(['Node Map']);
  });
});

describe('favorite tools on the rail', () => {
  const rail = (props: Partial<Props> = {}) => {
    localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
    return renderStored({
      forceExpanded: false,
      sidebarFavoritesOrder: ['tool:snmp', 'tool:map', 'tool:spam-guard'],
      ...props,
    });
  };

  it.each(['groups', 'tools'] as const)('are icons above the favorite chats (%s)', (mode) => {
    setSavedRailToolsMode(mode);
    const { onSelectConversation } = rail();
    const list = screen.getByRole('list', { name: 'Favorite tools' });
    const names = within(list)
      .getAllByRole('button')
      .map((b) => b.getAttribute('aria-label'));
    expect(names).toEqual(['SNMP', 'Node Map']);
    expect(
      list.compareDocumentPosition(screen.getByRole('list', { name: 'Favorites' })) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    fireEvent.click(within(list).getByRole('button', { name: 'Node Map' }));
    expect(onSelectConversation).toHaveBeenCalledWith(expect.objectContaining({ type: 'map' }));
    cleanup();
    setSavedRailToolsMode('groups');
  });

  it('stay while the chat list column has the chats, and show no chats', () => {
    rail({ sectionFilter: 'tools', chatsInColumn: true });
    expect(screen.getAllByTestId('rail-favorite-tool')).toHaveLength(2);
    expect(screen.queryAllByTestId('rail-conversation')).toHaveLength(0);
  });
});
