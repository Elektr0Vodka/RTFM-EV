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
 * `onClear` and lets go of the window. What it still follows afterwards is a
 * key that was held through the wake (see "What is carried over" below), and
 * nothing else.
 *
 * Settled means:
 *
 * - no button or finger is down;
 * - no key is down. A key whose release never comes (a letter let go while Cmd
 *   is held, Alt+Tab away) counts as let go `WAKE_KEY_STALE_MS` after its last
 *   keydown, and every keydown of it counts, marked as a repeat or not. While
 *   the window is in the background nothing is taken as let go: the count
 *   starts again when the window is back;
 * - the wheel has stopped (or `WAKE_WHEEL_MAX_MS` have gone by: somebody who
 *   keeps it turning that long means to scroll);
 * - and nothing was pressed or let go for `WAKE_SETTLE_MS`, so the second
 *   press of a double tap is still the wake. This last wait ends
 *   `WAKE_MAX_MS` after the wake: somebody who types on without a pause gets
 *   the keyboard back at the next moment no key is down;
 * - or `WAKE_HARD_MS` have gone by since the wake (or since the window came
 *   back from the background), whatever is still down.
 *
 * **Started by hand.** When the screensaver is started with a click, a tap or
 * a key (`byHand`), that input is still going on when the guard comes up: the
 * release follows, a held key repeats, a double click has a second click, the
 * hand moves the mouse as it lets go. None of that is a wake. The guard waits
 * `WAKE_START_MIN_MS`, and then until nothing was pressed, let go or moved for
 * `WAKE_START_QUIET_MS` (at most `WAKE_START_MAX_MS` in all); a key still down
 * then is no wake until it is let go, and is followed on after the guard has
 * gone if it is still down then. A repeat of a key the guard never saw go down
 * is that starting key too (a slow repeat setting sends the first one late).
 * An alarm ends that wait at once.
 *
 * **What is carried over.** The stale time is a guess: a held key repeats as
 * slowly as the system is set to (seconds, with the slow-keys settings some
 * people need). So a key that does harm when it lands by itself (Enter and
 * Space send, submit and press; Backspace and Delete eat the draft) is not
 * given up when it goes stale, and neither is any key that is still down at
 * the hard limit. The guard goes, the app is usable, and one small listener
 * stays for exactly those keys: it swallows their keydowns until their release
 * is seen, for as long as they keep coming, and gives a key up `WAKE_CARRY_MS`
 * after its last keydown. It cannot make typing dead: every other key is the
 * user's. What it can cost is one press: when the release of a followed key is
 * lost (Enter let go while Cmd is still down, on a Mac), the next press of
 * that key within that time is taken for a repeat and swallowed, and its
 * release ends the following. Enter and Space pressed under Cmd are followed
 * too, for that reason: nothing says whether they are still down. After the window was in the background it only swallows
 * keydowns marked as repeats, because a release there goes unseen and the
 * next plain press is a new one.
 */

/** Nothing pressed or let go for this long: the waking input is over. */
export const WAKE_SETTLE_MS = 500;
/** After this long the guard no longer waits for a pause, only for what is still down. */
export const WAKE_MAX_MS = 1000;
/** The click of a button's release comes right behind it: the guard never goes sooner than this after one. */
export const WAKE_RELEASE_MS = 80;
/**
 * A key with no keydown for this long is taken as let go, its release unseen.
 * Longer than the usual delay before a held key starts to repeat; a system
 * can be set far slower, which is what the carried keys are for.
 */
export const WAKE_KEY_STALE_MS = 1500;
/**
 * After a wake without an input (an alarm), the guard waits this long for the
 * first input, which is then the waking one: somebody who reaches for a key
 * because of the siren means to wake the screen, not to send the draft.
 */
export const WAKE_ALARM_MS = 4000;
/** The guard never stands longer than this after the wake, whatever is still down. */
export const WAKE_HARD_MS = 5000;
/** A carried key is given up this long after its last keydown, its release unseen. */
export const WAKE_CARRY_MS = 30_000;
/** Wheel events closer together than this are one spin (momentum included). */
export const WAKE_WHEEL_GAP_MS = 150;
/** A spin is waited for this long at most: about as long as the momentum of a trackpad lasts. */
export const WAKE_WHEEL_MAX_MS = 2000;
/**
 * A screensaver started by hand (a click, a tap, Enter on a button or in the
 * command list) must not be ended by that same input: its release, its key
 * repeat, the second click of a double click, the hand coming off the mouse.
 * The guard takes nothing as a wake for at least this long after such a start.
 */
export const WAKE_START_MIN_MS = 700;
/** And until nothing was pressed, let go or moved for this long. */
export const WAKE_START_QUIET_MS = 300;
/** But never longer than this: somebody who keeps moving the mouse means to wake it. */
export const WAKE_START_MAX_MS = 3000;
const CHECK_MS = 40;

