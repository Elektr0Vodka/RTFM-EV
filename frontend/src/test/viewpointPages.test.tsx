/**
 * The supported pages through an observer and in Merged. What an observer reported may
 * not leave the app, so on each of them: no share, export, copy or lookup control, no
 * control nobody decided about, and no request but the ones that read.
 */
import { useState, type ComponentProps } from 'react';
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

import { LanObserversView } from '../components/lanObservers/LanObserversView';
import { ConversationPane } from '../components/ConversationPane';
import { MeshHealthView } from '../components/MeshHealthView';
import { ViewpointLinkPage } from '../components/viewpoint/ViewpointLinkPage';
import { ViewpointMap } from '../components/viewpoint/ViewpointMap';
import { ViewpointNodes } from '../components/viewpoint/ViewpointNodes';
import { useViewpointLinks } from '../components/viewpoint/useViewpointMesh';
import { PacketsPage } from '../components/PacketsPage';
import { ConfirmProvider } from '../components/ui/confirm-dialog';
import { recordRawPacket, resetRawPacketStore } from '../stores/rawPacketStore';
import {
  OWN_SOURCE,
  applyViewpointOverview,
  resetViewpointStore,
  setMergedSource,
  setViewpoint,
  type Viewpoint,
} from '../stores/viewpointStore';
import type {
  Contact,
  Conversation,
  LanPacket,
  LanTraffic,
  LanTrafficCell,
  RadioConfig,
  RawPacket,
} from '../types';
import { emitLanPacketsEvent } from '../utils/lanObserverEvents';
import {
  ATTIC,
  SHED,
  lanFilter,
  lanLink,
  lanNode,
  lanOverview,
  lanTraffic,
} from './viewpointFixtures';

const NOW = Math.floor(Date.now() / 1000);
// One acknowledgement over two paths, and one only the observers heard.
const OURS = '0d01b1c3112233';
const SAME_VIA_TWO = '0d02b1b2c3112233';
const ONLY_THEIRS = '0d01b1c3998877';

const lanPacket = (id: number, data: string, key: string): LanPacket => ({
  data_source: 'lan_observer',
  id,
  public_key: key,
  hash: (data === ONLY_THEIRS ? '22' : '11').repeat(32),
  direction: 'rx',
  data,
  snr: 6.5,
  rssi: -101,
  score: 900,
  freq_error: null,
  received_at: NOW - 100 + id,
  reported_at: null,
});

const ownPacket: RawPacket = {
  id: 1,
  observation_id: 1,
  timestamp: NOW - 60,
  data: OURS,
  payload_type: 'ACK',
  snr: 7.5,
  rssi: -80,
  decrypted: true,
  decrypted_info: { contact_key: 'cd'.repeat(32), sender: 'Bob' } as never,
};

// Two relays: ours and theirs both know the first, only the shed heard the second.
const HILL = 'b1'.repeat(32);
const LAKE = 'c4'.repeat(32);
const SELF = 'e5'.repeat(32);
const contact = {
  public_key: HILL,
  name: 'Hill (contact)',
  type: 2,
  lat: 52.1,
  lon: 5.2,
  last_seen: NOW - 30,
  last_advert: NOW - 30,
} as Contact;
const config = { public_key: SELF, name: 'Home', lat: 52, lon: 5 } as RadioConfig;

const kind = { payload_type: 'ACK', route_type: 'Flood', hash_size: 1 };
const lanCell = (packets: number): LanTrafficCell => ({
  data_source: 'lan_observer',
  bucket: 0,
  packets,
  ...kind,
});

interface Call {
  method: string;
  path: string;
  params: URLSearchParams;
}
let calls: Call[] = [];
/** The answers about links are cut off. */
let moreLinks = false;
let trafficSays: (start: number) => Partial<LanTraffic> = () => ({});
let advertsSay: object = {};
let ownLinks: object[] = [];

