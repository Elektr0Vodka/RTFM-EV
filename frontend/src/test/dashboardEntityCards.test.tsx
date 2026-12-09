import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardCard } from '../types';
import { translate, type Catalog, type Locale } from '../i18n/i18n';
import en from '../i18n/locales/en.json';
import { cardsByFamily, getCardDefinition } from '../components/dashboards/cardRegistry';

const REP = 'ab'.repeat(32);
const NOW = Math.floor(Date.now() / 1000);

let routes: (url: string) => unknown;

function defaultRoutes(url: string): unknown {
  if (url.includes('/contacts?')) {
    return [{ public_key: REP, name: 'Rep X', type: 2, last_seen: NOW - 60 }];
  }
  if (url.includes('/repeater/telemetry-history')) {
    return [
      { timestamp: NOW - 7200, data: { battery_volts: 3.9 } },
      { timestamp: NOW - 3600, data: { battery_volts: 3.95 } },
      { timestamp: NOW - 120, data: { battery_volts: 4.02 } },
    ];
  }
  if (url.includes('/snmp/history')) return [];
  throw new Error(`unrouted ${url}`);
}

beforeEach(() => {
  routes = defaultRoutes;
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async (input: RequestInfo | URL) =>
        new Response(JSON.stringify(routes(String(input))), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
    )
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const timeRange = { window: '24h', start: null, end: null };

function renderCard(type: string, config: Record<string, unknown>) {
  const def = getCardDefinition(type)!;
  const card: DashboardCard = { id: 'c1', type, x: 0, y: 0, w: 4, h: 3, config };
  const Render = def.Render;
  return render(<Render card={card} timeRange={timeRange} editing={false} />);
}

const battery = {
  node: { public_key: REP, name_hint: 'Rep X' },
  metric: { source: 'repeater_telemetry', key: 'battery_volts', channel: null },
  label: '',
};

describe('entity card registry', () => {
  it('registers the four entity cards', () => {
    const types = cardsByFamily().entity.map((d) => d.type);
    expect(types).toEqual(['entity.value', 'entity.gauge', 'entity.graph', 'entity.status']);
    for (const type of types) expect(getCardDefinition(type)?.Render).toBeTruthy();
  });
});

describe('entity.value', () => {
  it('shows the latest value with its unit, age and a heading', async () => {
    renderCard('entity.value', battery);
    expect(await screen.findByText('4.02 V')).toBeInTheDocument();
    expect(screen.getByText('2 min ago')).toBeInTheDocument();
    expect(screen.getByText('Rep X · Battery')).toBeInTheDocument();
  });

  it('uses its own label when set', async () => {
    renderCard('entity.value', { ...battery, label: 'Roof' });
    expect(await screen.findByText('Roof')).toBeInTheDocument();
  });

  it('names a node this install does not know', async () => {
    renderCard('entity.value', {
      ...battery,
      node: { public_key: 'ef'.repeat(32), name_hint: 'Far away' },
    });
    expect(await screen.findByText('Node not known on this install: Far away')).toBeInTheDocument();
    expect(screen.getByText('Far away · Battery')).toBeInTheDocument();
  });

  it('links to where SNMP is set up when nothing is stored', async () => {
    renderCard('entity.value', {
      ...battery,
      metric: { source: 'snmp', key: 'uptime_secs', channel: null },
    });
    const link = await screen.findByRole('link', { name: /Set up SNMP/ });
    expect(link).toHaveAttribute('href', `#snmp/${REP}`);
  });

  it('survives a broken imported config', () => {
    renderCard('entity.value', { node: 5, metric: 'x' });
    expect(screen.getByText(/Pick a node and a metric/)).toBeInTheDocument();
  });
});

describe('entity.gauge', () => {
  it('draws a meter on the suggested scale', async () => {
    renderCard('entity.gauge', battery);
    const meter = await screen.findByRole('meter');
    expect(meter).toHaveAttribute('aria-valuenow', '4.02');
    expect(meter).toHaveAttribute('aria-valuemin', '3');
    expect(meter).toHaveAttribute('aria-valuemax', '4.3');
  });

  it('uses the configured scale', async () => {
    renderCard('entity.gauge', { ...battery, min: 0, max: 5 });
    const meter = await screen.findByRole('meter');
    expect(meter).toHaveAttribute('aria-valuemax', '5');
  });
});

describe('entity.status', () => {
  it('warns below the threshold', async () => {
    renderCard('entity.status', { ...battery, warn_below: 4.1, stale_after_minutes: 60 });
    expect(await screen.findByText('Warning')).toBeInTheDocument();
  });

  it('is OK inside the thresholds', async () => {
    renderCard('entity.status', { ...battery, warn_below: 3.5, stale_after_minutes: 60 });
    expect(await screen.findByText('OK')).toBeInTheDocument();
  });

  it('is stale when the newest reading is too old', async () => {
    routes = (url) =>
      url.includes('/repeater/telemetry-history')
        ? [{ timestamp: NOW - 3 * 3600, data: { battery_volts: 4.0 } }]
        : defaultRoutes(url);
    renderCard('entity.status', { ...battery, warn_below: null, stale_after_minutes: 60 });
    expect(await screen.findByText('Stale')).toBeInTheDocument();
  });
});

describe('entity.graph', () => {
  it('draws the points in its window', async () => {
    renderCard('entity.graph', { ...battery, time_range: null });
    const graph = await screen.findByTestId('entity-graph');
    expect(graph).toHaveAttribute('data-points', '3');
  });

  it('says so when the window has no points', async () => {
    routes = (url) =>
      url.includes('/repeater/telemetry-history')
        ? [{ timestamp: NOW - 20 * 86400, data: { battery_volts: 4.0 } }]
        : defaultRoutes(url);
    renderCard('entity.graph', { ...battery, time_range: '24h' });
    expect(await screen.findByText(/No readings in this time range/)).toBeInTheDocument();
  });
});

describe('entity card labels', () => {
  const t = (key: string, params?: Record<string, string | number>) =>
    translate({ en: en as Catalog } as Record<Locale, Catalog>, 'en', key, params);

  it('names a card after its label, else its node and metric, with the card kind', () => {
    const value = getCardDefinition('entity.value')!;
    const gauge = getCardDefinition('entity.gauge')!;
    expect(value.cardLabel?.(battery, t)).toBe('Value: Rep X · Battery');
    expect(gauge.cardLabel?.({ ...battery, label: 'Roof' }, t)).toBe('Gauge: Roof');
    expect(
      value.cardLabel?.(
        { node: null, metric: { source: 'own_radio', key: 'noise_floor_dbm', channel: null } },
        t
      )
    ).toBe('Value: Own radio · Noise floor');
  });

  it('has no own label before a metric is picked', () => {
    expect(getCardDefinition('entity.status')!.cardLabel?.({}, t)).toBeNull();
  });
});
