import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DashboardCard, SnmpNodeOverview, SnmpValues } from '../types';

const mocks = vi.hoisted(() => ({
  api: { snmpNodes: vi.fn(), pollSnmp: vi.fn() },
}));

vi.mock('../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../api')>();
  return { ...actual, api: mocks.api };
});

import { getCardDefinition } from '../components/dashboards/cardRegistry';
import { parseSnmpLatestConfig } from '../components/dashboards/cards/app/SnmpLatestCard';

const KEY = 'ab'.repeat(32);
const OTHER = 'cd'.repeat(32);
const timeRange = { window: '1h', start: null, end: null };

const VALUES = {
  node_name: 'Repeater X',
  firmware_version: 'v1.18.0',
  uptime_secs: 166500,
  battery_mv: 4069,
  packets_recv: 13471,
  packets_sent: 1092,
} as SnmpValues;

function node(latest: SnmpNodeOverview['latest']): SnmpNodeOverview {
  return {
    public_key: KEY,
    host: '192.168.1.20',
    port: 161,
    community_is_default: true,
    poll_enabled: true,
    poll_interval_minutes: 5,
    last_ok_at: 1700000000,
    last_error: null,
    last_error_at: null,
    name: 'Repeater X',
    type: 2,
    latest,
  } as SnmpNodeOverview;
}

function card(config: Record<string, unknown>, id = 'c1'): DashboardCard {
  return { id, type: 'app.snmp_latest', x: 0, y: 0, w: 4, h: 6, config };
}

function renderCards(cards: DashboardCard[]) {
  const Render = getCardDefinition('app.snmp_latest')!.Render;
  return render(
    <>
      {cards.map((c) => (
        <Render key={c.id} card={c} timeRange={timeRange} editing={false} />
      ))}
    </>
  );
}

beforeEach(() => {
  mocks.api.snmpNodes.mockReset();
  mocks.api.pollSnmp.mockReset();
});

describe('app.snmp_latest', () => {
  it('shows the stored values of the chosen node and never polls', async () => {
    mocks.api.snmpNodes.mockResolvedValue([node({ timestamp: 1700000000, values: VALUES })]);
    renderCards([card({ node: { public_key: KEY, name_hint: 'Repeater X' } })]);
    expect(await screen.findByTestId('snmp-row-battery_mv')).toBeInTheDocument();
    expect(mocks.api.pollSnmp).not.toHaveBeenCalled();
  });

  it('fetches the SNMP node list once for two cards', async () => {
    mocks.api.snmpNodes.mockResolvedValue([node({ timestamp: 1700000000, values: VALUES })]);
    const ref = { public_key: KEY, name_hint: 'Repeater X' };
    renderCards([card({ node: ref }, 'a'), card({ node: ref, layout: 'dashboard' }, 'b')]);
    expect(await screen.findAllByTestId('snmp-row-battery_mv')).toHaveLength(2);
    expect(mocks.api.snmpNodes).toHaveBeenCalledTimes(1);
  });

  it('shows the unknown-node notice with the name hint', async () => {
    mocks.api.snmpNodes.mockResolvedValue([node(null)]);
    renderCards([card({ node: { public_key: OTHER, name_hint: 'Far away' } })]);
    expect(await screen.findByText('Node not known on this install')).toBeInTheDocument();
    expect(screen.getByText(/Far away/)).toBeInTheDocument();
  });

  it('says so when the node has no stored poll yet', async () => {
    mocks.api.snmpNodes.mockResolvedValue([node(null)]);
    renderCards([card({ node: { public_key: KEY, name_hint: '' } })]);
    expect(await screen.findByText('No SNMP poll stored yet')).toBeInTheDocument();
  });

  it('asks for a node when none is set', async () => {
    mocks.api.snmpNodes.mockResolvedValue([]);
    renderCards([card({})]);
    expect(await screen.findByText(/pick a node/i)).toBeInTheDocument();
  });

  it('falls back to defaults for a bad config', () => {
    expect(parseSnmpLatestConfig({ node: 'x', layout: 'grid' })).toEqual({
      node: null,
      layout: 'list',
    });
  });
});
