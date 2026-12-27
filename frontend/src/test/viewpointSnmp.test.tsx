/** SNMP beside a LAN observer's status, and SNMP-only nodes as a limited viewpoint. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useRefreshed } from '../components/lanObservers/useRefreshed';
import { ViewpointSwitch } from '../components/viewpoint/ViewpointSwitch';
import { OwnRadioOnly } from '../components/viewpoint/OwnRadioOnly';
import { MeshHealthView } from '../components/MeshHealthView';
import { LanBrokerForm } from '../components/lanObservers/LanBrokerForm';
import { ViewpointTrends } from '../components/viewpoint/ViewpointTrends';
import { supportsViewpoints } from '../navigation/pageRegistry';
import {
  applyViewpointOverview,
  refreshSnmpViewpoints,
  resetViewpointStore,
  setSnmpViewpoints,
  setViewpoint,
} from '../stores/viewpointStore';
import type { LanStatus, SnmpNodeOverview } from '../types';
import { mqttAsSnmp, snmpNodeFor, snmpOnlyNodes } from '../utils/viewpointSnmp';
import { ATTIC, SHED, lanFilter, lanOverview, lanTraffic } from './viewpointFixtures';

const NOW = Math.floor(Date.now() / 1000);
const REPEATER = 'e7'.repeat(32);

function status(changes: Partial<LanStatus> = {}): LanStatus {
  return {
    status: 'online',
    model: null,
    firmware_version: 'mqtt-fw',
    client_version: null,
    radio: null,
    role: 'repeater',
    repeat: null,
    battery_mv: 4100,
    uptime_secs: 7200,
    noise_floor: -101,
    tx_air_secs: 60,
    rx_air_secs: null,
    packets_sent: 5,
    packets_received: 9,
    recv_errors: 0,
    errors: null,
    queue_len: null,
    mqtt_slots_up: 1,
    mqtt_slots_total: 2,
    ...changes,
  };
}

function snmpNode(key: string, changes: Partial<SnmpNodeOverview> = {}): SnmpNodeOverview {
  return {
    public_key: key,
    name: 'Roof',
    type: 2,
    host: '127.0.0.1',
    port: 161,
    community_is_default: true,
    poll_enabled: true,
    poll_interval_minutes: 5,
    use_as_telemetry: false,
    last_ok_at: NOW - 3 * 3600,
    last_error: null,
    last_error_at: null,
    ntp_synced: null,
    clock_sync_listed: false,
    latest: {
      timestamp: NOW - 3 * 3600,
      values: {
        firmware_version: 'snmp-fw',
        uptime_secs: 3600,
        noise_floor: -99,
        battery_mv: 0,
        packets_recv: 12,
        neighbour_count: 7,
      },
    },
    ...changes,
  };
}

let nodes: SnmpNodeOverview[] = [];
let calls: string[] = [];
let failing: string[] = [];
let filterReported = false;

function answer(path: string): unknown {
  if (path === '/snmp/nodes') return nodes;
  if (path === '/lan-observers') {
    const overview = lanOverview();
    overview.observers[1].status = {
      data_source: 'lan_observer',
      received_at: NOW - 2 * 3600,
      reported_at: null,
      data: status(),
    };
    if (filterReported) {
      overview.observers[1].filter = {
        data_source: 'lan_observer',
        received_at: NOW - 3600,
        reported_at: null,
        data: lanFilter(),
      };
    }
    return overview;
  }
  if (path === '/lan-observers/traffic') return lanTraffic();
  if (/history$/.test(path)) return [];
  return {};
}

beforeEach(() => {
  localStorage.clear();
  resetViewpointStore();
  applyViewpointOverview(lanOverview());
  nodes = [];
  calls = [];
  failing = [];
  filterReported = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(input, 'http://app.test/').pathname.replace(/^\/api/, '');
      calls.push(`${init?.method ?? 'GET'} ${path}`);
      return new Response(JSON.stringify(answer(path)), {
        status: failing.includes(path) ? 500 : 200,
        headers: { 'Content-Type': 'application/json' },
      });
    })
  );
});
afterEach(() => {
  cleanup();
  resetViewpointStore();
  vi.unstubAllGlobals();
});

describe('the join', () => {
  it('matches the same key only, whatever its case', () => {
    const list = [snmpNode(SHED.toUpperCase())];
    expect(snmpNodeFor(SHED, list)).toBe(list[0]);
    expect(snmpNodeFor(ATTIC, list)).toBeUndefined();
    expect(snmpNodeFor(SHED, [])).toBeUndefined();
  });

  it('offers as SNMP-only what answered and is no observer', () => {
    const offered = snmpOnlyNodes(
      [snmpNode(REPEATER), snmpNode(SHED), snmpNode('f1'.repeat(32), { last_ok_at: null })],
      [SHED]
    );
    expect(offered).toEqual([{ public_key: REPEATER, name: 'Roof' }]);
  });

  it('leaves a value an observer did not report unknown', () => {
    expect(mqttAsSnmp(null)).toEqual({});
    expect(mqttAsSnmp(status({ battery_mv: null })).battery_mv).toBeNull();
  });
});

describe('an observer view', () => {
  const panel = () => screen.queryByTestId('viewpoint-node-status');
  const show = async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(<ViewpointTrends />);
    await screen.findByText('Status of Shed');
  };

  it('shows both sources with their age, side by side and not merged', async () => {
    nodes = [snmpNode(SHED)];
    await show();
    const found = await screen.findByTestId('viewpoint-node-status');
    expect(await within(found).findByTestId('viewpoint-source-mqtt')).toHaveTextContent(
      /MQTT · 2h.* ago/
    );
    expect(within(found).getByTestId('viewpoint-source-snmp')).toHaveTextContent(/SNMP · 3h.* ago/);
    expect(within(found).getByTestId('viewpoint-row-firmware_version')).toHaveTextContent(
      /mqtt-fw.*snmp-fw/
    );
    // SNMP sends 0 for a battery it cannot measure: never shown as 0.
    expect(within(found).getByTestId('viewpoint-row-battery_mv')).toHaveTextContent(
      /4\.100 V.*unknown/
    );
    // Neither has it: no row.
    expect(within(found).queryByTestId('viewpoint-row-rx_air_time_secs')).toBeNull();
    expect(within(found).getByTestId('snmp-row-neighbour_count')).toHaveTextContent('7');
    expect(found).toHaveTextContent('none are drawn on the map');
  });

  it('adds nothing without SNMP, or with SNMP for another key', async () => {
    nodes = [snmpNode(REPEATER)];
    await show();
    await waitFor(() => expect(calls).toContain('GET /snmp/nodes'));
    expect(panel()).toBeNull();
  });

  it('shows the filter counters of both sources, never added together', async () => {
    filterReported = true;
    nodes = [
      snmpNode(SHED, {
        latest: {
          timestamp: NOW - 3 * 3600,
          values: { filter_enabled: 1, filter_dry_run: 0, filter_hop_limit_drops: 4321 },
        },
      }),
    ];
    await show();
    const found = await screen.findByTestId('viewpoint-filter');
    const total = lanFilter().totals.hops!;
    const row = within(found).getByTestId('viewpoint-row-filter_hop_limit_drops');
    expect(row).toHaveTextContent(String(total));
    expect(row).toHaveTextContent('4321');
    expect(found).not.toHaveTextContent(String(total + 4321));
    // Only MQTT has this one.
    expect(within(found).getByTestId('viewpoint-row-filter_rate_limit_drops')).toHaveTextContent(
      'unknown'
    );
  });

  it('says when SNMP could not be read, instead of showing nothing', async () => {
    failing = ['/snmp/nodes'];
    await show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The SNMP values could not be loaded.'
    );
  });

  it('says when the MQTT status could not be read', async () => {
    nodes = [snmpNode(SHED)];
    failing = ['/lan-observers'];
    setViewpoint({ kind: 'observer', key: SHED });
    render(<ViewpointTrends />);
    expect(await screen.findByText('The MQTT status could not be read.')).toBeInTheDocument();
  });

  it('says so when no poll has succeeded', async () => {
    nodes = [snmpNode(SHED, { latest: null, last_ok_at: null, last_error: 'timeout' })];
    await show();
    const found = await screen.findByTestId('viewpoint-node-status');
    expect(within(found).getByTestId('viewpoint-snmp-error')).toHaveTextContent('timeout');
    expect(within(found).getByTestId('viewpoint-source-snmp')).toHaveTextContent('SNMP · unknown');
    expect(found).not.toHaveTextContent(/\b0 V\b/);
  });
});

describe('a later request that fails', () => {
  it('keeps the older value and says it is older', async () => {
    let fail = false;
    const load = async () => {
      if (fail) throw new Error('500');
      return 'first';
    };
    const { result, rerender } = renderHook(({ tick }) => useRefreshed(load, tick), {
      initialProps: { tick: 1 },
    });
    await waitFor(() => expect(result.current.value).toBe('first'));
    expect(result.current.stale).toBe(false);
    fail = true;
    rerender({ tick: 2 });
    await waitFor(() => expect(result.current.stale).toBe(true));
    expect(result.current.value).toBe('first');
    expect(result.current.error).toBeNull();
  });
});

describe('asking SNMP with the option on', () => {
  const asked = () => calls.filter((call) => call === 'GET /snmp/nodes').length;

  it('does not ask again for every observer message', async () => {
    setSnmpViewpoints(true);
    await waitFor(() => expect(asked()).toBe(1));
    for (let i = 0; i < 20; i++) applyViewpointOverview(lanOverview());
    expect(asked()).toBe(1);
    const fewer = lanOverview();
    fewer.observers = fewer.observers.slice(0, 1);
    applyViewpointOverview(fewer);
    expect(asked()).toBe(2);
  });
});

describe('SNMP-only nodes as a viewpoint', () => {
  const open = () => fireEvent.click(screen.getByRole('button', { name: /^Viewpoint:/ }));
  const choice = () => screen.queryByRole('menuitemradio', { name: /SNMP only/ });

  it('is off by default: no choice, and SNMP is not asked', async () => {
    nodes = [snmpNode(REPEATER)];
    render(<ViewpointSwitch />);
    await act(async () => open());
    expect(choice()).toBeNull();
    expect(calls).not.toContain('GET /snmp/nodes');
  });

  it('is switched on in the broker settings, for this browser only', () => {
    const overview = lanOverview();
    render(<LanBrokerForm settings={overview.settings} onSaved={() => {}} onCancel={() => {}} />);
    const toggle = screen.getByRole('switch', { name: /SNMP-only/ });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(localStorage.getItem('rtfm-viewpoint-snmp-nodes')).toBe('1');
    expect(calls.filter((call) => !call.startsWith('GET '))).toEqual([]);
  });

  it('offers them when on, and goes back to own radio when switched off', async () => {
    nodes = [snmpNode(REPEATER)];
    render(<ViewpointSwitch />);
    await act(async () => setSnmpViewpoints(true));
    await act(async () => open());
    fireEvent.click(choice()!);
    expect(screen.getByRole('button', { name: 'Viewpoint: Roof' })).toBeInTheDocument();
    await act(async () => setSnmpViewpoints(false));
    expect(screen.getByRole('button', { name: 'Viewpoint: My radio' })).toBeInTheDocument();
  });

  it('shows status only, with nothing to share, and asks only to read', async () => {
    nodes = [snmpNode(REPEATER)];
    setSnmpViewpoints(true);
    await refreshSnmpViewpoints();
    setViewpoint({ kind: 'snmp', key: REPEATER });
    calls = [];
    render(<MeshHealthView config={null} tab="trends" />);
    const view = await screen.findByTestId('viewpoint-snmp-view');
    expect(view).toHaveTextContent('snmp-fw');
    expect(screen.queryByRole('button', { name: /share|export|copy|csv/i })).toBeNull();
    expect(calls.filter((call) => call !== 'GET /snmp/nodes')).toEqual([]);
  });

  it('closes every page that needs packets, chat or a map', async () => {
    for (const page of ['packets', 'map', 'channel', 'contacts', 'search', 'link']) {
      expect(supportsViewpoints(page, true)).toBe(false);
    }
    expect(supportsViewpoints('mesh-health', true)).toBe(true);
    nodes = [snmpNode(REPEATER)];
    setSnmpViewpoints(true);
    await refreshSnmpViewpoints();
    setViewpoint({ kind: 'snmp', key: REPEATER });
    render(<OwnRadioOnly>own data</OwnRadioOnly>);
    expect(screen.queryByText('own data')).toBeNull();
    expect(screen.getByTestId('own-radio-only')).toHaveTextContent('only answers SNMP');
  });
});
