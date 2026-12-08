import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardCard, NodeWatch } from '../types';

const mocks = vi.hoisted(() => ({
  api: { getNodeWatches: vi.fn(), putNodeWatch: vi.fn(), deleteNodeWatch: vi.fn() },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

import { getCardDefinition } from '../components/dashboards/cardRegistry';

const timeRange = { window: '1h', start: null, end: null };

function watch(name: string, key: string, alert: boolean): NodeWatch {
  return {
    public_key: key,
    name,
    type: 2,
    rules: {
      silent: true,
      silent_hours: null,
      battery: false,
      battery_pct: null,
      battery_volts: null,
      snr: false,
      snr_drop_db: 6,
      snr_min_samples: 5,
    },
    silent_hours: 24,
    created_at: 1700000000,
    status: {
      last_heard: 1700000000,
      battery_volts: null,
      battery_pct: null,
      battery_at: null,
      snr_recent: null,
      snr_baseline: null,
      snr_recent_samples: 0,
      snr_baseline_samples: 0,
      snr_available: false,
    },
    open_events: alert
      ? [
          {
            id: 1,
            public_key: key,
            name,
            kind: 'silent',
            value: 30,
            detail: {},
            notified: true,
            fired_at: 1700000000,
            cleared_at: null,
            clear_value: null,
          },
        ]
      : [],
  };
}

function renderCard(config: Record<string, unknown>) {
  const Render = getCardDefinition('app.node_watch')!.Render;
  const card: DashboardCard = { id: 'c1', type: 'app.node_watch', x: 0, y: 0, w: 4, h: 5, config };
  return render(<Render card={card} timeRange={timeRange} editing={false} />);
}

beforeEach(() => {
  mocks.api.getNodeWatches.mockReset();
  mocks.api.putNodeWatch.mockReset();
  mocks.api.deleteNodeWatch.mockReset();
});

describe('app.node_watch', () => {
  it('lists watched nodes with alerts first and changes nothing', async () => {
    mocks.api.getNodeWatches.mockResolvedValue([
      watch('Alpha', 'aa'.repeat(32), false),
      watch('Zulu', 'bb'.repeat(32), true),
    ]);
    renderCard({});
    const rows = await screen.findAllByTestId('dashboard-node-watch-row');
    expect(rows.map((r) => within(r).getByTestId('node-watch-name').textContent)).toEqual([
      'Zulu',
      'Alpha',
    ]);
    expect(within(rows[0]).getByTestId('node-watch-open-silent')).toBeInTheDocument();
    expect(within(rows[1]).getByText('OK')).toBeInTheDocument();
    expect(mocks.api.putNodeWatch).not.toHaveBeenCalled();
    expect(mocks.api.deleteNodeWatch).not.toHaveBeenCalled();
  });

  it('shows only nodes with alerts when asked', async () => {
    mocks.api.getNodeWatches.mockResolvedValue([
      watch('Alpha', 'aa'.repeat(32), false),
      watch('Zulu', 'bb'.repeat(32), true),
    ]);
    renderCard({ only_alerts: true });
    const rows = await screen.findAllByTestId('dashboard-node-watch-row');
    expect(rows).toHaveLength(1);
  });

  it('says all is well when only alerts are shown and there are none', async () => {
    mocks.api.getNodeWatches.mockResolvedValue([watch('Alpha', 'aa'.repeat(32), false)]);
    renderCard({ only_alerts: true });
    expect(await screen.findByText('All watched nodes are OK')).toBeInTheDocument();
  });

  it('explains how to watch a node when none are watched', async () => {
    mocks.api.getNodeWatches.mockResolvedValue([]);
    renderCard({});
    expect(await screen.findByText(/No nodes watched/)).toBeInTheDocument();
  });
});
