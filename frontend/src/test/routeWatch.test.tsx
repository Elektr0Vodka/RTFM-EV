import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  Contact,
  RouteWatch,
  RouteWatchEvent,
  RouteWatchInput,
  RouteWatchPreview,
} from '../types';

const mockGetRouteWatches = vi.fn<() => Promise<RouteWatch[]>>();
const mockGetRouteWatchEvents = vi.fn<() => Promise<RouteWatchEvent[]>>();
const mockGetRouteWatchSettings = vi.fn<() => Promise<{ push: boolean }>>();
const mockUpdateRouteWatchSettings = vi.fn<(s: { push: boolean }) => Promise<{ push: boolean }>>();
const mockCreateRouteWatch = vi.fn<(r: Partial<RouteWatchInput>) => Promise<RouteWatch>>();
const mockUpdateRouteWatch = vi.fn<(id: number, r: RouteWatchInput) => Promise<RouteWatch>>();
const mockDeleteRouteWatch = vi.fn<(id: number) => Promise<{ deleted: boolean }>>();
const mockPreviewRouteWatch = vi.fn<(r: RouteWatchInput) => Promise<RouteWatchPreview>>();
const mockGetPacket = vi.fn();

vi.mock('../api', () => ({
  isAbortError: () => false,
  api: {
    getRouteWatches: () => mockGetRouteWatches(),
    getRouteWatchEvents: () => mockGetRouteWatchEvents(),
    getRouteWatchSettings: () => mockGetRouteWatchSettings(),
    updateRouteWatchSettings: (s: { push: boolean }) => mockUpdateRouteWatchSettings(s),
    createRouteWatch: (r: Partial<RouteWatchInput>) => mockCreateRouteWatch(r),
    updateRouteWatch: (id: number, r: RouteWatchInput) => mockUpdateRouteWatch(id, r),
    deleteRouteWatch: (id: number) => mockDeleteRouteWatch(id),
    previewRouteWatch: (r: RouteWatchInput) => mockPreviewRouteWatch(r),
    getPacket: (id: number) => mockGetPacket(id),
  },
}));

import { describeBuddyEvent } from '../buddy/buddyCatalog';
import { RouteWatchPanel } from '../components/routeWatch/RouteWatchPanel';
import {
  lightClass,
  normalizeNode,
  routeFromPath,
  stripDays,
} from '../components/routeWatch/routeWatchShared';
import { emitRouteWatchEvent } from '../utils/routeWatchEvents';
import { parseWsEvent } from '../wsEvents';

const KEY_A = 'aa11'.padEnd(64, '0');
const KEY_B = 'bb22'.padEnd(64, '1');

function relay(key: string, name: string): Contact {
  return { public_key: key, name, type: 2 } as Contact;
}

function route(overrides: Partial<RouteWatch> = {}): RouteWatch {
  return {
    id: 1,
    name: 'Alpha > Bravo',
    nodes: [KEY_A, 'bb22'],
    match_width: 2,
    window_hours: 6,
    threshold: 5,
    clear_threshold: 15,
    max_hop_span: 8,
    max_path_length: null,
    reversible: true,
    enabled: true,
    created_at: 1000,
    judged_state: 'healthy',
    judged_at: 2000,
    status: {
      state: 'healthy',
      quality: 'marginal',
      matched: 7,
      receptions_in_window: 40,
      window_complete: true,
      nodes: [
        { hex: KEY_A, name: 'Alpha', public_key: KEY_A, candidates: 1, heard: true },
        { hex: 'bb22', name: null, public_key: null, candidates: 2, heard: true },
      ],
      recent: [
        {
          payload_hash: 'ab'.repeat(32),
          first_seen: 1900,
          last_seen: 1950,
          copies: 2,
          raw_packet_id: 42,
          payload_type: 'GROUP_TEXT',
          hops: ['ff00', 'aa11', 'bb22'],
          hash_size: 2,
          start: 1,
          end: 2,
          reversed: false,
          best_snr: 4.5,
        },
      ],
    },
    open_event: null,
    days: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetRouteWatches.mockResolvedValue([route()]);
  mockGetRouteWatchEvents.mockResolvedValue([]);
  mockGetRouteWatchSettings.mockResolvedValue({ push: true });
  mockUpdateRouteWatchSettings.mockImplementation(async (s) => s);
  mockCreateRouteWatch.mockImplementation(async () => route());
  mockUpdateRouteWatch.mockImplementation(async () => route());
});