function answer(path: string, params: URLSearchParams): unknown {
  if (path === '/lan-observers') {
    const overview = lanOverview();
    overview.observers[1].filter = {
      data_source: 'lan_observer',
      received_at: NOW,
      reported_at: null,
      data: lanFilter(),
    };
    return overview;
  }
  // SNMP for an observer, so the joined status of Trends is held to these rules too.
  if (path === '/snmp/nodes') {
    return [
      {
        public_key: SHED,
        name: 'Shed',
        last_ok_at: NOW,
        last_error: null,
        last_error_at: null,
        latest: { timestamp: NOW, values: { uptime_secs: 60, neighbour_count: 2 } },
      },
    ];
  }
  if (path === '/lan-observers/packets') {
    const all = [
      lanPacket(1, SAME_VIA_TWO, ATTIC),
      lanPacket(2, SAME_VIA_TWO, SHED),
      lanPacket(3, ONLY_THEIRS, SHED),
    ];
    const wanted = params.getAll('observer');
    return {
      packets: all.filter((p) => wanted.length === 0 || wanted.includes(p.public_key)),
      next_cursor: 1,
    };
  }
  if (path === '/lan-observers/traffic') {
    const extra = params.get('extra') === 'true';
    const packets = extra ? 1 : 2;
    const start = Number(params.get('start_ts'));
    return lanTraffic({
      start_ts: start,
      end_ts: Number(params.get('end_ts')),
      bucket_seconds: Number(params.get('bucket_seconds')),
      total_packets: packets,
      receptions: extra ? {} : { [ATTIC]: 1, [SHED]: 2 },
      cells: [lanCell(packets)],
      ...trafficSays(start),
    });
  }
  if (path === '/lan-observers/nodes') {
    const all = [
      lanNode(HILL),
      lanNode(HILL, { observer: SHED, hops: 0 }),
      lanNode(LAKE, { observer: SHED, name: 'Lake <b>side</b>', clock_offset: -7200 }),
    ];
    const wanted = params.getAll('observer');
    return {
      data_source: 'lan_observer',
      nodes: all.filter(({ observer }) => wanted.includes(observer)),
      more: false,
      filling: false,
    };
  }
  if (path === '/lan-observers/links') {
    const all = [
      lanLink('b1', 'c4', { observer: SHED }),
      lanLink('c4', SHED, { observer: SHED, kind: 'heard', snr: 6.5 }),
      lanLink('77', 'c4', { observer: SHED }),
    ];
    return { data_source: 'lan_observer', links: all, more: moreLinks, filling: false };
  }
  if (path === '/links') return [{ a: HILL, b: SELF, last_seen: NOW - 30 }, ...ownLinks];
  if (path === '/lan-observers/adverts') {
    const count = { data_source: 'lan_observer', first_seen: NOW - 600, last_seen: NOW - 60 };
    return {
      data_source: 'lan_observer',
      since: Number(params.get('start_ts')),
      nodes: [
        { ...count, node_key: LAKE, observers: [SHED], adverts: 9, direct: 0, hops: 1 },
        { ...count, node_key: HILL, observers: [ATTIC], adverts: 2, direct: 1, hops: 0 },
      ].map((node) => ({ ...node, hash_size: 1 })),
      also_heard: [],
      more: false,
      unknown: 0,
      filling: false,
      ...advertsSay,
    };
  }
  if (path === '/lan-observers/relays') {
    const heard = { data_source: 'lan_observer', observer: SHED, last_seen: NOW - 60 };
    const way = { data_source: 'lan_observer', observer: SHED, rssi: -90, received_at: NOW - 60 };
    return {
      data_source: 'lan_observer',
      since: Number(params.get('start_ts')),
      relays: ['b1', 'c4', '77', null].map((relay_id) => ({
        ...heard,
        relay_id,
        ...{ receptions: 3, packets: 3, first_arrivals: 2, only_way: 1, measured: 3 },
        ...{ best_snr: 6.5, avg_snr: 5, best_rssi: -90, frequency: null },
      })),
      packets: [
        {
          data_source: 'lan_observer',
          ...{ hash: '11'.repeat(32), payload_type: 'ACK', first_seen: NOW - 60, reports: 3 },
          copies: [
            { ...way, relay_id: 'c4', snr: 6.5 },
            { ...way, relay_id: '77', snr: null },
          ],
        },
      ],
    };
  }
  if (path === '/lan-observers/link') {
    const report = { data_source: 'lan_observer', observer: SHED, payload_type: 'ACK' };
    return {
      data_source: 'lan_observer',
      since: Number(params.get('since')),
      links: [
        lanLink('c4', 'b1', { observer: SHED, reports: 4 }),
        lanLink('c4', SHED, { observer: SHED, kind: 'heard', snr: 6.5, reports: 3 }),
      ],
      packets: [
        ...[60, 4000].map((ago) => ({
          ...report,
          ...{ hash: `${ago}`, kind: 'heard', from_id: 'c4', to_id: SHED },
          ...{ snr: 6.5, rssi: -90, received_at: NOW - ago },
        })),
        {
          ...report,
          ...{ hash: 'p', kind: 'path', from_id: 'c4', to_id: 'b1' },
          ...{ snr: null, rssi: null, received_at: NOW - 5000 },
        },
      ],
      filling: false,
    };
  }
  if (path === '/packets/mesh-health') {
    return {
      contacts: [
        {
          ...{ public_key: HILL, name: 'Hill (contact)', advert_count: 2, direct_count: 0 },
          ...{ flood_count: 2, first_seen: NOW - 60, last_seen: NOW - 30, lat: null, lon: null },
          ...{ min_path_len: 2, hash_mode: 0 },
        },
      ],
    };
  }
  if (path === '/packets/mesh-health/clocks') {
    const read = { type: 2, last_advert: NOW - 30, clock_never_set: false };
    return {
      nodes: [
        { ...read, public_key: HILL, name: null, offset_seconds: 4000, state: 'ahead' },
        { ...read, public_key: 'f6'.repeat(32), name: 'Quiet', offset_seconds: null, state: null },
      ],
    };
  }
  if (path === '/packets/relay-reception') {
    return {
      relays: [
        {
          ...{ last_hop_hex: 'b1', resolved_pubkey: HILL, receptions: 7, packets: 7 },
          ...{ first_arrivals: 7, unique_packets: 7, best_snr: 1, avg_snr: 1, last_seen: NOW },
        },
      ],
    };
  }
  if (/^\/links\/[0-9a-f]{64}\/[0-9a-f]{64}\/summary$/.test(path)) {
    return { total_packets: 5, first_seen: NOW - 9000, last_seen: NOW - 30 };
  }
  if (/^\/links\/[0-9a-f]{64}\/[0-9a-f]{64}\/timeseries$/.test(path)) {
    const bucket = Math.floor(NOW / 3600) * 3600 - 7200;
    return {
      bucket_seconds: 3600,
      traffic: [{ bucket, payload_type: 'ACK', count: 5 }],
      signal: [bucket - 3600, bucket].map((at) => ({ bucket: at, samples: 1, snr_avg: 3 })),
    };
  }
  if (path === `/links/${SELF}`) return { node: { pubkey: SELF }, days: 7, links: [] };
  if (path.endsWith('/filter-history')) {
    return [0, 300, 600].map((at) => ({
      data_source: 'lan_observer',
      ...{ bucket: NOW - 900 + at, start: NOW - 1200 + at, time: NOW - 900 + at },
      ...{
        reset: null,
        switched: null,
        dry_run: false,
        dropped: at,
        forged: at / 100,
        forged_dm: 0,
        air_gate: 0,
      },
    }));
  }
  if (path.startsWith('/lan-observers/observers/')) {
    return [0, 300].map((at) => ({
      data_source: 'lan_observer',
      received_at: NOW - 600 + at,
      battery_mv: 4000,
      noise_floor: -110,
      tx_air_secs: at / 10,
      rx_air_secs: at / 5,
    }));
  }
  if (path === '/event-marks/categories') {
    return [{ id: 1, name: 'Hardware', hidden: false, event_count: 1 }];
  }
  if (path === '/lan-observers/lookup') return [lanPacket(1, SAME_VIA_TWO, ATTIC)];
  if (path === '/packets/known') return { known: {} };
  if (path === '/packets/history') return { packets: [ownPacket], next_cursor: 1 };
  if (path === '/packets/type-traffic') {
    const start = Number(params.get('start_ts'));
    return {
      start_ts: start,
      end_ts: Number(params.get('end_ts')),
      bucket_seconds: 1800,
      bucket_count: 8,
      total_packets: 1,
      cells: [{ bucket: 0, count: 1, ...kind }],
    };
  }
  throw new Error(`No answer for ${path}`);
}

