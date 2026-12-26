import { IdleTracker } from './idleTracker';

/**
 * What stands between the screensaver and the app under it, so that the input
 * that ends the screensaver is never also an action in the app: the waking key
 * is not typed into the message box and does not repeat into it (Enter would
 * send the draft), a click does not press, close or blur what is under the
 * layer, a spin of the wheel does not scroll it.
 *
 * It does not try to tell the waking input from new input. The host takes the
 * target away instead: while the screensaver is up the focus is on its layer
 * and the app under it is inert, so no text field has the keyboard (and no
 * input method has a field to write into). This guard does the rest: from the
 * start of the screensaver until the waking input has **settled**, it swallows
 * every key, press and wheel event on the window in the capture phase, ahead
 * of the page's own handlers and of anything on the document. Then it calls
 * `onClear` and lets go of the window for good: there is nothing it follows
 * afterwards.
 *
 * Settled means:
 *
 * - no button or finger is down;
 * - no key is down. A key whose release never comes (a letter let go while Cmd
 *   is held, Alt+Tab away) counts as let go `WAKE_KEY_STALE_MS` after its last
 *   keydown: a key that is really held repeats well within that time, and
 *   every repeat counts as a keydown, marked as a repeat or not. While the
 *   window is in the background nothing is taken as let go: the count starts
 *   again when the window is back;
 * - the wheel has stopped (or `WAKE_WHEEL_MAX_MS` have gone by: somebody who
 *   keeps it turning that long means to scroll);
 * - and nothing was pressed or let go for `WAKE_SETTLE_MS`, so the second
 *   press of a double tap is still the wake. This last wait ends
 *   `WAKE_MAX_MS` after the wake: somebody who types on without a pause gets
 *   the keyboard back at the next moment no key is down.
 *
 * A key that is held and keeps repeating holds the guard for as long as it
 * repeats. That is meant: its repeats must go nowhere.
 */

/** Nothing pressed or let go for this long: the waking input is over. */
export const WAKE_SETTLE_MS = 500;
/** After this long the guard no longer waits for a pause, only for what is still down. */
export const WAKE_MAX_MS = 1000;
/** The click of a button's release comes right behind it: the guard never goes sooner than this after one. */
export const WAKE_RELEASE_MS = 80;
/**
 * A key with no keydown for this long is taken as let go, its release unseen.
 * Longer than the longest delay before a held key starts to repeat (one second
 * on the common systems).
 */
export const WAKE_KEY_STALE_MS = 1500;
/** Wheel events closer together than this are one spin (momentum included). */
export const WAKE_WHEEL_GAP_MS = 150;
/** A spin is waited for this long at most: about as long as the momentum of a trackpad lasts. */
export const WAKE_WHEEL_MAX_MS = 2000;
/** A press whose release was not seen is taken as let go this long after it started. */
export const WAKE_PRESS_KEEP_MS = 5000;
const CHECK_MS = 40;

export interface WakeGuardOptions {
  /** The first input: the screensaver ends, the guard stays. */
  onWake: () => void;
  /** The waking input has settled: the guard is gone, the app can be used again. */
  onClear: () => void;
  target?: Window;
  now?: () => number;
}

const KEY_EVENTS = ['keydown', 'keypress', 'keyup', 'beforeinput'] as const;
/** Text that arrives without a key (an input method, a soft keyboard): it cannot be cancelled. */
const TEXT_EVENTS = ['compositionstart', 'compositionupdate', 'compositionend', 'input'] as const;
const PRESS_EVENTS = [
  'pointerdown',
  'pointerup',
  'pointercancel',
  'mousedown',
  'mouseup',
  'click',
  'dblclick',
  'auxclick',
  'contextmenu',
  'touchstart',
  'touchend',
  'touchcancel',
] as const;
/** Presses that start something held; the others end it or stand alone. */
const DOWN: Record<string, string> = {
  pointerdown: 'pointer',
  mousedown: 'mouse',
  touchstart: 'touch',
};
const UP: Record<string, string> = {
  pointerup: 'pointer',
  pointercancel: 'pointer',
  mouseup: 'mouse',
  touchend: 'touch',
  touchcancel: 'touch',
};

