import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardCard, DashboardTimeRange } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    getNoiseFloorHistory: vi.fn(),
    getBatteryHistory: vi.fn(),
    getBatteryRange: vi.fn(),
    getAirtimeRange: vi.fn(),
    getRadioIdentities: vi.fn(),
  },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});
// The radar draws on a canvas, which jsdom does not implement.
vi.mock('../components/mynode/radar/DirectRadar', () => ({ DirectRadar: () => null }));

import { getCardDefinition } from '../components/dashboards/cardRegistry';
import type { CardDefinition } from '../components/dashboards/cardTypes';
import { DashboardContext } from '../components/dashboards/data/dashboardContext';
import { useHistoricalStats } from '../components/dashboards/cards/mynode/data/queries';
import { resetRawPacketStore, seedRawPacketStore } from '../stores/rawPacketStore';

const NOW = Math.floor(Date.now() / 1000);
const preset = (window: string): DashboardTimeRange => ({ window, start: null, end: null });

const json = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);

const bins = Array.from({ length: 10 }, (_, i) => ({
  start_ts: NOW - (10 - i) * 60,
  packet_count: 3,
  byte_count: 200,
}));

const config = {
  public_key: 'ab'.repeat(32),
  name: 'Test node',
  lat: 52.1,
  lon: 5.1,
  tx_power: 20,
  max_tx_power: 22,
  radio: { freq: 869.618, bw: 62.5, sf: 7, cr: 5 },
  path_hash_mode: 0,
};

