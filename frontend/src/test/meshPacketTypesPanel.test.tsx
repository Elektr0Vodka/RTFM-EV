import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { MeshHealthView } from '../components/MeshHealthView';
import { MeshPacketTypesPanel } from '../components/MeshPacketTypesPanel';
import {
  NOTHING_HIDDEN,
  buildBuckets,
  bucketTotal,
  dimensionValues,
  toggleHidden,
  type PacketTypeTrafficReport,
} from '../utils/packetTypeTraffic';

const WINDOW = { key: '24h', label: '24h', hours: 24, autoRefresh: false };

// A transport-flood text-message burst over plain flood traffic.
const REPORT: PacketTypeTrafficReport = {
  start_ts: 1700000000,
  end_ts: 1700003600,
  bucket_seconds: 900,
  bucket_count: 4,
  total_packets: 480,
  cells: [
    {
      bucket: 0,
      payload_type: 'TEXT_MESSAGE',
      route_type: 'TransportFlood',
      hash_size: 2,
      count: 100,
    },
    {
      bucket: 1,
      payload_type: 'TEXT_MESSAGE',
      route_type: 'TransportFlood',
      hash_size: 2,
      count: 300,
    },
    { bucket: 1, payload_type: 'ADVERT', route_type: 'Flood', hash_size: 1, count: 20 },
    { bucket: 2, payload_type: 'GROUP_TEXT', route_type: 'Flood', hash_size: 1, count: 50 },
    { bucket: 3, payload_type: 'TEXT_MESSAGE', route_type: 'Flood', hash_size: 1, count: 10 },
  ],
};

function mockFetch(body: unknown) {
  global.fetch = vi.fn((url: string) => {
    if (String(url).includes('type-traffic')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(body) } as Response);
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve([]) } as Response);
  }) as unknown as typeof fetch;
}

describe('packetTypeTraffic helpers', () => {
  it('orders payload types by count and routes and hash sizes by a fixed order', () => {
    expect(dimensionValues(REPORT, 'type').map((v) => [v.value, v.total])).toEqual([
      ['TEXT_MESSAGE', 410],
      ['GROUP_TEXT', 50],
      ['ADVERT', 20],
    ]);
    expect(dimensionValues(REPORT, 'route').map((v) => v.value)).toEqual([
      'Flood',
      'TransportFlood',
    ]);
    expect(dimensionValues(REPORT, 'hash').map((v) => v.value)).toEqual(['1', '2']);
  });

  it('counts per bucket and filters on the dimensions it does not split by', () => {
    const all = buildBuckets(REPORT, 'type', NOTHING_HIDDEN);
    expect(all.map((b) => b.ts)).toEqual([1700000000, 1700000900, 1700001800, 1700002700]);
    expect(all[1].counts).toEqual({ TEXT_MESSAGE: 300, ADVERT: 20 });

    const noTransport = toggleHidden(NOTHING_HIDDEN, 'route', 'TransportFlood');
    const filtered = buildBuckets(REPORT, 'type', noTransport);
    expect(filtered[0].counts).toEqual({});
    expect(filtered[1].counts).toEqual({ ADVERT: 20 });

    // A hidden value of the split dimension stays in the counts (legend totals).
    const hiddenType = toggleHidden(NOTHING_HIDDEN, 'type', 'ADVERT');
    expect(buildBuckets(REPORT, 'type', hiddenType)[1].counts.ADVERT).toBe(20);
    expect(bucketTotal(all[1], ['TEXT_MESSAGE'])).toBe(300);

    // Toggling twice switches the value back on.
    expect(toggleHidden(noTransport, 'route', 'TransportFlood').route.size).toBe(0);
  });
});