/** Everything these pages may ask. Two of them read with a body. */
const READS = [
  /^GET \/event-marks\/categories$/,
  /^GET \/lan-observers$/,
  /^GET \/lan-observers\/packets$/,
  /^GET \/lan-observers\/(traffic|nodes|links|link|adverts|relays)$/,
  /^GET \/links$/,
  /^GET \/packets\/(mesh-health|mesh-health\/clocks|relay-reception)$/,
  // Only a link between two nodes of our own data: Hill and our own radio.
  /^GET \/links\/(b1){32}\/(e5){32}\/(summary|timeseries)$/,
  /^GET \/links\/(e5){32}$/, // our own radio's links
  /^GET \/lan-observers\/observers\/[0-9a-f]{64}\/(history|filter-history)$/,
  /^POST \/lan-observers\/lookup$/,
  /^POST \/packets\/known$/,
  /^GET \/packets\/history$/,
  /^GET \/packets\/type-traffic$/,
  // The status beside an observer's: stored data, no poll.
  /^GET \/snmp\/nodes$/,
];

/**
 * Every control on these pages in a viewpoint, by name: each only changes what shows.
 * One that is not listed fails the test: decide about LAN data first, then add it.
 */
const VIEW_ONLY = new Set([
  ...['Live feed', 'History', 'Analyze', 'Sound', 'Pause', 'Autoscroll', 'Filters', 'Refresh'],
  ...['Filter loaded packets by hex substring', 'Sort order', 'Load older', 'Scroll to top'],
  ...['Search decrypted message text, sender, channel and policy rule name', 'Scroll to bottom'],
  ...'20m 1h 3h 6h 12h 24h 48h 3d 7d 14d 30d All Custom'.split(' '),
  // Mesh Health: its tabs, and how the chart is drawn.
  ...['Adverts', 'Requests', 'Relay reception', 'Prefix collisions', 'Power outage'],
  ...['Spam & bots', 'Packet types', 'Trends', 'Firmware updates', 'Loops', 'Scope audit'],
  ...['Route watch', 'Link walk', 'Clocks'],
  ...['Payload type', 'Route', 'Hash size', 'Lines', 'Stacked', 'Show all'],
  // Draws our own events on the chart. It has no "Mark this moment" here, see below.
  'Event marks (off)',
  'Back to My radio',
  // The lists of Mesh Health and the page of a link.
  ...['Prefix width', '1 byte', '2 bytes', '3 bytes', 'Repeaters only', 'Open link'],
  // The map, the node list and Link walk: what is shown, and which node is in the middle.
  ...['Links', 'Show links', 'Search name or key', 'Type', 'Which nodes', 'Sort by'],
  ...['Back', 'Find a node...', 'Hill', 'Hill (contact)', 'Lake <b>side</b>', 'Shed', 'Home'],
  ...['Walk to Hill', 'Walk to Hill (contact)', 'Walk to Lake <b>side</b>', 'Walk to Shed'],
]);

function controls(root: HTMLElement): string[] {
  const found = root.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, [role="button"], [role="menuitem"], [role="tab"]'
  );
  return (
    [...found]
      .filter(
        (el) => !el.closest('[data-testid="lan-packet-row"], [data-testid="packet-types-legend"]')
      )
      .filter((el) => !el.closest('[data-testid^="packet-types-filter-"]'))
      // 256 cells, which only choose what the list under them shows.
      .filter((el) => !el.closest('[data-testid="viewpoint-prefix-matrix"]'))
      .filter((el) => !el.textContent?.includes(OURS.toUpperCase())) // our own row
      .map(
        (el) =>
          el.getAttribute('aria-label') ??
          (el.closest('label')?.textContent ||
            el.getAttribute('placeholder') ||
            el.textContent ||
            '')
      )
      .map((name) => name.trim())
  );
}

const onBack = () => {};
const pages = {
  feed: () => <PacketsPage tab="feed" onTab={() => {}} channels={[]} contacts={[]} />,
  history: () => <PacketsPage tab="history" onTab={() => {}} channels={[]} contacts={[]} />,
  analyze: () => <PacketsPage tab="analyze" onTab={() => {}} channels={[]} contacts={[]} />,
  'packet-types': () => <MeshHealthView config={null} tab="packet-types" />,
  trends: () => <MeshHealthView config={null} tab="trends" />,
  map: () => (
    <ViewpointMap
      contacts={[contact]}
      config={config}
      home={{ mode: 'auto', lat: null, lon: null, zoom: null }}
      onOpenLinkWalk={() => {}}
    />
  ),
  nodes: () => <ViewpointNodes contacts={[contact]} config={config} onOpenLinkWalk={() => {}} />,
  'link-walk': () => <MeshHealthView config={config} contacts={[contact]} tab="link-walk" />,
  adverts: () => <MeshHealthView config={config} contacts={[contact]} tab="adverts" />,
  clocks: () => <MeshHealthView config={config} contacts={[contact]} tab="clocks" />,
  prefixes: () => <MeshHealthView config={config} contacts={[contact]} tab="prefix-collisions" />,
  relays: () => <MeshHealthView config={config} contacts={[contact]} tab="relay-reception" />,
  link: () => <ViewpointLinkPage a={HILL} b={SELF} {...{ contacts: [contact], config, onBack }} />,
};
type PageName = keyof typeof pages;