let configStatus = 200;
let health: Record<string, unknown> = {};
let hstats: Record<string, unknown> | null = null;
let hstatsStatus = 200;
let timeseries: unknown[] = bins;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  resetRawPacketStore();
  vi.clearAllMocks();
  configStatus = 200;
  health = { radio_connected: true, radio_device_info: { firmware_version: 'v1.19.2' } };
  hstats = null;
  hstatsStatus = 200;
  timeseries = bins;
  mocks.api.getAirtimeRange.mockResolvedValue([]);
  mocks.api.getNoiseFloorHistory.mockResolvedValue([]);
  mocks.api.getBatteryRange.mockResolvedValue([]);
  mocks.api.getBatteryHistory.mockResolvedValue({ samples: [] });
  fetchMock = vi.fn((url: string) => {
    if (url === './api/radio/config')
      return configStatus === 200 ? json(config) : json({}, configStatus);
    if (url === './api/health') return json(health);
    if (url === './api/statistics') return json({ noise_floor_24h: { samples: [] } });
    if (url.startsWith('./api/packets/timeseries')) return json({ bins: timeseries });
    if (url.startsWith('./api/packets/historical-stats'))
      return hstatsStatus === 200 ? json(hstats) : json({ detail: 'broken' }, hstatsStatus);
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function def(type: string): CardDefinition {
  const found = getCardDefinition(type);
  if (!found) throw new Error(`no card ${type}`);
  return found;
}

function cardOf(type: string): DashboardCard {
  return { id: type, type, x: 0, y: 0, w: 4, h: 3, config: def(type).defaultConfig() };
}

function Wrap({
  children,
  onCoordinateClick,
}: {
  children: ReactNode;
  onCoordinateClick?: (lat: number, lon: number, name: string) => void;
}) {
  return (
    <DashboardContext.Provider value={{ radioFilter: null, contacts: [], onCoordinateClick }}>
      {children}
    </DashboardContext.Provider>
  );
}

function renderCard(
  type: string,
  range: DashboardTimeRange,
  onCoordinateClick?: (lat: number, lon: number, name: string) => void
) {
  const Render = def(type).Render;
  return render(
    <Wrap onCoordinateClick={onCoordinateClick}>
      <Render card={cardOf(type)} timeRange={range} editing={false} />
    </Wrap>
  );
}

function seedSession(count: number) {
  seedRawPacketStore({
    statsSession: {
      sessionStartedAt: Date.now() - 60_000,
      totalObservedPackets: count,
      trimmedObservationCount: 0,
      observations: Array.from({ length: count }, (_, i) => ({
        observationKey: `o${i}`,
        timestamp: NOW - 10 - i,
        payloadType: 'Advert',
        routeType: 'Flood',
        decrypted: i % 2 === 0,
        rssi: -80 - i,
        snr: 5,
        sourceKey: `cd${i}`.padEnd(12, '0'),
        sourceLabel: null,
        pathTokenCount: 1,
        pathSignature: 'aa',
      })),
    },
  });
}

describe('My Node identity card', () => {
  it('shows the radio name, key, settings and firmware', async () => {
    renderCard('mynode.identity', preset('20m'));
    expect(await screen.findByRole('heading', { name: 'Test node' })).toBeInTheDocument();
    expect(screen.getByText('ab'.repeat(32))).toBeInTheDocument();
    expect(screen.getByText(/869.618 MHz \/ SF7 \/ BW62.5 \/ CR5/)).toBeInTheDocument();
    expect(screen.getByText('fw v1.19.2')).toBeInTheDocument();
  });

  it('opens the map from the position, also with the keyboard', async () => {
    const onCoordinateClick = vi.fn();
    renderCard('mynode.identity', preset('20m'), onCoordinateClick);
    const position = await screen.findByRole('button', { name: /52|View on map/i });
    fireEvent.click(position);
    expect(onCoordinateClick).toHaveBeenCalledWith(52.1, 5.1, 'Test node');
    expect(position).toHaveAttribute('tabindex', '0');
    fireEvent.keyDown(position, { key: 'Enter' });
    expect(onCoordinateClick).toHaveBeenCalledTimes(2);
  });

  it('shows the error text, not "not connected", for other failures', async () => {
    configStatus = 500;
    renderCard('mynode.identity', preset('20m'));
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByText('Radio not connected')).not.toBeInTheDocument();
  });

  it('retries the load when Retry is pressed', async () => {
    configStatus = 503;
    renderCard('mynode.identity', preset('20m'));
    const retry = await screen.findByRole('button', { name: 'Retry' });
    configStatus = 200;
    fireEvent.click(retry);
    expect(await screen.findByRole('heading', { name: 'Test node' })).toBeInTheDocument();
  });
});

describe('My Node activity summary card', () => {
  it('sums packets and bytes over the window', async () => {
    renderCard('mynode.activity_summary', preset('1h'));
    expect(await screen.findByText(/30 packets/)).toBeInTheDocument();
    expect(screen.getByText(/2,000 bytes/)).toBeInTheDocument();
    expect(screen.getByText('Live activity')).toBeInTheDocument();
  });

  it('says a stored window comes from the database', async () => {
    renderCard('mynode.activity_summary', preset('7d'));
    expect(await screen.findByText(/30 packets/)).toBeInTheDocument();
    expect(screen.getByText(/stored|database/i)).toBeInTheDocument();
  });
});

describe('My Node stats card', () => {
  it('says there is no session data before any packet was heard', () => {
    renderCard('mynode.stats', preset('20m'));
    expect(screen.getByText('No session data yet')).toBeInTheDocument();
    expect(def('mynode.stats').useHidden).toBeDefined();
  });

  it('shows the session tiles once packets were heard', () => {
    seedSession(4);
    renderCard('mynode.stats', preset('20m'));
    expect(screen.queryByText('No session data yet')).not.toBeInTheDocument();
    expect(screen.getByText('Best RSSI')).toBeInTheDocument();
  });

  it('switches to the stored statistics with their top channels', async () => {
    hstats = {
      start_ts: NOW - 86400 * 30,
      end_ts: NOW,
      total_packets: 1234,
      total_bytes: 56789,
      packets_per_minute: 1.5,
      avg_rssi: -90,
      avg_snr: 4,
      best_rssi: -70,
      type_counts: { Advert: 1000, GroupText: 234 },
      has_signal_data: true,
      has_type_data: true,
      neighbors_by_count: [],
      neighbors_by_signal: [],
      busiest_channels: [
        { channel_key: 'AA'.repeat(16), channel_name: 'Public', message_count: 50 },
        { channel_key: 'BB'.repeat(16), channel_name: null, message_count: 25 },
      ],
    };
    renderCard('mynode.stats', preset('30d'));
    const dbTab = await screen.findByRole('button', { name: /^DB/ });
    await waitFor(() => expect(dbTab).toBeEnabled());
    fireEvent.click(dbTab);
    expect(await screen.findByText('1,234')).toBeInTheDocument();
    expect(screen.getByText('Public')).toBeInTheDocument();
    expect(screen.getByText('BBBBBBBBBB')).toBeInTheDocument();
    // Back to the session numbers.
    fireEvent.click(screen.getByRole('button', { name: 'Session' }));
    expect(screen.getByText('No session data yet')).toBeInTheDocument();
  });

  // BUG (not fixed here): fetchHistoricalStats in mynode/data/queries.ts reads the
  // body without checking res.ok, so an HTTP error body ({detail}) is taken for
  // statistics. The Stats card then renders total_packets.toLocaleString() on
  // undefined and throws. Expected: the hook reports the failure as an error.
  it.fails('reports an HTTP error of the stored statistics as an error (known bug)', async () => {
    hstatsStatus = 500;
    const { result } = renderHook(() => useHistoricalStats(preset('14d')), { wrapper: Wrap });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('historical-stats'))
    );
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).not.toBeNull();
    expect(result.current.data).toBeNull();
  });
});

