import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import { api, isAbortError } from '../../api';
import { createPlaybackController } from '../../map/packets/playbackController';
import { createPlaybackStore, type PlaybackStore } from '../../map/packets/playbackStore';
import type { LinkPair, PlaybackSpan } from '../../types';
import {
  createFloodParts,
  momentOf,
  NO_LINKS,
  PLAYBACKS,
  readFloods,
  stretchAt,
  type Flood,
  type FloodParts,
  type Moment,
  type PlaybackHours,
} from './playback';

/** How often the picture moves on; with reduced motion in steps of a second. */
const TICK_MS = 100;
const STEP_MS = 1000;
/** So many seconds of playing are loaded ahead. */
const AHEAD_S = 10;

export interface PlaybackSource {
  hours: PlaybackHours;
  /** What there is to play; null until the answer. */
  span: PlaybackSpan | null;
  /** Every link of the span, for the nodes, their places and what is a guess. */
  pairs: LinkPair[] | null;
  failed: boolean;
}

/** What a playback is about. Null: there is none, and nothing is asked. */
export function usePlaybackSource(hours: PlaybackHours | null) {
  const [source, setSource] = useState<PlaybackSource | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (hours === null) {
      setSource(null);
      return;
    }
    const stopped = new AbortController();
    setSource({ hours, span: null, pairs: null, failed: false });
    void (async () => {
      try {
        const span = await api.getPlaybackSpan(hours, stopped.signal);
        const pairs =
          span.oldest === null ? [] : await api.getLinkPairs(span.start, stopped.signal);
        if (!stopped.signal.aborted) setSource({ hours, span, pairs, failed: false });
      } catch (error) {
        if (stopped.signal.aborted || isAbortError(error)) return;
        setSource({ hours, span: null, pairs: null, failed: true });
      }
    })();
    return () => stopped.abort();
  }, [hours, attempt]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { source: hours === null ? null : source, retry };
}

export type PlaybackStatus = 'ready' | 'loading' | 'failed';

export interface PlaybackClock {
  /** The clock, in ms. Only what reads it draws again when it moves. */
  store: PlaybackStore;
  /** `loading`: the clock waits for packets that are not here yet. */
  status: PlaybackStatus;
  play: () => void;
  pause: () => void;
  seek: (ms: number) => void;
  setRate: (rate: number) => void;
  retry: () => void;
}

/**
 * The clock of a playback, from the moment `source` is complete. It plays at once, waits
 * where packets still have to be loaded and jumps over the times that were not heard.
 */
export function usePlaybackClock({
  source,
  ownKey,
  reducedMotion,
  showMoment,
  playFloods,
}: {
  source: PlaybackSource | null;
  ownKey: string | undefined;
  reducedMotion: boolean;
  showMoment: (moment: Moment, jumped: boolean) => void;
  playFloods: (floods: Flood[]) => void;
}): PlaybackClock {
  const store = useMemo(createPlaybackStore, []);
  const [status, setStatus] = useState<PlaybackStatus>('loading');
  const stepRef = useRef(TICK_MS);
  const partsRef = useRef<FloodParts | null>(null);
  const actRef = useRef<
    ((act: 'play' | 'pause' | { seek: number } | { rate: number }) => void) | null
  >(null);

  useEffect(() => {
    stepRef.current = reducedMotion ? STEP_MS : TICK_MS;
  }, [reducedMotion]);

  const span = source?.pairs ? source.span : null;
  const hours = source?.hours;
  useEffect(() => {
    if (!span || !hours || !ownKey || span.oldest === null) return;
    const { trail, rate } = PLAYBACKS[hours];
    const minMs = span.start * 1000;
    const maxMs = (span.end - 1) * 1000;
    const clock = createPlaybackController({ mode: 'replay', currentMs: minMs, rate });
    clock.setRange(minMs, maxMs);
    store.setRange({ minMs, maxMs });

    let shownAt = NaN;
    let jumped = false;
    // Time only passes here while there is something to play, so waiting is not caught up.
    let passed = 0;
    let waited = 0;
    let last = performance.now();

    /** Draw the moment of the clock, if its packets are here. */
    const show = (): boolean => {
      const { currentMs, rate: now } = clock.snapshot();
      const at = currentMs / 1000;
      store.setSnapshot(clock.snapshot());
      const stretch = stretchAt(at, span, trail);
      parts.want(at, now * AHEAD_S);
      if (!stretch.gap && !parts.has(stretch.from, at)) {
        setStatus(parts.failed() ? 'failed' : 'loading');
        return false;
      }
      setStatus('ready');
      if (at !== shownAt) {
        shownAt = at;
        showMoment(
          stretch.gap ? NO_LINKS : momentOf(parts.between(stretch.from - 1, at), at, trail),
          jumped
        );
        jumped = false;
      }
      return true;
    };

    const parts = createFloodParts({
      span,
      size: trail,
      load: async (start, end, signal) => {
        const answer = await api.getPlaybackFloods(start, end, signal);
        return { floods: readFloods(answer, ownKey), next: answer.next };
      },
      onChange: () => show(),
    });
    partsRef.current = parts;

    const tick = () => {
      const now = performance.now();
      waited += Math.min(now - last, STEP_MS);
      last = now;
      if (document.hidden || waited < stepRef.current * 0.9) return;
      const elapsed = waited;
      waited = 0;
      const before = clock.snapshot();
      if (!before.playing) return;
      if (!show()) return;
      passed += elapsed;
      clock.tick(passed);
      const from = before.currentMs / 1000;
      const to = clock.snapshot().currentMs / 1000;
      const { gap } = stretchAt(to, span, trail);
      if (gap) clock.seek(gap.end * 1000);
      if (show()) playFloods([...parts.between(from, gap ? gap.start : to)]);
    };

    actRef.current = (act) => {
      if (act === 'play') {
        // From the end it starts again.
        if (clock.snapshot().currentMs >= maxMs) {
          clock.seek(minMs);
          jumped = true;
        }
        clock.play();
      } else if (act === 'pause') clock.pause();
      else if ('seek' in act) {
        clock.seek(act.seek);
        jumped = true;
      } else clock.setRate(act.rate);
      show();
    };
    show();
    const timer = setInterval(tick, TICK_MS);
    return () => {
      clearInterval(timer);
      parts.stop();
      partsRef.current = null;
      actRef.current = null;
      setStatus('loading');
    };
  }, [span, hours, ownKey, store, showMoment, playFloods]);

  return useMemo(
    () => ({
      store,
      status,
      play: () => actRef.current?.('play'),
      pause: () => actRef.current?.('pause'),
      seek: (ms) => actRef.current?.({ seek: ms }),
      setRate: (rate) => actRef.current?.({ rate }),
      retry: () => partsRef.current?.retry(),
    }),
    [store, status]
  );
}
