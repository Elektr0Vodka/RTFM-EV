import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dashboard } from '../types';

const mocks = vi.hoisted(() => ({
  api: {
    getDashboard: vi.fn(),
    saveDashboard: vi.fn(),
    resetDashboard: vi.fn(),
    createDashboard: vi.fn(),
    deleteDashboard: vi.fn(),
    listDashboards: vi.fn(),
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
vi.mock('../components/ui/sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
// The radar draws on a canvas, which jsdom does not implement.
vi.mock('../components/mynode/radar/DirectRadar', () => ({ DirectRadar: () => null }));

import { DashboardView } from '../components/dashboards/DashboardView';
import { DashboardsListView } from '../components/dashboards/DashboardsListView';
import { getCardDefinition } from '../components/dashboards/cardRegistry';
import { myNodeDefaultDoc } from '../components/dashboards/cards/mynode/defaultDoc';
import { collapseHidden } from '../lib/dashboards/layout';
import { parseImport } from '../lib/dashboards/shareFormat';
import { resetRawPacketStore } from '../stores/rawPacketStore';
import { confirmMock } from './confirmMock';

vi.mock('../components/ui/confirm-dialog', () => import('./confirmMock'));

const NOW = Math.floor(Date.now() / 1000);

const BUILTIN: Dashboard = {
  id: 'my-node',
  name: 'My Node',
  position: 0,
  builtin: 'my_node',
  updated_at: 1,
  doc: null,
};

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

const json = (body: unknown, status = 200) =>
  Promise.resolve({
    ok: status >= 200 && status < 300,
    status,
    json: () => Promise.resolve(body),
  } as Response);

const widthDescriptor = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 1280,
  });
});

afterAll(() => {
  if (widthDescriptor) Object.defineProperty(HTMLElement.prototype, 'clientWidth', widthDescriptor);
});

beforeEach(() => {
  resetRawPacketStore();
  localStorage.clear();
  for (const fn of Object.values(mocks.api)) fn.mockReset();
  mocks.api.getDashboard.mockResolvedValue(BUILTIN);
  mocks.api.saveDashboard.mockImplementation(async (_id, name, doc) => ({ ...BUILTIN, name, doc }));
  mocks.api.resetDashboard.mockResolvedValue(BUILTIN);
  mocks.api.getNoiseFloorHistory.mockResolvedValue([]);
  mocks.api.getBatteryHistory.mockResolvedValue({ samples: [] });
  mocks.api.getBatteryRange.mockResolvedValue([]);
  mocks.api.getAirtimeRange.mockResolvedValue([]);
  mocks.api.getRadioIdentities.mockResolvedValue({ radios: [], has_unassigned_history: false });
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      if (url === './api/radio/config') return json(config);
      if (url === './api/health') return json({ radio_connected: false });
      if (url === './api/statistics') return json({ noise_floor_24h: { samples: [] } });
      if (url.startsWith('./api/packets/timeseries')) return json({ bins: [] });
      if (url.startsWith('./api/packets/historical-stats'))
        return json({ neighbors_by_count: [], neighbors_by_signal: [] });
      return json({}, 404);
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

async function renderBuiltin() {
  render(<DashboardView dashboardId="my-node" onDeleted={vi.fn()} />);
  await screen.findByRole('heading', { name: 'My Node' });
}

function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
}

describe('myNodeDefaultDoc', () => {
  it('is a valid shareable document of registered My Node cards', () => {
    const doc = myNodeDefaultDoc();
    expect(doc.cards).toHaveLength(23);
    expect(doc.time_range).toEqual({ window: '20m', start: null, end: null });
    for (const card of doc.cards) {
      expect(getCardDefinition(card.type), card.type).toBeDefined();
      expect(card.id).toBe(card.type.replace('mynode.', ''));
    }
    expect(parseImport({ ...doc, name: 'My Node' }).ok).toBe(true);
  });

  it('keeps today page order', () => {
    const order = [...myNodeDefaultDoc().cards]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map((c) => c.id);
    expect(order).toEqual([
      'identity',
      'activity_summary',
      'bytes_chart',
      'packets_chart',
      'packet_types_chart',
      'snr_chart',
      'rssi_chart',
      'noise_floor_chart',
      'airtime_chart',
      'rx_errors_chart',
      'battery_chart',
      'stats',
      'session_breakdowns',
      'live_signal',
      'radar',
      'neighbors_active',
      'neighbors_strongest',
      'details',
      'cli_console',
      'network_totals',
      'nodes_heard',
      'busiest_channels',
      'path_hash_width',
    ]);
  });

  it('moves the battery chart to the first column when airtime and rx errors are empty', () => {
    const cards = collapseHidden(
      myNodeDefaultDoc().cards,
      new Set(['airtime_chart', 'rx_errors_chart'])
    );
    const battery = cards.find((c) => c.id === 'battery_chart')!;
    const snr = cards.find((c) => c.id === 'snr_chart')!;
    expect(battery.x).toBe(0);
    expect(battery.y).toBe(snr.y + snr.h);
  });
});

describe('built-in My Node dashboard', () => {
  it('shows the default My Node cards when nothing is stored', async () => {
    await renderBuiltin();
    expect(await screen.findByText('Test node')).toBeInTheDocument();
    expect(screen.getByText('Bytes received')).toBeInTheDocument();
  });

  it('offers Reset but not Rename or Delete', async () => {
    await renderBuiltin();
    openMenu();
    expect(screen.getByRole('menuitem', { name: 'Reset to default' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Rename' })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Delete' })).toBeNull();
  });

  it('edits from the default layout and stores it on Done', async () => {
    await renderBuiltin();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(mocks.api.saveDashboard).toHaveBeenCalledTimes(1));
    const [id, name, doc] = mocks.api.saveDashboard.mock.calls[0];
    expect(id).toBe('my-node');
    expect(name).toBe('My Node');
    expect(doc.cards.map((c: { id: string }) => c.id).sort()).toEqual(
      myNodeDefaultDoc()
        .cards.map((c) => c.id)
        .sort()
    );
  });

  it('resets after confirmation', async () => {
    confirmMock.mockReset().mockResolvedValue(true);
    await renderBuiltin();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reset to default' }));
    await waitFor(() => expect(mocks.api.resetDashboard).toHaveBeenCalledWith('my-node'));
  });

  it('does not reset when the confirmation is declined', async () => {
    confirmMock.mockReset().mockResolvedValue(false);
    await renderBuiltin();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reset to default' }));
    await act(async () => {});
    expect(mocks.api.resetDashboard).not.toHaveBeenCalled();
  });

  it('keeps the time range in the browser, as the My Node page did', async () => {
    await renderBuiltin();
    fireEvent.click(screen.getByRole('button', { name: '7d' }));
    expect(JSON.parse(localStorage.getItem('rtfm-mynode-window')!)).toMatchObject({ id: '7d' });
    expect(mocks.api.saveDashboard).not.toHaveBeenCalled();
  });

  it('starts from a restored time range', async () => {
    localStorage.setItem(
      'rtfm-mynode-window',
      JSON.stringify({ id: '3h', customStart: '', customEnd: '' })
    );
    await renderBuiltin();
    expect(screen.getByRole('button', { name: '3h' })).toHaveClass('bg-primary');
  });

  it('duplicates the default layout, not an empty one', async () => {
    mocks.api.createDashboard.mockResolvedValue({ ...BUILTIN, id: 'copy', builtin: null });
    await renderBuiltin();
    openMenu();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Duplicate' }));
    await waitFor(() => expect(mocks.api.createDashboard).toHaveBeenCalledTimes(1));
    const [, doc] = mocks.api.createDashboard.mock.calls[0];
    expect(doc.cards).toHaveLength(23);
  });
});

describe('dashboards list', () => {
  it('lists the built-in My Node dashboard first and opens it', async () => {
    mocks.api.listDashboards.mockResolvedValue([
      { id: 'my-node', name: 'My Node', position: 0, builtin: 'my_node', updated_at: 1 },
      { id: 'a', name: 'Shack', position: 1, builtin: null, updated_at: NOW },
    ]);
    const onOpen = vi.fn();
    render(<DashboardsListView onOpen={onOpen} />);
    const rows = await screen.findAllByRole('button', { name: /^(My Node|Shack)/ });
    expect(rows[0]).toHaveTextContent('My Node');
    expect(rows[0]).toHaveTextContent('Built-in');
    fireEvent.click(rows[0]);
    expect(onOpen).toHaveBeenCalledWith('my-node', 'My Node');
  });
});
