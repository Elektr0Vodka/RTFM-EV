import { IdleTracker } from './idleTracker';

/**
 * What stands between the screensaver and the app under it, so that the input
 * that ends the screensaver is never also an action in the app: the waking key
 * is not typed into the message box and does not repeat into it (Enter would
 * send the draft), a click does not press, close or blur what is under the
 * layer, a spin of the wheel does not scroll it.
 *
 * It works in two steps, and both listen on the window in the capture phase,
 * ahead of the page's own handlers and of anything on the document (a
 * dialog's "pressed outside").
 *
 * 1. **The shield.** From the start of the screensaver until the waking input
 *    is let go, every key and every press is swallowed. It lasts at least
 *    `WAKE_SHIELD_MS` and never longer than `WAKE_MAX_MS` after the wake,
 *    whatever was or was not let go: a release that the browser never reports
 *    (a letter let go while Cmd is held, a button let go outside the window)
 *    must not leave an invisible layer over the app.
 * 2. **The tail.** After that nothing is blocked, and only what still belongs
 *    to the waking input is swallowed: repeats of a key whose release was
 *    never seen (until that release, or until the key is pressed anew), the
 *    release and click of a press that was still down, and wheel events for
 *    as long as they keep coming without a pause. A new key, a new click and
 *    a new spin are the user's.
 *
 * The tail looks at one key at a time: a key that is still down never costs
 * another key its character. And everything in it has an end of its own, so a
 * release that never comes (Alt+Tab away, a lock key, a finger whose lift is
 * lost) cannot leave the keyboard half dead: a key is forgotten when the
 * window loses the keyboard and `WAKE_KEY_KEEP_MS` after its last repeat, a
 * press `WAKE_PRESS_KEEP_MS` after the wake, a spin of the wheel after
 * `WAKE_WHEEL_MAX_MS`. When nothing is left, the guard takes its listeners
 * and its timer off the window.
 */

/** The shield stays at least this long after the waking input. */
export const WAKE_SHIELD_MS = 350;
/** And this long after the last key or button was let go: its click comes right behind it. */
export const WAKE_RELEASE_MS = 80;
/** The shield never stays longer than this after the wake. */
export const WAKE_MAX_MS = 1000;
/** Wheel events closer together than this are one spin (momentum included). */
export const WAKE_WHEEL_GAP_MS = 150;
/**
 * A spin is followed this long at most: about as long as the momentum of a
 * trackpad lasts. Somebody who keeps the wheel turning past that means to
 * scroll, and does.
 */
export const WAKE_WHEEL_MAX_MS = 2000;
/**
 * A key whose release was not seen is forgotten this long after its last
 * keydown: longer than the delay before a held key starts to repeat, far
 * shorter than a user would wait for the keyboard to answer.
 */
export const WAKE_KEY_KEEP_MS = 2500;
/**
 * A keydown of a key that is still followed, this soon after its last one, is
 * a repeat, also when the browser does not mark it as one (it loses track
 * when another key is let go or a modifier changes).
 */
export const WAKE_NEW_PRESS_MS = 700;
/** A press whose release was not seen is forgotten this long after the wake. */
export const WAKE_PRESS_KEEP_MS = 5000;
/** How long a release is remembered, to match the press of a pair that is handled late. */
const PAIR_KEEP_MS = 1000;
/** Text that goes in this soon after a swallowed keydown belongs to that key. */
const KEY_TEXT_MS = 100;
/**
 * A release and a press of the same key this close together is the system
 * repeating a held key (some systems report a repeat as such a pair).
 */
export const WAKE_REPEAT_PAIR_MS = 60;
const CHECK_MS = 40;

