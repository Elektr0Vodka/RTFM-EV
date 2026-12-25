import { describe, expect, it } from 'vitest';

import type { LanTrafficCell } from '../types';
import { NOTHING_HIDDEN, type PacketTypeTrafficReport } from '../utils/packetTypeTraffic';
import { packetIdentity } from '../utils/packetIdentity';
import {
  combineTraffic,
  countPackets,
  hourlyBucket,
  trafficSince,
  viewpointBuckets,
  viewpointValues,
} from '../utils/viewpointTraffic';
import { lanTraffic } from './viewpointFixtures';

const kind = { payload_type: 'ACK', route_type: 'Flood', hash_size: 1 };
const lanCell = (bucket: number, packets: number): LanTrafficCell => ({
  data_source: 'lan_observer',
  bucket,
  packets,
  ...kind,
});

// Half-hour buckets, as the server gives for a day.
const own: PacketTypeTrafficReport = {
  start_ts: 7200,
  end_ts: 7200 + 4 * 3600,
  bucket_seconds: 1800,
  bucket_count: 8,
  total_packets: 6,
  cells: [
    { bucket: 0, count: 1, ...kind },
    { bucket: 1, count: 2, ...kind },
    { bucket: 7, count: 3, ...kind },
  ],
};

describe('combineTraffic', () => {
  it('adds the extra to our own report, in the wider buckets', () => {
    const extra = lanTraffic({ total_packets: 5, cells: [lanCell(0, 4), lanCell(2, 1)] });
    const merged = combineTraffic(own, extra);
    expect(merged).toMatchObject({ total_packets: 11, own_packets: 6 });
    expect(viewpointBuckets(merged, 'type', NOTHING_HIDDEN)).toEqual([
      { ts: 7200, counts: { ACK: 7 } },
      { ts: 10800, counts: {} },
      { ts: 14400, counts: { ACK: 1 } },
      { ts: 18000, counts: { ACK: 3 } },
    ]);
    expect(viewpointValues(merged, 'route')).toEqual([{ value: 'Flood', total: 11 }]);
    expect(countPackets(trafficSince(merged, 14400))).toBe(4);
  });

  it('is LAN data as a whole, our own part included', () => {
    const merged = combineTraffic(own, lanTraffic());
    expect(merged.data_source).toBe('lan_observer');
    expect(merged.cells.every((cell) => cell.data_source === 'lan_observer')).toBe(true);
  });

  it('leaves observers alone without our own radio', () => {
    const lan = lanTraffic({ total_packets: 4, cells: [lanCell(0, 4)] });
    expect(combineTraffic(null, lan)).toEqual({ ...lan, own_packets: null });
  });

  it('does not fit where a report of our own radio is expected', () => {
    // @ts-expect-error a share or an export of our own report takes no LAN series
    const report: PacketTypeTrafficReport = combineTraffic(own, lanTraffic());
    expect(report).toBeDefined();
  });
});

it.each([
  [6, 1],
  [24, 1],
  [72, 2],
  [168, 3],
  [720, 12],
])('a window of %i hours has buckets of %i hours', (window, bucket) => {
  expect(hourlyBucket(window * 3600)).toBe(bucket * 3600);
});

describe('packetIdentity', () => {
  it('is the same for a copy over another path, and for another hash size', () => {
    expect(packetIdentity('1501B1C3AA')).toBe(packetIdentity('1500c3aa'));
    expect(packetIdentity('1541b1b2c3aa')).toBe(packetIdentity('1500c3aa'));
    // With transport codes, and direct instead of flood.
    expect(packetIdentity('1401020304' + '01b1c3aa')).toBe(packetIdentity('1600c3aa'));
  });

  it('differs per type and payload, and per step of a trace', () => {
    expect(packetIdentity('0d00c3aa')).not.toBe(packetIdentity('1500c3aa'));
    expect(packetIdentity('1500c3ab')).not.toBe(packetIdentity('1500c3aa'));
    expect(packetIdentity('2601b1c3aa')).not.toBe(packetIdentity('2600c3aa'));
  });

  it.each(['', '15', '1501b1', '15zz'])('has none for %o', (frame) => {
    expect(packetIdentity(frame)).toBeNull();
  });
});
