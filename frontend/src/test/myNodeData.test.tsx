import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardTimeRange, NoiseFloorSample, RadioStatFilter } from '../types';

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

import { DashboardContext } from '../components/dashboards/data/dashboardContext';
import { refetchAllSharedQueries, useSharedQuery } from '../components/dashboards/data/sharedQuery';
import {
  useBins,
  useHistoricalStats,
  useMyNodeBase,
  useNoiseFloor,
} from '../components/dashboards/cards/mynode/data/queries';
import { resetRawPacketStore } from '../stores/rawPacketStore';

const NOW = Math.floor(Date.now() / 1000);
const preset = (window: string): DashboardTimeRange => ({ window, start: null, end: null });

const json = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);

const bins = Array.from({ length: 40 }, (_, i) => ({
  start_ts: NOW - (40 - i) * 60,
  packet_count: 1,
  byte_count: 10,
}));

let fetchMock: ReturnType<typeof vi.fn>;
let configStatus = 200;
const seed: NoiseFloorSample[] = [
  { timestamp: NOW - 3600, noise_floor_dbm: -90 }, // older than 20 min: trimmed
  { timestamp: NOW - 60, noise_floor_dbm: -101 },
];

beforeEach(() => {
  resetRawPacketStore();
  vi.clearAllMocks();
  configStatus = 200;
  mocks.api.getNoiseFloorHistory.mockResolvedValue([{ timestamp: NOW, noise_floor_dbm: -111 }]);
  fetchMock = vi.fn((url: string) => {
    if (url === './api/radio/config')
      return configStatus === 200 ? json({ name: 'Me' }) : json({}, configStatus);
    if (url === './api/statistics') return json({ noise_floor_24h: { samples: seed } });
    if (url === './api/health') return json({ radio_connected: true });
    if (url.startsWith('./api/packets/timeseries')) return json({ bins });
    if (url.startsWith('./api/packets/historical-stats')) return json({ total_packets: 3 });
    return json({}, 404);
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function BinsProbe({ id, range }: { id: string; range: DashboardTimeRange }) {
  const { bins: b } = useBins(range);
  return <div data-testid={id}>{b.reduce((s, x) => s + x.packets, 0)}</div>;
}

function NoiseProbe({ range }: { range: DashboardTimeRange }) {
  const samples = useNoiseFloor(range);
  return <div data-testid="noise">{samples.map((s) => s.noise_floor_dbm).join(',')}</div>;
}

function StatsProbe({ range }: { range: DashboardTimeRange }) {
  const { data } = useHistoricalStats(range);
  return <div data-testid="stats">{data ? data.total_packets : 'none'}</div>;
}

function BaseProbe() {
  const { error, config } = useMyNodeBase();
  return <div data-testid="base">{error ?? config?.name ?? 'loading'}</div>;
}

function withRadio(radioFilter: RadioStatFilter, node: React.ReactNode) {
  return (
    <DashboardContext.Provider value={{ radioFilter, contacts: [] }}>
      {node}
    </DashboardContext.Provider>
  );
}

const timeseriesCalls = () =>
  fetchMock.mock.calls.filter((c) => String(c[0]).startsWith('./api/packets/timeseries'));

describe('My Node shared data', () => {
  it('fetches the timeseries once for every card on the same range', async () => {
    render(
      <>
        <BinsProbe id="a" range={preset('7d')} />
        <BinsProbe id="b" range={preset('7d')} />
      </>
    );
    await waitFor(() => expect(screen.getByTestId('a').textContent).toBe('40'));
    expect(screen.getByTestId('b').textContent).toBe('40');
    expect(timeseriesCalls()).toHaveLength(1);
    expect(String(timeseriesCalls()[0][0])).toMatch(/bin_count=40$/);
  });

  it('adds exactly one request for a card with its own range', async () => {
    render(
      <>
        <BinsProbe id="a" range={preset('7d')} />
        <BinsProbe id="b" range={preset('7d')} />
        <BinsProbe id="c" range={preset('24h')} />
      </>
    );
    await waitFor(() => expect(screen.getByTestId('c').textContent).toBe('40'));
    expect(timeseriesCalls()).toHaveLength(2);
  });

  it('reads the live noise floor from the page-load seed, trimmed to the window', async () => {
    render(<NoiseProbe range={preset('20m')} />);
    await waitFor(() => expect(screen.getByTestId('noise').textContent).toBe('-101'));
    expect(mocks.api.getNoiseFloorHistory).not.toHaveBeenCalled();
  });

  it('asks the database for the picked radio even in the live window', async () => {
    render(withRadio({ radioId: 2 }, <NoiseProbe range={preset('20m')} />));
    await waitFor(() => expect(screen.getByTestId('noise').textContent).toBe('-111'));
    const [start, end, radio] = mocks.api.getNoiseFloorHistory.mock.calls[0];
    expect(end - start).toBe(20 * 60);
    expect(radio).toEqual({ radioId: 2 });
  });

  it('requests nothing for a custom range that is not set', async () => {
    render(<StatsProbe range={{ window: 'custom', start: 20, end: 10 }} />);
    await Promise.resolve();
    expect(screen.getByTestId('stats').textContent).toBe('none');
    expect(
      fetchMock.mock.calls.some((c) => String(c[0]).startsWith('./api/packets/historical-stats'))
    ).toBe(false);
  });

  it('reports a disconnected radio', async () => {
    configStatus = 503;
    render(<BaseProbe />);
    await waitFor(() => expect(screen.getByTestId('base').textContent).toBe('radio-disconnected'));
  });

  it('refetches every subscribed query on refresh', async () => {
    const fetcher = vi.fn(async () => 1);
    function Probe() {
      const { data } = useSharedQuery('refetch-test', fetcher);
      return <div data-testid="r">{String(data)}</div>;
    }
    render(<Probe />);
    await waitFor(() => expect(screen.getByTestId('r').textContent).toBe('1'));
    refetchAllSharedQueries();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  });
});
