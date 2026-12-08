import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DashboardCard, DashboardTimeRange } from '../types';
import type { PacketTypeTrafficReport } from '../utils/packetTypeTraffic';

import { getCardDefinition } from '../components/dashboards/cardRegistry';
import { parsePacketTypesConfig } from '../components/dashboards/cards/app/MeshPacketTypesCard';
import { parseFilterTrendConfig } from '../components/dashboards/cards/app/MeshFilterTrendCard';

const HOUR: DashboardTimeRange = { window: '1h', start: null, end: null };

const TRAFFIC: PacketTypeTrafficReport = {
  start_ts: 1700000000,
  end_ts: 1700003600,
  bucket_seconds: 900,
  bucket_count: 2,
  total_packets: 30,
  cells: [
    { bucket: 0, payload_type: 'ADVERT', route_type: 'Flood', hash_size: 1, count: 10 },
    { bucket: 1, payload_type: 'GROUP_TEXT', route_type: 'Flood', hash_size: 1, count: 20 },
  ],
};

const EMPTY_REQUESTS = {
  start_ts: 1,
  end_ts: 2,
  totals: {
    requests: 0,
    responses: 0,
    anon_requests: 0,
    flood_requests: 0,
    direct_requests: 0,
  },
  series: [],
  pairs: [],
};

function trendCounts(bucket_ts: number) {
  return {
    bucket_ts,
    messages: 10,
    spam: 1,
    malformed: 0,
    duplicate: 2,
    bot_now: 0,
    flagged: 3,
  };
}

function mockFetch(bodyFor: (url: string) => unknown) {
  const fn = vi.fn((url: string) =>
    Promise.resolve({ ok: true, json: () => Promise.resolve(bodyFor(String(url))) } as Response)
  );
  global.fetch = fn as unknown as typeof fetch;
  return fn;
}

function span(url: string): number {
  const q = new URL(url, 'http://x/').searchParams;
  return Number(q.get('end_ts')) - Number(q.get('start_ts'));
}

function card(type: string, config: Record<string, unknown>, id = 'c1'): DashboardCard {
  return { id, type, x: 0, y: 0, w: 6, h: 5, config };
}

function renderCards(cards: DashboardCard[], timeRange = HOUR) {
  return render(
    <>
      {cards.map((c) => {
        const Render = getCardDefinition(c.type)!.Render;
        return <Render key={c.id} card={c} timeRange={timeRange} editing={false} />;
      })}
    </>
  );
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('app.mesh_packet_types', () => {
  it('fetches the dashboard window once for two cards', async () => {
    const fetchFn = mockFetch(() => TRAFFIC);
    renderCards([card('app.mesh_packet_types', {}, 'a'), card('app.mesh_packet_types', {}, 'b')]);
    await waitFor(() => expect(screen.getAllByRole('img')).toHaveLength(2));
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const url = String(fetchFn.mock.calls[0][0]);
    expect(url).toContain('/api/packets/type-traffic?start_ts=');
    expect(span(url)).toBe(3600);
  });

  it('uses its own window when it overrides the dashboard', async () => {
    const fetchFn = mockFetch(() => TRAFFIC);
    renderCards([card('app.mesh_packet_types', { window: '24h' })]);
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    expect(span(String(fetchFn.mock.calls[0][0]))).toBe(86400);
  });

  it('fetches the exact custom range of the dashboard', async () => {
    const fetchFn = mockFetch(() => TRAFFIC);
    renderCards([card('app.mesh_packet_types', {})], {
      window: 'custom',
      start: 1700000000,
      end: 1700007200,
    });
    await waitFor(() => expect(fetchFn).toHaveBeenCalled());
    const q = new URL(String(fetchFn.mock.calls[0][0]), 'http://x/').searchParams;
    expect(q.get('start_ts')).toBe('1700000000');
    expect(q.get('end_ts')).toBe('1700007200');
  });

  it('falls back to defaults for a bad config', () => {
    expect(parsePacketTypesConfig({ split: 7, window: 5, style: 'x' })).toEqual({
      window: null,
      split: 'type',
      style: 'lines',
    });
    expect(parsePacketTypesConfig({ split: 'route', window: '6h', style: 'stacked' })).toEqual({
      window: '6h',
      split: 'route',
      style: 'stacked',
    });
  });
});

describe('app.mesh_requests', () => {
  it('shows the empty state when there is no request traffic', async () => {
    mockFetch(() => EMPTY_REQUESTS);
    renderCards([card('app.mesh_requests', {})]);
    expect(await screen.findByText('No data yet')).toBeInTheDocument();
  });
});

describe('app.mesh_filter_trend', () => {
  it('draws the trend chart from the report series', async () => {
    const fetchFn = mockFetch(() => ({
      totals: { messages: 20 },
      series: [trendCounts(1700000000), trendCounts(1700000900)],
    }));
    renderCards([card('app.mesh_filter_trend', { mode: 'share' })]);
    expect(await screen.findByRole('img')).toBeInTheDocument();
    expect(String(fetchFn.mock.calls[0][0])).toContain('/api/filter-stats?start_ts=');
  });

  it('falls back to count mode', () => {
    expect(parseFilterTrendConfig({ mode: 'x' })).toEqual({ window: null, mode: 'count' });
  });
});
