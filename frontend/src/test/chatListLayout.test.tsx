/**
 * The "Chat list" setting on the real App: the column next to a navigation-only
 * sidebar from 1100 px, the chats back in the sidebar with "In the sidebar" or
 * on a narrower screen, in the classic and the Atlas layout. Switching never
 * remounts <main> or loses the open conversation.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ wide: true, phone: false }));

vi.mock('../useWebSocket', () => ({ useWebSocket: () => {} }));
// jsdom has no layout: mount every row of the chat list.
vi.mock('@tanstack/react-virtual', async (orig) => {
  const m = await orig<typeof import('@tanstack/react-virtual')>();
  const useVirtualizer = (opts: Parameters<typeof m.useVirtualizer>[0]) => {
    const real = m.useVirtualizer(opts);
    if (!opts.getItemKey) return real;
    real.getVirtualItems = Object.assign(
      () =>
        Array.from({ length: real.options.count }, (_, index) => ({
          index,
          key: real.options.getItemKey(index),
          start: index * 58,
          end: (index + 1) * 58,
          size: 58,
          lane: 0,
        })),
      { updateDeps: real.getVirtualItems.updateDeps }
    );
    return real;
  };
  return { ...m, useVirtualizer };
});

const CHANNEL_A = 'A'.repeat(32);
const CHANNEL_B = 'B'.repeat(32);
const ALICE = 'aa'.repeat(32);
const now = 1_765_000_000;

function channel(key: string, name: string) {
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

vi.mock('../api', () => {
  const known: Record<string, unknown> = {
    getRadioConfig: async () => ({
      public_key: 'ff'.repeat(32),
      name: 'Me',
      lat: 0,
      lon: 0,
      tx_power: 17,
      max_tx_power: 22,
      radio: { freq: 869.6, bw: 62.5, sf: 8, cr: 8 },
      path_hash_mode: 0,
      path_hash_mode_supported: false,
    }),
    getSettings: async () => ({
      max_radio_contacts: 200,
      last_message_times: {},
      known_regions: [],
      blocked_keys: [],
      blocked_names: [],
    }),
    getChannels: async () => [channel(CHANNEL_A, 'Alpha'), channel(CHANNEL_B, 'Bravo')],
    getContacts: async () => [
      {
        public_key: ALICE,
        name: 'Alice',
        type: 1,
        flags: 0,
        direct_path: null,
        direct_path_len: -1,
        direct_path_hash_mode: 0,
        last_advert: now,
        lat: null,
        lon: null,
        last_seen: now,
        on_radio: false,
        favorite: false,
        radio_policy: 'auto',
        last_contacted: null,
        last_read_at: null,
        first_seen: now,
      },
    ],
    getUnreads: async () => ({
      counts: { [`channel-${CHANNEL_B}`]: 3, [`contact-${ALICE}`]: 2 },
      mentions: {},
      last_message_times: { [`channel-${CHANNEL_B}`]: now },
      last_read_ats: {},
      first_unread_ids: {},
    }),
    getConversationPreviews: async () => ({
      previews: {
        [`channel-${CHANNEL_B}`]: {
          message_id: 7,
          text: 'Ann: over here',
          sender_name: 'Ann',
          outgoing: false,
          received_at: now,
        },
      },
    }),
    getMessages: async () => [
      {
        id: 1,
        type: 'CHAN',
        conversation_key: CHANNEL_A,
        text: 'Bob: hello alpha',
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
    ],
    getUndecryptedPacketCount: async () => ({ count: 0 }),
    getHealth: async () => ({
      status: 'ok',
      radio_connected: true,
      radio_initializing: false,
      connection_info: 'scratch',
      database_size_mb: 1,
      oldest_undecrypted_timestamp: null,
      fanout_statuses: {},
    }),
  };
  const api = new Proxy(known, {
    get: (target, key: string) => target[key] ?? (async () => []),
  });
  return { api, isAbortError: () => false };
});

import { App } from '../App';
import { CHAT_LIST_COLUMN_QUERY, MOBILE_QUERY } from '../map/controls/breakpoints';
import { resetConversationPreviewsForTests } from '../stores/conversationPreviewStore';
import {
  CHAT_LIST_MODE_KEY,
  setSavedChatListHidden,
  setSavedChatListMode,
  setSavedLastChat,
} from '../utils/chatListPreference';
import { setSavedRailToolsMode } from '../utils/railToolsPreference';
import { applyTheme } from '../utils/theme';

const sidebar = () => screen.getByRole('navigation', { name: 'Conversations' });
const column = () => screen.queryByTestId('chat-list-column');
/** On screen: mounted and not parked in the hidden (inert) wrapper. */
const columnShown = () => column() !== null && column()!.closest('[inert]') === null;
const chatsEntry = () => within(sidebar()).queryByRole('button', { name: /^Chats(,|$)/ });

