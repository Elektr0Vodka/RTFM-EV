import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayloadType, RouteType } from '@michaelhart/meshcore-decoder';

import {
  useVisualizerData3D,
  type UseVisualizerData3DOptions,
} from '../components/visualizer/useVisualizerData3D';
import type { RadioConfig, RawPacket } from '../types';

vi.mock('../hooks/useSoftResolutions', () => {
  const none = new Map();
  return { useSoftResolutions: () => none };
});

// The layout's own clock is not the test's; the tests turn it by hand.
const layouts = vi.hoisted(() => [] as Array<{ stop(): void; tick(n: number): void }>);
vi.mock('d3-force-3d', async () => {
  const actual = await vi.importActual<typeof import('d3-force-3d')>('d3-force-3d');
  return {
    ...actual,
    forceSimulation: (...args: Parameters<typeof actual.forceSimulation>) => {
      const layout = actual.forceSimulation(...args);
      layouts.push(layout);
      return layout;
    },
  };
});
const settle = () => act(() => void layouts[layouts.length - 1]!.tick(600));

const NOW = 1_700_000_000;

/** A flooded acknowledgment that came through the given relays (3-byte codes). */
function heard(id: number, relays: string[], timestamp = NOW): RawPacket {
  const header = ((PayloadType.Ack << 2) | RouteType.Flood).toString(16).padStart(2, '0');
  const length = (0x80 | relays.length).toString(16);
  return {
    id,
    observation_id: id,
    timestamp,
    data: header + length + relays.join('') + '0102030' + (id % 10),
  } as unknown as RawPacket;
}

const config = { public_key: 'f0'.repeat(32), name: 'Base' } as unknown as RadioConfig;
const options = (over: Partial<UseVisualizerData3DOptions>): UseVisualizerData3DOptions => ({
  packets: [],
  contacts: NO_CONTACTS,
  config,
  repeaterAdvertPaths: NO_PATHS,
  showAmbiguousPaths: true,
  showAmbiguousNodes: false,
  useAdvertPathHints: false,
  collapseLikelyKnownSiblingRepeaters: false,
  splitAmbiguousByTraffic: false,
  chargeStrength: -200,
  letEmDrift: false,
  particleSpeedMultiplier: 1,
  observationWindowSec: 1,
  pruneStaleNodes: false,
  pruneStaleMinutes: 5,
  threeD: false,
  reducedMotion: false,
  ...over,
});
const NO_CONTACTS: UseVisualizerData3DOptions['contacts'] = [];
const NO_PATHS: UseVisualizerData3DOptions['repeaterAdvertPaths'] = [];
const start = (over: Partial<UseVisualizerData3DOptions>) =>
  renderHook((props: Partial<UseVisualizerData3DOptions>) => useVisualizerData3D(options(props)), {
    initialProps: over,
  });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW * 1000);
});
afterEach(() => vi.useRealTimers());

describe('Clear & reset', () => {
  const before = [heard(1, ['aaaaaa', 'bbbbbb']), heard(2, ['cccccc'])];
  const after = heard(3, ['dddddd'], NOW + 60);

  it('stays clear: after it only what is heard from then on is drawn', () => {
    const { result, rerender } = start({ packets: before });
    expect([...result.current.nodes.keys()]).toEqual(['self', '?aaaaaa', '?bbbbbb', '?cccccc']);

    act(() => result.current.clearAndReset());
    rerender({ packets: before });
    expect([...result.current.nodes.keys()]).toEqual(['self']);

    rerender({ packets: [...before, after] });
    expect([...result.current.nodes.keys()]).toEqual(['self', '?dddddd']);
  });

  it('stays clear when a setting makes the graph start over', () => {
    const { result, rerender } = start({ packets: before });
    act(() => result.current.clearAndReset());
    rerender({ packets: [...before, after], splitAmbiguousByTraffic: true });
    expect([...result.current.nodes.keys()]).toEqual(['self', '?dddddd']);
  });

  it('leaves out an older packet that arrives late from the store', () => {
    const { result, rerender } = start({ packets: before });
    act(() => result.current.clearAndReset());
    rerender({ packets: [heard(9, ['eeeeee'], NOW - 600), ...before, after] });
    expect([...result.current.nodes.keys()]).toEqual(['self', '?dddddd']);
  });

  it('moves the start of the period to the moment of the click', () => {
    const { result, rerender } = start({ packets: [heard(1, ['aaaaaa'], NOW - 900)] });
    expect(result.current.heardSinceMs).toBe((NOW - 900) * 1000);
    act(() => result.current.clearAndReset());
    rerender({ packets: [heard(1, ['aaaaaa'], NOW - 900), after] });
    expect(result.current.heardSinceMs).toBe(NOW * 1000);
  });
});