describe('My Node session breakdown card', () => {
  it('says there is no data, and is hidden while there is none', () => {
    renderCard('mynode.session_breakdowns', preset('20m'));
    expect(screen.getByText('No session data yet')).toBeInTheDocument();
    const card = cardOf('mynode.session_breakdowns');
    const { result } = renderHook(
      () =>
        def('mynode.session_breakdowns').useHidden!({
          card,
          timeRange: preset('20m'),
          editing: false,
        }),
      { wrapper: Wrap }
    );
    expect(result.current).toBe(true);
  });

  it('shows the five breakdowns once packets were heard', () => {
    seedSession(6);
    renderCard('mynode.session_breakdowns', preset('20m'));
    expect(screen.getByText('Session breakdown')).toBeInTheDocument();
    expect(screen.getByText('Advert')).toBeInTheDocument();
    expect(screen.queryByText('No session data yet')).not.toBeInTheDocument();
    const card = cardOf('mynode.session_breakdowns');
    const { result } = renderHook(
      () =>
        def('mynode.session_breakdowns').useHidden!({
          card,
          timeRange: preset('20m'),
          editing: false,
        }),
      { wrapper: Wrap }
    );
    expect(result.current).toBe(false);
  });
});

describe('My Node chart cards', () => {
  it('shows the packet total of the window in the packets chart', async () => {
    renderCard('mynode.packets_chart', preset('3h'));
    expect(await screen.findByText('30')).toBeInTheDocument();
    expect(screen.getByText('Packets received')).toBeInTheDocument();
  });

  it('shows the type chart title with a legend of the types seen', async () => {
    timeseries = bins.map((b) => ({ ...b, types: { Advert: 2, GroupText: 1 } }));
    renderCard('mynode.packet_types_chart', preset('3h'));
    expect(await screen.findByText('Packets by type')).toBeInTheDocument();
  });

  it('says there is no data for an empty battery history', async () => {
    renderCard('mynode.battery_chart', preset('6h'));
    expect(await screen.findByText('No data yet')).toBeInTheDocument();
    expect(screen.getByText('Battery')).toBeInTheDocument();
  });

  it('shows the latest battery reading in the stat', async () => {
    mocks.api.getBatteryRange.mockResolvedValue([
      { timestamp: NOW - 120, battery_mv: 3900 },
      { timestamp: NOW - 60, battery_mv: 4000 },
    ]);
    renderCard('mynode.battery_chart', preset('12h'));
    expect((await screen.findAllByText(/^4\.00V/)).length).toBeGreaterThan(0);
  });

  it('shows the latest noise floor reading in the stat', async () => {
    mocks.api.getNoiseFloorHistory.mockResolvedValue([
      { timestamp: NOW - 120, noise_floor_dbm: -110 },
      { timestamp: NOW - 60, noise_floor_dbm: -108 },
    ]);
    renderCard('mynode.noise_floor_chart', preset('48h'));
    expect(await screen.findByText('-108 dBm')).toBeInTheDocument();
  });
});