export interface WakeGuardOptions {
  /** The first input: the screensaver ends, the shield stays. */
  onWake: () => void;
  /** The shield goes: the app can be used again. */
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

/** Guards that still hold on to the window, the tails included. */
const active = new Set<() => void>();

/** Lets go of the window at once, tails included. For tests: one test's guard must not reach the next. */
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
 * Starts guarding. The returned function ends it: what is left of the waking
 * input is still followed (the tail) and lets go of the window by itself.
 */
export function installWakeGuard({
  onWake,
  onClear,
  target = window,
  now = steadyNow,
}: WakeGuardOptions): () => void {
  let wokeAt: number | null = null;
  let shielding = true;
  let ended = false;
  let releasedAt = -Infinity;
  let wheelAt = -Infinity;
  let timer = 0;
  /** Keys that count as held for the shield; a missed release empties it. */
  const held = new Set<string>();
  /**
   * Keys swallowed whose release was never seen, with the time of their last
   * keydown: their repeats stay swallowed.
   */
  const unreleased = new Map<string, number>();
  /**
   * When a swallowed key was let go, to see a repeat that comes as a pair:
   * when the system made the event, and when it was handled here.
   */
  const letGo = new Map<string, { stamp: number; at: number }>();
  /** Presses that are down, with when they started. */
  const presses = new Map<string, number>();
  /** The last keydown, when it was swallowed: its character and its text go with it. */
  let swallowedDown: { code: string; at: number } | null = null;
  // Measured from where the pointer is when the first move arrives: a browser
  // sends one for a mouse that did not move when a layer appears under it.
  const moves = new IdleTracker({ idleMs: Infinity, now: now() });

  const swallow = (event: Event) => {
    // Not for the page: neither its default action nor its handlers.
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
  };
  const wheelGoing = (at: number) =>
    wokeAt !== null && at - wheelAt < WAKE_WHEEL_GAP_MS && at - wokeAt < WAKE_WHEEL_MAX_MS;
  const pairGoing = (at: number) => {
    for (const [code, when] of letGo) {
      // Kept well past the pair's own time: a busy page handles the press late.
      if (at - when.at < PAIR_KEEP_MS) return true;
      letGo.delete(code);
    }
    return false;
  };
  /** Forget what has gone on for too long without its release. */
  const forgetOld = (at: number) => {
    for (const [code, last] of unreleased) {
      if (at - last >= WAKE_KEY_KEEP_MS) unreleased.delete(code);
    }
    if (wokeAt !== null && at - wokeAt >= WAKE_PRESS_KEEP_MS && presses.size > 0) {
      presses.clear();
      releasedAt = Math.max(releasedAt, at - WAKE_RELEASE_MS);
    }
  };

  const capture = { capture: true, passive: false } as const;
  const listeners: [string, (event: Event) => void][] = [];
  const detach = () => {
    for (const [name, handler] of listeners) target.removeEventListener(name, handler, capture);
    listeners.length = 0;
    target.removeEventListener('blur', onBlur);
    target.document?.removeEventListener('visibilitychange', onHidden);
    if (timer) target.clearInterval(timer);
    timer = 0;
    active.delete(detach);
  };
  active.add(detach);

  const check = () => {
    const at = now();
    if (shielding) {
      if (wokeAt === null) return;
      const since = at - wokeAt;
      if (since < WAKE_SHIELD_MS) return;
      const letGoOf = held.size === 0 && presses.size === 0 && at - releasedAt >= WAKE_RELEASE_MS;
      if (!letGoOf && since < WAKE_MAX_MS) return;
      shielding = false;
      onClear();
    }
    // The tail: gone as soon as nothing of the waking input is left.
    forgetOld(at);
    if (unreleased.size > 0 || presses.size > 0 || wheelGoing(at) || pairGoing(at)) return;
    if (at - releasedAt < WAKE_RELEASE_MS) return;
    detach();
  };
  const wake = () => {
    if (wokeAt !== null) return;
    wokeAt = now();
    timer = target.setInterval(check, CHECK_MS);
    onWake();
  };

  const onKey = (event: Event) => {
    const code = codeOf(event);
    const at = now();
    if (!shielding) {
      // The tail: this key only, and only while it still belongs to the waking input.
      forgetOld(at);
      if (event.type === 'keydown') {
        swallowedDown = null;
        const last = unreleased.get(code);
        const gone = letGo.get(code);
        // A release and a press right behind it: the system repeating a held
        // key. Told by when the system made the two events, so a busy page
        // that handles them late does not take the press for a new one.
        const pair =
          gone !== undefined && Math.abs(event.timeStamp - gone.stamp) < WAKE_REPEAT_PAIR_MS;
        const repeat =
          last !== undefined && ((event as KeyboardEvent).repeat || at - last < WAKE_NEW_PRESS_MS);
        if (!pair && !repeat) {
          // Pressed anew: it is the user's.
          unreleased.delete(code);
          return;
        }
        unreleased.set(code, at);
        swallowedDown = { code, at };
      } else if (event.type === 'keyup') {
        if (!unreleased.delete(code)) return;
        letGo.set(code, { stamp: event.timeStamp, at });
        releasedAt = at;
      } else {
        // The character and the text of a keydown that was swallowed just now,
        // and of no other: a key that is still down must not cost the next one
        // its character, nor a paste from the menu its text.
        const own = swallowedDown !== null && at - swallowedDown.at < KEY_TEXT_MS;
        if (!own) return;
        if (event.type === 'keypress' && swallowedDown?.code !== code) return;
      }
      swallow(event);
      return;
    }
    swallow(event);
    if (event.type === 'keydown') {
      held.add(code);
      unreleased.set(code, at);
      wake();
    } else if (event.type === 'keyup') {
      held.delete(code);
      unreleased.delete(code);
      letGo.set(code, { stamp: event.timeStamp, at });
      releasedAt = at;
      // Letters let go while Cmd was down are never reported: none is waited for.
      if (isMeta(event)) held.clear();
    }
  };
  const onText = (event: Event) => {
    if (!shielding) return;
    // It cannot be stopped from landing in the box; the host puts the draft back.
    event.stopPropagation();
    wake();
  };
  const onPress = (event: Event) => {
    const down = DOWN[event.type];
    const up = UP[event.type];
    const at = now();
    if (!shielding) {
      // A new press is the user's; the end of the waking one is not.
      forgetOld(at);
      if (down) {
        presses.clear();
        return;
      }
      if (presses.size === 0 && at - releasedAt >= WAKE_RELEASE_MS) return;
      // Enter or Space on a button: a click with no pointer behind it, never the waking press.
      if (event.type === 'click' && (event as MouseEvent).detail === 0) return;
    }
    // Cancelling a mouse press is what keeps the focus where it is. A pointer
    // press is only stopped: cancelling it would take the mouse press away.
    if (event.type === 'pointerdown') event.stopPropagation();
    else swallow(event);
    if (down) presses.set(down, at);
    if (up) {
      const touches = (event as TouchEvent).touches;
      if (up !== 'touch' || !touches || touches.length === 0) presses.delete(up);
      releasedAt = at;
    }
    if (down) wake();
  };
  const onWheel = (event: Event) => {
    const at = now();
    if (!shielding && !wheelGoing(at)) return;
    swallow(event);
    wake();
    wheelAt = at;
  };
  const onMove = (event: Event) => {
    const move = event as PointerEvent;
    if (wokeAt !== null) {
      // The mouse is back with no button down: a release outside the window was missed.
      if (move.pointerType === 'mouse' && move.buttons === 0 && presses.size > 0) {
        presses.clear();
        releasedAt = now();
      }
      return;
    }
    if (moves.pointerMove(move.clientX, move.clientY, now(), { anchorOnly: true })) wake();
  };
  // Another window or tab took over: what was held is let go there, unseen,
  // so none of it is followed any further.
  function onBlur() {
    held.clear();
    unreleased.clear();
    swallowedDown = null;
    presses.clear();
    releasedAt = now();
  }
  function onHidden() {
    if (target.document?.visibilityState !== 'visible') onBlur();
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
  target.addEventListener('blur', onBlur);
  target.document?.addEventListener('visibilitychange', onHidden);

  return () => {
    if (ended) return;
    ended = true;
    // Ended before any input (switched off, the scene was lost): nothing to follow.
    if (wokeAt === null) {
      detach();
      return;
    }
    shielding = false;
    check();
  };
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
