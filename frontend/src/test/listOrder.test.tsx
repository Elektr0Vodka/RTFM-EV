import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

import { api } from '../api';
import { ListOrderControl } from '../components/ListOrderControl';
import { MentionsView } from '../components/MentionsView';
import { BookmarksView } from '../components/BookmarksView';
import { SearchView } from '../components/SearchView';
import { FleetAssetTimeline } from '../components/fleet/FleetAssetTimeline';
import {
  ContactBeaconHistorySection,
  ContactPositionsSection,
  ContactTrackerFixesSection,
} from '../components/contactInfo/ContactLocationSections';
import {
  getSavedListOrder,
  inListOrder,
  listOrderKey,
  setSavedListOrder,
  useListOrder,
  useListSortState,
} from '../utils/listOrderPreference';
import type {
  BookmarkEntry,
  FleetAssetEvent,
  Message,
  TeamBeaconPoint,
  TrackerPosition,
} from '../types';

const t = (key: string, params?: Record<string, string | number>) =>
  params ? `${key} ${JSON.stringify(params)}` : key;

function message(id: number, overrides: Partial<Message> = {}): Message {
  return {
    id,
    type: 'CHAN',
    conversation_key: 'ABC123',
    text: `Bob: @[MyNode] number ${id}`,
    sender_timestamp: 1_700_000_000 + id,
    received_at: 1_700_000_000 + id,
    paths: null,
    txt_type: 0,
    signature: null,
    sender_key: null,
    outgoing: false,
    acked: 0,
    sender_name: 'Bob',
    ...overrides,
  };
}

/** The texts of the rows, top to bottom. */
const rowTexts = (rows: HTMLElement[]) => rows.map((row) => row.textContent ?? '');

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});
afterEach(() => localStorage.clear());

describe('list order preference', () => {
  it('defaults to newest first and keeps the choice per list', () => {
    expect(getSavedListOrder('mentions')).toBe('newest');
    setSavedListOrder('mentions', 'oldest');
    expect(getSavedListOrder('mentions')).toBe('oldest');
    expect(getSavedListOrder('bookmarks')).toBe('newest');
    // Going back to the default leaves nothing stored.
    setSavedListOrder('mentions', 'newest');
    expect(localStorage.getItem(listOrderKey('mentions'))).toBeNull();
  });

  it('ignores a stored value it does not know', () => {
    localStorage.setItem(listOrderKey('search'), 'sideways');
    expect(getSavedListOrder('search')).toBe('newest');
  });

  it('re-renders a hook user when the order changes', () => {
    const { result } = renderHook(() => useListOrder('fleet-log'));
    expect(result.current[0]).toBe('newest');
    act(() => result.current[1]('oldest'));
    expect(result.current[0]).toBe('oldest');
  });

  it('reverses a copy and leaves the input alone', () => {
    const items = [3, 2, 1];
    expect(inListOrder(items, 'oldest')).toEqual([1, 2, 3]);
    expect(inListOrder(items, 'newest')).toEqual([3, 2, 1]);
    expect(items).toEqual([3, 2, 1]);
  });
});

