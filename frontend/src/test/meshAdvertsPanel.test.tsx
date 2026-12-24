import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { apiFetch } = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock('../api', () => ({ apiFetch }));
// The reception limits tiles have their own request and their own test (ingestLimits.test.tsx).
vi.mock('../components/MeshIngestLimits', () => ({ MeshIngestLimits: () => null }));

import { MeshAdvertsPanel } from '../components/MeshAdvertsPanel';
import type { RadioConfig } from '../types';

const win1h = { key: '1h', label: '1h', hours: 1, autoRefresh: false };
const win6h = { key: '6h', label: '6h', hours: 6, autoRefresh: false };
const NOW = Math.floor(Date.now() / 1000);

function contact(i: number, over: Record<string, unknown> = {}) {
  return {
    public_key: String(i).padStart(2, '0').repeat(32),
    name: `Node ${String.fromCharCode(64 + i)}`,
    advert_count: i * 2,
    direct_count: i,
    flood_count: i,
    first_seen: NOW - 7200,
    last_seen: NOW - 60 * i,
    lat: null,
    lon: null,
    min_path_len: i % 3,
    hash_mode: 0,
    ...over,
  };
}

function health(over: Record<string, unknown> = {}) {
  return {
    start_ts: NOW - 3600,
    end_ts: NOW,
    window_hours: 1,
    total_contacts: 3,
    high_alert_count: 1,
    medium_alert_count: 0,
    high_advert_threshold: 8,
    medium_advert_threshold: 2,
    alerts: [
      {
        level: 'HIGH',
        public_key: '03'.repeat(32),
        name: 'Node C',
        advert_count: 12,
        adverts_per_hour: 12,
      },
    ],
    contacts: [contact(1), contact(2), contact(3, { lat: 52.1, lon: 5.1 })],
    ...over,
  };
}

function respondWith(body: unknown, ok = true, status = 200) {
  apiFetch.mockImplementation((url: string) => {
    if (String(url).includes('/mesh-health')) {
      return Promise.resolve({ ok, status, json: async () => body });
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => [] });
  });
}

function renderPanel(over: Partial<React.ComponentProps<typeof MeshAdvertsPanel>> = {}) {
  const props: React.ComponentProps<typeof MeshAdvertsPanel> = {
    config: null,
    selectedWindow: win1h,
    refreshKey: 0,
    ...over,
  };
  const view = render(<MeshAdvertsPanel {...props} />);
  return { props, ...view };
}

function nameColumn() {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map(
      (r) =>
        within(r).queryByRole('button')?.textContent ??
        within(r).getAllByRole('cell')[1]?.textContent
    );
}

const healthCalls = () =>
  apiFetch.mock.calls.filter(([u]) => String(u).includes('/mesh-health')).length;

