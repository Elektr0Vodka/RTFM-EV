import { describe, expect, it } from 'vitest';

import type { LanPacket, LanStatusSample } from '../types';
import {
  heardSignals,
  median,
  noiseByHour,
  packetsPerHour,
  periodsFor,
  radioFaults,
} from '../utils/lanObserverStats';
import { ATTIC, lanTraffic } from './viewpointFixtures';

const cell = (bucket: number, packets: number, payload_type = 'ACK') => ({
  data_source: 'lan_observer' as const,
  bucket,
  packets,
  payload_type,
  route_type: 'Flood',
  hash_size: 1,
});

describe('packetsPerHour', () => {
  it('adds the kinds up and keeps an hour without packets', () => {
    const traffic = lanTraffic({ cells: [cell(0, 2), cell(0, 3, 'ADVERT'), cell(3, 1)] });
    expect(packetsPerHour(traffic)).toEqual([5, 0, 0, 1]);
  });
});

describe('heardSignals', () => {
  const packet = (changes: Partial<LanPacket>): LanPacket => ({
    data_source: 'lan_observer',
    id: 1,
    public_key: ATTIC,
    hash: '11'.repeat(32),
    direction: 'rx',
    data: '0d01b1c3112233',
    snr: 5,
    rssi: -90,
    score: null,
    freq_error: null,
    received_at: 1,
    reported_at: null,
    ...changes,
  });

  it('leaves out what it sent and what has no signal', () => {
    const packets = [
      packet({}),
      packet({ direction: 'tx' }),
      packet({ snr: null }),
      packet({ rssi: null }),
      packet({ snr: 0, rssi: -120 }),
    ];
    expect(heardSignals(packets)).toEqual([
      { snr: 5, rssi: -90 },
      { snr: 0, rssi: -120 },
    ]);
  });
});

describe('median', () => {
  it.each([
    [[3, 1, 2], 2],
    [[4, 1, 2, 3], 2.5],
    [[], null],
  ])('of %j is %s', (values, expected) => {
    expect(median(values)).toBe(expected);
  });
});

describe('noiseByHour', () => {
  const at = (day: number, hour: number, noise: number | null): LanStatusSample => ({
    data_source: 'lan_observer',
    received_at: new Date(2026, 11, day, hour, 10).getTime() / 1000,
    battery_mv: null,
    noise_floor: noise,
    tx_air_secs: null,
    rx_air_secs: null,
  });

  it('averages per hour of each day, newest day last, and leaves gaps empty', () => {
    const { days, low, high } = noiseByHour([
      at(1, 5, -110),
      at(1, 5, -100),
      at(3, 23, -90),
      at(3, 22, null),
    ]);
    expect(days).toHaveLength(2);
    expect(days[0].hours).toHaveLength(24);
    expect(days[0].hours[5]).toBe(-105);
    expect(days[0].hours[6]).toBeNull();
    expect(days[1].hours[23]).toBe(-90);
    expect(days[1].hours[22]).toBeNull();
    expect([low, high]).toEqual([-105, -90]);
  });

  it('has no days without a noise floor', () => {
    expect(noiseByHour([at(1, 5, null)]).days).toEqual([]);
  });
});

describe('periodsFor', () => {
  it.each([
    [1, [1]],
    [2, [1, 2]],
    [7, [1, 3, 7]],
    [10, [1, 3, 7, 10]],
    [90, [1, 3, 7, 30, 90]],
  ])('%s days of history', (days, expected) => {
    expect(periodsFor(days)).toEqual(expected);
  });
});

describe('radioFaults', () => {
  it('names the bits the firmware sets, and keeps the others apart', () => {
    expect(radioFaults(0)).toEqual({ known: [], unknown: 0, count: 0 });
    expect(radioFaults(1 | 8)).toEqual({ known: ['queue_full', 'watchdog'], unknown: 0, count: 2 });
    expect(radioFaults(2 | 4 | 64)).toEqual({ known: ['cad', 'start_rx'], unknown: 64, count: 3 });
    expect(radioFaults(16)).toEqual({ known: [], unknown: 16, count: 1 });
  });
});