describe('ListOrderControl', () => {
  it('shows both choices, marks the active one and reports a change', () => {
    const onChange = vi.fn();
    render(<ListOrderControl value="newest" onChange={onChange} />);
    expect(screen.getByRole('group', { name: 'Sort order' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Newest first' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    expect(onChange).toHaveBeenCalledWith('oldest');
  });
});

describe('MentionsView order', () => {
  const props = {
    contacts: [],
    channels: [],
    radioName: 'MyNode',
    onNavigateToMessage: vi.fn(),
  };

  it('asks newest first by default and pages backwards', async () => {
    const page = Array.from({ length: 50 }, (_, i) => message(100 - i));
    const spy = vi.spyOn(api, 'getMentions').mockResolvedValueOnce(page).mockResolvedValue([]);
    render(<MentionsView {...props} />);
    await screen.findByText('number 100');
    expect(spy.mock.calls[0][0]).toMatchObject({ order: 'newest' });
    fireEvent.click(screen.getByRole('button', { name: 'Load more results' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toEqual({
      limit: 50,
      before: page[49].received_at,
      before_id: page[49].id,
      order: 'newest',
    });
  });

  it('asks oldest first and pages forwards with the last row as cursor', async () => {
    setSavedListOrder('mentions', 'oldest');
    const page = Array.from({ length: 50 }, (_, i) => message(i + 1));
    const spy = vi.spyOn(api, 'getMentions').mockResolvedValueOnce(page).mockResolvedValue([]);
    render(<MentionsView {...props} />);
    await screen.findByText('number 1');
    expect(spy.mock.calls[0][0]).toEqual({ limit: 50, order: 'oldest' });
    fireEvent.click(screen.getByRole('button', { name: 'Load more results' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toEqual({
      limit: 50,
      after: page[49].received_at,
      after_id: page[49].id,
      order: 'oldest',
    });
  });

  it('reloads from the start when the order is switched, and remembers it', async () => {
    const spy = vi
      .spyOn(api, 'getMentions')
      .mockImplementation(async (params) =>
        params?.order === 'oldest' ? [message(1), message(2)] : [message(2), message(1)]
      );
    render(<MentionsView {...props} />);
    await screen.findByText('number 2');
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect(
        rowTexts(screen.getAllByRole('button').filter((b) => b.textContent?.includes('number')))
      ).toEqual([expect.stringContaining('number 1'), expect.stringContaining('number 2')])
    );
    expect(localStorage.getItem(listOrderKey('mentions'))).toBe('oldest');
  });
});

describe('BookmarksView order', () => {
  const entry = (id: number): BookmarkEntry => ({
    message: { ...message(id), bookmarked: true },
    note: null,
    created_at: 1_000 + id,
    conversation_name: '#ops',
  });
  const props = { contacts: [], channels: [], onSelect: vi.fn() };

  it('asks oldest first with a forward cursor, per list', async () => {
    setSavedListOrder('bookmarks', 'oldest');
    const page = Array.from({ length: 50 }, (_, i) => entry(i + 1));
    const spy = vi.spyOn(api, 'getBookmarks').mockResolvedValueOnce(page).mockResolvedValue([]);
    render(<BookmarksView {...props} />);
    await screen.findAllByTestId('bookmark-row');
    expect(spy.mock.calls[0][0]).toEqual({ limit: 50, order: 'oldest' });
    fireEvent.click(screen.getByRole('button', { name: 'Load more results' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toEqual({
      limit: 50,
      order: 'oldest',
      after: page[49].created_at,
      after_id: page[49].message.id,
    });
  });

  it('the chat view has its own order and shows the control without the page header', async () => {
    setSavedListOrder('bookmarks', 'oldest');
    const spy = vi.spyOn(api, 'getBookmarks').mockResolvedValue([entry(1)]);
    render(<BookmarksView {...props} embedded conversationKey="ABC123" />);
    await screen.findAllByTestId('bookmark-row');
    expect(spy.mock.calls[0][0]).toMatchObject({ order: 'newest', conversation_key: 'ABC123' });
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toMatchObject({ order: 'oldest', conversation_key: 'ABC123' });
    expect(localStorage.getItem(listOrderKey('bookmarks-chat'))).toBe('oldest');
  });
});

describe('SearchView order', () => {
  it('searches in the saved order and pages with the offset', async () => {
    vi.useFakeTimers();
    try {
      setSavedListOrder('search', 'oldest');
      const page = Array.from({ length: 50 }, (_, i) =>
        message(i + 1, { text: `needle ${i + 1}` })
      );
      const spy = vi.spyOn(api, 'getMessages').mockResolvedValueOnce(page).mockResolvedValue([]);
      render(<SearchView contacts={[]} channels={[]} onNavigateToMessage={vi.fn()} />);
      fireEvent.change(screen.getByLabelText('Search messages'), { target: { value: 'needle' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(spy.mock.calls[0][0]).toEqual({ q: 'needle', limit: 50, offset: 0, order: 'oldest' });
      fireEvent.click(screen.getByRole('button', { name: 'Load more results' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(spy.mock.calls[1][0]).toEqual({ q: 'needle', limit: 50, offset: 50, order: 'oldest' });
      // Switching the order starts over from the first page.
      fireEvent.click(screen.getByRole('button', { name: 'Newest first' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(spy.mock.calls[2][0]).toEqual({ q: 'needle', limit: 50, offset: 0, order: 'newest' });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('contact history lists', () => {
  const KEY = 'aa'.repeat(32);

  it('beacons: newest first by default, oldest first on request', async () => {
    const beacon = (id: number): TeamBeaconPoint =>
      ({
        message_id: id,
        conversation_key: 'AB'.repeat(16),
        conversation_name: `chan${id}`,
        sender_key: KEY,
        sender_name: 'A',
        outgoing: false,
        received_at: 1_790_000_000 + id,
        sender_timestamp: null,
        kind: 'tel',
        source: 'team',
        lat: 52,
        lon: 5,
        radio_battery_mv: null,
        phone_battery_mv: null,
        phone_battery_pct: null,
        autonomous: false,
        needs_forwarding: false,
        max_path_observed: 0,
        node_count: null,
        neighbor_count: null,
        paths: null,
      }) as TeamBeaconPoint;
    vi.spyOn(api, 'getTeamBeacons').mockResolvedValue({
      beacons: [beacon(3), beacon(2), beacon(1)],
      waypoints: [],
      scanned: 3,
      truncated: false,
    });
    render(<ContactBeaconHistorySection publicKey={KEY} t={t} />);
    const names = () =>
      screen
        .getAllByTestId('contact-beacon-row')
        .map((r) => /chan\d/.exec(r.textContent ?? '')![0]);
    await screen.findByTestId('contact-beacons');
    expect(names()).toEqual(['chan3', 'chan2', 'chan1']);
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    expect(names()).toEqual(['chan1', 'chan2', 'chan3']);
    expect(getSavedListOrder('contact-beacons')).toBe('oldest');
  });

  it('tracker fixes: the preview shows the first rows of the chosen order', async () => {
    const fix = (at: number) =>
      ({
        id: at,
        source: 'sar_fast_gps',
        identity: 'a1b2c3d4e5f6',
        display_name: 'R',
        team: null,
        lat: 52,
        lon: 5,
        alt_m: null,
        speed_mps: at, // distinguishes the rows
        course_deg: null,
        battery_pct: null,
        cot_uid: null,
        channel_key: null,
        packet_id: null,
        path_len: 1,
        received_at: at,
      }) as TrackerPosition;
    const fixes = [8, 7, 6, 5, 4, 3, 2, 1].map(fix);
    vi.spyOn(api, 'getTrackers').mockResolvedValue({
      positions: fixes,
      objects: [],
      truncated: false,
      counts: {},
    });
    render(<ContactTrackerFixesSection publicKey={KEY} t={t} />);
    const speeds = () =>
      screen
        .getAllByTestId('contact-tracker-fix-row')
        .map((r) => /"kmh":"([\d.]+)"/.exec(r.textContent ?? '')![1]);
    await screen.findByTestId('contact-tracker-fixes');
    expect(speeds()).toEqual(['28.8', '25.2', '21.6', '18.0', '14.4']);
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    expect(speeds()).toEqual(['3.6', '7.2', '10.8', '14.4', '18.0']);
  });

  it('positions: reversed in place', async () => {
    vi.spyOn(api, 'contactLocationHistory').mockResolvedValue([
      { lat: 52.1, lon: 5.1, first_seen: 3, last_seen: 4 },
      { lat: 52.2, lon: 5.2, first_seen: 1, last_seen: 2 },
    ]);
    render(<ContactPositionsSection publicKey={KEY} t={t} />);
    const lats = () =>
      Array.from(document.querySelectorAll('[data-testid="contact-positions"] .font-mono')).map(
        (el) => el.textContent
      );
    await screen.findByTestId('contact-positions');
    const newestFirst = lats();
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    expect(lats()).toEqual([...newestFirst].reverse());
  });
});

describe('FleetAssetTimeline order', () => {
  it('lists the log newest first and flips it', async () => {
    const event = (id: number): FleetAssetEvent => ({
      id,
      asset_id: 1,
      kind: 'note',
      occurred_at: 1_700_000_000 + id * 100,
      summary: `entry ${id}`,
      detail: null,
      actor: null,
      from_value: null,
      to_value: null,
      created_at: 0,
    });
    vi.spyOn(api, 'fleetAssetEvents').mockResolvedValue([event(3), event(2), event(1)]);
    render(<FleetAssetTimeline assetId={1} version={0} />);
    const ids = () =>
      screen
        .getAllByTestId(/^fleet-log-entry-/)
        .map((el) => el.getAttribute('data-testid')!.replace('fleet-log-entry-', ''));
    await screen.findByTestId('fleet-log-entry-3');
    expect(ids()).toEqual(['3', '2', '1']);
    fireEvent.click(screen.getByRole('button', { name: 'Oldest first' }));
    expect(ids()).toEqual(['1', '2', '3']);
  });
});

describe('sort by', () => {
  const pickSort = (value: string) =>
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value } });

  it('keeps the sort key and the name direction per list, with a safe fallback', () => {
    localStorage.setItem('rtfm-list-sort-mentions', 'message'); // not offered by Mentions
    const { result } = renderHook(() => useListSortState('mentions', ['time', 'sender']));
    expect(result.current.sort).toBe('time');
    expect(result.current.order).toBe('newest');
    act(() => result.current.setSort('sender'));
    expect(result.current.sort).toBe('sender');
    expect(result.current.order).toBe('asc');
    act(() => result.current.setNameDirection('desc'));
    expect(result.current.order).toBe('desc');
    act(() => result.current.setSort('time'));
    expect(localStorage.getItem('rtfm-list-sort-mentions')).toBeNull();
    expect(result.current.order).toBe('newest');
  });

  it('Mentions: a name sort asks the server for it and pages by offset', async () => {
    const page = Array.from({ length: 50 }, (_, i) => message(i + 1));
    const spy = vi.spyOn(api, 'getMentions').mockResolvedValueOnce(page).mockResolvedValue([]);
    render(
      <MentionsView contacts={[]} channels={[]} radioName="MyNode" onNavigateToMessage={vi.fn()} />
    );
    await screen.findByText('number 1');
    pickSort('sender');
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toEqual({ limit: 50, order: 'asc', sort: 'sender' });
    await waitFor(() => expect(screen.queryByText('Loading...')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Z to A' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(3));
    expect(spy.mock.calls[2][0]).toEqual({ limit: 50, order: 'desc', sort: 'sender' });
    expect(localStorage.getItem('rtfm-list-sort-mentions')).toBe('sender');
    expect(localStorage.getItem('rtfm-list-dir-mentions')).toBe('desc');
  });

  it('Mentions: load more on a name sort sends the number of rows shown', async () => {
    localStorage.setItem('rtfm-list-sort-mentions', 'conversation');
    const page = Array.from({ length: 50 }, (_, i) => message(i + 1));
    const spy = vi.spyOn(api, 'getMentions').mockResolvedValueOnce(page).mockResolvedValue([]);
    render(
      <MentionsView contacts={[]} channels={[]} radioName="MyNode" onNavigateToMessage={vi.fn()} />
    );
    await screen.findByText('number 1');
    fireEvent.click(screen.getByRole('button', { name: 'Load more results' }));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toEqual({
      limit: 50,
      order: 'asc',
      sort: 'conversation',
      offset: 50,
    });
  });

  it('Bookmarks: offers message time and sends it', async () => {
    const entry = (id: number): BookmarkEntry => ({
      message: { ...message(id), bookmarked: true },
      note: null,
      created_at: 1_000 + id,
      conversation_name: '#ops',
    });
    const spy = vi.spyOn(api, 'getBookmarks').mockResolvedValue([entry(1)]);
    render(<BookmarksView contacts={[]} channels={[]} onSelect={vi.fn()} />);
    await screen.findAllByTestId('bookmark-row');
    expect(screen.getByRole('option', { name: 'Bookmarked' })).toBeInTheDocument();
    pickSort('message');
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect(spy.mock.calls[1][0]).toEqual({ limit: 50, order: 'newest', sort: 'message' });
    pickSort('conversation');
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(3));
    expect(spy.mock.calls[2][0]).toEqual({ limit: 50, order: 'asc', sort: 'conversation' });
  });

  it('Search: sends the sort and goes back to page one', async () => {
    vi.useFakeTimers();
    try {
      const spy = vi.spyOn(api, 'getMessages').mockResolvedValue([message(1, { text: 'needle' })]);
      render(<SearchView contacts={[]} channels={[]} onNavigateToMessage={vi.fn()} />);
      fireEvent.change(screen.getByLabelText('Search messages'), { target: { value: 'needle' } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      pickSort('sender');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(spy.mock.calls[1][0]).toEqual({
        q: 'needle',
        limit: 50,
        offset: 0,
        order: 'asc',
        sort: 'sender',
      });
    } finally {
      vi.useRealTimers();
    }
  });
});