describe('Route watch helpers', () => {
  it('normalises node hex like the server', () => {
    expect(normalizeNode(' AA11 ')).toBe('aa11');
    expect(normalizeNode('aa1')).toBeNull();
    expect(normalizeNode('zz')).toBeNull();
  });

  it('builds a route from a resolved path', () => {
    const one = relay(KEY_A, 'Alpha');
    expect(
      routeFromPath([
        { prefix: 'AA11', matches: [one] },
        { prefix: 'BB22', matches: [] },
      ])
    ).toEqual({ nodes: [KEY_A, 'bb22'], match_width: 2 });
    // A 1-byte path can only be matched at 1 byte.
    expect(
      routeFromPath([
        { prefix: 'AA', matches: [] },
        { prefix: 'BB', matches: [] },
      ])
    ).toEqual({ nodes: ['aa', 'bb'], match_width: 1 });
    expect(routeFromPath([{ prefix: 'AA11', matches: [] }])).toBeNull();
  });

  it('colours the light and fills the 30-day strip', () => {
    expect(lightClass('healthy', 'clear')).toBe('bg-success');
    expect(lightClass('healthy', 'marginal')).toBe('bg-warning');
    expect(lightClass('unhealthy', 'failing')).toBe('bg-destructive');
    const now = Date.UTC(2026, 11, 7, 12);
    const days = stripDays(
      [{ day: '2026-12-06', matched: 3, state: 'healthy', quality: 'clear' }],
      now
    );
    expect(days).toHaveLength(30);
    expect(days[29].day).toBe('2026-12-07');
    expect(days[29].row).toBeNull();
    expect(days[28].row?.matched).toBe(3);
  });
});

