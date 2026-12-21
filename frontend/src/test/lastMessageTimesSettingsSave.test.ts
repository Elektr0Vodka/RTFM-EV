/**
 * Saving a setting (for example a sidebar section's sort order) must not lose
 * the last message times that sort the chat lists on recent.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useAppSettings } from '../hooks/useAppSettings';
import { useUnreadCounts } from '../hooks/useUnreadCounts';
import type { AppSettings, Message, UnreadCounts } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    getSettings: vi.fn(),
    updateSettings: vi.fn(),
    getUnreads: vi.fn(),
  },
}));

vi.mock('../api', () => ({ api: mocks.api }));
vi.mock('../prefetch', () => ({
  takePrefetchOrFetch: (_key: string, fetcher: () => Promise<unknown>) => fetcher(),
}));

const TIMES = { 'channel-A': 300, 'channel-B': 200, 'channel-C': 100 };

// The server never fills this settings field; the real times come from /unreads.
const SETTINGS = {
  sidebar_section_order: ['favorites'],
  sidebar_tool_order: [],
  last_message_times: {},
} as unknown as AppSettings;

const UNREADS: UnreadCounts = {
  counts: {},
  mentions: {},
  last_message_times: TIMES,
  last_read_ats: {},
  first_unread_ids: {},
};

const incoming = {
  id: 9,
  type: 'CHAN',
  conversation_key: 'C',
  text: 'new',
  received_at: 400,
  outgoing: false,
} as unknown as Message;

function renderBoth() {
  return renderHook(() => ({
    settings: useAppSettings(),
    unread: useUnreadCounts([], [], null),
  }));
}

describe('last message times and settings', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.api.getSettings.mockResolvedValue(SETTINGS);
    mocks.api.updateSettings.mockResolvedValue(SETTINGS);
    mocks.api.getUnreads.mockResolvedValue(UNREADS);
  });

  it('keeps every conversation time when a message arrives after a settings save', async () => {
    const { result } = renderBoth();
    await waitFor(() => expect(result.current.unread.lastMessageTimes).toEqual(TIMES));

    await act(async () => {
      await result.current.settings.handleSaveAppSettings({
        sidebar_favorite_sort_orders: { repeaters: 'alpha' },
      });
    });
    act(() => {
      result.current.unread.recordMessageEvent({
        msg: incoming,
        activeConversation: false,
        isNewMessage: true,
      });
    });

    expect(result.current.unread.lastMessageTimes).toEqual({ ...TIMES, 'channel-C': 400 });
  });

  it('keeps the times when the settings arrive after the unreads at startup', async () => {
    const { result } = renderBoth();
    await waitFor(() => expect(result.current.unread.lastMessageTimes).toEqual(TIMES));

    await act(async () => {
      await result.current.settings.fetchAppSettings();
    });
    act(() => {
      result.current.unread.recordMessageEvent({
        msg: incoming,
        activeConversation: false,
        isNewMessage: true,
      });
    });

    expect(result.current.unread.lastMessageTimes).toEqual({ ...TIMES, 'channel-C': 400 });
  });

  it('does not move a conversation back when an old message is decrypted later', async () => {
    const { result } = renderBoth();
    await waitFor(() => expect(result.current.unread.lastMessageTimes).toEqual(TIMES));

    act(() => {
      result.current.unread.recordMessageEvent({
        msg: { ...incoming, conversation_key: 'A', received_at: 50 },
        activeConversation: false,
        isNewMessage: true,
      });
    });

    expect(result.current.unread.lastMessageTimes).toEqual(TIMES);
  });
});
