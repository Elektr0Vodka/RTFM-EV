import { render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contact, DashboardCard, DashboardTimeRange } from '../types';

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

import en from '../i18n/locales/en.json';
import nl from '../i18n/locales/nl.json';
import de from '../i18n/locales/de.json';
import { ALL_CARDS, getCardDefinition } from '../components/dashboards/cardRegistry';
import type { CardDefinition } from '../components/dashboards/cardTypes';
import { DashboardContext } from '../components/dashboards/data/dashboardContext';
import { resetRawPacketStore, seedRawPacketStore } from '../stores/rawPacketStore';

const NOW = Math.floor(Date.now() / 1000);
const preset = (window: string): DashboardTimeRange => ({ window, start: null, end: null });

const json = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);

const timeseriesBins = Array.from({ length: 40 }, (_, i) => ({
  start_ts: NOW - (40 - i) * 60,
  packet_count: 2,
  byte_count: 1000,
}));

const config = {
  public_key: 'ab'.repeat(32),
  name: 'Test node',
  lat: null,
  lon: null,
  tx_power: 20,
  max_tx_power: 22,
  radio: { freq: 869.618, bw: 62.5, sf: 7, cr: 5 },
  path_hash_mode: 0,
};

let fetchMock: ReturnType<typeof vi.fn>;
let configStatus = 200;
let health: Record<string, unknown> = { radio_connected: true };
let historicalStats: Record<string, unknown> = {};