const views: [string, Viewpoint][] = [
  ['one observer', { kind: 'observer', key: SHED }],
  ['Merged', { kind: 'merged' }],
];
const supported: PageName[] = [
  ...(['feed', 'history', 'packet-types', 'trends'] as const),
  ...(['map', 'nodes', 'link-walk'] as const),
  ...(['adverts', 'clocks', 'prefixes', 'relays', 'link'] as const),
];

/** Something of the viewpoint is on the page. */
const drawn: Record<PageName, () => Promise<unknown>> = {
  feed: () => screen.findAllByTestId('lan-packet-row'),
  history: () => screen.findAllByTestId('lan-packet-row'),
  analyze: () => screen.findByTestId('own-radio-only'),
  'packet-types': () => screen.findByTestId('packet-types-chart'),
  trends: async () => {
    await screen.findByTestId('packet-types-chart');
    await screen.findAllByRole('img', { name: 'Noise floor' });
    await screen.findByTestId('viewpoint-node-status');
  },
  map: () => screen.findByText(/Links drawn: [12]/),
  nodes: () => screen.findAllByTestId('viewpoint-node'),
  'link-walk': () => screen.findByTestId('viewpoint-walk-list'),
  adverts: () => screen.findByTestId('viewpoint-adverts'),
  clocks: () => screen.findByTestId('viewpoint-clocks'),
  prefixes: () => screen.findByTestId('viewpoint-prefix-matrix'),
  relays: () => screen.findByTestId('viewpoint-relays'),
  link: () => screen.findByText(/^(Nothing was reported|My radio$)/),
};

