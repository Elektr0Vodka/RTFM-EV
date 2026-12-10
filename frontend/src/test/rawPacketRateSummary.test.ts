import { describe, expect, it } from 'vitest';

import {
  buildRawPacketRateSummary,
  buildRawPacketStatsSnapshot,
  type RawPacketStatsObservation,
  type RawPacketStatsSessionState,
} from '../utils/rawPacketStats';

function session(timestamps: number[]): RawPacketStatsSessionState {
  return {
    sessionStartedAt: 1700000000000,
    totalObservedPackets: timestamps.length,
    trimmedObservationCount: 0,
    observations: timestamps.map((timestamp, i): RawPacketStatsObservation => ({
      observationKey: `k-${i}`,
      timestamp,
      payloadType: i % 2 ? 'GroupText' : 'Advert',
      routeType: 'Flood',
      decrypted: false,
      rssi: -80,
      snr: 5,
      sourceKey: null,
      sourceLabel: null,
      pathTokenCount: i % 4,
      pathSignature: null,
    })),
  };
}

describe('buildRawPacketRateSummary', () => {
  it('matches the full snapshot count, rate and bin totals', () => {
    const nowSec = 1700010000;
    // Unordered timestamps, some outside every window, some in the future.
    let seed = 7;
    const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const timestamps = Array.from({ length: 3000 }, () => nowSec - Math.floor(rand() * 2400) + 5);
    const s = session(timestamps);
    for (const window of ['1m', '5m', '10m', '30m'] as const) {
      const full = buildRawPacketStatsSnapshot(s, window, nowSec);
      const cheap = buildRawPacketRateSummary(s, window, nowSec);
      expect(cheap.packetCount).toBe(full.packetCount);
      expect(cheap.packetsPerMinute).toBe(full.packetsPerMinute);
      expect(cheap.binTotals).toEqual(full.timeline.map((bin) => bin.total));
    }
  });

  it('is all zero for an empty session', () => {
    const cheap = buildRawPacketRateSummary(session([]), '5m', 1700000000);
    expect(cheap.packetCount).toBe(0);
    expect(cheap.packetsPerMinute).toBe(0);
    expect(cheap.binTotals).toEqual(new Array(10).fill(0));
  });
});