/**
 * Keys that act by themselves on what has the focus: they are followed until
 * their release also when they have gone stale.
 */
const CARRY_KEYS = new Set([
  'Enter',
  'NumpadEnter',
  'Space',
  ' ',
  'Spacebar',
  'Backspace',
  'Delete',
  'NumpadDecimal',
]);

export interface WakeGuard {
  /** Ends the guard at once, without `onClear`. Keys already carried over stay followed. */
  stop: () => void;
  /**
   * Ends the screensaver without an input (an alarm that must be seen). The
   * guard then stands until the first input has come and settled, or for
   * `WAKE_ALARM_MS`: the key somebody presses in answer to the alarm is the
   * waking key, and is swallowed, with its second tap as after any wake. An
   * alarm that comes while a wake is still settling starts that wait too.
   */
  wake: () => void;
}

export interface WakeGuardOptions {
  /** The first input: the screensaver ends, the guard stays. */
  onWake: () => void;
  /** The waking input has settled: the guard is gone, the app can be used again. */
  onClear: () => void;
  /**
   * The screensaver was started by a click, tap or key press. The guard first
   * waits for that input to be over (see `WAKE_START_MIN_MS`): until then it
   * swallows everything as always and wakes on nothing. A key that is still
   * down when that wait ends is not a wake while it stays down, and the
   * pointer counts from where it is then.
   */
  byHand?: boolean;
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
 * Follows the given keys after the guard has gone: their keydowns (and the
 * characters and releases that belong to them) are swallowed until each one's
 * release is seen.
 */
function carryKeys(codes: Set<string>, target: Window, now: () => number, away: boolean): void {
  const capture = { capture: true, passive: false } as const;
  /** A key that keeps repeating keeps being followed: the time counts from its last keydown. */
  let until = now() + WAKE_CARRY_MS;
  /** The window was in the background since: a release there went unseen. */
  let wasAway = away;
  let timer = 0;
  const end = () => {
    for (const name of ['keydown', 'keypress', 'keyup']) {
      target.removeEventListener(name, onKey, capture);
    }
    target.removeEventListener('blur', onAway);
    target.document?.removeEventListener('visibilitychange', onVisibility);
    target.clearTimeout(timer);
    active.delete(end);
  };
  const drop = (code: string) => {
    codes.delete(code);
    if (codes.size === 0) end();
  };
  function onKey(event: Event) {
    const code = codeOf(event);
    if (!codes.has(code)) return;
    if (now() >= until) {
      end();
      return;
    }
    // After the background a press that is not a repeat is a new one: the user's.
    if (wasAway && event.type === 'keydown' && !(event as KeyboardEvent).repeat) {
      drop(code);
      return;
    }
    if (event.cancelable) event.preventDefault();
    event.stopPropagation();
    if (event.type === 'keyup') {
      drop(code);
    } else if (event.type === 'keydown') {
      until = now() + WAKE_CARRY_MS;
      target.clearTimeout(timer);
      timer = target.setTimeout(end, WAKE_CARRY_MS);
    }
  }
  function onAway() {
    wasAway = true;
  }
  function onVisibility() {
    if (target.document?.visibilityState !== 'visible') onAway();
  }
  for (const name of ['keydown', 'keypress', 'keyup']) {
    target.addEventListener(name, onKey, capture);
  }
  target.addEventListener('blur', onAway);
  target.document?.addEventListener('visibilitychange', onVisibility);
  timer = target.setTimeout(end, WAKE_CARRY_MS);
  active.add(end);
}

/** Starts guarding, from the start of the screensaver. */
export function installWakeGuard({
  onWake,
  onClear,
  byHand = false,
  target = window,
  now = steadyNow,
}: WakeGuardOptions): WakeGuard {
  let wokeAt: number | null = null;
  /** Started by hand, and the starting input is not over yet. */
  let starting = byHand;
  const startedAt = now();
  /** The last input of any kind while starting. */
  let startInputAt = startedAt;
  let startTimer = 0;
  /** Keys that were down when the start was over: no wake until their release. */
  const heldFromStart = new Set<string>();
  /** Keys this guard saw go down (a keydown that is not a repeat). */
  const pressedHere = new Set<string>();
  /** The last key or press event, down or up. */
  let lastAt = -Infinity;
  let wheelAt = -Infinity;
  /** The last release of a button or finger: its click comes right behind it. */
  let releasedAt = -Infinity;
  let timer = 0;
  /** The window is in the background or the tab is hidden: releases go unseen. */
  let away = false;
  /** Woken without an input, and none has come since. */
  let waitsForInput = false;
  /** When the window was last back from the background. */
  let backAt = -Infinity;
  /** When the last wake without an input came (an alarm). */
  let alarmAt = -Infinity;
  /** From when the waking input counts: the wake, or the first input after an alarm. */
  let settleFrom = -Infinity;
  /** Keys that are down as far as the guard was told, with the time of their last keydown. */
  const down = new Map<string, number>();
  /** Of those, the ones first pressed while Cmd was down: their release is never reported. */
  const underMeta = new Set<string>();
  /** Keys given up as stale that are followed on after the guard has gone. */
  const carry = new Set<string>();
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
    target.document?.removeEventListener('fullscreenchange', onFullScreen);
    if (timer) target.clearInterval(timer);
    timer = 0;
    if (startTimer) target.clearInterval(startTimer);
    startTimer = 0;
    active.delete(detach);
  };
  active.add(detach);