describe('RouteWatchPanel', () => {
  it('shows a card with state, nodes, counts and recent matches', async () => {
    render(<RouteWatchPanel contacts={[]} channels={[]} refreshKey={0} />);
    const card = await screen.findByTestId('route-watch-card');
    expect(within(card).getByText('Alpha > Bravo')).toBeInTheDocument();
    expect(within(card).getByTestId('route-watch-state')).toHaveTextContent('Healthy, marginal');
    expect(within(card).getByText('Alpha')).toBeInTheDocument();
    expect(within(card).getByText('BB22')).toBeInTheDocument();
    expect(within(card).getByText(/7 packets followed it in the last 6 h/)).toBeInTheDocument();
    fireEvent.click(within(card).getByText('Show 1 recent match'));
    const matches = within(card).getByTestId('route-watch-matches');
    expect(matches).toHaveTextContent('FF00>AA11>BB22');
    expect(matches).toHaveTextContent('2 copies');
  });

  it('marks a node not heard and an incomplete window', async () => {
    const base = route();
    mockGetRouteWatches.mockResolvedValue([
      route({
        status: {
          ...base.status!,
          state: 'no_coverage',
          quality: 'unknown',
          matched: 0,
          window_complete: false,
          nodes: [base.status!.nodes[0], { ...base.status!.nodes[1], heard: false }],
          recent: [],
        },
        open_event: {
          id: 3,
          route_id: 1,
          name: 'Alpha > Bravo',
          state: 'no_coverage',
          matched: 0,
          detail: {},
          notified: true,
          fired_at: 1990,
          cleared_at: null,
          clear_matched: null,
        },
      }),
    ]);
    render(<RouteWatchPanel contacts={[]} channels={[]} refreshKey={0} />);
    const card = await screen.findByTestId('route-watch-card');
    expect(within(card).getByText('BB22')).toHaveClass('line-through');
    expect(within(card).getByTestId('route-watch-open')).toHaveTextContent('No coverage since');
    expect(within(card).getByText(/listened for less than this window/)).toBeInTheDocument();
  });

  it('adds a route by relay name and previews it', async () => {
    mockGetRouteWatches.mockResolvedValue([]);
    mockPreviewRouteWatch.mockResolvedValue({
      status: { ...route().status!, state: 'unhealthy', quality: 'failing', matched: 1 },
      days: [{ day: '2026-12-06', matched: 1, state: null, quality: null }],
    });
    render(
      <RouteWatchPanel
        contacts={[relay(KEY_A, 'Alpha'), relay(KEY_B, 'Bravo')]}
        channels={[]}
        refreshKey={0}
      />
    );
    await screen.findByText(/No route is watched yet/);
    fireEvent.click(screen.getByText('Add a route'));
    fireEvent.change(screen.getByLabelText('Node 1'), { target: { value: 'Alpha' } });
    fireEvent.change(screen.getByLabelText('Node 2'), { target: { value: 'BB22' } });

    fireEvent.click(screen.getByText('Preview on stored data'));
    const preview = await screen.findByTestId('route-watch-preview');
    expect(preview).toHaveTextContent('Now: Unhealthy, failing. 1 packets in the last 6 h.');
    expect(mockPreviewRouteWatch.mock.calls[0][0].nodes).toEqual([KEY_A, 'bb22']);

    fireEvent.click(screen.getByText('Save'));
    await waitFor(() => expect(mockCreateRouteWatch).toHaveBeenCalled());
    expect(mockCreateRouteWatch.mock.calls[0][0]).toMatchObject({
      name: '',
      nodes: [KEY_A, 'bb22'],
      match_width: 2,
      window_hours: 6,
      threshold: 5,
      clear_threshold: 15,
      max_path_length: null,
      reversible: true,
    });
  });

  it('refuses a node shorter than the match width', async () => {
    mockGetRouteWatches.mockResolvedValue([]);
    render(<RouteWatchPanel contacts={[]} channels={[]} refreshKey={0} />);
    await screen.findByText(/No route is watched yet/);
    fireEvent.click(screen.getByText('Add a route'));
    fireEvent.change(screen.getByLabelText('Node 1'), { target: { value: 'aa' } });
    fireEvent.change(screen.getByLabelText('Node 2'), { target: { value: 'bb22' } });
    fireEvent.click(screen.getByText('Save'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Every node must be at least as long as the match width.'
    );
    expect(mockCreateRouteWatch).not.toHaveBeenCalled();
  });

  it('switches a route off with the rest of its definition kept', async () => {
    render(<RouteWatchPanel contacts={[]} channels={[]} refreshKey={0} />);
    const card = await screen.findByTestId('route-watch-card');
    fireEvent.click(within(card).getByText('Switch off'));
    await waitFor(() => expect(mockUpdateRouteWatch).toHaveBeenCalled());
    expect(mockUpdateRouteWatch.mock.calls[0]).toEqual([
      1,
      expect.objectContaining({ enabled: false, nodes: [KEY_A, 'bb22'], threshold: 5 }),
    ]);
  });

  it('turns push off and reloads on a route_watch event', async () => {
    render(<RouteWatchPanel contacts={[]} channels={[]} refreshKey={0} />);
    const box = await screen.findByRole('checkbox', { name: 'Web Push for watched routes' });
    await waitFor(() => expect(box).toBeChecked());
    fireEvent.click(box);
    await waitFor(() => expect(mockUpdateRouteWatchSettings).toHaveBeenCalledWith({ push: false }));
    const before = mockGetRouteWatches.mock.calls.length;
    act(() => emitRouteWatchEvent(null));
    await waitFor(() => expect(mockGetRouteWatches.mock.calls.length).toBe(before + 1));
  });
});

describe('Route watch Buddy lines and WS', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key;
  const base = {
    kind: 'route-watch' as const,
    routeId: 1,
    name: 'Hill',
    matched: 2,
    clearMatched: null,
    missing: 'BB22',
  };

  it('says unhealthy, no coverage and back in the watch group', () => {
    const down = describeBuddyEvent(
      { ...base, phase: 'fired', state: 'unhealthy' },
      t as never,
      [],
      []
    );
    expect(down?.kind).toBe('route-down');
    expect(down?.group).toBe('watch');
    expect(down?.text).toBe('buddy_route_watch_unhealthy:{"name":"Hill","count":2}');
    expect(down?.target).toMatchObject({
      kind: 'conversation',
      conversation: { type: 'mesh-health' },
    });
    const lost = describeBuddyEvent(
      { ...base, phase: 'fired', state: 'no_coverage' },
      t as never,
      [],
      []
    );
    expect(lost?.text).toBe('buddy_route_watch_no_coverage:{"name":"Hill","nodes":"BB22"}');
    const back = describeBuddyEvent(
      { ...base, phase: 'cleared', state: 'unhealthy' },
      t as never,
      [],
      []
    );
    expect(back?.kind).toBe('route-back');
  });

  it('parses the route_watch WS event', () => {
    const parsed = parseWsEvent(
      JSON.stringify({
        type: 'route_watch',
        data: { phase: 'fired', notify: true, event: route().open_event },
      })
    );
    expect(parsed.type).toBe('route_watch');
  });
});
