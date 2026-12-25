import { IdleTracker } from './idleTracker';

/**
 * What stands between the screensaver and the app under it. From the moment
 * the screensaver is on until the input that ended it has been let go, no key
 * and no press reaches the page: the key that wakes the app is not typed into
 * the message box, a key held down does not repeat into it (Enter would send
 * the draft), and a click does not press, close or blur what is under the
 * layer.
 *
 * It listens on the window in the capture phase, so it is ahead of the page's
 * own handlers and of anything that listens on the document (a dialog's
 * "pressed outside").
 */

/** The layer stays at least this long after the waking input. */
export const WAKE_SHIELD_MS = 350;
/** And this long after the last key or button was let go: its click comes right behind it. */
export const WAKE_RELEASE_MS = 80;
const CHECK_MS = 40;

export interface WakeGuardOptions {
  /** The first input: the screensaver ends, the shield stays. */
  onWake: () => void;
  /** The waking input has been let go: the shield can go. */
  onClear: () => void;
  target?: Window;
  now?: () => number;
}

const KEY_EVENTS = ['keydown', 'keypress', 'keyup', 'beforeinput'] as const;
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
  'wheel',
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

/** Starts guarding; the returned function stops it. */
export function installWakeGuard({
  onWake,
  onClear,
  target = window,
  now = Date.now,
}: WakeGuardOptions): () => void {
  let wokeAt: number | null = null;
  let releasedAt = -Infinity;
  let timer = 0;
  const keys = new Set<string>();
  const presses = new Set<string>();
  // Measured from where the pointer is when the first move arrives: a browser
  // sends one for a mouse that did not move when a layer appears under it.
  const moves = new IdleTracker({ idleMs: Infinity, now: now() });

  const check = () => {
    if (wokeAt === null || keys.size > 0 || presses.size > 0) return;
    const at = now();
    if (at - wokeAt < WAKE_SHIELD_MS || at - releasedAt < WAKE_RELEASE_MS) return;
    target.clearInterval(timer);
    timer = 0;
    onClear();
  };
  const wake = () => {
    if (wokeAt !== null) return;
    wokeAt = now();
    timer = target.setInterval(check, CHECK_MS);
    onWake();
  };
  const swallow = (event: Event) => {
    // Not for the page: neither its default action nor its handlers.
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
  };

  const onKey = (event: Event) => {
    swallow(event);
    const code = (event as KeyboardEvent).code || (event as KeyboardEvent).key || 'key';
    if (event.type === 'keydown') {
      // A new press: a key whose release was never seen cannot repeat any more
      // (the system repeats the last key pressed only), so it is not waited for.
      if (!(event as KeyboardEvent).repeat) keys.clear();
      keys.add(code);
      wake();
    } else if (event.type === 'keyup') {
      keys.delete(code);
      releasedAt = now();
    }
  };
  const onPress = (event: Event) => {
    // Cancelling a mouse press is what keeps the focus where it is. A pointer
    // press is only stopped: cancelling it would take the mouse press away.
    if (event.type === 'pointerdown') event.stopPropagation();
    else swallow(event);
    const down = DOWN[event.type];
    const up = UP[event.type];
    if (down) presses.add(down);
    if (up) {
      const touches = (event as TouchEvent).touches;
      if (up !== 'touch' || !touches || touches.length === 0) presses.delete(up);
      releasedAt = now();
    }
    if (down || event.type === 'wheel') wake();
  };
  const onMove = (event: PointerEvent) => {
    if (wokeAt !== null) {
      // The mouse is back with no button down: a release outside the window was missed.
      if (event.pointerType === 'mouse' && event.buttons === 0 && presses.size > 0) {
        presses.clear();
        releasedAt = now();
      }
      return;
    }
    if (moves.pointerMove(event.clientX, event.clientY, now(), { anchorOnly: true })) wake();
  };
  // Another window took the keyboard: what was held is let go there, unseen.
  const onBlur = () => {
    keys.clear();
    presses.clear();
    releasedAt = now();
  };

  const capture = { capture: true, passive: false } as const;
  for (const name of KEY_EVENTS) target.addEventListener(name, onKey, capture);
  for (const name of PRESS_EVENTS) target.addEventListener(name, onPress, capture);
  target.addEventListener('pointermove', onMove, true);
  target.addEventListener('blur', onBlur);
  return () => {
    for (const name of KEY_EVENTS) target.removeEventListener(name, onKey, capture);
    for (const name of PRESS_EVENTS) target.removeEventListener(name, onPress, capture);
    target.removeEventListener('pointermove', onMove, true);
    target.removeEventListener('blur', onBlur);
    if (timer) target.clearInterval(timer);
  };
}

/**
 * Whether the screensaver must not start by itself right now, whatever the
 * idle clock says:
 *
 * - a dialog, a sheet or a menu is open: it is waiting for an answer, and the
 *   screensaver does not cover a question;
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
  return doc.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"]') !== null;
}