beforeEach(() => {
  resetRawPacketStore();
  vi.clearAllMocks();
  configStatus = 200;
  health = { radio_connected: true };
  historicalStats = { neighbors_by_count: [], neighbors_by_signal: [] };
  mocks.api.getAirtimeRange.mockResolvedValue([]);
  mocks.api.getNoiseFloorHistory.mockResolvedValue([]);
  mocks.api.getBatteryRange.mockResolvedValue([]);
  mocks.api.getBatteryHistory.mockResolvedValue({ samples: [] });
  fetchMock = vi.fn((url: string) => {
    if (url === './api/radio/config')
      return configStatus === 200 ? json(config) : json({}, configStatus);
    if (url === './api/health') return json(health);
    if (url === './api/statistics') return json({ noise_floor_24h: { samples: [] } });
    if (url.startsWith('./api/packets/timeseries')) return json({ bins: timeseriesBins });
    if (url.startsWith('./api/packets/historical-stats')) return json(historicalStats);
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

function cardOf(type: string, config: Record<string, unknown> = {}): DashboardCard {
  return {
    id: type,
    type,
    x: 0,
    y: 0,
    w: 4,
    h: 3,
    config: { ...def(type).defaultConfig(), ...config },
  };
}

function Wrap({ children, contacts = [] }: { children: ReactNode; contacts?: Contact[] }) {
  return (
    <DashboardContext.Provider value={{ radioFilter: null, contacts }}>
      {children}
    </DashboardContext.Provider>
  );
}

function renderCard(
  type: string,
  range: DashboardTimeRange,
  config: Record<string, unknown> = {},
  contacts: Contact[] = []
) {
  const Render = def(type).Render;
  return render(
    <Wrap contacts={contacts}>
      <Render card={cardOf(type, config)} timeRange={range} editing={false} />
    </Wrap>
  );
}

const timeseriesUrls = () =>
  fetchMock.mock.calls
    .map((c) => String(c[0]))
    .filter((u) => u.startsWith('./api/packets/timeseries'));

describe('My Node cards', () => {
  const mynode = ALL_CARDS.filter((d) => d.family === 'mynode');

  it('registers the 23 My Node cards with translated titles and descriptions', () => {
    expect(mynode).toHaveLength(23);
    for (const d of mynode) {
      expect(d.type).toMatch(/^mynode\./);
      for (const catalog of [en, nl, de] as unknown as Record<string, string>[]) {
        expect(catalog[d.titleKey], `${d.type} title`).toBeTruthy();
        expect(catalog[d.descriptionKey], `${d.type} description`).toBeTruthy();
      }
    }
  });

  it('shows the bytes received over the dashboard window', async () => {
    renderCard('mynode.bytes_chart', preset('7d'));
    expect(await screen.findByText('40,000 B')).toBeInTheDocument();
    const [url] = timeseriesUrls();
    const start = Number(/start_ts=(\d+)/.exec(url)![1]);
    const end = Number(/end_ts=(\d+)/.exec(url)![1]);
    expect(end - start).toBe(7 * 86400);
  });

  it('uses the card time range when it has one and marks it', async () => {
    renderCard('mynode.bytes_chart', preset('7d'), { time_range: preset('24h') });
    expect(await screen.findByText('40,000 B')).toBeInTheDocument();
    const [url] = timeseriesUrls();
    const start = Number(/start_ts=(\d+)/.exec(url)![1]);
    const end = Number(/end_ts=(\d+)/.exec(url)![1]);
    expect(end - start).toBe(86400);
    expect(screen.getByText('Last 24h')).toBeInTheDocument();
  });

  it('follows the dashboard range when the card range is malformed', async () => {
    renderCard('mynode.bytes_chart', preset('7d'), { time_range: { window: 5 } });
    expect(await screen.findByText('40,000 B')).toBeInTheDocument();
    const [url] = timeseriesUrls();
    const start = Number(/start_ts=(\d+)/.exec(url)![1]);
    const end = Number(/end_ts=(\d+)/.exec(url)![1]);
    expect(end - start).toBe(7 * 86400);
    expect(screen.queryByText('Last 7d')).toBeNull();
  });

  it('hides the receive-error chart unless the radio reports errors', async () => {
    const useHidden = def('mynode.rx_errors_chart').useHidden!;
    const card = cardOf('mynode.rx_errors_chart');
    mocks.api.getAirtimeRange.mockResolvedValue([
      { timestamp: NOW - 60, rx_pct: 1, tx_pct: 1, rx_errors: null },
    ]);
    const without = renderHook(() => useHidden({ card, timeRange: preset('7d'), editing: false }), {
      wrapper: Wrap,
    });
    await waitFor(() => expect(mocks.api.getAirtimeRange).toHaveBeenCalled());
    expect(without.result.current).toBe(true);
    without.unmount();

    mocks.api.getAirtimeRange.mockResolvedValue([
      { timestamp: NOW - 60, rx_pct: 1, tx_pct: 1, rx_errors: 3 },
    ]);
    const withErrors = renderHook(
      () => useHidden({ card, timeRange: preset('7d'), editing: false }),
      { wrapper: Wrap }
    );
    await waitFor(() => expect(withErrors.result.current).toBe(false));
  });

  it('shows a disconnected radio with Retry on the identity card', async () => {
    configStatus = 503;
    renderCard('mynode.identity', preset('20m'));
    expect(await screen.findByText('Radio not connected')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('hides the command line card when the radio is not connected', async () => {
    health = { radio_connected: false };
    const useHidden = def('mynode.cli_console').useHidden!;
    const card = cardOf('mynode.cli_console');
    const { result } = renderHook(
      () => useHidden({ card, timeRange: preset('20m'), editing: false }),
      { wrapper: Wrap }
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('./api/health'));
    await waitFor(() => expect(result.current).toBe(true));
  });

  it('lists direct session neighbours by contact name in the live window', async () => {
    const contact = {
      public_key: 'cd'.repeat(32),
      name: 'Alpha',
      type: 2,
      last_advert: NOW,
    } as Contact;
    seedRawPacketStore({
      statsSession: {
        sessionStartedAt: Date.now(),
        totalObservedPackets: 1,
        trimmedObservationCount: 0,
        observations: [
          {
            observationKey: 'o1',
            timestamp: NOW - 10,
            payloadType: 'Advert',
            routeType: 'Flood',
            decrypted: false,
            rssi: -80,
            snr: 5,
            sourceKey: 'cdcdcdcdcdcd',
            sourceLabel: null,
            pathTokenCount: 0,
            pathSignature: null,
          },
        ],
      },
    });
    renderCard('mynode.neighbors_active', preset('20m'), {}, [contact]);
    expect(await screen.findByText('Alpha')).toBeInTheDocument();
  });

  it('lists the database neighbours for a stored window', async () => {
    historicalStats = {
      neighbors_by_count: [
        {
          public_key: 'ef'.repeat(32),
          name: 'Bravo',
          heard_count: 4,
          first_seen: NOW - 100,
          last_seen: NOW,
          lat: null,
          lon: null,
          min_path_len: 0,
        },
      ],
      neighbors_by_signal: [],
    };
    renderCard('mynode.neighbors_active', preset('7d'));
    expect(await screen.findByText('Bravo')).toBeInTheDocument();
  });
});