  /** The input that started the screensaver is over: from here an input is a wake. */
  const endStart = () => {
    if (!starting) return;
    starting = false;
    if (startTimer) target.clearInterval(startTimer);
    startTimer = 0;
    // The pointer counts from where it is at its next move.
    moves.forgetPointer();
  };
  if (starting) {
    startTimer = target.setInterval(() => {
      const at = now();
      const since = at - startedAt;
      if (since >= WAKE_START_MAX_MS) endStart();
      else if (since >= WAKE_START_MIN_MS && at - startInputAt >= WAKE_START_QUIET_MS) endStart();
    }, CHECK_MS);
  }

  const settled = (at: number): boolean => {
    if (wokeAt === null) return false;
    // Woken by an alarm, nobody has touched anything yet: the first input is the waking one.
    if (waitsForInput && at - alarmAt < WAKE_ALARM_MS) return false;
    // Not in the background: nobody is kept from the app there, and a key
    // held across it is best met by the whole guard on return.
    if (!away && at - Math.max(wokeAt, backAt, alarmAt) >= WAKE_HARD_MS) {
      // Whatever is still down: a button is given up, a key is followed on.
      for (const code of down.keys()) carry.add(code);
      return true;
    }
    if (presses.size > 0) return false;
    if (down.size > 0) {
      // In the background no release is seen and no repeat arrives: wait for the window.
      if (away) return false;
      for (const [code, last] of down) {
        if (at - last < WAKE_KEY_STALE_MS) continue;
        down.delete(code);
        if (CARRY_KEYS.has(code)) carry.add(code);
      }
      if (down.size > 0) return false;
    }
    if (at - wheelAt < WAKE_WHEEL_GAP_MS && at - wokeAt < WAKE_WHEEL_MAX_MS) return false;
    if (at - releasedAt < WAKE_RELEASE_MS) return false;
    return at - lastAt >= WAKE_SETTLE_MS || at - settleFrom >= WAKE_MAX_MS;
  };
  const check = () => {
    if (!settled(now())) return;
    detach();
    // A key that was down from the start by hand and never let go is still
    // down: it is followed on like any key held through the wake, or its next
    // repeat would press the button that started the screensaver again.
    for (const code of heldFromStart) carry.add(code);
    if (carry.size > 0) carryKeys(carry, target, now, away);
    onClear();
  };
  /** The input that was waited for after an alarm has come: it is the waking input from here. */
  const inputCame = () => {
    if (!waitsForInput) return;
    waitsForInput = false;
    settleFrom = now();
  };
  const wake = () => {
    inputCame();
    if (wokeAt !== null) return;
    wokeAt = now();
    settleFrom = wokeAt;
    lastAt = Math.max(lastAt, wokeAt);
    timer = target.setInterval(check, CHECK_MS);
    onWake();
  };
  // Also for an alarm that comes while an earlier wake is still settling:
  // whoever reaches for a key because of it means to wake the screen.
  const wakeWithoutInput = () => {
    endStart();
    if (wokeAt === null) wake();
    waitsForInput = true;
    alarmAt = now();
  };