describe('the period the graph covers', () => {
  it('starts where the old packets were taken out, also after the window is widened', () => {
    const packets = [heard(1, ['aaaaaa'], NOW - 1800), heard(2, ['bbbbbb'], NOW - 60)];
    const { result, rerender } = start({ packets, pruneStaleNodes: true, pruneStaleMinutes: 5 });
    act(() => void vi.advanceTimersByTime(1000));
    expect([...result.current.nodes.keys()]).toEqual(['self', '?bbbbbb']);

    rerender({ packets, pruneStaleNodes: true, pruneStaleMinutes: 60 });
    act(() => void vi.advanceTimersByTime(3000));
    expect([...result.current.nodes.keys()]).toEqual(['self', '?bbbbbb']);
    expect(result.current.heardSinceMs).toBe((NOW + 1 - 300) * 1000);
  });

  it('goes back again when a setting reads the packets anew', () => {
    const packets = [heard(1, ['aaaaaa'], NOW - 1800)];
    const { result, rerender } = start({ packets, pruneStaleNodes: true, pruneStaleMinutes: 5 });
    act(() => void vi.advanceTimersByTime(1000));
    const wide = { packets, pruneStaleNodes: true, pruneStaleMinutes: 60 };
    rerender({ ...wide, splitAmbiguousByTraffic: true });
    expect([...result.current.nodes.keys()]).toEqual(['self', '?aaaaaa']);
    expect(result.current.heardSinceMs).toBe((NOW - 1800) * 1000);
  });
});

describe('flat and 3D', () => {
  const packets = [heard(1, ['aaaaaa', 'bbbbbb'])];
  const depths = (nodes: Map<string, { z?: number }>) =>
    [...nodes.values()].map((node) => Math.abs(node.z ?? 0));

  it('puts every node in one plane when flat, and gives them depth in 3D', () => {
    const { result, rerender } = start({ packets });
    settle();
    expect(Math.max(...depths(result.current.nodes))).toBe(0);
    rerender({ packets, threeD: true });
    settle();
    expect(Math.max(...depths(result.current.nodes))).toBeGreaterThan(0);
    rerender({ packets, threeD: false });
    expect(Math.max(...depths(result.current.nodes))).toBe(0);
  });
});

describe('reduce motion', () => {
  const packets = [heard(1, ['aaaaaa', 'bbbbbb'])];

  it('sends dots along the links normally', () => {
    const { result } = start({ packets });
    act(() => void vi.advanceTimersByTime(1100));
    expect(result.current.particles).toHaveLength(2);
    expect(result.current.litLinks.size).toBe(0);
  });

  it('lights the links up instead of moving anything along them', () => {
    const { result } = start({ packets, reducedMotion: true });
    act(() => void vi.advanceTimersByTime(1100));
    expect(result.current.particles).toHaveLength(0);
    expect(result.current.litLinks.size).toBe(2);
  });

  it('lets the layout come to rest, also for a user who had drift on', () => {
    const rests = (reducedMotion: boolean) => {
      const { result, unmount } = start({ packets, letEmDrift: true, reducedMotion });
      settle();
      const moving = result.current.isMoving();
      unmount();
      return !moving;
    };
    expect(rests(false)).toBe(false);
    expect(rests(true)).toBe(true);
  });
});
