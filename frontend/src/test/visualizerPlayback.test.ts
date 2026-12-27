import { describe, expect, it, vi } from 'vitest';

import {
  createFloodParts,
  momentOf,
  readFloods,
  stretchAt,
  type Flood,
} from '../components/visualizer/playback';
import type { PlaybackSpan } from '../types';

const OWN = 'f0'.repeat(32);
const A = 'aa'.repeat(32);
const B = 'bb'.repeat(32);
const flood = (at: number, packet: number, ...keys: string[]): Flood => ({
  at,
  packet,
  label: 'GT',
  hops: [],
  keys,
});
const span: PlaybackSpan = {
  start: 1000,
  end: 5000,
  oldest: 1000,
  sampled: true,
  gaps: [{ start: 2000, end: 2600 }],
};

describe('reading the stored copies', () => {
  it('gives every hop the ids and the link of the graph', () => {
    const [read] = readFloods(
      {
        nodes: [A, B, OWN],
        floods: [
          {
            at: 5,
            packet: 7,
            type: 'ADVERT',
            links: [
              [1, 0],
              [0, 2],
            ],
          },
        ],
        next: null,
      },
      OWN.toUpperCase()
    );
    const [a, b] = [A.slice(0, 12), B.slice(0, 12)];
    expect(read.label).toBe('AD');
    expect(read.hops).toEqual([
      [b, a],
      [a, 'self'],
    ]);
    // Whichever way it went, it is the same link.
    expect(read.keys[0]).toBe(
      readFloods(
        { nodes: [A, B], floods: [{ at: 1, packet: 1, type: 'X', links: [[0, 1]] }], next: null },
        OWN
      )[0].keys[0]
    );
  });
});

describe('what the lines at a moment stand for', () => {
  it('is the trail, cut at the start and at a gap', () => {
    expect(stretchAt(1100, span, 300)).toEqual({ gap: null, from: 1000, cut: 'start' });
    expect(stretchAt(1900, span, 300)).toEqual({ gap: null, from: 1600, cut: null });
    expect(stretchAt(2700, span, 300)).toEqual({ gap: null, from: 2600, cut: 'gap' });
    expect(stretchAt(2900, span, 300)).toEqual({ gap: null, from: 2600, cut: null });
  });

  it('is nothing at all inside a gap', () => {
    expect(stretchAt(2000, span, 300)).toEqual({ gap: span.gaps[0] });
    expect(stretchAt(2599.9, span, 300)).toEqual({ gap: span.gaps[0] });
  });

  it('counts a packet once per link, and ages a line by its last packet', () => {
    const copies = [
      flood(100, 1, 'x'),
      flood(101, 1, 'x', 'y'),
      flood(500, 2, 'x'),
      flood(800, 3, 'x'),
    ];
    const moment = momentOf(copies, 900, 900);
    expect(moment.get('x')).toEqual({ widthStep: 1, ageStep: 0 });
    expect(moment.get('y')).toEqual({ widthStep: 0, ageStep: 2 });
    expect(moment.has('z')).toBe(false);
  });
});

describe('loading in parts', () => {
  const settle = () => new Promise((done) => setTimeout(done, 0));

  it('asks one part at a time, that of the clock first, and follows the answers on', async () => {
    const asked: [number, number][] = [];
    const parts = createFloodParts({
      span,
      size: 1000,
      load: async (start, end) => {
        asked.push([start, end]);
        return start === 3000
          ? { floods: [flood(3000, 1, 'x')], next: 3500 }
          : { floods: [flood(start, 2, 'x')], next: null };
      },
      onChange: () => {},
    });
    parts.want(3100, 500);
    expect(asked).toEqual([[3000, 4000]]);
    await settle();
    // The rest of the same part, then the part before it. Nothing else: 3600 is in this part.
    expect(asked).toEqual([
      [3000, 4000],
      [3500, 4000],
      [2000, 3000],
    ]);
    expect(parts.has(2100, 3999)).toBe(true);
    expect(parts.has(1500, 3000)).toBe(false);
    expect([...parts.between(3000, 3999)].map(({ at }) => at)).toEqual([3500]);
  });

  it('stops at an error until it is asked to try again', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('no'));
    load.mockResolvedValue({ floods: [], next: null });
    const onChange = vi.fn();
    const parts = createFloodParts({ span, size: 1000, load, onChange });
    parts.want(1000, 0);
    await settle();
    expect(parts.failed()).toBe(true);
    parts.want(1000, 0);
    await settle();
    expect(load).toHaveBeenCalledTimes(1);
    parts.retry();
    await settle();
    expect(parts.has(1000, 1500)).toBe(true);
    expect(onChange).toHaveBeenCalled();
  });

  it('keeps a limited number of parts, near the clock', async () => {
    const long = { start: 0, end: 100_000 };
    const parts = createFloodParts({
      span: long,
      size: 1000,
      load: async () => ({ floods: [], next: null }),
      onChange: () => {},
    });
    for (let at = 0; at < 30_000; at += 1000) {
      parts.want(at, 0);
      await settle();
    }
    expect(parts.has(29_000, 29_500)).toBe(true);
    expect(parts.has(0, 500)).toBe(false);
  });
});