describe('MeshPacketTypesPanel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows tiles, a line per payload type and asks for the window', async () => {
    mockFetch(REPORT);
    render(<MeshPacketTypesPanel selectedWindow={WINDOW} refreshKey={0} />);

    await screen.findByTestId('packet-types-chart');
    expect(vi.mocked(global.fetch).mock.calls[0][0]).toContain(
      './api/packets/type-traffic?start_ts='
    );
    expect(screen.getByText('Packets').parentElement).toHaveTextContent('480');
    expect(screen.getByText('Busiest bucket').parentElement).toHaveTextContent('320');
    const top = screen.getByText('Largest share').parentElement as HTMLElement;
    expect(top).toHaveTextContent('TEXT_MESSAGE');
    expect(top).toHaveTextContent('85% of shown packets');
    expect(screen.getByText('Bucket size').parentElement).toHaveTextContent('15 min');
    expect(screen.getAllByTestId('packet-types-line')).toHaveLength(3);
  });

  it('switches a series off from the legend', async () => {
    mockFetch(REPORT);
    render(<MeshPacketTypesPanel selectedWindow={WINDOW} refreshKey={0} />);
    const legend = await screen.findByTestId('packet-types-legend');

    fireEvent.click(within(legend).getByRole('button', { name: /TEXT_MESSAGE/ }));

    expect(within(legend).getByRole('button', { name: /TEXT_MESSAGE/ })).toHaveAttribute(
      'aria-pressed',
      'false'
    );
    expect(screen.getAllByTestId('packet-types-line')).toHaveLength(2);
    expect(screen.getByText('Packets').parentElement).toHaveTextContent('70');
    expect(screen.getByText('Show all')).toBeInTheDocument();
  });

  it('filters on route and splits by route or hash size', async () => {
    mockFetch(REPORT);
    render(<MeshPacketTypesPanel selectedWindow={WINDOW} refreshKey={0} />);
    const routes = await screen.findByTestId('packet-types-filter-route');

    // Leave out transport flood: only the plain flood packets remain.
    fireEvent.click(within(routes).getByRole('button', { name: /Transport flood/ }));
    expect(screen.getByText('Packets').parentElement).toHaveTextContent('80');

    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    fireEvent.click(screen.getByRole('button', { name: 'Route' }));
    const legend = screen.getByTestId('packet-types-legend');
    expect(within(legend).getByRole('button', { name: /Transport flood/ })).toBeInTheDocument();
    expect(within(legend).getByRole('button', { name: /^Flood/ })).toBeInTheDocument();
    expect(screen.getByTestId('packet-types-filter-type')).toBeInTheDocument();
    expect(screen.getByTestId('packet-types-filter-hash')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hash size' }));
    expect(
      within(screen.getByTestId('packet-types-legend')).getByRole('button', { name: /2-byte/ })
    ).toBeInTheDocument();
  });

  it('draws stacked areas and a tooltip with the bucket total', async () => {
    mockFetch(REPORT);
    render(<MeshPacketTypesPanel selectedWindow={WINDOW} refreshKey={0} />);
    await screen.findByTestId('packet-types-chart');

    fireEvent.click(screen.getByRole('button', { name: 'Stacked' }));
    expect(screen.getAllByTestId('packet-types-area')).toHaveLength(3);
    expect(screen.queryByTestId('packet-types-line')).not.toBeInTheDocument();

    fireEvent.mouseEnter(screen.getAllByTestId('packet-types-hover-target')[1]);
    const tooltip = screen.getByTestId('packet-types-tooltip');
    expect(tooltip).toHaveTextContent('Total 320');
    expect(tooltip).toHaveTextContent('TEXT_MESSAGE: 300');
    expect(tooltip).toHaveTextContent('ADVERT: 20');
  });

  it('says so when the window has no packets', async () => {
    mockFetch({ ...REPORT, total_packets: 0, cells: [] });
    render(<MeshPacketTypesPanel selectedWindow={WINDOW} refreshKey={0} />);
    expect(await screen.findByText('No packets received in this window.')).toBeInTheDocument();
    expect(screen.queryByTestId('packet-types-chart')).not.toBeInTheDocument();
  });

  it('shows the error of a failed request', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) } as Response)
    ) as unknown as typeof fetch;
    render(<MeshPacketTypesPanel selectedWindow={WINDOW} refreshKey={0} />);
    expect(await screen.findByText('HTTP 500')).toBeInTheDocument();
  });
});

describe('MeshHealthView Packet types tab', () => {
  beforeEach(() => {
    localStorage.clear();
    mockFetch(REPORT);
  });

  it('opens the Packet types panel and remembers the tab', async () => {
    render(<MeshHealthView config={null} />);
    fireEvent.click(screen.getByRole('button', { name: 'Packet types' }));

    await waitFor(() => expect(screen.getByTestId('packet-types-chart')).toBeInTheDocument());
    expect(localStorage.getItem('rtfm-meshhealth-tab')).toBe('packet-types');
  });
});