beforeEach(() => {
  localStorage.clear();
  resetRawPacketStore();
  resetViewpointStore();
  applyViewpointOverview(lanOverview());
  calls = [];
  trafficSays = () => ({});
  advertsSay = {};
  ownLinks = [];
  moreLinks = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input, 'http://app.test/');
      const path = url.pathname.replace(/^\/api/, '');
      calls.push({ method: init?.method ?? 'GET', path, params: url.searchParams });
      return new Response(JSON.stringify(answer(path, url.searchParams)), {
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

describe.each(views)('nothing leaves the app through %s', (_name, view) => {
  it.each(supported)('%s', async (name) => {
    recordRawPacket(ownPacket);
    setViewpoint(view);
    const { container } = render(pages[name]());
    await drawn[name]();
    const undecided = controls(container).filter((control) => !VIEW_ONLY.has(control));
    expect(undecided).toEqual([]);
    const asked = calls.map(({ method, path }) => `${method} ${path}`);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.filter((call) => !READS.some((read) => read.test(call)))).toEqual([]);
  });
});

describe('nothing leaves the app from the LAN Observers page', () => {
  /** What sets an observer up; the rest of the page only shows. */
  const MANAGE = ['Broker', 'Add observer', 'Read Shed', 'Change Shed', 'Remove Shed'];
  const NAVIGATE = ['Attic', 'Shed', 'Off', 'Ourselves', 'Back to the observers', '7d', '3d'];
  const allowed = new Set([...VIEW_ONLY, ...MANAGE, ...NAVIGATE]);

  it.each([
    ['the list', null],
    ['one observer', SHED],
  ])('%s', async (_name, observerKey) => {
    const { container } = render(
      <ConfirmProvider>
        <LanObserversView observerKey={observerKey} contacts={[]} onOpen={() => {}} />
      </ConfirmProvider>
    );
    if (observerKey) {
      await screen.findAllByRole('img', { name: 'Noise floor' });
      await screen.findByRole('img', { name: 'Signal' });
      await screen.findByTestId(/^lan-freq/);
      await screen.findByTestId('packet-types-chart');
      await screen.findByRole('img', { name: 'Dropped per hour, all rules' });
    } else {
      await screen.findAllByRole('img', { name: /packets heard in the last 24 hours/ });
    }
    const undecided = controls(container).filter(
      (control) => !allowed.has(control) && !/^Read (Attic|Off|Ourselves)$/.test(control)
    );
    expect(undecided).toEqual([]);
    const asked = calls.map(({ method, path }) => `${method} ${path}`);
    expect(asked.filter((call) => !READS.some((read) => read.test(call)))).toEqual([]);
  });
});

describe('Packets', () => {
  const lanRows = () => screen.queryAllByTestId('lan-packet-row');
  const ownRows = () => screen.queryAllByText(OURS.toUpperCase());

  it('has no Source of its own any more, and starts at our own radio', async () => {
    recordRawPacket(ownPacket);
    render(pages.feed());
    expect(ownRows()).toHaveLength(1);
    expect(screen.queryByLabelText('Source')).not.toBeInTheDocument();
    expect(calls.filter(({ path }) => path.startsWith('/lan-observers'))).toEqual([]);
  });

  it('keeps Source while viewpoints are off', () => {
    act(() => applyViewpointOverview(lanOverview({ viewpoints: false })));
    render(pages.feed());
    expect(screen.getByLabelText('Source')).toHaveDisplayValue('My radio');
  });

  it.each(['feed', 'history'] as const)('%s: only what one observer reported', async (name) => {
    recordRawPacket(ownPacket);
    setViewpoint({ kind: 'observer', key: ATTIC });
    render(pages[name]());
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    expect(ownRows()).toHaveLength(0);
    expect(within(lanRows()[0]).getByText('Attic')).toBeInTheDocument();
    const asked = calls.find(({ path }) => path === '/lan-observers/packets');
    expect(asked?.params.getAll('observer')).toEqual([ATTIC]);
    expect(calls.some(({ path }) => path === '/packets/history')).toBe(false);
  });

  it('leaves a live report of another observer out', async () => {
    setViewpoint({ kind: 'observer', key: ATTIC });
    render(pages.feed());
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    act(() =>
      emitLanPacketsEvent({
        receptions: [lanPacket(8, ONLY_THEIRS, SHED), lanPacket(9, ONLY_THEIRS, ATTIC)],
        more: 0,
      })
    );
    expect(lanRows()).toHaveLength(2);
  });

  it.each(['feed', 'history'] as const)('%s: Merged shows each packet once', async (name) => {
    recordRawPacket(ownPacket);
    setViewpoint({ kind: 'merged' });
    render(pages[name]());
    // Heard by all three: our own copy stands for it. One only they heard is added.
    await waitFor(() => expect(lanRows()).toHaveLength(1));
    expect(lanRows()[0]).toHaveTextContent(ONLY_THEIRS.toUpperCase());
    expect(ownRows()).toHaveLength(1);
  });

  it('Merged without our own radio has one row with both observers', async () => {
    recordRawPacket(ownPacket);
    act(() => setMergedSource(OWN_SOURCE, false));
    setViewpoint({ kind: 'merged' });
    render(pages.feed());
    await waitFor(() => expect(lanRows()).toHaveLength(2));
    const shared = lanRows().find((row) => row.textContent?.includes(SAME_VIA_TWO.toUpperCase()))!;
    expect(within(shared).getByText('Attic')).toBeInTheDocument();
    expect(within(shared).getByText('Shed')).toBeInTheDocument();
    expect(ownRows()).toHaveLength(0);
  });

  it('Merged with our own radio alone asks no observer, and still exports nothing', async () => {
    act(() => setMergedSource(ATTIC, false));
    act(() => setMergedSource(SHED, false));
    setViewpoint({ kind: 'merged' });
    render(pages.history());
    await waitFor(() => expect(ownRows()).toHaveLength(1));
    expect(calls.some(({ path }) => path.startsWith('/lan-observers/packets'))).toBe(false);
    expect(screen.queryByRole('button', { name: /Export|Select/ })).not.toBeInTheDocument();
  });

  it('offers no copy and no lookup on a packet of our own in Merged', async () => {
    recordRawPacket(ownPacket);
    setViewpoint({ kind: 'merged' });
    render(
      <PacketsPage
        tab="feed"
        onTab={() => {}}
        channels={[]}
        contacts={[]}
        analyzerSites={[{ name: 'Radar', node_url_template: 'https://radar.example/{pubkey}' }]}
      />
    );
    fireEvent.click(ownRows()[0]);
    const dialog = await screen.findByRole('dialog');
    expect(controls(dialog)).toEqual(['Close']);
    expect(await within(dialog).findByText('Also reported by')).toBeInTheDocument();
    expect(calls.some(({ path }) => path === '/packets/who-heard')).toBe(false);
  });

  it('has the notice on Analyze, under the same tabs', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages.analyze());
    await drawn.analyze();
    expect(screen.getByRole('tab', { name: 'Live feed' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('Mesh Health', () => {
  const tiles = () => screen.getByTestId('viewpoint-traffic-tiles');
  const traffic = () => calls.find(({ path }) => path === '/lan-observers/traffic');

  it('counts what one observer heard, without asking for our own', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages['packet-types']());
    await drawn['packet-types']();
    expect(tiles()).toHaveTextContent('2');
    expect(traffic()?.params.getAll('observer')).toEqual([SHED]);
    expect(traffic()?.params.get('extra')).toBe('false');
    expect(calls.some(({ path }) => path === '/packets/type-traffic')).toBe(false);
  });

  it('adds only what our own radio does not have in Merged', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages['packet-types']());
    await drawn['packet-types']();
    expect(traffic()?.params.getAll('observer')).toEqual([ATTIC, SHED]);
    expect(traffic()?.params.get('extra')).toBe('true');
    // Ours first: a packet that arrives in between is not counted twice then.
    const order = calls.map(({ path }) => path);
    expect(order.indexOf('/packets/type-traffic')).toBeLessThan(
      order.indexOf('/lan-observers/traffic')
    );
    expect(tiles()).toHaveTextContent(/Packets\s*2/); // one of ours, one extra
  });

  it('starts at a whole hour, for ours too', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages['packet-types']());
    await drawn['packet-types']();
    const starts = calls
      .filter(({ path }) => path.endsWith('traffic'))
      .map(({ params }) => Number(params.get('start_ts')));
    expect(new Set(starts).size).toBe(1);
    expect(starts[0] % 3600).toBe(0);
  });

  it('offers no longer window than the counts of observers are kept', async () => {
    const windows = () =>
      within(screen.getByRole('group', { name: 'Time window' }))
        .getAllByRole('button')
        .map((option) => option.textContent);
    setViewpoint({ kind: 'merged' });
    render(pages['packet-types']());
    await drawn['packet-types']();
    expect(windows()).toEqual(['6h', '12h', '24h', '48h', '3d', '7d']);
    fireEvent.click(screen.getByRole('button', { name: '7d' }));
    // Shorter than the chosen window now: the longest that is left.
    act(() => applyViewpointOverview(lanOverview({ history_days: 2 })));
    expect(windows()).toEqual(['6h', '12h', '24h', '48h']);
    expect(screen.getByRole('button', { name: '48h' })).toHaveAttribute('aria-pressed', 'true');
    const lastHours = () => {
      const { params } = calls.filter(({ path }) => path === '/lan-observers/traffic').pop()!;
      return Math.floor((Number(params.get('end_ts')) - Number(params.get('start_ts'))) / 3600);
    };
    await waitFor(() => expect(lastHours()).toBe(48));
  });

  it.each(['packet-types', 'trends'] as const)('%s says what the numbers miss', async (page) => {
    const notes = () => screen.queryAllByRole('status').map((note) => note.textContent);
    // From the first hour of the window, as it is once the history is full.
    trafficSays = (start) => ({ counted_from: start });
    setViewpoint({ kind: 'merged' });
    const { unmount } = render(pages[page]());
    await drawn[page]();
    expect(notes()).toEqual([]);
    unmount();
    trafficSays = () => ({ filling: true, counted_from: NOW, unknown: 1234, known_from: NOW });
    render(pages[page]());
    await drawn[page]();
    expect(notes()).toEqual([
      expect.stringMatching(/still being counted/),
      expect.stringMatching(/^The counts of these observers start at/),
      expect.stringMatching(/^1.234 packets from before .* are left out/),
    ]);
  });

  it('shows the notice on every other tab', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(<MeshHealthView config={null} tab="requests" />);
    expect(screen.getByTestId('own-radio-only')).toBeInTheDocument();
    expect(calls).toEqual([]);
    expect(screen.queryByRole('button', { name: /Share/ })).not.toBeInTheDocument();
  });
});

