import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  entityWindow,
  useEntityData,
  type EntityWindow,
} from '../components/dashboards/cards/entity/useEntityData';
import type { EntityBaseConfig } from '../components/dashboards/cards/entity/entityConfig';
import { getCardDefinition } from '../components/dashboards/cardRegistry';
import { DashboardContext } from '../components/dashboards/data/dashboardContext';
import type { ReactNode } from 'react';

const REP = 'ab'.repeat(32);
const COMP = 'cd'.repeat(32);
const NOW = Math.floor(Date.now() / 1000);

type Route = (url: string) => unknown;

let routes: Route;
let fetchMock: ReturnType<typeof vi.fn>;

function contacts() {
  return [
    { public_key: REP, name: 'Rep X', type: 2, last_seen: NOW - 60 },
    { public_key: COMP, name: 'Comp', type: 1, last_seen: NOW - 600 },
  ];
}

function defaultRoutes(url: string): unknown {
  if (url.includes('/contacts?')) return contacts();
  if (url.includes('/repeater/telemetry-history')) {
    return [{ timestamp: NOW - 120, data: { battery_volts: 4.02, noise_floor_dbm: -110 } }];
  }
  if (url.includes('/telemetry-history')) {
    return [
      {
        timestamp: NOW - 300,
        data: { lpp_sensors: [{ channel: 1, type_name: 'temperature', value: 20.5 }] },
      },
    ];
  }
  if (url.includes('/snmp/history')) return [{ timestamp: NOW - 60, values: { uptime_secs: 99 } }];
  if (url.includes('/relay-reception/relay')) {
    return {
      series: [{ ts: NOW - 3600, avg_snr: 6.5, avg_rssi: -95 }],
      totals: {},
    };
  }
  if (url.includes('/node-watch/')) return { public_key: REP, open_events: [{ id: 1 }] };
  if (url.includes('/statistics/battery/range')) return [{ timestamp: NOW - 30, battery_mv: 4100 }];
  if (url.includes('/statistics/noise-floor'))
    return [{ timestamp: NOW - 30, noise_floor_dbm: -112 }];
  if (url.includes('/statistics/airtime/range')) {
    return [{ timestamp: NOW - 30, tx_pct: 1.5, rx_pct: 3, rx_errors: 2 }];
  }
  if (url.endsWith('/statistics'))
    return { packets_per_hour_72h: [{ timestamp: NOW - 3600, count: 40 }] };
  throw new Error(`unrouted ${url}`);
}

