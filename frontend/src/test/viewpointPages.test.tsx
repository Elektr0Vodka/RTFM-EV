/**
 * The supported pages through an observer and in Merged. What an observer reported may
 * not leave the app, so on each of them: no share, export, copy or lookup control, no
 * control nobody decided about, and no request but the ones that read.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { LanObserversView } from '../components/lanObservers/LanObserversView';
import { MeshHealthView } from '../components/MeshHealthView';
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
import type { LanPacket, LanTraffic, LanTrafficCell, RawPacket } from '../types';
import { emitLanPacketsEvent } from '../utils/lanObserverEvents';
import { ATTIC, SHED, lanOverview, lanTraffic } from './viewpointFixtures';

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
let trafficSays: (start: number) => Partial<LanTraffic> = () => ({});

function answer(path: string, params: URLSearchParams): unknown {
  if (path === '/lan-observers') return lanOverview();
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
  /^GET \/lan-observers\/traffic$/,
  /^GET \/lan-observers\/observers\/[0-9a-f]{64}\/history$/,
  /^POST \/lan-observers\/lookup$/,
  /^POST \/packets\/known$/,
  /^GET \/packets\/history$/,
  /^GET \/packets\/type-traffic$/,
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
  // Draws our own events on the chart; nothing of the chart goes along.
  'Event marks (off)',
  'Back to My radio',
]);

function controls(root: HTMLElement): string[] {
  const found = root.querySelectorAll<HTMLElement>(
    'button, a[href], input, select, textarea, [role="button"], [role="menuitem"], [role="tab"]'
  );
  return [...found]
    .filter(
      (el) => !el.closest('[data-testid="lan-packet-row"], [data-testid="packet-types-legend"]')
    )
    .filter((el) => !el.closest('[data-testid^="packet-types-filter-"]'))
    .filter((el) => !el.textContent?.includes(OURS.toUpperCase())) // our own row
    .map(
      (el) =>
        el.getAttribute('aria-label') ??
        (el.closest('label')?.textContent || el.getAttribute('placeholder') || el.textContent || '')
    )
    .map((name) => name.trim());
}

const pages = {
  feed: () => <PacketsPage tab="feed" onTab={() => {}} channels={[]} contacts={[]} />,
  history: () => <PacketsPage tab="history" onTab={() => {}} channels={[]} contacts={[]} />,
  analyze: () => <PacketsPage tab="analyze" onTab={() => {}} channels={[]} contacts={[]} />,
  'packet-types': () => <MeshHealthView config={null} tab="packet-types" />,
  trends: () => <MeshHealthView config={null} tab="trends" />,
};
type PageName = keyof typeof pages;

const views: [string, Viewpoint][] = [
  ['one observer', { kind: 'observer', key: SHED }],
  ['Merged', { kind: 'merged' }],
];
const supported: PageName[] = ['feed', 'history', 'packet-types', 'trends'];

/** Something of the viewpoint is on the page. */
const drawn: Record<PageName, () => Promise<unknown>> = {
  feed: () => screen.findAllByTestId('lan-packet-row'),
  history: () => screen.findAllByTestId('lan-packet-row'),
  analyze: () => screen.findByTestId('own-radio-only'),
  'packet-types': () => screen.findByTestId('packet-types-chart'),
  trends: async () => {
    await screen.findByTestId('packet-types-chart');
    await screen.findAllByRole('img', { name: 'Noise floor' });
  },
};

beforeEach(() => {
  localStorage.clear();
  resetRawPacketStore();
  resetViewpointStore();
  applyViewpointOverview(lanOverview());
  calls = [];
  trafficSays = () => ({});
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
        <LanObserversView observerKey={observerKey} onOpen={() => {}} />
      </ConfirmProvider>
    );
    if (observerKey) {
      await screen.findAllByRole('img', { name: 'Noise floor' });
      await screen.findByRole('img', { name: 'Signal' });
      await screen.findByTestId('packet-types-chart');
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
    render(<MeshHealthView config={null} tab="adverts" />);
    expect(screen.getByTestId('own-radio-only')).toBeInTheDocument();
    expect(calls).toEqual([]);
    expect(screen.queryByRole('button', { name: /Share/ })).not.toBeInTheDocument();
  });
});