describe('the mesh as seen', () => {
  const rows = () => screen.getAllByTestId('viewpoint-node').map((row) => row.textContent);
  const asked = (path: string) => calls.filter((call) => call.path === path);

  it('lists only what the observer heard, and asks nothing of our own radio', async () => {
    setViewpoint({ kind: 'observer', key: ATTIC });
    render(pages.nodes());
    await drawn.nodes();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatch(/^HillRepeater/);
    expect(asked('/lan-observers/nodes')[0].params.getAll('observer')).toEqual([ATTIC]);
    expect(calls.every(({ path }) => path.startsWith('/lan-observers'))).toBe(true);
  });

  it('puts our own nodes next to theirs in Merged, each once', async () => {
    setViewpoint({ kind: 'merged' });
    const { container } = render(pages.nodes());
    await drawn.nodes();
    expect(rows()).toHaveLength(3); // Hill of all three, Lake of the shed, our own radio
    const hill = rows().find((text) => text?.includes('Hill (contact)'))!;
    expect(hill).toMatch(/My radio.*Attic.*Shed/);
    expect(hill).not.toMatch(/Not in my own data/);
    expect(rows().find((text) => text?.includes('Lake'))).toMatch(/Not in my own data/);
    expect(container.querySelector('b')).toBeNull(); // a name is only text
    fireEvent.change(screen.getByLabelText('Which nodes'), { target: { value: 'extra' } });
    expect(rows()).toHaveLength(1);
  });

  it('leaves our own out of Merged when it does not take part', async () => {
    act(() => setMergedSource(OWN_SOURCE, false));
    setViewpoint({ kind: 'merged' });
    render(pages.map());
    await drawn.map();
    expect(screen.getByTestId('viewpoint-map-counts')).toHaveTextContent('Nodes: 2');
    expect(asked('/links')).toEqual([]);
  });

  it('draws a link only between nodes it knows for sure', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages.map());
    // b1 to c4. The shed has no position, and 77 is nobody known.
    expect(await screen.findByText(/Links drawn: 1$/)).toBeInTheDocument();
    expect(screen.getByText(/fits no relay or more than one: 1$/)).toBeInTheDocument();
  });

  it('does not call a link of ours extra because an end has no position with us', async () => {
    // Our own link log has it; only the map of our own radio leaves it out.
    ownLinks = [{ a: HILL, b: LAKE, last_seen: NOW - 30 }];
    setViewpoint({ kind: 'merged' });
    const whose = (end: string) => ({ b1: HILL, c4: LAKE })[end] ?? null;
    const { result } = renderHook(() => useViewpointLinks(24, whose));
    await waitFor(() => expect(result.current.links).toHaveLength(2));
    expect(result.current.links.every(({ own }) => own)).toBe(true);
  });

  it('starts Link walk at the observer', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages['link-walk']());
    const list = await screen.findByTestId('viewpoint-walk-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(1);
    expect(list).toHaveTextContent('Lake <b>side</b>+6.5 dB');
    expect(asked('/lan-observers/links')[0].params.get('node')).toBe(SHED);
    expect(calls.some(({ path }) => path.startsWith('/links/'))).toBe(false);
  });

  it('says when there are more links than one answer has', async () => {
    moreLinks = true;
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages['link-walk']());
    expect(await screen.findByText(/There is more than fits here/)).toBeInTheDocument();
  });

  it('keeps the way back over a refresh, and asks again', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages['link-walk']());
    fireEvent.click(await screen.findByRole('button', { name: 'Lake <b>side</b>' }));
    await screen.findByText(/Observed links of Lake/);
    const before = asked('/lan-observers/links').length;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(asked('/lan-observers/links').length).toBeGreaterThan(before));
    expect(screen.getByText(/Observed links of Lake/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText(/Observed links of Shed/)).toBeInTheDocument();
  });

  it('asks our own radio for the same days as the observers', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages['link-walk']());
    await drawn['link-walk']();
    expect(asked(`/links/${SELF}`)[0].params.get('days')).toBe('7');
  });

  it('does not ask our own radio about an observer while its own key is not known', async () => {
    setViewpoint({ kind: 'merged' });
    render(<MeshHealthView config={null} contacts={[contact]} tab="link-walk" />);
    await screen.findByTestId('viewpoint-walk-list');
    expect(asked('/lan-observers/links')[0].params.get('node')).toBe(ATTIC);
    expect(calls.some(({ path }) => path.startsWith('/links/'))).toBe(false);
  });
});

