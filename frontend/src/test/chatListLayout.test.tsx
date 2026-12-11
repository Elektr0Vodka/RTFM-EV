/**
 * The "Chat list" setting on the real App: the column next to a navigation-only
 * sidebar from 1100 px, the chats back in the sidebar with "In the sidebar" or
 * on a narrower screen, in the classic and the Atlas layout. Switching never
 * remounts <main> or loses the open conversation.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ wide: true }));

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
    getContacts: async () => [],
    getUnreads: async () => ({
      counts: {},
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
  return { api };
});

import { App } from '../App';
import { CHAT_LIST_COLUMN_QUERY } from '../map/controls/breakpoints';
import { resetConversationPreviewsForTests } from '../stores/conversationPreviewStore';
import { CHAT_LIST_MODE_KEY, setSavedChatListMode } from '../utils/chatListPreference';
import { applyTheme } from '../utils/theme';

const sidebar = () => screen.getByRole('navigation', { name: 'Conversations' });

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
      return query === CHAT_LIST_COLUMN_QUERY ? { ...result, matches: state.wide } : result;
    });
  });
  afterEach(() => {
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

  it('works the same in the Atlas layout', async () => {
    state.wide = true;
    applyTheme('mceu-dark');
    await renderApp();
    const column = await screen.findByTestId('chat-list-column');
    expect(within(column).getByText('Bravo')).toBeInTheDocument();
    expect(within(sidebar()).queryByText('Bravo')).not.toBeInTheDocument();
  }, 60_000);

  it('keeps the chats in the sidebar below 1100 px whatever the setting', async () => {
    state.wide = false;
    await renderApp();
    expect(screen.queryByTestId('chat-list-column')).not.toBeInTheDocument();
    expect(within(sidebar()).getByText('Bravo')).toBeInTheDocument();
  }, 60_000);
});