  const onKey = (event: Event) => {
    swallow(event);
    const at = now();
    const code = codeOf(event);
    if (starting) {
      // The key that started it, its repeats and its release: kept from the page, no wake.
      startInputAt = at;
      if (event.type === 'keydown') heldFromStart.add(code);
      else if (event.type === 'keyup') heldFromStart.delete(code);
      return;
    }
    if (heldFromStart.has(code)) {
      // Still the key that started it, held on: its release ends that.
      if (event.type === 'keyup') heldFromStart.delete(code);
      return;
    }
    if (
      byHand &&
      wokeAt === null &&
      event.type === 'keydown' &&
      (event as KeyboardEvent).repeat &&
      !pressedHere.has(code)
    ) {
      // A repeat of a key this guard never saw go down: it was down before the
      // start, and a system set to repeat slowly sends its first repeat only
      // now. It is the starting key, not a wake.
      heldFromStart.add(code);
      return;
    }
    if (event.type === 'keydown' && !(event as KeyboardEvent).repeat) pressedHere.add(code);
    if (event.type === 'keydown') {
      const key = event as KeyboardEvent;
      const under = key.metaKey && !isMeta(event);
      if (down.has(code)) {
        // Held from before: every keydown of it counts, whatever else is down.
        down.set(code, at);
      } else if (!under || key.repeat) {
        // A letter pressed while Cmd is down never reports its release, and
        // pressing it again is not a repeat: it is not waited for unless it
        // repeats. Cmd itself is.
        down.set(code, at);
        if (under) underMeta.add(code);
      } else if (CARRY_KEYS.has(code)) {
        // Not waited for, but followed: it may well still be down when Cmd is let go.
        carry.add(code);
      }
      wake();
    } else if (event.type === 'keyup') {
      down.delete(code);
      underMeta.delete(code);
      carry.delete(code);
      if (isMeta(event)) {
        // With Cmd let go, the keys pressed under it are done too. A key that
        // was down before Cmd still reports its release, and is waited for.
        for (const other of underMeta) {
          down.delete(other);
          if (CARRY_KEYS.has(other)) carry.add(other);
          else carry.delete(other);
        }
        underMeta.clear();
      }
    }
    if (wokeAt !== null) lastAt = at;
  };
  const onText = (event: Event) => {
    // It cannot be stopped from landing where it goes; with the focus on the
    // layer it has no field to land in. Kept from the page all the same.
    event.stopPropagation();
    if (starting) {
      startInputAt = now();
      return;
    }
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
    if (starting) {
      // The release of the starting click or tap, or the second click of a double click.
      startInputAt = at;
      return;
    }
    if (kind) presses.set(kind, at);
    if (up) {
      const touches = (event as TouchEvent).touches;
      if (up !== 'touch' || !touches || touches.length === 0) presses.delete(up);
      releasedAt = at;
    }
    // A click with no press before it (a switch device, a script) wakes too.
    if (kind || event.type === 'click') wake();
    if (wokeAt !== null) lastAt = at;
  };
  const onWheel = (event: Event) => {
    swallow(event);
    if (starting) {
      startInputAt = now();
      return;
    }
    wake();
    wheelAt = now();
  };
  const onMove = (event: Event) => {
    const move = event as PointerEvent;
    if (starting) {
      // The hand coming off the mouse after the click.
      startInputAt = now();
      return;
    }
    if (waitsForInput) {
      // After an alarm a real move of the mouse is the waking input.
      if (moves.pointerMove(move.clientX, move.clientY, now(), { anchorOnly: true })) {
        inputCame();
        lastAt = now();
      }
      return;
    }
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
    // A starting key that is let go in another window is let go unseen. If it
    // is still down on return, its repeats say so.
    heldFromStart.clear();
  }
  // The page is laid out again when the window enters or leaves full screen,
  // and a pointer that rests is then reported at another place: no move.
  function onFullScreen() {
    moves.forgetPointer();
    if (starting) startInputAt = now();
  }
  function onBack() {
    if (!away) return;
    away = false;
    const at = now();
    backAt = at;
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
  target.document?.addEventListener('fullscreenchange', onFullScreen);

  return { stop: detach, wake: wakeWithoutInput };
}

/** Input types that hold no text of their own: taking the focus from them stores nothing. */
const NO_TEXT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);
/** The message box: its draft stays where it is when the focus leaves. */
const COMPOSER = 'textarea[name="chat-message-input"]';

function holdsUnsavedText(element: Element | null): boolean {
  if (!element || element.matches(COMPOSER)) return false;
  const tag = element.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !NO_TEXT_TYPES.has((element as HTMLInputElement).type);
  // By the attribute: not every engine reports `isContentEditable`.
  return element.closest('[contenteditable]:not([contenteditable="false"])') !== null;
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
 * - the map's own camera screensaver is running (started by hand from a node);
 * - the cursor is in a field other than the message box. The screensaver takes
 *   the focus, and a settings field saves what is in it when it loses the
 *   focus: a number that is half typed would be stored.
 */
export function idleStartBlocked(
  mapScreensaverRunning: boolean,
  doc: Document = document
): boolean {
  if (mapScreensaverRunning) return true;
  if (holdsUnsavedText(doc.activeElement)) return true;
  const full = doc.fullscreenElement;
  if (full && full !== doc.documentElement && full !== doc.body) return true;
  // A modal layer switches the page under it off this way.
  if (doc.body.style.pointerEvents === 'none') return true;
  return doc.querySelector('[role="alertdialog"], [aria-modal="true"]') !== null;
}