describe('the lists of Mesh Health', () => {
  const asked = (path: string) => calls.filter((call) => call.path === path);
  const lines = (id: string) =>
    within(screen.getByTestId(id))
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent);

  it.each(['adverts', 'clocks', 'prefixes', 'relays'] as const)(
    '%s of one observer asks nothing of our own radio',
    async (page) => {
      setViewpoint({ kind: 'observer', key: SHED });
      const { container } = render(pages[page]());
      await drawn[page]();
      expect(calls.every(({ path }) => path.startsWith('/lan-observers'))).toBe(true);
      expect(new Set(calls.flatMap(({ params }) => params.getAll('observer')))).toEqual(
        new Set([SHED])
      );
      expect(container.querySelector('b')).toBeNull(); // a name is only text
    }
  );

  it('adverts: ours and theirs added up in Merged, ours asked first', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages.adverts());
    await drawn.adverts();
    await waitFor(() => expect(lines('viewpoint-adverts')[0]).toMatch(/^Lake <b>side<\/b>HIGH909/));
    // Two of ours and two that only they have, one of those heard directly.
    expect(lines('viewpoint-adverts')[1]).toMatch(/^Hill \(contact\)MEDIUM3140/);
    expect(lines('viewpoint-adverts')[1]).toMatch(/My radio, Attic$/);
    expect(asked('/lan-observers/adverts')[0].params.get('extra')).toBe('true');
    const order = calls.map(({ path }) => path);
    expect(order.indexOf('/packets/mesh-health')).toBeLessThan(
      order.indexOf('/lan-observers/adverts')
    );
  });

  it('adverts: says what the numbers miss', async () => {
    advertsSay = { since: NOW, unknown: 12, more: true, filling: true };
    setViewpoint({ kind: 'merged' });
    render(pages.adverts());
    await drawn.adverts();
    expect(screen.getAllByRole('status').map((note) => note.textContent)).toEqual([
      expect.stringMatching(/still being counted/),
      expect.stringMatching(/^Observers' packets are here from/),
      expect.stringMatching(/heard them too: 12$/),
      expect.stringMatching(/more nodes than fit/),
    ]);
  });

  it('clocks: our own reading before that of an observer, and no way to set one', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages.clocks());
    await drawn.clocks();
    expect(lines('viewpoint-clocks')).toEqual([
      expect.stringMatching(/^Lake <b>side<\/b>Repeater2h.* behind.*Shed$/),
      expect.stringMatching(/^Hill.*ahead.*My radio$/),
    ]);
    expect(screen.queryByRole('button', { name: /Sync/ })).not.toBeInTheDocument();
  });

  it('relay reception: a row per relay and per radio', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages.relays());
    await drawn.relays();
    const rows = lines('viewpoint-relays');
    expect(rows[0]).toMatch(/^Hill \(contact\)My radio7/);
    expect(rows.slice(1).map((row) => row?.split('Shed')[0])).toEqual([
      ...['Hill (contact)', 'Lake <b>side</b>', '77', '(the sender itself)'],
    ]);
    expect(lines('viewpoint-relay-packets')[0]).toMatch(
      /Lake <b>side<\/b>, heard by Shed · SNR 6.5 dB77, heard by Shed\+1 more$/
    );
  });

  it('offers no longer window than observers are kept', async () => {
    act(() => applyViewpointOverview(lanOverview({ history_days: 2 })));
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages.adverts());
    await drawn.adverts();
    expect(
      within(screen.getByRole('group', { name: 'Time window' }))
        .getAllByRole('button')
        .map((option) => option.textContent)
    ).toEqual(['6h', '12h', '24h', '48h']);
  });
});

