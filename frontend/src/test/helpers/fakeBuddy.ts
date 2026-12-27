import { vi } from 'vitest';
import type { BuddyCue } from '../../buddy/buddyActing';
import { makeDraggable } from '../../buddy/buddyDrag';
import type { BuddyTrip } from '../../buddy/buddyFigure';
import type { BuddyDragPhase, PlayOptions } from '../../buddy/buddyPlayer';

/** What the stand-in plays for a mood, when it has the animation. */
const MOODS: Partial<Record<BuddyCue, string>> = {
  attention: 'GetAttention',
  happy: 'Congratulate',
  alert: 'Alert',
  info: 'Explain',
  explain: 'Explain',
};

const DEFAULT_ANIMATIONS = [
  'GetAttention',
  'Congratulate',
  'Alert',
  'Explain',
  'GestureLeft',
  'GestureRight',
  'GestureUp',
  'GestureDown',
];

/**
 * Stand-in for a `BuddyPlayer`: steps and animations are over at once, unless
 * the queue is held (then the steps wait for `release()`, and `clearSteps()`
 * throws them away) or a test swaps `playback.run`. `actions` lists animations
 * and lines in the order they were started.
 */
export function makeFakeBuddy(animations: string[] = DEFAULT_ANIMATIONS) {
  const el = document.createElement('div');
  const balloonEl = document.createElement('div');
  document.body.append(el, balloonEl);
  // The real drag, on a box read from the style: jsdom has no layout.
  el.getBoundingClientRect = () =>
    ({
      left: parseFloat(el.style.left) || 0,
      top: parseFloat(el.style.top) || 0,
      width: 124,
      height: 93,
    }) as DOMRect;
  const dragListeners = new Set<(phase: BuddyDragPhase) => void>();
  const tellDrag = (phase: BuddyDragPhase) => dragListeners.forEach((listener) => listener(phase));
  const undrag = makeDraggable(el, {
    press: () => {},
    start: () => tellDrag('start'),
    move: () => {},
    drop: () => tellDrag('drop'),
    end: () => {},
  });
  const actions: string[] = [];
  const spoken: string[] = [];
  const played: string[] = [];
  /** Queue steps that reported they were done. */
  const done = { count: 0 };
  const playback = { run: (_name: string, end: () => void) => end() };
  const queue = { held: false, waiting: [] as ((done: () => void) => void)[] };
  const complete = () => {
    done.count += 1;
  };
  const play = vi.fn((name: string | null, { onEnd = () => {} }: PlayOptions) => {
    if (!name || !animations.includes(name)) {
      onEnd();
    } else {
      actions.push(`play:${name}`);
      played.push(name);
      playback.run(name, onEnd);
    }
    return () => {};
  });
  const agent = {
    el,
    balloonEl,
    size: { width: 124, height: 93 },
    has: (name: string) => animations.includes(name),
    spot: () => {
      const x = parseFloat(el.style.left);
      const y = parseFloat(el.style.top);
      return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
    },
    play,
    act: vi.fn((cue: BuddyCue | null, options: PlayOptions) =>
      play((cue && MOODS[cue]) ?? null, options)
    ),
    pointAt: vi.fn((spot: { x: number; y: number } | null, options: PlayOptions) =>
      play(spot && 'GestureLeft', options)
    ),
    travelMs: () => 700,
    goTo: vi.fn(({ x, y, ms }: BuddyTrip, arrived: () => void = () => {}) => {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
      const timer = window.setTimeout(arrived, ms);
      return () => window.clearTimeout(timer);
    }),
    enqueue: vi.fn((step: (done: () => void) => void) => {
      if (queue.held) queue.waiting.push(step);
      else step(complete);
    }),
    clearSteps: vi.fn(() => {
      queue.held = false;
      queue.waiting = [];
    }),
    say: vi.fn((text: string, end: () => void) => {
      spoken.push(text);
      actions.push(`say:${text}`);
      end();
    }),
    hideBalloon: vi.fn(),
    // A sprite character: no voice of its own, it never wanders off, and it
    // gestures toward a thing instead of going to it.
    voice: null,
    onBack: vi.fn(() => () => {}),
    canAttend: false,
    holdStill: vi.fn(),
    onDrag: (listener: (phase: BuddyDragPhase) => void) => {
      dragListeners.add(listener);
      return () => dragListeners.delete(listener);
    },
    settleAt: vi.fn((_spot: { x: number; y: number } | null) => {}),
    attend: vi.fn((_notice: unknown, done: () => void) => done()),
    show: vi.fn(),
    hide: vi.fn((onGone: () => void) => onGone()),
    trick: vi.fn(),
    poke: vi.fn(),
    dispose: vi.fn(() => {
      undrag();
      el.remove();
      balloonEl.remove();
    }),
  };
  const release = () => {
    queue.held = false;
    for (const step of queue.waiting.splice(0)) step(complete);
  };
  return { agent, actions, spoken, played, done, playback, queue, release, el, balloonEl };
}