beforeEach(() => {
  routes = defaultRoutes;
  fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    return new Response(JSON.stringify(routes(url)), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function cfg(
  publicKey: string | null,
  source: string,
  key: string,
  channel: number | null = null
): EntityBaseConfig {
  return {
    node: publicKey ? { public_key: publicKey, name_hint: 'Rep X' } : null,
    metric: { source: source as never, key, channel },
    label: '',
  };
}

function urls(): string[] {
  return fetchMock.mock.calls.map((call) => String(call[0]));
}

const LATEST: EntityWindow = 'latest';

describe('entityWindow', () => {
  it('uses the card range over the dashboard, custom ends, and falls back to 1 h', () => {
    const dash = { window: '24h', start: null, end: null };
    const card = entityWindow('7d', dash);
    if (card === 'latest') throw new Error('latest');
    expect(card.id).toBe('7d');
    expect(card.endTs - card.startTs).toBe(7 * 86400);
    expect(entityWindow(null, { window: 'custom', start: 100, end: 200 })).toEqual({
      id: 'custom',
      startTs: 100,
      endTs: 200,
    });
    const broken = entityWindow(null, { window: 'custom', start: null, end: null });
    if (broken === 'latest') throw new Error('latest');
    expect(broken.id).toBe('1h');
  });

  it('follows the 1y window the dashboard header offers', () => {
    const win = entityWindow(null, { window: '1y', start: null, end: null });
    if (win === 'latest') throw new Error('latest');
    expect(win.id).toBe('1y');
    expect(win.endTs - win.startTs).toBe(365 * 86400);
  });
});

describe('useEntityData', () => {
  it('shares one request per source between cards on the same node', async () => {
    const a = renderHook(() =>
      useEntityData(cfg(REP, 'repeater_telemetry', 'battery_volts'), LATEST)
    );
    const b = renderHook(() =>
      useEntityData(cfg(REP, 'repeater_telemetry', 'noise_floor_dbm'), LATEST)
    );
    await waitFor(() => expect(a.result.current.status).toBe('ok'));
    await waitFor(() => expect(b.result.current.status).toBe('ok'));
    expect(urls().filter((u) => u.includes('/repeater/telemetry-history'))).toHaveLength(1);
    expect(urls().filter((u) => u.includes('/contacts?'))).toHaveLength(1);
    const data = a.result.current;
    if (data.status !== 'ok') throw new Error('not ok');
    expect(data.latest.value).toBe(4.02);
    expect(data.contact?.name).toBe('Rep X');
  });

  it('reports a node this install does not know', async () => {
    const other = 'ef'.repeat(32);
    const { result } = renderHook(() =>
      useEntityData(cfg(other, 'repeater_telemetry', 'battery_volts'), LATEST)
    );
    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unknown_node', nameHint: 'Rep X' })
    );
    expect(urls().some((u) => u.includes('telemetry-history'))).toBe(false);
  });

  it('refuses repeater telemetry on a companion without asking the server', async () => {
    const { result } = renderHook(() =>
      useEntityData(cfg(COMP, 'repeater_telemetry', 'battery_volts'), LATEST)
    );
    await waitFor(() => expect(result.current.status).toBe('unsupported'));
    expect(urls().some((u) => u.includes('/repeater/telemetry-history'))).toBe(false);
  });

  it('says no data when nothing is stored', async () => {
    routes = (url) => (url.includes('/snmp/history') ? [] : defaultRoutes(url));
    const { result } = renderHook(() => useEntityData(cfg(REP, 'snmp', 'uptime_secs'), LATEST));
    await waitFor(() => expect(result.current.status).toBe('no_data'));
    const data = result.current;
    if (data.status !== 'no_data') throw new Error('wrong state');
    expect(data.contact?.public_key).toBe(REP);
  });

  it('is unset without a metric', () => {
    const { result } = renderHook(() =>
      useEntityData({ node: null, metric: null, label: '' }, LATEST)
    );
    expect(result.current.status).toBe('unset');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads last heard from the contact list', async () => {
    const { result } = renderHook(() => useEntityData(cfg(COMP, 'contact', 'last_heard'), LATEST));
    await waitFor(() => expect(result.current.status).toBe('ok'));
    const data = result.current;
    if (data.status !== 'ok') throw new Error('not ok');
    expect(data.latest.ts).toBe(NOW - 600);
  });

  it('only ever sends GET requests, for every source', async () => {
    const configs: EntityBaseConfig[] = [
      cfg(null, 'own_radio', 'battery_volts'),
      cfg(null, 'own_radio', 'noise_floor_dbm'),
      cfg(null, 'own_radio', 'airtime_tx_pct'),
      cfg(null, 'own_radio', 'packets_per_hour'),
      cfg(REP, 'contact_telemetry', 'temperature', 1),
      cfg(REP, 'repeater_telemetry', 'battery_volts'),
      cfg(REP, 'snmp', 'uptime_secs'),
      cfg(REP, 'signal', 'snr'),
      cfg(REP, 'contact', 'last_heard'),
      cfg(REP, 'node_watch', 'open_events'),
    ];
    const window: EntityWindow = { id: '24h', startTs: NOW - 86400, endTs: NOW };
    const hooks = configs.map((c) => renderHook(() => useEntityData(c, window)));
    for (const hook of hooks) {
      await waitFor(() => expect(hook.result.current.status).toBe('ok'));
    }
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(10);
    for (const call of fetchMock.mock.calls) {
      const init = call[1] as RequestInit | undefined;
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init?.body).toBeUndefined();
    }
  });

  it('own-radio range metrics follow the dashboard radio picker', async () => {
    const wrapper = ({ children }: { children: ReactNode }) => (
      <DashboardContext.Provider value={{ radioFilter: { radioId: 2 }, contacts: [] }}>
        {children}
      </DashboardContext.Provider>
    );
    const window: EntityWindow = { id: '6h', startTs: NOW - 21600, endTs: NOW };
    for (const key of ['battery_volts', 'noise_floor_dbm', 'airtime_tx_pct']) {
      const hook = renderHook(() => useEntityData(cfg(null, 'own_radio', key), window), {
        wrapper,
      });
      await waitFor(() => expect(hook.result.current.status).toBe('ok'));
    }
    const urls = fetchMock.mock.calls.map((call) => String(call[0]));
    for (const path of ['/statistics/battery/range', '/statistics/noise-floor', '/airtime/range']) {
      const url = urls.find((u) => u.includes(path));
      expect(url).toContain('radio_id=2');
    }
  });
});

describe('entity cards and the radio picker', () => {
  it('ask for the picker only when set to an own-radio metric that can follow it', () => {
    for (const type of ['entity.value', 'entity.gauge', 'entity.graph', 'entity.status']) {
      const uses = getCardDefinition(type)!.usesRadioFilter;
      expect(typeof uses).toBe('function');
      const check = uses as (config: Record<string, unknown>) => boolean;
      expect(check(cfg(null, 'own_radio', 'battery_volts') as never)).toBe(true);
      expect(check(cfg(null, 'own_radio', 'airtime_rx_pct') as never)).toBe(true);
      // Statistics has no per-radio split.
      expect(check(cfg(null, 'own_radio', 'packets_per_hour') as never)).toBe(false);
      expect(check(cfg(REP, 'repeater_telemetry', 'battery_volts') as never)).toBe(false);
      expect(check({})).toBe(false);
    }
  });
});
