import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { I18nProvider } from '../i18n/I18nProvider';
import { createSoundEngine, type SoundLight } from '../soundscape/engine';
import { FROM_START, newObservations, openPacketFeed } from '../soundscape/feed';
import { MOODS, SOUNDSCAPE_STORAGE_KEY, type SoundEvent } from '../soundscape/rules';
import {
  getSoundscapeState,
  resetSoundscapeForTests,
  setSoundscapeContacts,
  soundscapeCounts,
  soundscapeDebug,
} from '../soundscape/controller';
import { SoundscapeMenu } from '../components/SoundscapeMenu';
import { SoundscapeView, withAlpha } from '../components/SoundscapeView';
import { resetRawPacketStore, seedRawPacketStore } from '../stores/rawPacketStore';
import type { RawPacketStatsObservation } from '../utils/rawPacketStats';
import type { Contact } from '../types';

// A fake AudioContext: every node records nothing but accepts every call the engine makes, so the
// whole graph (every instrument of every mood) runs without real audio. Params are created on
// first use, so the fake does not need to know each node type's params.
const PARAMS = new Set([
  'gain',
  'frequency',
  'detune',
  'Q',
  'pan',
  'delayTime',
  'threshold',
  'ratio',
  'attack',
  'release',
]);
function fakeParam() {
  return {
    value: 0,
    setValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
  };
}
function fakeNode(): Record<string, unknown> {
  const node: Record<string, unknown> = {
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    onended: null,
  };
  return new Proxy(node, {
    get(target, prop) {
      if (typeof prop === 'string' && !(prop in target) && PARAMS.has(prop))
        target[prop] = fakeParam();
      return target[prop as string];
    },
  });
}
function makeFakeContext() {
  const ctx = {
    state: 'running',
    sampleRate: 4000,
    currentTime: 0,
    destination: {},
    oscillators: 0,
    resume: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => Promise.resolve()),
    createBuffer: (_ch: number, len: number) => ({
      getChannelData: () => new Float32Array(len),
    }),
  } as Record<string, unknown> & { currentTime: number; oscillators: number };
  return new Proxy(ctx, {
    get(target, prop) {
      if (typeof prop === 'string' && prop.startsWith('create') && !(prop in target)) {
        return () => {
          if (prop === 'createOscillator') target.oscillators++;
          return fakeNode();
        };
      }
      return target[prop as string];
    },
  });
}
type FakeCtx = ReturnType<typeof makeFakeContext>;

function observation(key: string, payloadType: string): RawPacketStatsObservation {
  return {
    observationKey: key,
    timestamp: 0,
    payloadType,
    routeType: 'Flood',
    decrypted: false,
    rssi: -90,
    snr: 4,
    sourceKey: null,
    sourceLabel: null,
    pathTokenCount: 2,
    pathSignature: null,
  };
}
function seedObservations(observations: RawPacketStatsObservation[]) {
  seedRawPacketStore({
    statsSession: {
      sessionStartedAt: 0,
      totalObservedPackets: observations.length,
      trimmedObservationCount: 0,
      observations,
    },
  });
}

let now = 1000;
function run(ctx: FakeCtx, ms: number) {
  for (let left = ms; left > 0; left -= 50) {
    now += 50;
    ctx.currentTime += 0.05;
    vi.advanceTimersByTime(50);
  }
}

const event = (k: SoundEvent['k']): SoundEvent => ({ k, lat: 52, lon: 5, snr: 3, hops: 2 });

describe('soundscape engine', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('does nothing until started, and counts what it hears', () => {
    const engine = createSoundEngine({ makeContext: () => makeFakeContext() as never });
    engine.event(event('advert'));
    expect(engine.running()).toBe(false);
    expect(engine.counts().advert).toBe(1);
    expect(engine.debug().state).toBe('none');
  });

  it.each(MOODS.map((m) => m.id))('plays the %s mood without an error', (id) => {
    const ctx = makeFakeContext();
    const engine = createSoundEngine({ makeContext: () => ctx as never });
    const lights: SoundLight[] = [];
    engine.onLight((l) => lights.push(l));
    vi.spyOn(Math, 'random').mockReturnValue(0.1); // every loop speaks when it heard something
    engine.start({ mood: id, volume: 0.5, bed: true });
    expect(engine.running()).toBe(true);
    expect(engine.debug().strings).toHaveLength(9);
    for (let i = 0; i < 40; i++) {
      for (const k of ['advert', 'channel', 'direct', 'ack', 'route', 'request', 'other'] as const)
        engine.event(event(k));
      run(ctx, 1500);
    }
    const mood = engine.mood();
    if (mood.beats > 0) expect(engine.debug().stepNo).toBeGreaterThan(0);
    if (mood.band) expect(engine.debug().bandStepNo).toBeGreaterThan(0);
    expect(lights.some((l) => l.kind === 'signal')).toBe(true);
    expect(lights.some((l) => l.kind === 'glow')).toBe(true);
    expect(ctx.oscillators).toBeGreaterThan(20);
  });

  it('switches mood, volume and bed while playing, and stops', () => {
    const ctx = makeFakeContext();
    const engine = createSoundEngine({ makeContext: () => ctx as never });
    engine.start({ mood: 'eno' });
    engine.setMood('garnier');
    engine.setVolume(0.2);
    engine.setBed(false);
    run(ctx, 3000);
    expect(engine.debug().bed).toBe(false);
    expect(engine.debug().bandStepNo).toBe(0); // no band without the bed
    expect(engine.mood().id).toBe('garnier');
    engine.stop();
    expect(engine.running()).toBe(false);
    vi.advanceTimersByTime(1000);
    expect(ctx.close).toHaveBeenCalled();
  });
});