async function goTo(hash: string) {
  await act(async () => {
    window.history.pushState(null, '', hash);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

const CHAT_PAGES = [
  `#channel/${CHANNEL_B}/Bravo`,
  `#contact/${ALICE}/Alice`,
  `#contact-info/${ALICE}/Alice`,
];
const TOOL_PAGES = ['#map', '#mesh-health', '#raw', '#contacts'];

async function renderApp() {
  render(<App />);
  await screen.findByText('hello alpha', {}, { timeout: 20_000 });
}

describe('chat list layout', () => {
  beforeEach(() => {
    localStorage.clear();
    resetConversationPreviewsForTests();
    applyTheme('original');
    window.location.hash = `#channel/${CHANNEL_A}/Alpha`;
    const original = window.matchMedia;
    vi.stubGlobal('matchMedia', (query: string) => {
      const result = original(query);
      if (query === CHAT_LIST_COLUMN_QUERY) return { ...result, matches: state.wide };
      return query === MOBILE_QUERY ? { ...result, matches: state.phone } : result;
    });
  });
  afterEach(() => {
    state.phone = false;
    vi.unstubAllGlobals();
    applyTheme('original');
  });

  it('defaults to the column, and the setting moves the chats without remounting <main>', async () => {
    state.wide = true;
    await renderApp();
    expect(localStorage.getItem(CHAT_LIST_MODE_KEY)).toBeNull();

    const column = await screen.findByTestId('chat-list-column');
    expect(within(column).getByText('Bravo')).toBeInTheDocument();
    expect(await within(column).findByText('over here')).toBeInTheDocument();
    // Navigation only: no chat rows, no Mark all as read in the sidebar.
    expect(within(sidebar()).queryByText('Bravo')).not.toBeInTheDocument();
    expect(within(sidebar()).getByRole('button', { name: 'Add channel or contact' })).toBeVisible();
    const main = document.querySelector('main');

    act(() => setSavedChatListMode('sidebar'));
    expect(screen.queryByTestId('chat-list-column')).not.toBeInTheDocument();
    expect(within(sidebar()).getByText('Bravo')).toBeInTheDocument();
    expect(document.querySelector('main')).toBe(main);
    expect(screen.getByText('hello alpha')).toBeInTheDocument();
    expect(window.location.hash).toContain(CHANNEL_A);

    act(() => setSavedChatListMode('column'));
    expect(screen.getByTestId('chat-list-column')).toBeInTheDocument();
    expect(document.querySelector('main')).toBe(main);
    expect(screen.getByText('hello alpha')).toBeInTheDocument();
  }, 60_000);

  it('opens a chat from the column', async () => {
    state.wide = true;
    await renderApp();
    const column = await screen.findByTestId('chat-list-column');
    fireEvent.click(within(column).getByText('Bravo'));
    expect(window.location.hash).toContain(CHANNEL_B);
  }, 60_000);

  it('explains in Customize that the chat sections moved to the column', async () => {
    state.wide = true;
    await renderApp();
    fireEvent.click(within(sidebar()).getByRole('button', { name: 'Customize sidebar' }));
    expect(within(sidebar()).getByText(/Your chats are in the chat list column/)).toBeVisible();
    expect(within(sidebar()).queryByText('Section order')).not.toBeInTheDocument();
  }, 60_000);

  it('has one drawer on phones in the Atlas layout, and a theme change keeps <main>', async () => {
    state.wide = false;
    state.phone = true;
    applyTheme('mceu-light');
    await renderApp();
    const main = document.querySelector('main');

    // The bar on top is the only navigation: no tab bar, no second chats button.
    expect(screen.queryByTestId('quick-switch-button')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Chats(,|$)/ }));
    const sheet = await screen.findByRole('dialog', { name: 'Switch chat' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'All chats' }));

    const drawer = await screen.findByRole('dialog', { name: 'Navigation' });
    const chat = within(drawer).getByText('Bravo');
    const tools = within(drawer).getByRole('button', { name: 'Tools' });
    const settings = within(drawer).getByRole('button', { name: 'Settings' });
    expect(chat.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(tools.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(drawer).getByRole('button', { name: 'Language' })).toHaveTextContent('EN');
    expect(within(drawer).getByRole('button', { name: 'Color scheme' })).toBeInTheDocument();

    act(() => applyTheme('original'));
    expect(document.querySelector('main')).toBe(main);
    expect(screen.getByTestId('quick-switch-button')).toBeInTheDocument();
  }, 60_000);

  it('works the same in the Atlas layout', async () => {
    state.wide = true;
    applyTheme('mceu-dark');
    await renderApp();
    const column = await screen.findByTestId('chat-list-column');
    expect(within(column).getByText('Bravo')).toBeInTheDocument();
    expect(within(sidebar()).queryByText('Bravo')).not.toBeInTheDocument();
  }, 60_000);

  it.each(['column', 'column-chats'] as const)(
    'keeps one sidebar width on chat pages, tool pages and Settings with %s',
    async (mode) => {
      state.wide = true;
      window.innerWidth = 1100; // 572px for the two columns
      localStorage.setItem('remoteterm-sidebar-width', '480');
      setSavedChatListMode(mode);
      await renderApp();
      await screen.findByTestId('chat-list-column');
      expect(sidebar().style.width).toBe('332px');
      await goTo('#map');
      expect(columnShown()).toBe(mode === 'column');
      expect(sidebar().style.width).toBe('332px');
      // Settings only opens from a fresh load here: start the app on it.
      cleanup();
      window.location.hash = '#settings/appearance';
      render(<App />);
      const [settings] = await screen.findAllByRole(
        'navigation',
        { name: 'Settings' },
        { timeout: 20_000 }
      );
      expect(columnShown()).toBe(false);
      expect(settings.style.width).toBe('332px');
    },
    60_000
  );

  it.each(['column', 'column-chats', 'sidebar'] as const)(
    'keeps the chats in the sidebar below 1100 px with %s',
    async (mode) => {
      state.wide = false;
      setSavedChatListMode(mode);
      await renderApp();
      expect(column()).not.toBeInTheDocument();
      expect(within(sidebar()).getByText('Bravo')).toBeInTheDocument();
      expect(chatsEntry()).not.toBeInTheDocument();
      await goTo('#map');
      expect(column()).not.toBeInTheDocument();
      expect(chatsEntry()).not.toBeInTheDocument();
    },
    60_000
  );

  it.each([
    ['column', true, true],
    ['column-chats', true, false],
    ['sidebar', false, false],
  ] as const)(
    '%s: the column on chat pages %s, on tool pages %s',
    async (mode, onChats, onTools) => {
      state.wide = true;
      setSavedChatListMode(mode);
      await renderApp();
      expect(columnShown()).toBe(onChats);
      for (const hash of TOOL_PAGES) {
        await goTo(hash);
        expect(columnShown(), hash).toBe(onTools);
        // The sidebar stays navigation only whether or not the column shows.
        expect(within(sidebar()).queryByText('Bravo') !== null, hash).toBe(mode === 'sidebar');
        expect(chatsEntry() !== null, hash).toBe(mode === 'column-chats');
      }
      for (const hash of CHAT_PAGES) {
        await goTo(hash);
        expect(columnShown(), hash).toBe(onChats);
        expect(chatsEntry() !== null, hash).toBe(mode === 'column-chats');
      }
      await goTo('#settings/appearance');
      expect(columnShown()).toBe(false);
    },
    60_000
  );

  it('Chats shows the unread total and reopens the chat that was open last', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    await renderApp();
    await goTo(`#contact/${ALICE}/Alice`);
    await goTo('#map');
    // Alice was read by opening the chat: Bravo's 3 are left.
    expect(chatsEntry()).toHaveAccessibleName('Chats, 3 unread messages');
    fireEvent.click(chatsEntry()!);
    expect(window.location.hash).toContain(ALICE);
    expect(columnShown()).toBe(true);
    expect(chatsEntry()).toHaveAttribute('aria-current', 'page');
  }, 60_000);

  it('Chats opens the chat of an earlier visit when the page loads on a tool', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    setSavedLastChat({ type: 'contact', id: ALICE });
    window.location.hash = '#map';
    render(<App />);
    await within(await screen.findByTestId('chat-list-column', {}, { timeout: 20_000 })).findByText(
      'Alice'
    );
    expect(columnShown()).toBe(false);
    fireEvent.click(chatsEntry()!);
    expect(window.location.hash).toContain(ALICE);
  }, 60_000);

  it('Chats opens the top of the list when no earlier chat is left', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    setSavedLastChat({ type: 'channel', id: 'C'.repeat(32) });
    window.location.hash = '#map';
    render(<App />);
    await within(await screen.findByTestId('chat-list-column', {}, { timeout: 20_000 })).findByText(
      'Bravo'
    );
    fireEvent.click(chatsEntry()!);
    // Bravo has the only recent message, so it tops the list.
    expect(window.location.hash).toContain(CHANNEL_B);
  }, 60_000);

  it('keeps search, filter, scroll and fold while the column is hidden', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    await renderApp();
    const before = column()!;
    const main = document.querySelector('main');
    fireEvent.change(within(before).getByRole('textbox'), { target: { value: 'a' } });
    fireEvent.click(within(before).getByRole('radio', { name: /^Channels/ }));
    const list = within(before).getByTestId('chat-list');
    list.scrollTop = 40;

    for (const hash of ['#map', '#settings/appearance', `#channel/${CHANNEL_A}/Alpha`]) {
      await goTo(hash);
      expect(column(), hash).toBe(before);
      expect(document.querySelector('main'), hash).toBe(main);
    }
    expect(columnShown()).toBe(true);
    expect(within(before).getByRole('textbox')).toHaveValue('a');
    expect(within(before).getByRole('radio', { name: /^Channels/ })).toBeChecked();
    expect(within(before).getByTestId('chat-list')).toBe(list);
    expect(list.scrollTop).toBe(40);

    fireEvent.click(within(before).getByTestId('chat-list-toggle'));
    await goTo('#map');
    await goTo(`#channel/${CHANNEL_A}/Alpha`);
    expect(column()).toHaveAttribute('data-collapsed', 'true');
  }, 60_000);

  it('hides and shows the column when the setting changes on a tool page', async () => {
    state.wide = true;
    await renderApp();
    await goTo('#map');
    const main = document.querySelector('main');
    expect(columnShown()).toBe(true);
    act(() => setSavedChatListMode('column-chats'));
    expect(columnShown()).toBe(false);
    expect(chatsEntry()).toBeInTheDocument();
    act(() => setSavedChatListMode('column'));
    expect(columnShown()).toBe(true);
    expect(chatsEntry()).not.toBeInTheDocument();
    expect(document.querySelector('main')).toBe(main);
  }, 60_000);

  it.each([
    ['original', false],
    ['original', true],
    ['mceu-dark', false],
    ['mceu-dark', true],
  ] as const)(
    'Chats hides the column on an open chat and shows it again (%s, rail %s)',
    async (theme, rail) => {
      state.wide = true;
      applyTheme(theme);
      if (rail) localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
      setSavedChatListMode('column-chats');
      await renderApp();
      const before = column()!;
      const hash = window.location.hash;
      expect(chatsEntry()).toHaveAttribute('aria-expanded', 'true');

      fireEvent.click(chatsEntry()!);
      // Not even the strip of avatars is left, and the chat stays open.
      expect(columnShown()).toBe(false);
      expect(chatsEntry()).toHaveAttribute('aria-expanded', 'false');
      expect(chatsEntry()).toHaveAttribute('aria-current', 'page');
      expect(window.location.hash).toBe(hash);

      fireEvent.click(chatsEntry()!);
      expect(columnShown()).toBe(true);
      expect(column()).toBe(before);
      expect(window.location.hash).toBe(hash);
    },
    60_000
  );

  it('keeps the column hidden on other chats, and Chats on a tool page brings it back', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    await renderApp();
    fireEvent.click(chatsEntry()!);
    await goTo(`#contact/${ALICE}/Alice`);
    expect(columnShown()).toBe(false);
    await goTo('#map');
    // It opens a page here, it does not fold anything.
    expect(chatsEntry()).not.toHaveAttribute('aria-expanded');
    fireEvent.click(chatsEntry()!);
    expect(window.location.hash).toContain(ALICE);
    expect(columnShown()).toBe(true);
  }, 60_000);

  it('Chats on the info page of a contact goes to the chat', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    await renderApp();
    await goTo(`#contact-info/${ALICE}/Alice`);
    fireEvent.click(chatsEntry()!);
    expect(window.location.hash).toContain(CHANNEL_A);
    expect(columnShown()).toBe(true);
  }, 60_000);

  it('hides a folded column too, and it comes back folded', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    await renderApp();
    fireEvent.click(within(column()!).getByTestId('chat-list-toggle'));
    fireEvent.click(chatsEntry()!);
    expect(columnShown()).toBe(false);
    fireEvent.click(chatsEntry()!);
    expect(columnShown()).toBe(true);
    expect(column()).toHaveAttribute('data-collapsed', 'true');
  }, 60_000);

  it('remembers a hidden column, and a choice in the setting shows it again', async () => {
    state.wide = true;
    setSavedChatListMode('column-chats');
    setSavedChatListHidden(true);
    await renderApp();
    expect(columnShown()).toBe(false);
    // This choice has no Chats entry, so the column may never stay away.
    act(() => setSavedChatListMode('column'));
    expect(columnShown()).toBe(true);
    act(() => setSavedChatListMode('column-chats'));
    expect(columnShown()).toBe(true);
  }, 60_000);

  it('does not hide the always-on column with a leftover hidden state', async () => {
    state.wide = true;
    localStorage.setItem(CHAT_LIST_MODE_KEY, 'column');
    setSavedChatListHidden(true);
    await renderApp();
    expect(columnShown()).toBe(true);
  }, 60_000);

  it('has the Chats entry in the collapsed sidebar rail too', async () => {
    state.wide = true;
    localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
    setSavedChatListMode('column-chats');
    await renderApp();
    await goTo('#map');
    fireEvent.click(chatsEntry()!);
    expect(columnShown()).toBe(true);
  }, 60_000);

  it.each([
    ['original', 'groups'],
    ['original', 'tools'],
    ['mceu-dark', 'groups'],
    ['mceu-dark', 'tools'],
  ] as const)(
    'shows chats in the rail only where the column cannot (%s, %s)',
    async (theme, railTools) => {
      state.wide = true;
      applyTheme(theme);
      setSavedRailToolsMode(railTools);
      localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
      await renderApp();
      const railChats = () => within(sidebar()).queryByTestId('rail-conversations');
      for (const hash of ['#map', `#channel/${CHANNEL_A}/Alpha`]) {
        await goTo(hash);
        for (const mode of ['column', 'column-chats', 'sidebar'] as const) {
          act(() => setSavedChatListMode(mode));
          expect(railChats() !== null, `${mode} ${hash}`).toBe(mode === 'sidebar');
          expect(chatsEntry() !== null, `${mode} ${hash}`).toBe(mode === 'column-chats');
        }
      }
    },
    60_000
  );

  it.each(['column', 'column-chats', 'sidebar'] as const)(
    'keeps the chats in the rail below 1100 px with %s',
    async (mode) => {
      state.wide = false;
      setSavedChatListMode(mode);
      localStorage.setItem('remoteterm-sidebar-rail-collapsed', 'true');
      await renderApp();
      const rail = within(sidebar()).getByTestId('rail-conversations');
      expect(within(rail).getByRole('button', { name: /^Bravo/ })).toBeInTheDocument();
    },
    60_000
  );

  it('works the same for only with chats in the Atlas layout', async () => {
    state.wide = true;
    applyTheme('mceu-dark');
    setSavedChatListMode('column-chats');
    await renderApp();
    expect(columnShown()).toBe(true);
    await goTo('#map');
    expect(columnShown()).toBe(false);
    fireEvent.click(chatsEntry()!);
    expect(columnShown()).toBe(true);
  }, 60_000);

  it('offers the three choices in Settings, each with a description', async () => {
    state.wide = true;
    await renderApp();
    await goTo('#settings/appearance');
    const group = await screen.findByRole('group', { name: 'Chat list' }, { timeout: 20_000 });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('value'))).toEqual([
      'column',
      'column-chats',
      'sidebar',
    ]);
    expect(within(group).getByRole('radio', { name: 'Separate column' })).toBeChecked();
    for (const radio of radios) expect(radio).toHaveAccessibleDescription();
    fireEvent.click(within(group).getByRole('radio', { name: 'Separate column, only with chats' }));
    expect(localStorage.getItem(CHAT_LIST_MODE_KEY)).toBe('column-chats');
  }, 60_000);
});
