import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { Sidebar } from '../components/Sidebar';
import { I18nProvider } from '../i18n';
import type { Channel } from '../types';

type Props = ComponentProps<typeof Sidebar>;

const channel = (key: string, name: string): Channel => ({
  key: key.repeat(32),
  name,
  is_hashtag: false,
  on_radio: false,
  last_read_at: null,
  favorite: false,
  muted: false,
});

const base: Props = {
  contacts: [],
  channels: [channel('a', 'Public'), channel('b', '#mapping')],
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
/** What AppShell passes while the chat list has its own column. */
const toolsOnly: Partial<Props> = { sectionFilter: 'tools', chatsInColumn: true };

const toolNames = () =>
  [...document.querySelectorAll('.sidebar-tool-label')].map((el) => el.textContent);
const search = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: label }), { target: { value } });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('remoteterm-sidebar-collapse-state', JSON.stringify({ tools: false }));
});

describe('tool search in the tools-only sidebar', () => {
  it('shows the tools whose name matches, under their group, and all of them after clearing', () => {
    render(<Sidebar {...base} {...toolsOnly} />);
    const all = toolNames();
    expect(all.length).toBeGreaterThan(1);

    search('Search tools...', ' node MAP ');
    expect(toolNames()).toEqual(['Node Map']);
    expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Map']);
    expect(screen.queryByText('No matches found')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(toolNames()).toEqual(all);
  });

  it('filters the favorite tools the same way', () => {
    render(<Sidebar {...base} {...toolsOnly} sidebarFavoritesOrder={['tool:snmp', 'tool:map']} />);
    search('Search tools...', 'node map');
    // Once under Favorites, once under Tools.
    expect(toolNames()).toEqual(['Node Map', 'Node Map']);
    expect(screen.getByLabelText('1 total')).toBeInTheDocument();

    search('Search tools...', 'trace');
    expect(screen.queryByRole('button', { name: 'Favorites' })).toBeNull();
    expect(toolNames()).toContain('Trace');
  });

  it('finds the Channel Finder by its name', () => {
    render(<Sidebar {...base} {...toolsOnly} />);
    search('Search tools...', 'channel finder');
    expect(screen.getByText('Show Channel Finder')).toBeInTheDocument();
    expect(screen.queryByText('No matches found')).toBeNull();
  });

  it('says so when no tool fits', () => {
    render(<Sidebar {...base} {...toolsOnly} sidebarFavoritesOrder={['tool:map']} />);
    search('Search tools...', 'zzz');
    expect(toolNames()).toEqual([]);
    expect(screen.getByText('No matches found')).toBeInTheDocument();
    // The heading of an empty section would say there is something to unfold.
    expect(screen.queryByRole('button', { name: 'Tools' })).toBeNull();
  });

  it('does not say so while the Chats entry fits', () => {
    render(<Sidebar {...base} {...toolsOnly} onOpenChats={vi.fn()} />);
    search('Search tools...', 'chats');
    expect(screen.queryByText('No matches found')).toBeNull();
    search('Search tools...', 'zzz');
    expect(screen.getByText('No matches found')).toBeInTheDocument();
  });

  it('leaves out a tool the user hid, and says so when that was the only one', () => {
    render(
      <Sidebar
        {...base}
        {...toolsOnly}
        sidebarHidden={{ sections: [], tools: ['map'], favorites: [] }}
      />
    );
    search('Search tools...', 'node map');
    expect(toolNames()).toEqual([]);
    expect(screen.getByText('No matches found')).toBeInTheDocument();
  });

  it('says so when the whole Tools section is hidden', () => {
    render(
      <Sidebar
        {...base}
        {...toolsOnly}
        sidebarHidden={{ sections: ['tools'], tools: [], favorites: [] }}
      />
    );
    search('Search tools...', 'node map');
    expect(screen.getByText('No matches found')).toBeInTheDocument();
  });

  it('opens a folded group for the search and folds it again after', () => {
    render(<Sidebar {...base} {...toolsOnly} />);
    const group = () => screen.getByRole('group', { name: 'Map' });
    fireEvent.click(within(group()).getByRole('button', { name: 'Map' }));
    expect(toolNames()).not.toContain('Node Map');

    search('Search tools...', 'node map');
    expect(toolNames()).toEqual(['Node Map']);

    search('Search tools...', '');
    expect(within(group()).getByRole('button', { name: 'Map' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    expect(toolNames()).not.toContain('Node Map');
  });

  it('matches the name in the language of the app', async () => {
    localStorage.setItem('locale', 'nl');
    render(
      <I18nProvider>
        <Sidebar {...base} {...toolsOnly} />
      </I18nProvider>
    );
    await screen.findByRole('textbox', { name: 'Hulpmiddelen zoeken...' });
    search('Hulpmiddelen zoeken...', 'nodekaart');
    expect(toolNames()).toEqual(['Nodekaart']);
    search('Hulpmiddelen zoeken...', 'node map');
    expect(screen.getByText('Geen overeenkomsten gevonden')).toBeInTheDocument();
  });
});

describe('search in the sidebar that also holds the chats', () => {
  it('finds chats and leaves the tools out, as before', () => {
    render(<Sidebar {...base} sidebarFavoritesOrder={['tool:map']} />);
    expect(toolNames()).toContain('Node Map');

    search('Search conversations', 'map');
    expect(screen.getByText('#mapping')).toBeInTheDocument();
    expect(screen.queryByText('Public')).toBeNull();
    expect(toolNames()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Tools' })).toBeNull();

    search('Search conversations', 'node map');
    expect(toolNames()).toEqual([]);
    expect(screen.getByText('No matches found')).toBeInTheDocument();
  });
});