describe('soundscape packet feed', () => {
  beforeEach(() => resetRawPacketStore());

  it('takes its place at the newest packet and plays only new ones', () => {
    const a = observation('a', 'Advert');
    const b = observation('b', 'Ack');
    const c = observation('c', 'GroupText');
    expect(newObservations([a, b], null)).toEqual({ fresh: [], lastKey: 'b' });
    expect(newObservations([a, b, c], 'b')).toEqual({ fresh: [c], lastKey: 'c' });
    expect(newObservations([c], 'a')).toEqual({ fresh: [], lastKey: 'c' }); // gone: no burst
    expect(newObservations([], 'a')).toEqual({ fresh: [], lastKey: 'a' });
    // opened on an empty store: the first packets that arrive are new, not a starting point
    expect(newObservations([], null)).toEqual({ fresh: [], lastKey: FROM_START });
    expect(newObservations([a, b], FROM_START)).toEqual({ fresh: [a, b], lastKey: 'b' });
  });

  it('plays the very first packet when it opened on an empty store', () => {
    const heard: SoundEvent[] = [];
    const feed = openPacketFeed((se) => heard.push(se));
    seedObservations([observation('a', 'Advert')]);
    expect(heard.map((se) => se.k)).toEqual(['advert']);
    feed.close();
  });

  it('turns each new packet of the store into a sound event', () => {
    seedObservations([observation('a', 'Advert')]);
    const heard: SoundEvent[] = [];
    const feed = openPacketFeed((se) => heard.push(se));
    expect(heard).toHaveLength(0); // the backlog is not replayed
    seedObservations([observation('a', 'Advert'), observation('b', 'Trace')]);
    expect(heard).toEqual([{ k: 'route', lat: null, lon: null, snr: 4, hops: 2 }]);
    feed.close();
    seedObservations([
      observation('a', 'Advert'),
      observation('b', 'Trace'),
      observation('c', 'Ack'),
    ]);
    expect(heard).toHaveLength(1);
  });
});

describe('soundscape controls', () => {
  beforeEach(() => {
    localStorage.clear();
    resetRawPacketStore();
    resetSoundscapeForTests(() => makeFakeContext() as never);
  });
  afterEach(() => {
    resetSoundscapeForTests();
  });

  it('plays from the header menu and remembers the mood', async () => {
    render(
      <I18nProvider>
        <SoundscapeMenu />
      </I18nProvider>
    );
    fireEvent.click(screen.getByRole('button', { name: /Soundscape: off/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(soundscapeDebug()?.state).toBe('running'));
    expect(getSoundscapeState().on).toBe(true);
    expect(screen.getByRole('button', { name: /Soundscape: playing/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: 'Air' }));
    expect(getSoundscapeState().mood).toBe('air');
    expect(JSON.parse(localStorage.getItem(SOUNDSCAPE_STORAGE_KEY) ?? '{}').mood).toBe('air');
    expect(screen.getByRole('radio', { name: 'Air' })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(getSoundscapeState().on).toBe(false);
    expect(soundscapeDebug()?.state).toBe('none');
  });

  it('shows the page with a count per voice and starts from its own button', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    setSoundscapeContacts([{ public_key: 'ab'.repeat(32), lat: 52, lon: 5 } as unknown as Contact]);
    seedObservations([observation('base', 'Ack')]);
    render(
      <I18nProvider>
        <SoundscapeView />
      </I18nProvider>
    );
    expect(screen.getByText(/Press Play to start/)).toBeInTheDocument();
    expect(screen.getByText('Adverts')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => expect(soundscapeDebug()?.state).toBe('running'));
    expect(screen.queryByText(/Press Play to start/)).not.toBeInTheDocument();
    act(() => {
      seedObservations([
        observation('base', 'Ack'),
        { ...observation('x', 'Advert'), sourceKey: 'AB'.repeat(32) },
      ]);
    });
    expect(soundscapeCounts().advert).toBe(1);
    expect(soundscapeCounts().ack).toBe(0);
    vi.restoreAllMocks();
  });
});

describe('the colour of a light', () => {
  it.each([
    [-0.002, '#2db44f00', 'hsla(135, 60%, 44%, 0.000)'],
    [0.5, '#2db44f80', 'hsla(135, 60%, 44%, 0.500)'],
    [1.2, '#2db44fff', 'hsla(135, 60%, 44%, 1.000)'],
  ])('is one the canvas takes at alpha %s', (alpha, hex, hsl) => {
    expect(withAlpha('#2db44f', alpha)).toBe(hex);
    expect(withAlpha('hsl(135, 60%, 44%)', alpha)).toBe(hsl);
  });
});
