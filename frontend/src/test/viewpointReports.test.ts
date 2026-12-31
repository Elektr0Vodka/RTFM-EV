/** The lists of Mesh Health and the page of one link in a viewpoint: the sums behind them. */
import { describe, expect, it } from 'vitest';

import type { ClockReportNode } from '../components/MeshClocksPanel';
import type { MeshHealthContact } from '../components/MeshAdvertsPanel';
import type { RelaySummary } from '../components/MeshRelayReceptionPanel';
import type { LanAdvertCount, LanLinkReport, LanRelay } from '../types';
import { endResolver, mergeNodes } from '../utils/viewpointMesh';
import {
  linkTotals,
  linkTraffic,
  mergeAdverts,
  onLink,
  prefixUse,
  relayRows,
  viewpointClocks,
} from '../utils/viewpointReports';
import { ATTIC, SHED, lanLink, lanNode } from './viewpointFixtures';

const HILL = 'b1'.repeat(32);
const LAKE = 'c4'.repeat(32);
const LAN = { data_source: 'lan_observer' } as const;

const advert = (node_key: string, changes: Partial<LanAdvertCount> = {}): LanAdvertCount => ({
  ...LAN,
  node_key,
  observers: [ATTIC],
  adverts: 3,
  direct: 1,
  first_seen: 10,
  last_seen: 20,
  hops: 2,
  hash_size: 1,
  ...changes,
});
const ours = (public_key: string, changes: Partial<MeshHealthContact> = {}): MeshHealthContact => ({
  public_key,
  name: 'x',
  advert_count: 8,
  direct_count: 0,
  flood_count: 8,
  first_seen: 1,
  last_seen: 30,
  lat: null,
  lon: null,
  min_path_len: 3,
  hash_mode: null,
  ...changes,
});

describe('adverts', () => {
  it('adds ours and what only the observers have, and judges the sum', () => {
    const rows = mergeAdverts([advert(HILL), advert(LAKE)], [ours(HILL.toUpperCase())]);
    expect(rows.find(({ node_key }) => node_key === HILL)).toMatchObject({
      ...{ adverts: 11, direct: 1, flood: 10, hops: 2, hash_size: 1, last_seen: 30 },
      ...{ own: true, level: 'high', observers: [ATTIC] },
    });
    expect(rows.find(({ node_key }) => node_key === LAKE)).toMatchObject({
      ...{ flood: 2, own: false, level: null },
    });
  });

  it('names who heard a node of ours of which they have nothing extra', () => {
    const also = [HILL, LAKE].map((node_key) => ({ ...LAN, node_key, observers: [SHED] }));
    const rows = mergeAdverts([], [ours(HILL)], also);
    expect(rows).toHaveLength(1); // Lake is not in our own list: nothing to count, no row
    expect(rows[0]).toMatchObject({ observers: [SHED], adverts: 8, own: true });
  });

  it('does not take an unknown distance of ours for a direct one', () => {
    expect(mergeAdverts([], [ours(HILL, { min_path_len: null })])[0].hops).toBeNull();
    expect(mergeAdverts([], [ours(HILL, { flood_count: 3 })])[0].level).toBe('medium');
  });
});

describe('clocks', () => {
  const clocks = (...args: Parameters<typeof viewpointClocks>) =>
    new Map(viewpointClocks(...args).map((clock) => [clock.node_key, clock]));

  it('takes the newest advert, and our own reading before it', () => {
    const nodes = mergeNodes(
      [
        lanNode(HILL, { advert_at: 100, clock_offset: -900, last_seen: 1000 }),
        lanNode(HILL, { observer: SHED, advert_at: 200, clock_offset: -800, last_seen: 1000 }),
        lanNode(LAKE, { clock_offset: 30, last_seen: 1000 }),
      ],
      []
    );
    const found = clocks(nodes, [], 500);
    expect(found.get(HILL)).toMatchObject({ offset: -800, state: 'behind', observer: SHED });
    expect(found.get(LAKE)).toMatchObject({ state: 'in_sync', never_set: false });
    const own = { offset_seconds: 500, state: 'ahead', name: null, type: 2 };
    const merged = clocks(
      nodes,
      [{ ...own, public_key: HILL, last_advert: 9, clock_never_set: false } as ClockReportNode],
      500
    );
    expect(merged.get(HILL)).toMatchObject({ offset: 500, name: 'Hill', observer: null });
    expect(clocks(nodes, [], 1001).size).toBe(0);
  });

  it('knows a clock that was never set', () => {
    const at = 1715770351 + 60;
    const node = lanNode(HILL, { advert_at: at, clock_offset: at - 1800000000 });
    expect(clocks(mergeNodes([node], []), [], 0).get(HILL)?.never_set).toBe(true);
  });
});

