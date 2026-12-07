// The one soundscape of the app: it keeps playing while the user moves between pages, and the
// header button, its menu and the Soundscape page all drive it. The engine loads only when the
// sound is first wanted (or the menu opens, so the click that starts it can create the
// AudioContext); the packet source is open only while the sound plays.

import { useSyncExternalStore } from 'react';

import type { Contact } from '../types';
import { getEffectiveLocation } from '../utils/pathUtils';
import type { SoundEngine, SoundLight } from './engine';
import { openPacketFeed } from './feed';
import {
  VOICE_KEYS,
  loadSoundSettings,
  moodOf,
  saveSoundSettings,
  type SoundSettings,
  type VoiceKey,
} from './rules';

export interface SoundscapeState extends SoundSettings {
  /** The user turned the sound on in this visit. */
  on: boolean;
}

const storage = (): Storage | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
};

let state: SoundscapeState | null = null;
const listeners = new Set<() => void>();
const lightListeners = new Set<(l: SoundLight) => void>();
let engine: SoundEngine | null = null;
let engineLoad: Promise<SoundEngine> | null = null;
let feed: { close(): void } | null = null;
let unlight: (() => void) | null = null;
let contacts: readonly Contact[] = [];
let locations: Map<string, { lat: number; lon: number }> | null = null;
let makeContext: (() => AudioContext) | undefined;

function current(): SoundscapeState {
  if (!state) {
    const s = storage();
    state = {
      ...(s ? loadSoundSettings(s) : loadSoundSettings({ getItem: () => null })),
      on: false,
    };
  }
  return state;
}

function update(patch: Partial<SoundscapeState>) {
  state = { ...current(), ...patch };
  const s = storage();
  if (s) saveSoundSettings(s, state);
  for (const fn of listeners) fn();
}

export function getSoundscapeState(): SoundscapeState {
  return current();
}

export function subscribeSoundscape(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function useSoundscape(): SoundscapeState {
  return useSyncExternalStore(subscribeSoundscape, getSoundscapeState);
}

/** The contacts the sound places packets by (their position); App keeps this current. */
export function setSoundscapeContacts(next: readonly Contact[]): void {
  if (next === contacts) return;
  contacts = next;
  locations = null;
}

function locate(sourceKey: string): { lat: number; lon: number } | null {
  if (!locations) {
    locations = new Map();
    for (const c of contacts) {
      const loc = getEffectiveLocation(c);
      if (loc) locations.set(c.public_key.toUpperCase(), loc);
    }
  }
  return locations.get(sourceKey.toUpperCase()) ?? null;
}

/** Loads the engine ahead of the click that starts it. */
export function preloadSoundscape(): Promise<SoundEngine> {
  if (!engineLoad) {
    engineLoad = import('./engine')
      .then((m) => {
        engine = m.createSoundEngine({ makeContext });
        return engine;
      })
      .catch((err) => {
        engineLoad = null;
        throw err;
      });
  }
  return engineLoad;
}

function startEngine(e: SoundEngine) {
  const s = current();
  if (!s.on || e.running()) return;
  e.start({ mood: s.mood, volume: s.volume, bed: s.bed });
  unlight = e.onLight((l) => {
    for (const fn of lightListeners) fn(l);
  });
  feed = openPacketFeed((se) => e.event(se), locate);
}

/**
 * Turns the sound on or off. Call it from a click: a browser lets a page make sound only then.
 * When the engine is loaded already, the AudioContext is made inside this call.
 */
export function setSoundscapeOn(on: boolean): void {
  if (on === current().on) return;
  update({ on });
  if (!on) {
    feed?.close();
    feed = null;
    unlight?.();
    unlight = null;
    engine?.stop();
    return;
  }
  if (engine) {
    startEngine(engine);
    return;
  }
  preloadSoundscape()
    .then(startEngine)
    .catch(() => {
      update({ on: false });
    });
}

export function setSoundscapeMood(id: string): void {
  const mood = moodOf(id).id;
  update({ mood });
  engine?.setMood(mood);
}

export function setSoundscapeVolume(v: number): void {
  const volume = Math.min(1, Math.max(0, v));
  update({ volume });
  engine?.setVolume(volume);
}

export function setSoundscapeBed(on: boolean): void {
  update({ bed: on });
  engine?.setBed(on);
}

/** The lights of the light field; returns the unsubscribe function. */
export function onSoundscapeLight(fn: (l: SoundLight) => void): () => void {
  lightListeners.add(fn);
  return () => {
    lightListeners.delete(fn);
  };
}

/** Packets heard per voice since the engine was made (zeros before). */
export function soundscapeCounts(): Record<VoiceKey, number> {
  return engine
    ? engine.counts()
    : (Object.fromEntries(VOICE_KEYS.map((k) => [k, 0])) as Record<VoiceKey, number>);
}

/** The state of the audio graph, for checks. */
export function soundscapeDebug() {
  return engine ? engine.debug() : null;
}

/** Tests only: a fake AudioContext factory, and a clean slate. */
export function resetSoundscapeForTests(nextMakeContext?: () => AudioContext): void {
  feed?.close();
  unlight?.();
  engine?.stop();
  feed = null;
  unlight = null;
  engine = null;
  engineLoad = null;
  state = null;
  contacts = [];
  locations = null;
  makeContext = nextMakeContext;
}