beforeEach(() => {
  apiFetch.mockReset();
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

describe('MeshAdvertsPanel', () => {
  it('asks for the window it was given and shows the summary tiles', async () => {
    respondWith(health());
    renderPanel();
    expect(await screen.findByText('Node A')).toBeInTheDocument();
    const call = apiFetch.mock.calls.find(([u]) => String(u).includes('/mesh-health'))!;
    const [, start, end] = /start_ts=(\d+)&end_ts=(\d+)/.exec(call[0])!;
    expect(Number(end) - Number(start)).toBe(3600);
    expect(screen.getByText('Contacts heard')).toBeInTheDocument();
  });

  it('shows an error when the request fails', async () => {
    respondWith(null, false, 503);
    renderPanel();
    expect(await screen.findByText('HTTP 503')).toBeInTheDocument();
  });

  it('shows loading placeholders until data arrives, and reports loading', async () => {
    let release: (v: unknown) => void = () => {};
    apiFetch.mockImplementation((url: string) =>
      String(url).includes('/mesh-health')
        ? new Promise((resolve) => {
            release = resolve;
          })
        : Promise.resolve({ ok: true, status: 200, json: async () => [] })
    );
    const onLoadingChange = vi.fn();
    const { container } = renderPanel({ onLoadingChange });
    await waitFor(() => expect(onLoadingChange).toHaveBeenCalledWith(true));
    expect(container.querySelectorAll('.animate-pulse')).toHaveLength(4);
    release({ ok: true, status: 200, json: async () => health() });
    expect(await screen.findByText('Node A')).toBeInTheDocument();
    await waitFor(() => expect(onLoadingChange).toHaveBeenLastCalledWith(false));
    expect(container.querySelectorAll('.animate-pulse')).toHaveLength(0);
  });

  it('says so when nobody was heard and when there are no alerts', async () => {
    respondWith(health({ contacts: [], alerts: [], high_alert_count: 0, total_contacts: 0 }));
    renderPanel();
    expect(await screen.findByText('No contacts heard in the last 1h.')).toBeInTheDocument();
    expect(screen.getByText(/No flood advert frequency alerts in the last 1h/)).toBeInTheDocument();
  });

  it('lists a flooding alert and sends its Map button to the map with the key', async () => {
    respondWith(health());
    const onNavigateToMap = vi.fn();
    renderPanel({ onNavigateToMap });
    await screen.findByText(/HIGH - Flooding Adverts/);
    expect(screen.getByText('12.0/hr')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Map/ }));
    expect(onNavigateToMap).toHaveBeenCalledWith('03'.repeat(32));
  });

  it('sorts the table by most adverts first, then by name on a header click', async () => {
    respondWith(health());
    renderPanel({ onOpenNode: vi.fn() });
    await screen.findByText('Node A');
    expect(nameColumn()).toEqual(['Node C', 'Node B', 'Node A']);
    fireEvent.click(screen.getByRole('columnheader', { name: /^Name/ }));
    expect(nameColumn()).toEqual(['Node A', 'Node B', 'Node C']);
    fireEvent.click(screen.getByRole('columnheader', { name: /^Name/ }));
    expect(nameColumn()).toEqual(['Node C', 'Node B', 'Node A']);
  });

  it('filters by name or key and explains an empty result', async () => {
    respondWith(health());
    renderPanel({ onOpenNode: vi.fn() });
    await screen.findByText('Node A');
    const search = screen.getByRole('textbox', { name: 'Search name or key...' });
    fireEvent.change(search, { target: { value: 'node b' } });
    expect(nameColumn()).toEqual(['Node B']);
    fireEvent.change(search, { target: { value: 'zzz' } });
    expect(screen.getByText('No advertised contacts match "zzz".')).toBeInTheDocument();
  });

  it('pages the table and moves with the pager buttons', async () => {
    respondWith(
      health({ contacts: [1, 2, 3, 4, 5].map((i) => contact(i)), total_contacts: 5, alerts: [] })
    );
    renderPanel({ pageSize: 2, onOpenNode: vi.fn() });
    await screen.findByText('Node E');
    expect(nameColumn()).toEqual(['Node E', 'Node D']);
    expect(screen.getByText('1–2 of 5')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    expect(nameColumn()).toEqual(['Node C', 'Node B']);
    fireEvent.click(screen.getByRole('button', { name: 'Last page' }));
    expect(nameColumn()).toEqual(['Node A']);
    fireEvent.click(screen.getByRole('button', { name: 'First page' }));
    expect(nameColumn()).toEqual(['Node E', 'Node D']);
  });

  it('shows everything on one page when the page size is 0', async () => {
    respondWith(health({ contacts: [1, 2, 3, 4, 5].map((i) => contact(i)), alerts: [] }));
    renderPanel({ pageSize: 0, onOpenNode: vi.fn() });
    await screen.findByText('Node E');
    expect(nameColumn()).toHaveLength(5);
    expect(screen.queryByRole('button', { name: /Next/ })).not.toBeInTheDocument();
  });

  it('opens a node from its name', async () => {
    respondWith(health());
    const onOpenNode = vi.fn();
    renderPanel({ onOpenNode });
    fireEvent.click(await screen.findByRole('button', { name: 'Node A' }));
    expect(onOpenNode).toHaveBeenCalledWith('01'.repeat(32), 'Node A');
  });

  it('shows the distance to our radio when both have a position', async () => {
    respondWith(
      health({
        contacts: [contact(1, { lat: 52.5, lon: 5.0 })],
        alerts: [],
      })
    );
    renderPanel({ config: { lat: 52.0, lon: 5.0 } as RadioConfig });
    expect(await screen.findByText(/^5\d km$/)).toBeInTheDocument();
  });

  it('fetches again for a new window and for a new refresh key', async () => {
    respondWith(health());
    const { rerender, props } = renderPanel();
    await screen.findByText('Node A');
    expect(healthCalls()).toBe(1);
    rerender(<MeshAdvertsPanel {...props} refreshKey={1} />);
    await waitFor(() => expect(healthCalls()).toBe(2));
    rerender(<MeshAdvertsPanel {...props} refreshKey={1} selectedWindow={win6h} />);
    await waitFor(() => expect(healthCalls()).toBe(3));
    const last = apiFetch.mock.calls.filter(([u]) => String(u).includes('/mesh-health')).pop()!;
    const [, start, end] = /start_ts=(\d+)&end_ts=(\d+)/.exec(last[0])!;
    expect(Number(end) - Number(start)).toBe(6 * 3600);
  });

  it('scrolls to the focused node once its row is there', async () => {
    respondWith(health());
    renderPanel({ focusKey: '02'.repeat(32), onOpenNode: vi.fn() });
    await screen.findByText('Node B');
    await waitFor(() => expect(window.HTMLElement.prototype.scrollIntoView).toHaveBeenCalled());
  });

  const radio = (mode: number, supported = true) =>
    ({ path_hash_mode: mode, path_hash_mode_supported: supported }) as RadioConfig;
  const mixed = () =>
    health({
      alerts: [],
      contacts: [
        contact(1, { hash_mode: 0 }),
        contact(2, { hash_mode: 1 }),
        contact(3, { hash_mode: null }),
      ],
    });
  const markers = () => screen.queryAllByRole('img', { name: /byte path hashes/ });

  it('badges our radio width and warns about nodes that use fewer bytes', async () => {
    respondWith(mixed());
    const onOpenNode = vi.fn();
    renderPanel({ config: radio(1), onOpenNode });
    const box = await screen.findByTestId('narrow-hash-warning');
    expect(box).toHaveTextContent('1 node routes on fewer bytes than your radio');
    expect(within(box).getAllByRole('button')).toHaveLength(1);
    expect(screen.getByTestId('dist-badge').closest('[data-dist-row]')).toHaveTextContent('2-byte');
    // Only Node A: same width (B) and unknown width (C) get no marker.
    expect(markers()).toHaveLength(1);
    expect(markers()[0].closest('tr')).toHaveTextContent('Node A');
    fireEvent.click(within(box).getByRole('button', { name: /Node A/ }));
    expect(onOpenNode).toHaveBeenCalledWith('01'.repeat(32), 'Node A');
  });

  it('keeps the radio row when no heard node uses that width', async () => {
    respondWith(mixed());
    renderPanel({ config: radio(2) });
    const badge = await screen.findByTestId('dist-badge');
    expect(badge.closest('[data-dist-row]')).toHaveTextContent('3-byte');
    expect(markers()).toHaveLength(2);
  });

  it('shows no badge or warning when the radio width cannot be read', async () => {
    respondWith(mixed());
    renderPanel({ config: radio(0, false) });
    await screen.findByText('Node A');
    expect(screen.queryByTestId('dist-badge')).not.toBeInTheDocument();
    expect(screen.queryByTestId('narrow-hash-warning')).not.toBeInTheDocument();
    expect(markers()).toHaveLength(0);
  });
});