describe('prefix collisions', () => {
  const at = (key: string, lat: number | null) => lanNode(key, { lat, lon: lat && 5 });

  it('groups per width and says how far apart they are', () => {
    const [x, y, z] = ['b1aa', 'b1bb', 'b1bb'].map((start, i) => start + `${i}0`.repeat(30));
    const nodes = mergeNodes([at(x, 52), at(y, 52.1), at(z, null)], []);
    const one = prefixUse(nodes, 1);
    expect(one).toMatchObject({ distinct: 1, colliding_nodes: 3 });
    expect(one.matrix[0xb1]).toBe(3);
    expect(one.groups[0]).toMatchObject({ prefix: 'b1', assessment: 'local' });
    expect(one.groups[0].max_distance_km).toBeCloseTo(11.1, 1);
    const two = prefixUse(nodes, 2);
    expect(two.groups.map(({ prefix }) => prefix)).toEqual(['b1bb']);
    expect(two.groups[0].assessment).toBe('unknown');
    expect(prefixUse(mergeNodes([at(x, 52), at(y, 40)], []), 1).groups[0].assessment).toBe(
      'regional'
    );
  });
});

const resolve = endResolver(mergeNodes([lanNode(HILL), lanNode(LAKE)], []));

describe('relays', () => {
  const relay = (relay_id: string | null, changes: Partial<LanRelay> = {}): LanRelay => ({
    ...LAN,
    observer: ATTIC,
    relay_id,
    ...{ receptions: 2, packets: 2, first_arrivals: 1, only_way: 1 },
    ...{ measured: 2, best_snr: 4, avg_snr: 3, best_rssi: -90, frequency: null, last_seen: 10 },
    ...changes,
  });

  it('puts the widths of one relay together, per observer', () => {
    const rows = relayRows(
      [
        relay('b1'),
        relay('b1b1', { receptions: 1, measured: 1, avg_snr: 9, best_snr: 9, last_seen: 12 }),
        relay('b1', { observer: SHED }),
        relay('77', { avg_snr: null, best_snr: null, measured: 0 }),
        relay(null),
      ],
      [{ resolved_pubkey: HILL, last_hop_hex: 'b1', unique_packets: 5 } as RelaySummary],
      resolve
    );
    expect(rows.map(({ observer, relay: id }) => [observer, id])).toEqual([
      ...[
        [null, HILL],
        [ATTIC, HILL],
        [SHED, HILL],
      ],
      ...[
        [ATTIC, '77'],
        [ATTIC, null],
      ],
    ]);
    expect(rows[0].only_way).toBe(5);
    expect(rows[1]).toMatchObject({ receptions: 3, avg_snr: 5, best_snr: 9, last_seen: 12 });
  });
});

describe('one link', () => {
  const packet = (hash: string, changes: Partial<LanLinkReport> = {}): LanLinkReport => ({
    ...LAN,
    ...{ observer: ATTIC, hash, payload_type: 'ACK', kind: 'path', from_id: 'b1', to_id: 'c4' },
    ...{ snr: null, rssi: null, received_at: 7300 },
    ...changes,
  });

  it('counts only what is about these two nodes for sure', () => {
    const both = [lanLink('b1', 'c4'), lanLink(LAKE, 'b1b1'), lanLink('b1', 'c5', { reports: 7 })];
    const { found, unsure } = onLink(both, HILL, LAKE, resolve);
    expect([found.length, unsure]).toEqual([2, 7]);
    expect(onLink([packet('x', { to_id: 'c5' })], HILL, LAKE, resolve).unsure).toBe(1);
    const twins = endResolver(
      mergeNodes([lanNode(HILL), lanNode(LAKE), lanNode('b1' + '00'.repeat(31))], [])
    );
    expect(onLink(both, HILL, LAKE, twins).found).toEqual([both[1]]);
  });

  it('adds up the totals of paths with other widths', () => {
    const now = Math.floor(Date.now() / 1000);
    const rows = linkTotals(
      [
        lanLink('b1', 'c4', { reports: 2, first_seen: 5, last_seen: now - 9 }),
        lanLink('b1b1', 'c4c4', { reports: 3, first_seen: 9, last_seen: now, snr: 4 }),
        lanLink('c4', 'b1'),
      ],
      resolve
    );
    expect(rows).toHaveLength(2);
    const both = { from_id: HILL, to_id: LAKE, reports: 5, snr: 4, first_seen: 5, last_seen: now };
    expect(rows[0]).toMatchObject(both);
  });

  it('counts a packet once per observer, in the hour it was first there', () => {
    const buckets = linkTraffic(
      [
        packet('x', { received_at: 10900 }),
        packet('x'),
        packet('x', { observer: SHED }),
        packet('y'),
      ],
      [{ bucket: 7200, payload_type: 'ACK', count: 4 }],
      7250,
      11000
    );
    expect(buckets).toEqual([
      { ts: 7200, counts: { [ATTIC]: 2, [SHED]: 1, own: 4 } },
      { ts: 10800, counts: {} },
    ]);
  });
});
