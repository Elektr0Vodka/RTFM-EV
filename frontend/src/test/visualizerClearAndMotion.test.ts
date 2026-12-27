import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PayloadType, RouteType } from '@michaelhart/meshcore-decoder';

import {
  useVisualizerData3D,
  type UseVisualizerData3DOptions,
} from '../components/visualizer/useVisualizerData3D';
import { buildStoredGraph, STORED_PERIODS } from '../components/visualizer/storedMesh';
import type { LinkPair, RadioConfig, RawPacket } from '../types';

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
  stored: null,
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
  rings: false,
  foldHandhelds: false,
  openRelays: NO_OPEN,
  reducedMotion: false,
  ...over,
});
const NO_OPEN: ReadonlySet<string> = new Set();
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

describe('a stored period', () => {
  const key = (code: string) => code.padEnd(64, '0');
  const link = (a: string, b: string, count = 5): LinkPair => ({
    a: key(a),
    b: key(b),
    count,
    first_seen: NOW - 9000,
    last_seen: NOW - 60,
    confident: true,
  });
  const contacts = ['aaaaaa', 'bbbbbb', 'cccccc'].map((code) => ({
    public_key: key(code),
    name: code,
    type: 2,
  })) as unknown as UseVisualizerData3DOptions['contacts'];
  const graph = (links: LinkPair[]) =>
    buildStoredGraph(links, {
      ownKey: config.public_key,
      ownName: 'Base',
      contacts,
      minSeen: 1,
      ages: STORED_PERIODS['24h'].ages,
      steps: [],
      nowSec: NOW,
    });
  const [a, b, c] = ['aaaaaa', 'bbbbbb', 'cccccc'].map((code) => key(code).slice(0, 12));
  const stored = graph([link('aaaaaa', 'bbbbbb'), link('bbbbbb', 'f0'.repeat(32))]);

  it('draws the stored links only, and a new packet lights them up without a rebuild', () => {
    const packets = [heard(1, ['cccccc', 'aaaaaa'])];
    const { result, rerender } = start({ packets, stored, contacts, reducedMotion: true });
    expect([...result.current.nodes.keys()].sort()).toEqual([a, b, 'self'].sort());
    settle();
    expect(result.current.isMoving()).toBe(false);

    // c to a and b to c were never stored; a to b and b to us were.
    const newer = [
      heard(2, ['cccccc', 'aaaaaa', 'bbbbbb'], NOW + 1),
      heard(3, ['bbbbbb', 'cccccc'], NOW + 1),
    ];
    rerender({ packets: [...packets, ...newer], stored, contacts, reducedMotion: true });
    expect(result.current.isMoving()).toBe(false);
    act(() => void vi.advanceTimersByTime(1000));
    expect([...result.current.litLinks.keys()].sort()).toEqual([`${a}->${b}`, `${b}->self`]);
    expect(result.current.links.size).toBe(2);
  });

  it('takes new counts into the drawing without moving it, and a new link with moving it', () => {
    const { result, rerender } = start({ stored, contacts });
    settle();
    const at = { ...result.current.nodes.get(a)! };
    const busier = graph([link('aaaaaa', 'bbbbbb', 90), link('bbbbbb', 'f0'.repeat(32))]);
    busier.links.get(`${a}->${b}`)!.widthStep = 3;
    rerender({ stored: busier, contacts });
    expect(result.current.links.get(`${a}->${b}`)?.stored?.widthStep).toBe(3);
    expect(result.current.isMoving()).toBe(false);
    expect(result.current.nodes.get(a)).toMatchObject({ x: at.x, y: at.y });

    rerender({
      stored: graph([
        link('aaaaaa', 'bbbbbb'),
        link('bbbbbb', 'f0'.repeat(32)),
        link('bbbbbb', 'cccccc'),
      ]),
      contacts,
    });
    expect(result.current.nodes.has(c)).toBe(true);
    expect(result.current.isMoving()).toBe(true);
  });

  it('gives Live back as it was, with what came in meanwhile', () => {
    const first = [heard(1, ['aaaaaa'])];
    const both = [...first, heard(2, ['cccccc'], NOW + 1)];
    const { result, rerender } = start({ packets: first, contacts });
    rerender({ packets: first, stored, contacts });
    rerender({ packets: both, stored, contacts });
    expect(result.current.nodes.has(c)).toBe(false);
    rerender({ packets: both, stored: null, contacts });
    expect([...result.current.nodes.keys()].sort()).toEqual([a, c, 'self'].sort());
  });
});