describe('the page of one link', () => {
  const asked = (path: string) => calls.filter((call) => call.path === path);

  it('opens from Link walk, shows what was reported, and goes back', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages['link-walk']());
    fireEvent.click(await screen.findByRole('button', { name: 'Open link' }));
    const page = await screen.findByTestId('viewpoint-link');
    expect(await within(page).findByTestId('viewpoint-link-tiles')).toHaveTextContent(/Reports3/);
    const { params } = asked('/lan-observers/link')[0];
    expect([params.get('a'), params.get('b')]).toEqual([SHED, LAKE]);
    // What went over the link of Hill and Lake is not about this one.
    expect(within(page).getByText(/fits another node too.*: 4$/)).toBeInTheDocument();
    expect(within(page).getByTestId('viewpoint-link-packets')).toHaveTextContent(
      'Lake <b>side</b> → Shed'
    );
    expect(within(page).getByText('SNR as received at Shed')).toBeInTheDocument();
    const undecided = controls(page).filter((control) => !VIEW_ONLY.has(control));
    expect(undecided).toEqual([]);
    expect(calls.every(({ path }) => /^\/(lan-observers|event-marks)/.test(path))).toBe(true);
    fireEvent.click(within(page).getByRole('button', { name: 'Back' }));
    expect(await screen.findByTestId('viewpoint-walk-list')).toBeInTheDocument();
  });

  it('does not turn into another link when the viewpoint starts elsewhere', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages['link-walk']());
    fireEvent.click(await screen.findByRole('button', { name: 'Open link' }));
    await screen.findByTestId('viewpoint-link-tiles');
    act(() => setViewpoint({ kind: 'observer', key: ATTIC }));
    expect(await screen.findByTestId('viewpoint-walk-list')).toBeInTheDocument();
    expect(screen.getByText(/Observed links of Attic/)).toBeInTheDocument();
    act(() => setViewpoint({ kind: 'observer', key: SHED }));
    expect(await screen.findByText(/Observed links of Shed/)).toBeInTheDocument();
    for (const { params } of asked('/lan-observers/link')) {
      expect([params.get('a'), params.get('b')]).toEqual([SHED, LAKE]);
    }
  });

  it('draws our own events on its graphs, and makes none from them', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(pages['link-walk']());
    fireEvent.click(await screen.findByRole('button', { name: 'Open link' }));
    await screen.findByText('SNR as received at Shed');
    const flags = await screen.findAllByRole('button', { name: 'Event marks (off)' });
    expect(flags).toHaveLength(2); // packets per hour, and the signal
    for (const flag of flags) {
      fireEvent.click(flag);
      const menu = await screen.findByTestId('event-marks-menu');
      expect(
        within(menu).getByRole('switch', { name: 'Show marks on this graph' })
      ).toBeInTheDocument();
      expect(menu).not.toHaveTextContent('Mark this moment');
      fireEvent.click(flag);
      await waitFor(() => expect(screen.queryByTestId('event-marks-menu')).toBeNull());
    }
  });

  it('never asks our own data about a node that only an observer heard', async () => {
    setViewpoint({ kind: 'merged' });
    render(<ViewpointLinkPage a={HILL} b={LAKE} {...{ contacts: [contact], config, onBack }} />);
    await screen.findByTestId('viewpoint-link-tiles');
    expect(calls.filter(({ path }) => path.startsWith('/links'))).toEqual([]);
  });

  it('puts our own packets next to theirs, a line each', async () => {
    setViewpoint({ kind: 'merged' });
    render(pages.link());
    expect(await screen.findByTestId('viewpoint-link-tiles')).toHaveTextContent(
      'my radio: 5 packets'
    );
    expect(screen.getByText('SNR as received at My radio')).toBeInTheDocument();
  });

  it('has the notice when an end is only the start of a key', () => {
    setViewpoint({ kind: 'merged' });
    render(<ViewpointLinkPage a="b1" b={SELF} {...{ contacts: [contact], config, onBack }} />);
    expect(screen.getByTestId('own-radio-only')).toBeInTheDocument();
    expect(calls).toEqual([]);
  });
});

describe('a node only an observer heard, after "Back to My radio"', () => {
  // Every conversation the page asked to open: what the address and a reload get.
  let opened: Conversation[];

  function App({ start }: { start: Conversation }) {
    const [active, setActive] = useState(start);
    const props = {
      activeConversation: active,
      contacts: [contact],
      channels: [],
      config,
      onSelectConversation: (next: Conversation) => {
        opened.push(next);
        setActive(next);
      },
    } as unknown as ComponentProps<typeof ConversationPane>;
    return <ConversationPane {...props} />;
  }

  beforeEach(() => {
    opened = [];
    setViewpoint({ kind: 'merged' });
  });

  async function backToOwn() {
    await screen.findByText(/Observed links of Lake/);
    act(() => setViewpoint({ kind: 'own' }));
    await screen.findByTestId('link-walk');
    await waitFor(() => expect(calls[calls.length - 1]?.path).toMatch(/^\/links\//));
    // Our own page starts at our own radio and never hears of the other one.
    expect(calls.filter(({ path }) => path.includes(LAKE))).toEqual([]);
    expect(JSON.stringify(opened)).not.toContain(LAKE);
    expect(JSON.stringify({ ...localStorage })).not.toContain(LAKE);
    expect(document.body.textContent).not.toMatch(/Lake|c4c4c4/);
    // Nor does the next look through an observer start there.
    act(() => setViewpoint({ kind: 'observer', key: SHED }));
    expect(await screen.findByText(/Observed links of Shed/)).toBeInTheDocument();
  }

  it('is gone when it was walked to', async () => {
    render(<App start={{ type: 'mesh-health', id: 'link-walk', name: 'Mesh Health' }} />);
    const find = await screen.findByLabelText('Find a node...', {}, { timeout: 5000 });
    fireEvent.change(find, { target: { value: 'Lake' } });
    fireEvent.click(await screen.findByRole('button', { name: /^Lake/ }));
    await backToOwn();
  });

  it('is gone when the page of its link was open', async () => {
    setViewpoint({ kind: 'observer', key: SHED });
    render(<App start={{ type: 'mesh-health', id: 'link-walk', name: 'Mesh Health' }} />);
    const open = await screen.findByRole('button', { name: 'Open link' }, { timeout: 5000 });
    fireEvent.click(open);
    await screen.findByTestId('viewpoint-link-tiles');
    act(() => setViewpoint({ kind: 'own' }));
    await screen.findByTestId('link-walk');
    expect(JSON.stringify(opened)).not.toContain(LAKE);
    expect(JSON.stringify({ ...localStorage })).not.toContain(LAKE);
    expect(document.body.textContent).not.toMatch(/Lake|c4c4c4/);
    expect(calls.filter(({ path }) => path.includes(LAKE))).toEqual([]);
  });

  it('is gone when it was opened from the node list', async () => {
    render(<App start={{ type: 'contacts', id: 'contacts', name: 'Contacts' }} />);
    await screen.findAllByTestId('viewpoint-node', {}, { timeout: 5000 });
    const lake = screen.getAllByTestId('viewpoint-node').find((r) => /Lake/.test(r.textContent!))!;
    fireEvent.click(within(lake).getByRole('button', { name: 'Show links' }));
    await backToOwn();
  });
});
