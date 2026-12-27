import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LinkPair, RawPacket } from '../types';
import type { VisualizerPeriod } from '../utils/visualizerSettings';

const getLinkPairs = vi.hoisted(() => vi.fn());
vi.mock('../api', async () => ({
  ...(await vi.importActual<typeof import('../api')>('../api')),
  api: { getLinkPairs },
}));

import { useStoredMesh } from '../components/visualizer/useStoredMesh';

const NOW = 1_700_000_000;
const link = (last_seen: number, count = 1): LinkPair => ({
  a: 'a',
  b: 'b',
  first_seen: last_seen,
  last_seen,
  count,
  confident: true,
});
const packet = (id: number) => ({ id, observation_id: id }) as RawPacket;

/** Every request, to be answered by the test. */
let asks: {
  since: number;
  signal: AbortSignal;
  answer: (links: LinkPair[]) => Promise<void>;
  fail: () => Promise<void>;
}[];

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW * 1000);
  asks = [];
  getLinkPairs.mockReset().mockImplementation(
    (since: number, signal: AbortSignal) =>
      new Promise((resolve, reject) => {
        asks.push({
          since,
          signal,
          answer: (links) => act(async () => resolve(links)),
          fail: () => act(async () => reject(new Error('503'))),
        });
      })
  );
});
afterEach(() => vi.useRealTimers());

const open = (period: VisualizerPeriod, packets: RawPacket[] = []) =>
  renderHook((props) => useStoredMesh(props.period, props.packets), {
    initialProps: { period, packets },
  });
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe('useStoredMesh', () => {
  it('asks for nothing in Live', async () => {
    const { rerender } = open('live');
    rerender({ period: 'live', packets: [packet(1)] });
    await wait(60_000);
    expect(asks).toHaveLength(0);
  });

  it('asks once for a burst of packets, from the second after the newest stored link', async () => {
    const { result, rerender } = open('24h');
    expect(asks.map((ask) => ask.since)).toEqual([NOW - 86400]);
    await asks[0].answer([link(NOW - 300, 4), link(NOW - 20)]);
    expect(result.current.base).toHaveLength(2);

    for (let id = 1; id <= 5; id++) rerender({ period: '24h', packets: [packet(id)] });
    await wait(5000);
    expect(asks.map((ask) => ask.since)).toEqual([NOW - 86400, NOW - 19]);
    await asks[1].answer([link(NOW + 2)]);
    expect(result.current.tail).toEqual([link(NOW + 2)]);

    // The next ask starts at the same second again: its answer takes the place of this one.
    rerender({ period: '24h', packets: [packet(6)] });
    await wait(5000);
    expect(asks[2].since).toBe(NOW - 19);
  });

  it('drops the answer of a period that is no longer chosen', async () => {
    const { result, rerender } = open('30d');
    rerender({ period: '1h', packets: [] });
    expect(asks[0].signal.aborted).toBe(true);
    await asks[1].answer([link(NOW - 5)]);
    await asks[0].answer([link(NOW - 900), link(NOW - 901)]);
    expect(result.current.base).toEqual([link(NOW - 5)]);
  });

  it('forgets a late answer about new packets when the whole period was read again', async () => {
    const { result, rerender } = open('1h');
    await asks[0].answer([link(NOW - 5)]);
    await wait(56_000);
    rerender({ period: '1h', packets: [packet(1)] });
    await wait(5000); // the refresh of the period (60 s) and this ask are both on their way
    const [, first, second] = asks;
    const [base, tail] = first.since === NOW - 4 ? [second, first] : [first, second];
    await base.answer([link(NOW + 57, 2)]);
    await tail.answer([link(NOW + 57)]);
    expect(result.current).toMatchObject({ base: [link(NOW + 57, 2)], tail: [] });
    // What came in after that reading is asked for again, from where it ended.
    await wait(5000);
    expect(asks[3].since).toBe(NOW + 58);
  });

  it('listens to the latest of two asks about new packets only', async () => {
    const { result, rerender } = open('24h');
    await asks[0].answer([link(NOW - 5)]);
    await wait(5000);
    expect(asks).toHaveLength(1); // no new packet, no question
    for (const id of [1, 2]) {
      rerender({ period: '24h', packets: [packet(id)] });
      await wait(5000);
    }
    await asks[2].answer([link(NOW + 9, 2)]);
    await asks[1].answer([link(NOW + 4)]);
    expect(result.current.tail).toEqual([link(NOW + 9, 2)]);
  });

  it('says that reading failed, tries again soon, and keeps what it had', async () => {
    const { result } = open('7d');
    await asks[0].fail();
    expect(result.current).toMatchObject({ base: null, failed: true });
    await wait(30_000);
    await asks[1].answer([link(NOW)]);
    expect(result.current).toMatchObject({ base: [link(NOW)], failed: false });
    await wait(30 * 60_000);
    await asks[2].fail();
    expect(result.current).toMatchObject({ base: [link(NOW)], failed: true });
  });
});
