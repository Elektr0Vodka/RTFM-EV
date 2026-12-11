// The packet replay clock and range for the playback bar, outside React.
//
// The animation loop updates the clock many times a second. Kept as React
// state in MapView, every update re-rendered the whole map view and rebuilt
// the control panels (map controls audit, F10). Here only the components that
// read it (the playback bar) re-render, like rawPacketStore does for packets.
import { useSyncExternalStore } from 'react';
import type { PlaybackSnapshot } from './playbackController';

export interface PlaybackRange {
  minMs: number;
  maxMs: number;
}

export interface PlaybackState {
  snapshot: PlaybackSnapshot;
  range: PlaybackRange;
}

export interface PlaybackStore {
  get(): PlaybackState;
  /** Replace the clock; a snapshot equal to the current one changes nothing. */
  setSnapshot(snapshot: PlaybackSnapshot): void;
  setRange(range: PlaybackRange): void;
  subscribe(listener: () => void): () => void;
}

const sameSnapshot = (a: PlaybackSnapshot, b: PlaybackSnapshot) =>
  a.mode === b.mode && a.currentMs === b.currentMs && a.rate === b.rate && a.playing === b.playing;

/** One store per map (each MapView owns its own). */
export function createPlaybackStore(): PlaybackStore {
  let state: PlaybackState = {
    snapshot: { mode: 'live', currentMs: 0, rate: 1, playing: true },
    range: { minMs: 0, maxMs: 0 },
  };
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  return {
    get: () => state,
    setSnapshot(snapshot) {
      if (sameSnapshot(state.snapshot, snapshot)) return;
      state = { ...state, snapshot: { ...snapshot } };
      emit();
    },
    setRange(range) {
      if (state.range.minMs === range.minMs && state.range.maxMs === range.maxMs) return;
      state = { ...state, range: { ...range } };
      emit();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** The clock and range, re-rendering the caller when either changes. */
export function usePlaybackState(store: PlaybackStore): PlaybackState {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