/** Guards that still hold on to the window. */
const active = new Set<() => void>();

/** Lets go of the window at once. For tests: one test's guard must not reach the next. */
export function stopAllWakeGuards(): void {
  for (const detach of [...active]) detach();
}

/** A clock that only goes forward: the system's clock can be set back while a guard stands. */
const steadyNow = () => performance.now();

const codeOf = (event: Event) =>
  (event as KeyboardEvent).code || (event as KeyboardEvent).key || 'key';
const isMeta = (event: Event) =>
  (event as KeyboardEvent).key === 'Meta' || codeOf(event).startsWith('Meta');

/**
 * Starts guarding. The returned function ends it at once, without `onClear`:
 * for a screensaver that is switched off or taken down by something else.
 */
export function installWakeGuard({
  onWake,
  onClear,
  target = window,
  now = steadyNow,
}: WakeGuardOptions): () => void {
  let wokeAt: number | null = null;
  /** The last key or press event, down or up. */
  let lastAt = -Infinity;
  let wheelAt = -Infinity;
  /** The last release of a button or finger: its click comes right behind it. */
  let releasedAt = -Infinity;
  let timer = 0;
  /** The window is in the background or the tab is hidden: releases go unseen. */
  let away = false;
  /** Keys that are down as far as the guard was told, with the time of their last keydown. */
  const down = new Map<string, number>();
  /** Presses that are down, with when they started. */
  const presses = new Map<string, number>();
  // Measured from where the pointer is when the first move arrives: a browser
  // sends one for a mouse that did not move when a layer appears under it.
  const moves = new IdleTracker({ idleMs: Infinity, now: now() });

  const swallow = (event: Event) => {
    // Not for the page: neither its default action nor its handlers.
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
  };

  const capture = { capture: true, passive: false } as const;
  const listeners: [string, (event: Event) => void][] = [];
  const detach = () => {
    for (const [name, handler] of listeners) target.removeEventListener(name, handler, capture);
    listeners.length = 0;
    target.removeEventListener('blur', onAway);
    target.removeEventListener('focus', onBack);
    target.document?.removeEventListener('visibilitychange', onVisibility);
    if (timer) target.clearInterval(timer);
    timer = 0;
    active.delete(detach);
  };
  active.add(detach);

  const settled = (at: number): boolean => {
    if (wokeAt === null) return false;
    for (const [kind, since] of presses) {
      if (at - since >= WAKE_PRESS_KEEP_MS) presses.delete(kind);
    }
    if (presses.size > 0) return false;
    if (down.size > 0) {
      // In the background no release is seen and no repeat arrives: wait for the window.
      if (away) return false;
      for (const [code, last] of down) {
        if (at - last >= WAKE_KEY_STALE_MS) down.delete(code);
      }
      if (down.size > 0) return false;
    }
    if (at - wheelAt < WAKE_WHEEL_GAP_MS && at - wokeAt < WAKE_WHEEL_MAX_MS) return false;
    if (at - releasedAt < WAKE_RELEASE_MS) return false;
    return at - lastAt >= WAKE_SETTLE_MS || at - wokeAt >= WAKE_MAX_MS;
  };
  const check = () => {
    if (!settled(now())) return;
    detach();
    onClear();
  };
  const wake = () => {
    if (wokeAt !== null) return;
    wokeAt = now();
    lastAt = Math.max(lastAt, wokeAt);
    timer = target.setInterval(check, CHECK_MS);
    onWake();
  };

  const onKey = (event: Event) => {
    swallow(event);
    const at = now();
    if (event.type === 'keydown') {
      const key = event as KeyboardEvent;
      // A letter pressed while Cmd is down never reports its release, and
      // pressing it again is not a repeat: it is not waited for. Cmd itself is.
      if (!key.metaKey || isMeta(event) || key.repeat) down.set(codeOf(event), at);
      wake();
    } else if (event.type === 'keyup') {
      // With Cmd let go, the letters pressed under it are done too.
      if (isMeta(event)) down.clear();
      else down.delete(codeOf(event));
    }
    if (wokeAt !== null) lastAt = at;
  };
  const onText = (event: Event) => {
    // It cannot be stopped from landing where it goes; with the focus on the
    // layer it has no field to land in. Kept from the page all the same.
    event.stopPropagation();
    wake();
    lastAt = now();
  };
  const onPress = (event: Event) => {
    const kind = DOWN[event.type];
    const up = UP[event.type];
    const at = now();
    // A pointer press is only stopped: cancelling it would take the mouse
    // press that follows it away, and that one is what must be cancelled.
    if (event.type === 'pointerdown') event.stopPropagation();
    else swallow(event);
    if (kind) presses.set(kind, at);
    if (up) {
      const touches = (event as TouchEvent).touches;
      if (up !== 'touch' || !touches || touches.length === 0) presses.delete(up);
      releasedAt = at;
    }
    if (kind) wake();
    if (wokeAt !== null) lastAt = at;
  };
  const onWheel = (event: Event) => {
    swallow(event);
    wake();
    wheelAt = now();
  };
  const onMove = (event: Event) => {
    const move = event as PointerEvent;
    if (wokeAt !== null) {
      // The mouse is back with no button down: a release outside the window was missed.
      if (move.pointerType === 'mouse' && move.buttons === 0 && presses.size > 0) {
        presses.clear();
        lastAt = releasedAt = now();
      }
      return;
    }
    if (moves.pointerMove(move.clientX, move.clientY, now(), { anchorOnly: true })) wake();
  };
  // Another window or tab took over: a button that was down is let go there,
  // unseen. Keys are kept: one that is still held when the window is back
  // goes on repeating, and those repeats must find the guard.
  function onAway() {
    away = true;
    presses.clear();
  }
  function onBack() {
    if (!away) return;
    away = false;
    const at = now();
    for (const code of down.keys()) down.set(code, at);
  }
  function onVisibility() {
    if (target.document?.visibilityState === 'visible') onBack();
    else onAway();
  }

  const listen = (names: readonly string[], handler: (event: Event) => void) => {
    for (const name of names) {
      target.addEventListener(name, handler, capture);
      listeners.push([name, handler]);
    }
  };
  listen(KEY_EVENTS, onKey);
  listen(TEXT_EVENTS, onText);
  listen(PRESS_EVENTS, onPress);
  listen(['wheel'], onWheel);
  listen(['pointermove'], onMove);
  target.addEventListener('blur', onAway);
  target.addEventListener('focus', onBack);
  target.document?.addEventListener('visibilitychange', onVisibility);

  return detach;
}

/**
 * Whether the screensaver must not start by itself right now, whatever the
 * idle clock says:
 *
 * - a modal dialog, sheet or menu is open: it waits for an answer, and the
 *   screensaver does not cover a question. A card or panel that only calls
 *   itself a dialog and leaves the page usable (the buddy's tour card, a
 *   floating map panel) does not count: it may stay for days;
 * - part of the page is in full screen (the map, the visualizer, the
 *   soundscape): the cockpit would run behind it, unseen;
 * - the map's own camera screensaver is running (started by hand from a node).
 */
export function idleStartBlocked(
  mapScreensaverRunning: boolean,
  doc: Document = document
): boolean {
  if (mapScreensaverRunning) return true;
  const full = doc.fullscreenElement;
  if (full && full !== doc.documentElement && full !== doc.body) return true;
  // A modal layer switches the page under it off this way.
  if (doc.body.style.pointerEvents === 'none') return true;
  return doc.querySelector('[role="alertdialog"], [aria-modal="true"]') !== null;
}
