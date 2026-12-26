import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WAKE_ALARM_MS,
  WAKE_CARRY_MS,
  WAKE_HARD_MS,
  WAKE_KEY_STALE_MS,
  WAKE_MAX_MS,
  WAKE_SETTLE_MS,
  WAKE_START_MAX_MS,
  WAKE_START_MIN_MS,
  WAKE_START_QUIET_MS,
  idleStartBlocked,
  installWakeGuard,
  stopAllWakeGuards,
} from '../cockpit/wakeGuard';

/**
 * The guard on its own, with the events a browser sends. `seen` is what the
 * page under the screensaver gets to handle: a listener on the document, where
 * the app's own handlers and a dialog's "pressed outside" listen.
 */
const PAGE_EVENTS = ['keydown', 'keyup', 'pointerdown', 'mousedown', 'mouseup', 'click', 'wheel'];
let seen: string[] = [];
const note = (event: Event) => {
  const key = event instanceof KeyboardEvent ? `:${event.code}` : '';
  seen.push(`${event.type}${key}`);
};

let woke = 0;
let cleared = 0;
let end: () => void = () => {};
let forceWake: () => void = () => {};

function guard() {
  const made = installWakeGuard({ onWake: () => (woke += 1), onClear: () => (cleared += 1) });
  end = made.stop;
  forceWake = made.wake;
}
/** True when the page may act on it (nobody cancelled it). */
function key(
  type: 'keydown' | 'keyup' | 'keypress',
  code: string,
  init: KeyboardEventInit = {},
  stamp = performance.now()
): boolean {
  const event = new KeyboardEvent(type, {
    code,
    key: code,
    bubbles: true,
    cancelable: true,
    ...init,
  });
  // When the system made the event, which is not always when the page gets to it.
  Object.defineProperty(event, 'timeStamp', { value: stamp });
  return document.body.dispatchEvent(event);
}
function beforeInput(): boolean {
  return document.body.dispatchEvent(new Event('beforeinput', { bubbles: true, cancelable: true }));
}
/**
 * One key typed as a browser sends it: down, the character, the text going in,
 * up. True when all of it is the page's (the character lands in the box).
 */
function typed(code: string): boolean {
  const all = [key('keydown', code), key('keypress', code), beforeInput(), key('keyup', code)];
  return all.every(Boolean);
}
function fire(type: string, init: MouseEventInit = {}): boolean {
  const Kind = type === 'wheel' ? WheelEvent : MouseEvent;
  // A click made with the mouse counts its presses; one made with Enter or Space says 0.
  return document.body.dispatchEvent(
    new Kind(type, { bubbles: true, cancelable: true, detail: 1, ...init })
  );
}
function touch(type: string, touches: number): boolean {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'touches', { value: { length: touches } });
  return document.body.dispatchEvent(event);
}
const pass = (ms: number) => vi.advanceTimersByTime(ms);
/** One step of the guard's own clock. */
const STEP = 40;
/** How long from now until the guard lets go, to the next step. */
function clearTime(limit = 20_000): number {
  let t = 0;
  while (cleared === 0 && t < limit) {
    pass(STEP);
    t += STEP;
  }
  return t;
}
function setVisible(visible: boolean) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => (visible ? 'visible' : 'hidden'),
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

beforeEach(() => {
  vi.useFakeTimers();
  seen = [];
  woke = 0;
  cleared = 0;
  for (const name of PAGE_EVENTS) document.addEventListener(name, note);
});

afterEach(() => {
  delete (document as { visibilityState?: string }).visibilityState;
  end();
  stopAllWakeGuards();
  for (const name of PAGE_EVENTS) document.removeEventListener(name, note);
  vi.useRealTimers();
});

describe('wake guard: keys', () => {
  it('a plain key: swallowed, and the guard goes a settle time after it is let go', () => {
    guard();
    expect(key('keydown', 'KeyX')).toBe(false);
    expect(woke).toBe(1);
    pass(100);
    expect(key('keyup', 'KeyX')).toBe(false);
    pass(WAKE_SETTLE_MS - 2 * STEP);
    expect(cleared).toBe(0);
    expect(typed('KeyY')).toBe(false);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(seen).toEqual([]);
    // From here everything is the user's.
    expect(typed('KeyX')).toBe(true);
    expect(seen).toEqual(['keydown:KeyX', 'keyup:KeyX']);
  });

  it('a key held down: the guard stays while it repeats, and no repeat ever reaches the page', () => {
    guard();
    key('keydown', 'Enter');
    for (let t = 0; t < 4000; t += 33) {
      pass(33);
      expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
      expect(key('keypress', 'Enter')).toBe(false);
      expect(beforeInput()).toBe(false);
    }
    expect(cleared).toBe(0);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(seen).toEqual([]);
  });

  it('a key held past the hard limit: the guard goes, the key is followed until it is let go', () => {
    guard();
    key('keydown', 'KeyX');
    for (let t = 0; t < 9000; t += 33) {
      pass(33);
      expect(key('keydown', 'KeyX', { repeat: true })).toBe(false);
      expect(key('keypress', 'KeyX')).toBe(false);
      if (t === 4000) expect(cleared).toBe(0);
      if (t > WAKE_HARD_MS + 100) {
        // The app is back, and every other key is typed.
        expect(cleared).toBe(1);
        if (t % 990 === 0) expect(typed('KeyA')).toBe(true);
      }
    }
    expect(key('keyup', 'KeyX')).toBe(false);
    expect(typed('KeyX')).toBe(true);
    expect(seen.filter((name) => name.endsWith('KeyX'))).toEqual(['keydown:KeyX', 'keyup:KeyX']);
  });

  it('repeats that are not marked as repeats, the first one late, are held off just the same', () => {
    guard();
    key('keydown', 'Enter');
    pass(60);
    typed('ShiftRight');
    // A slow repeat setting: the first repeat a good second after the press.
    pass(WAKE_KEY_STALE_MS - 200);
    for (let t = 0; t < 3000; t += 500) {
      expect(key('keydown', 'Enter')).toBe(false);
      pass(500);
    }
    expect(cleared).toBe(0);
    expect(seen).toEqual([]);
  });

  it('two taps of the waking key in a row are both the wake', () => {
    guard();
    key('keydown', 'Enter');
    pass(80);
    key('keyup', 'Enter');
    pass(380);
    expect(cleared).toBe(0);
    expect(key('keydown', 'Enter')).toBe(false);
    pass(80);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(seen).toEqual([]);
  });

  it('typing on without a pause: the keyboard is back about a second after the wake', () => {
    guard();
    let passed = 0;
    for (let t = 0; t < 3000; t += 120) {
      const down = key('keydown', 'KeyA');
      pass(60);
      key('keyup', 'KeyA');
      pass(60);
      if (t < WAKE_MAX_MS - 120) expect(down).toBe(false);
      if (down) passed += 1;
    }
    expect(cleared).toBe(1);
    // Everything after that second was typed.
    expect(passed).toBeGreaterThanOrEqual(14);
  });

  it('Tab does not move the focus, and a paste shortcut does not paste', () => {
    guard();
    expect(key('keydown', 'Tab')).toBe(false);
    expect(key('keyup', 'Tab')).toBe(false);
    expect(key('keydown', 'ControlLeft')).toBe(false);
    expect(key('keydown', 'KeyV', { ctrlKey: true })).toBe(false);
    // The paste would follow the key; it is cancelled with it.
    expect(beforeInput()).toBe(false);
    key('keyup', 'KeyV', { ctrlKey: true });
    key('keyup', 'ControlLeft');
    expect(seen).toEqual([]);
  });

  it('text from an input method wakes and is kept from the page', () => {
    guard();
    const onText = vi.fn();
    document.addEventListener('compositionstart', onText);
    document.addEventListener('input', onText);
    try {
      document.body.dispatchEvent(new Event('compositionstart', { bubbles: true }));
      document.body.dispatchEvent(new Event('input', { bubbles: true }));
      expect(woke).toBe(1);
      expect(onText).not.toHaveBeenCalled();
      expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    } finally {
      document.removeEventListener('compositionstart', onText);
      document.removeEventListener('input', onText);
    }
  });
});

describe('wake guard: a release that never comes', () => {
  it('a key with no release and no repeat counts as let go after the stale time, not before', () => {
    guard();
    key('keydown', 'CapsLock');
    pass(WAKE_KEY_STALE_MS - 2 * STEP);
    expect(cleared).toBe(0);
    expect(typed('KeyA')).toBe(false);
  });

  it('and then the guard goes, with nothing left behind', () => {
    guard();
    key('keydown', 'CapsLock');
    expect(clearTime()).toBeLessThanOrEqual(WAKE_KEY_STALE_MS + STEP);
    expect(typed('KeyA')).toBe(true);
  });

  it('Cmd+V whose letter is never released: gone a settle time after Cmd is let go', () => {
    guard();
    key('keydown', 'MetaLeft');
    key('keydown', 'KeyV', { metaKey: true });
    pass(150);
    key('keyup', 'MetaLeft');
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(fire('click')).toBe(true);
  });

  it('Cmd let go with a letter still repeating under it: the letter is not waited for', () => {
    guard();
    key('keydown', 'MetaLeft');
    key('keydown', 'KeyV', { metaKey: true });
    for (let t = 0; t < 300; t += 33) {
      pass(33);
      expect(key('keydown', 'KeyV', { metaKey: true, repeat: true })).toBe(false);
    }
    // The letter's release is never reported; Cmd's is.
    key('keyup', 'MetaLeft');
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
  });

  it('Cmd held and V pressed again and again: the presses do not keep the guard up', () => {
    guard();
    key('keydown', 'MetaLeft');
    const results: boolean[] = [];
    for (let t = 0; t < 6000; t += 600) {
      // Each one is a new press: not a repeat, and its release is never reported.
      results.push(key('keydown', 'KeyV', { metaKey: true }));
      pass(600);
    }
    // Swallowed while the wake settles, the user's own from then on.
    expect(results.slice(0, 2)).toEqual([false, false]);
    expect(results.slice(4)).toEqual([true, true, true, true, true, true]);
    expect(cleared).toBe(1);
  });

  it('the window goes to the background with Enter held: its repeats find the guard on return', () => {
    guard();
    key('keydown', 'Enter');
    pass(100);
    window.dispatchEvent(new Event('blur'));
    // Nothing is taken as let go in the background.
    pass(WAKE_HARD_MS - 1000);
    expect(cleared).toBe(0);
    // And however long it is away, the key is still followed on return.
    pass(20_000);
    window.dispatchEvent(new Event('focus'));
    for (let t = 0; t < 1000; t += 33) {
      expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
      pass(33);
    }
    expect(key('keyup', 'Enter')).toBe(false);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(seen).toEqual([]);
  });

  it('back from the background with the key let go unseen: the stale time counts from the return', () => {
    guard();
    key('keydown', 'AltLeft');
    window.dispatchEvent(new Event('blur'));
    pass(2000);
    expect(cleared).toBe(0);
    window.dispatchEvent(new Event('focus'));
    pass(WAKE_KEY_STALE_MS - 2 * STEP);
    expect(cleared).toBe(0);
    expect(clearTime()).toBeLessThanOrEqual(3 * STEP);
    expect(typed('KeyA')).toBe(true);
  });

  it('a hidden tab counts as the background too', () => {
    guard();
    key('keydown', 'Enter');
    setVisible(false);
    pass(2000);
    expect(cleared).toBe(0);
    setVisible(true);
    expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
    pass(WAKE_KEY_STALE_MS - 2 * STEP);
    expect(cleared).toBe(0);
    expect(clearTime()).toBeLessThanOrEqual(3 * STEP);
  });

  it('in the background with no key down the guard goes as usual', () => {
    guard();
    typed('KeyX');
    window.dispatchEvent(new Event('blur'));
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
  });
});

describe('wake guard: a held key that repeats slowly', () => {
  // Slow-keys settings: the first repeat and every next one seconds apart.
  const cases: [string, number, number][] = [
    ['Enter', 1800, 4],
    ['Enter', 5000, 4],
    ['Enter', 12_000, 2],
    ['Space', 1800, 4],
    ['Space', 5000, 4],
    ['Space', 12_000, 2],
    ['Backspace', 1800, 4],
  ];
  for (const [code, gap, count] of cases) {
    for (const repeat of [true, false]) {
      it(`${code} held, a repeat every ${gap} ms, ${repeat ? 'marked' : 'not marked'}: none reaches the page`, () => {
        guard();
        key('keydown', code);
        for (let i = 0; i < count; i++) {
          pass(gap);
          expect(key('keydown', code, { repeat })).toBe(false);
          expect(key('keypress', code)).toBe(false);
          // The guard itself has gone: every other key is typed.
          expect(cleared).toBe(1);
          expect(typed('KeyA')).toBe(true);
        }
        pass(300);
        // Its release is swallowed too (Space would press a button on it), then it is the user's.
        expect(key('keyup', code)).toBe(false);
        expect(seen.filter((name) => name.endsWith(`:${code}`))).toEqual([]);
        expect(typed(code)).toBe(true);
      });
    }
  }

  it('Enter held for over a second, Cmd tapped: Enter is still waited for', () => {
    guard();
    key('keydown', 'Enter');
    for (let t = 0; t < 1200; t += 40) {
      pass(40);
      key('keydown', 'Enter', { repeat: true });
    }
    key('keydown', 'MetaLeft');
    pass(20);
    // While Cmd is down the repeat carries its flag, with its mark or without.
    expect(key('keydown', 'Enter', { metaKey: true })).toBe(false);
    expect(key('keydown', 'Enter', { metaKey: true, repeat: true })).toBe(false);
    pass(20);
    key('keyup', 'MetaLeft');
    for (let t = 0; t < 1200; t += 40) {
      pass(40);
      expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
    }
    expect(cleared).toBe(0);
    expect(seen).toEqual([]);
  });

  it('a letter that repeats under Cmd is waited for while it repeats', () => {
    guard();
    key('keydown', 'MetaLeft');
    key('keydown', 'KeyV', { metaKey: true });
    for (let t = 0; t < 2500; t += 33) {
      pass(33);
      expect(key('keydown', 'KeyV', { metaKey: true, repeat: true })).toBe(false);
    }
    // Cmd itself has gone stale by now; the letter under it has not.
    expect(cleared).toBe(0);
  });

  it('a letter gone stale is not followed: only keys that act by themselves are', () => {
    guard();
    key('keydown', 'KeyX');
    pass(1800);
    expect(cleared).toBe(1);
    expect(key('keydown', 'KeyX', { repeat: true })).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a followed key whose release never comes is given up 30 s after its last keydown', () => {
    guard();
    key('keydown', 'Enter');
    pass(WAKE_KEY_STALE_MS + 100);
    expect(cleared).toBe(1);
    // Thirty seconds, as a number: the time itself is what is tested.
    pass(29_000);
    expect(key('keydown', 'Enter')).toBe(false);
    // That keydown counts: the time starts again.
    pass(29_000);
    expect(key('keydown', 'Enter')).toBe(false);
    pass(30_100);
    expect(vi.getTimerCount()).toBe(0);
    expect(typed('Enter')).toBe(true);
  });

  it('Enter held for 42 s at the usual repeat rate: no repeat ever reaches the page', () => {
    guard();
    key('keydown', 'Enter');
    pass(500);
    let reached = 0;
    for (let t = 500; t < 42_000; t += 33) {
      if (key('keydown', 'Enter', { repeat: true })) reached += 1;
      if (key('keypress', 'Enter')) reached += 1;
      pass(33);
    }
    expect(reached).toBe(0);
    expect(cleared).toBe(1);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(typed('Enter')).toBe(true);
    expect(seen.filter((name) => name.endsWith(':Enter'))).toEqual([
      'keydown:Enter',
      'keyup:Enter',
    ]);
  });

  it('a followed key is given up by the time on the clock, also when its timer is late', () => {
    // A page that was frozen: the clock has moved on, the timers have not run yet.
    let clock = 1000;
    let done = 0;
    const tick = (ms: number) => {
      for (let t = 0; t < ms; t += STEP) {
        clock += STEP;
        pass(STEP);
      }
    };
    installWakeGuard({ onWake: () => {}, onClear: () => (done += 1), now: () => clock });
    key('keydown', 'Enter');
    tick(WAKE_KEY_STALE_MS + 200);
    expect(done).toBe(1);
    clock += 29_000;
    expect(key('keydown', 'Enter')).toBe(false);
    clock += 30_100;
    expect(key('keydown', 'Enter')).toBe(true);
  });

  it('a followed key is let go of by itself when its time is up, without a key to notice it', () => {
    guard();
    key('keydown', 'Enter');
    pass(WAKE_KEY_STALE_MS + 100);
    expect(cleared).toBe(1);
    const removed = vi.spyOn(window, 'removeEventListener');
    pass(WAKE_CARRY_MS + 100);
    expect(removed.mock.calls.map((call) => call[0])).toEqual(
      expect.arrayContaining(['keydown', 'keypress', 'keyup', 'blur'])
    );
    removed.mockRestore();
  });

  it('a followed key, the window away and back: a marked repeat is swallowed, a plain press is new', () => {
    guard();
    key('keydown', 'Enter');
    pass(WAKE_KEY_STALE_MS + 100);
    expect(cleared).toBe(1);
    window.dispatchEvent(new Event('blur'));
    pass(3000);
    window.dispatchEvent(new Event('focus'));
    expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
    expect(key('keydown', 'Enter')).toBe(true);
    // And from that press on nothing of it is swallowed.
    expect(key('keydown', 'Enter', { repeat: true })).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a followed key and a tab that was hidden since: a plain press is new', () => {
    guard();
    key('keydown', 'Enter');
    pass(WAKE_KEY_STALE_MS + 100);
    expect(cleared).toBe(1);
    setVisible(false);
    pass(3000);
    setVisible(true);
    expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
    expect(key('keydown', 'Enter')).toBe(true);
  });

  it('the hard limit does not run in the background: a held Enter meets the whole guard on return', () => {
    guard();
    key('keydown', 'Enter');
    window.dispatchEvent(new Event('blur'));
    pass(WAKE_HARD_MS + 2000);
    expect(cleared).toBe(0);
    window.dispatchEvent(new Event('focus'));
    // Marked or not: still held, still swallowed.
    for (let t = 0; t < WAKE_HARD_MS - 400; t += 400) {
      expect(key('keydown', 'Enter', { repeat: t % 800 === 0 })).toBe(false);
      pass(400);
    }
    expect(cleared).toBe(0);
    // The limit counts from the return.
    for (let t = 0; t < 1200; t += 400) {
      pass(400);
      expect(key('keydown', 'Enter')).toBe(false);
    }
    expect(cleared).toBe(1);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(typed('Enter')).toBe(true);
  });

  it('typing with overlapping keys does not keep the guard up past its hard limit', () => {
    guard();
    let typedAfter = 0;
    let lostAfter = 0;
    // Each key is held 120 ms and the next comes after 100: one is always down.
    const codes = ['KeyA', 'KeyS', 'KeyD', 'KeyF'];
    for (let i = 0; i < 80; i++) {
      const code = codes[i % codes.length];
      const at = i * 100;
      const down = key('keydown', code);
      pass(20);
      if (i > 0) key('keyup', codes[(i - 1) % codes.length]);
      pass(80);
      if (at > WAKE_HARD_MS + 300) {
        if (down) typedAfter += 1;
        else lostAfter += 1;
      }
    }
    expect(cleared).toBe(1);
    expect(lostAfter).toBe(0);
    expect(typedAfter).toBeGreaterThan(20);
  });
});

describe('wake guard: Enter and Space pressed under Cmd', () => {
  // On a Mac a key let go while Cmd is down never reports its release, so
  // nothing says whether it is still held.
  const cmdEnter = () => {
    key('keydown', 'MetaLeft');
    key('keydown', 'Enter', { metaKey: true });
  };

  for (const repeat of [true, false]) {
    it(`Cmd+Enter wakes, Cmd let go, Enter held with a slow repeat (${repeat ? 'marked' : 'not marked'}): swallowed`, () => {
      guard();
      cmdEnter();
      pass(100);
      key('keyup', 'MetaLeft');
      // Enter is not waited for: the app is back after the usual settle time.
      expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
      for (let i = 0; i < 3; i++) {
        pass(1800);
        expect(key('keydown', 'Enter', { repeat })).toBe(false);
      }
      expect(key('keyup', 'Enter')).toBe(false);
      expect(typed('Enter')).toBe(true);
      expect(seen.filter((name) => name.endsWith(':Enter'))).toEqual([
        'keydown:Enter',
        'keyup:Enter',
      ]);
    });
  }

  it('Cmd still down and Enter repeating without its mark: swallowed', () => {
    guard();
    cmdEnter();
    // Cmd itself goes stale; nothing else is waited for.
    expect(clearTime()).toBeLessThanOrEqual(WAKE_KEY_STALE_MS + 2 * STEP);
    pass(300);
    expect(key('keydown', 'Enter', { metaKey: true })).toBe(false);
    pass(1800);
    expect(key('keydown', 'Enter', { metaKey: true })).toBe(false);
  });

  it('Enter repeating under Cmd, Cmd let go: Enter is followed, not forgotten', () => {
    guard();
    cmdEnter();
    for (let t = 0; t < 400; t += 33) {
      pass(33);
      key('keydown', 'Enter', { metaKey: true, repeat: true });
    }
    key('keyup', 'MetaLeft');
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    pass(1800);
    expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
  });

  it('its release seen while the guard stands: it is not followed afterwards', () => {
    guard();
    cmdEnter();
    pass(60);
    key('keyup', 'MetaLeft');
    pass(60);
    key('keyup', 'Enter');
    clearTime();
    expect(cleared).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
    expect(typed('Enter')).toBe(true);
  });

  it('its release lost: the next press of Enter is swallowed, the one after is not', () => {
    guard();
    cmdEnter();
    pass(60);
    // Enter is let go while Cmd is down: no keyup for it. Then Cmd.
    key('keyup', 'MetaLeft');
    clearTime();
    pass(3000);
    // The known cost: this press cannot be told from a repeat.
    expect(key('keydown', 'Enter')).toBe(false);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(typed('Enter')).toBe(true);
  });

  it('the window away when the guard goes: a plain press on return is new', () => {
    guard();
    cmdEnter();
    key('keyup', 'MetaLeft');
    window.dispatchEvent(new Event('blur'));
    clearTime();
    expect(cleared).toBe(1);
    window.dispatchEvent(new Event('focus'));
    expect(key('keydown', 'Enter')).toBe(true);
  });
});

describe('wake guard: waking without a key or a press', () => {
  it('a click with no press before it wakes, and is not for the page', () => {
    guard();
    expect(fire('click')).toBe(false);
    expect(woke).toBe(1);
    expect(seen).toEqual([]);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
  });

  it('woken by the host (an alarm), nobody touches anything: the guard stands for four seconds', () => {
    guard();
    forceWake();
    expect(woke).toBe(1);
    // Four seconds, as a number.
    pass(3900);
    expect(cleared).toBe(0);
    pass(200);
    expect(cleared).toBe(1);
    expect(WAKE_ALARM_MS).toBe(4000);
    forceWake();
    expect(woke).toBe(1);
  });

  it('woken by the host: the first key after it is the waking key, and is swallowed', () => {
    guard();
    forceWake();
    pass(700);
    expect(typed('Enter')).toBe(false);
    expect(seen).toEqual([]);
    // From there the usual settle time, not the rest of the four seconds.
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(typed('Enter')).toBe(true);
  });

  it('woken by the host: a real move of the mouse is the waking input, a jitter is not', () => {
    guard();
    forceWake();
    const move = (x: number, y: number) =>
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
    move(400, 300);
    move(401, 301);
    pass(1000);
    expect(cleared).toBe(0);
    move(430, 300);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
  });

  for (const at of [700, 1500, 3000]) {
    it(`woken by the host, Enter at ${at} ms and again right behind it: both are the wake`, () => {
      guard();
      forceWake();
      pass(at);
      expect(key('keydown', 'Enter')).toBe(false);
      pass(60);
      expect(key('keyup', 'Enter')).toBe(false);
      pass(60);
      // The second tap of a double tap, as after any wake.
      expect(typed('Enter')).toBe(false);
      pass(380);
      expect(typed('Enter')).toBe(false);
      expect(seen).toEqual([]);
      expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
      expect(typed('Enter')).toBe(true);
    });
  }

  it('woken by the host, then typing on without a pause: the keyboard is back about a second after the first key', () => {
    guard();
    forceWake();
    pass(2000);
    let through = 0;
    for (let t = 0; t < 2400; t += 120) {
      const down = key('keydown', 'KeyA');
      pass(60);
      key('keyup', 'KeyA');
      pass(60);
      if (t < 800) expect(down).toBe(false);
      if (down) through += 1;
    }
    expect(cleared).toBe(1);
    expect(through).toBeGreaterThanOrEqual(8);
  });

  it('woken by the host, the mouse moves and typing follows at once: the second counts from the move', () => {
    guard();
    forceWake();
    const move = (x: number, y: number) =>
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
    move(400, 300);
    pass(2000);
    move(440, 300);
    const taken: boolean[] = [];
    for (let t = 0; t < 1560; t += 120) {
      pass(60);
      taken.push(key('keydown', 'KeyA'));
      pass(60);
      key('keyup', 'KeyA');
    }
    // Swallowed for the first second after the move, typed after it.
    expect(taken.slice(0, 7)).toEqual(Array(7).fill(false));
    expect(taken.slice(-3)).toEqual([true, true, true]);
  });

  it('an alarm while a key wake is still settling: the next key is the waking key too', () => {
    guard();
    typed('KeyX');
    pass(200);
    forceWake();
    expect(woke).toBe(1);
    // The settle time of the key has long gone by; the alarm's wait stands.
    pass(700);
    expect(cleared).toBe(0);
    expect(typed('Enter')).toBe(false);
    expect(seen).toEqual([]);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(typed('Enter')).toBe(true);
  });

  it('an alarm while a wake is settling, and nobody touches anything: four seconds from the alarm', () => {
    guard();
    typed('KeyX');
    pass(300);
    forceWake();
    pass(3900);
    expect(cleared).toBe(0);
    pass(200);
    expect(cleared).toBe(1);
  });

  it('woken by an input, not by the host: no four seconds', () => {
    guard();
    typed('KeyX');
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
  });
});

describe('wake guard: mouse, touch and wheel', () => {
  it('a click: nothing of it reaches the page, the press is cancelled so the focus stays', () => {
    guard();
    // The pointer press is only kept from the page; the mouse press is cancelled.
    expect(fire('pointerdown')).toBe(true);
    expect(fire('mousedown')).toBe(false);
    expect(woke).toBe(1);
    pass(90);
    expect(fire('pointerup')).toBe(false);
    expect(fire('mouseup')).toBe(false);
    expect(fire('click')).toBe(false);
    expect(seen).toEqual([]);
    pass(WAKE_SETTLE_MS - 2 * STEP);
    expect(cleared).toBe(0);
    expect(clearTime()).toBeLessThanOrEqual(3 * STEP);
    expect(fire('click')).toBe(true);
  });

  it('a button held for seconds: the guard waits for its release and its click', () => {
    guard();
    fire('pointerdown');
    fire('mousedown');
    pass(WAKE_HARD_MS - 500);
    expect(cleared).toBe(0);
    expect(fire('pointerup')).toBe(false);
    expect(fire('mouseup')).toBe(false);
    expect(fire('click')).toBe(false);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(seen).toEqual([]);
  });

  it('the click behind a late release is still swallowed', () => {
    guard();
    fire('pointerdown');
    fire('mousedown');
    // Past every wait: only the button is still held up.
    pass(2000);
    fire('pointerup');
    fire('mouseup');
    pass(STEP);
    expect(cleared).toBe(0);
    expect(fire('click')).toBe(false);
    expect(seen).toEqual([]);
  });

  it('a button whose release never comes is given up after a while', () => {
    guard();
    fire('pointerdown');
    fire('mousedown');
    const took = clearTime();
    expect(took).toBeGreaterThan(WAKE_HARD_MS - STEP);
    expect(took).toBeLessThanOrEqual(WAKE_HARD_MS + 2 * STEP);
  });

  it('the mouse comes back with no button down: the missed release is seen', () => {
    guard();
    fire('pointerdown');
    fire('mousedown');
    pass(700);
    window.dispatchEvent(
      Object.assign(new MouseEvent('pointermove', { buttons: 0 }), { pointerType: 'mouse' })
    );
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
  });

  it('a button let go in another window: not waited for', () => {
    guard();
    fire('pointerdown');
    fire('mousedown');
    pass(100);
    window.dispatchEvent(new Event('blur'));
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS);
  });

  it('a touch: waited for until the last finger is lifted', () => {
    guard();
    touch('touchstart', 2);
    pass(100);
    expect(touch('touchend', 1)).toBe(false);
    pass(2000);
    expect(cleared).toBe(0);
    expect(touch('touchend', 0)).toBe(false);
    expect(clearTime()).toBeLessThanOrEqual(WAKE_SETTLE_MS + 2 * STEP);
    expect(seen).toEqual([]);
  });

  it('a spin of the wheel with momentum scrolls nothing, a new spin after it does', () => {
    guard();
    for (let t = 0; t < 1400; t += 16) {
      expect(fire('wheel', { deltaY: 30 } as WheelEventInit)).toBe(false);
      pass(16);
    }
    // Still turning: the guard stays past its usual second.
    expect(cleared).toBe(0);
    expect(clearTime()).toBeLessThanOrEqual(200);
    expect(seen).toEqual([]);
    expect(fire('wheel', { deltaY: 30 } as WheelEventInit)).toBe(true);
    expect(seen).toEqual(['wheel']);
  });

  it('a wheel that never stops is waited for no longer than its limit', () => {
    guard();
    let through = 0;
    // Two seconds, as a number: the limit itself is what is tested.
    for (let t = 0; t < 2400; t += 16) {
      const scrolled = fire('wheel', { deltaY: 30 } as WheelEventInit);
      if (t < 1900) expect(scrolled).toBe(false);
      if (scrolled) through += 1;
      pass(16);
    }
    expect(cleared).toBe(1);
    expect(through).toBeGreaterThan(10);
  });

  it('a real move of the mouse wakes, the first position and a jitter do not', () => {
    guard();
    const move = (x: number, y: number) =>
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
    move(400, 300);
    move(402, 301);
    expect(woke).toBe(0);
    move(420, 300);
    expect(woke).toBe(1);
    // Moving on does not hold the guard up.
    for (let t = 0; t < WAKE_SETTLE_MS; t += STEP) {
      move(420 + t, 300);
      pass(STEP);
    }
    expect(clearTime()).toBeLessThanOrEqual(2 * STEP);
  });
});

describe('wake guard: a screensaver started by hand', () => {
  function byHand() {
    const made = installWakeGuard({
      byHand: true,
      onWake: () => (woke += 1),
      onClear: () => (cleared += 1),
    });
    end = made.stop;
    forceWake = made.wake;
  }
  const move = (x: number, y: number) =>
    document.body.dispatchEvent(
      new MouseEvent('pointermove', { bubbles: true, clientX: x, clientY: y })
    );

  it('the click that started it does not end it: its release, a second click, the hand on the mouse', () => {
    byHand();
    // A double click: the second press and release come right behind the first click.
    pass(120);
    fire('pointerdown');
    expect(fire('mousedown')).toBe(false);
    fire('pointerup');
    fire('mouseup');
    expect(fire('click')).toBe(false);
    // The hand lets go of the mouse and moves it a good way.
    for (let i = 1; i <= 6; i += 1) {
      pass(40);
      move(100 + i * 15, 100);
    }
    expect(woke).toBe(0);
    expect(seen).toEqual([]);
    // Quiet for a moment: from here an input is a wake.
    pass(WAKE_START_MIN_MS + WAKE_START_QUIET_MS);
    expect(woke).toBe(0);
    // The pointer counts from where it is now: a tremble is nothing, a real move wakes.
    move(190, 100);
    move(192, 101);
    expect(woke).toBe(0);
    move(210, 100);
    expect(woke).toBe(1);
  });

  it('the tap that started it does not end it, and the next tap does', () => {
    byHand();
    // What a phone still sends after the tap that pressed the button.
    touch('touchend', 0);
    fire('mouseup');
    fire('click');
    expect(woke).toBe(0);
    pass(WAKE_START_MIN_MS + WAKE_START_QUIET_MS + STEP);
    touch('touchstart', 1);
    expect(woke).toBe(1);
    expect(seen).toEqual([]);
  });

  it('Enter that started it: its repeats and its release are not a wake, the next key is', () => {
    byHand();
    // Held a little too long: it repeats, long past the shortest wait.
    for (let t = 0; t < WAKE_START_MIN_MS + 400; t += 40) {
      expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
      pass(40);
    }
    expect(woke).toBe(0);
    expect(key('keyup', 'Enter')).toBe(false);
    pass(WAKE_START_QUIET_MS + STEP);
    expect(woke).toBe(0);
    expect(key('keydown', 'KeyA')).toBe(false);
    expect(woke).toBe(1);
    expect(seen).toEqual([]);
  });

  it('a key still down when the longest wait is over is no wake until it is let go', () => {
    byHand();
    for (let t = 0; t < WAKE_START_MAX_MS + 200; t += 40) {
      key('keydown', 'Enter', { repeat: true });
      pass(40);
    }
    // Still repeating: not a wake, and still not for the page.
    expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
    expect(woke).toBe(0);
    // Another key is.
    expect(key('keydown', 'Escape')).toBe(false);
    expect(woke).toBe(1);
    // And once let go, Enter is a key like any other.
    end();
    woke = 0;
    byHand();
    for (let t = 0; t < WAKE_START_MAX_MS + 200; t += 40) {
      key('keydown', 'Enter', { repeat: true });
      pass(40);
    }
    key('keyup', 'Enter');
    expect(woke).toBe(0);
    key('keydown', 'Enter');
    expect(woke).toBe(1);
  });

  it('Enter held from the start through a wake by the mouse is still not for the page after the guard has gone', () => {
    byHand();
    let at = 0;
    const repeat = () => key('keydown', 'Enter', { repeat: true });
    // Held on the button that started it, and repeating all the while.
    for (; at < WAKE_START_MAX_MS + 500; at += 40) {
      expect(repeat()).toBe(false);
      pass(40);
    }
    expect(woke).toBe(0);
    // The mouse moves: a wake.
    move(100, 100);
    move(160, 130);
    expect(woke).toBe(1);
    // The guard goes while Enter is still down; its repeats must not press the button again.
    for (let more = 0; more < 3000; more += 40) {
      expect(repeat()).toBe(false);
      pass(40);
    }
    expect(cleared).toBe(1);
    expect(repeat()).toBe(false);
    expect(seen).toEqual([]);
    // Let go: the next press of Enter is the user's.
    expect(key('keyup', 'Enter')).toBe(false);
    expect(key('keydown', 'Enter')).toBe(true);
  });

  it('a held key whose first repeat comes late (a slow repeat setting) does not end the run it started', () => {
    for (const firstRepeatAt of [900, 1000, 1800, 2600]) {
      woke = 0;
      byHand();
      pass(firstRepeatAt);
      // Enter was pressed before the guard came up: this is its first repeat.
      expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
      pass(400);
      key('keydown', 'Enter', { repeat: true });
      expect(woke, `first repeat at ${firstRepeatAt}`).toBe(0);
      key('keyup', 'Enter');
      // A key pressed anew is a wake.
      key('keydown', 'KeyA');
      expect(woke).toBe(1);
      end();
    }
  });

  it('a held key let go in another window is forgotten: the next press of it is a wake', () => {
    byHand();
    for (let at = 0; at < WAKE_START_MIN_MS + 400; at += 40) {
      key('keydown', 'Enter', { repeat: true });
      pass(40);
    }
    // Alt+Tab away with Enter down; it is let go there, unseen.
    window.dispatchEvent(new Event('blur'));
    pass(500);
    window.dispatchEvent(new Event('focus'));
    expect(woke).toBe(0);
    key('keydown', 'Enter');
    expect(woke).toBe(1);
  });

  it('the pointer counts anew when the window goes full screen under it', () => {
    byHand();
    pass(WAKE_START_MIN_MS + WAKE_START_QUIET_MS + STEP);
    move(100, 100);
    // The page is laid out again in full screen: the resting pointer is reported somewhere else.
    document.dispatchEvent(new Event('fullscreenchange'));
    move(100, 160);
    expect(woke).toBe(0);
    move(101, 161);
    expect(woke).toBe(0);
    move(140, 190);
    expect(woke).toBe(1);
  });

  it('somebody who keeps moving the mouse wakes it after the longest wait', () => {
    byHand();
    let x = 0;
    for (let t = 0; t < WAKE_START_MAX_MS + 400 && woke === 0; t += 40) {
      x += 10;
      move(x, 50);
      pass(40);
    }
    expect(woke).toBe(1);
  });

  it('nothing is a wake before the shortest wait, however quiet it was', () => {
    byHand();
    pass(WAKE_START_MIN_MS - 2 * STEP);
    expect(key('keydown', 'KeyA')).toBe(false);
    key('keyup', 'KeyA');
    fire('wheel');
    expect(woke).toBe(0);
    expect(seen).toEqual([]);
  });

  it('an alarm ends the wait at once', () => {
    byHand();
    pass(100);
    forceWake();
    expect(woke).toBe(1);
    // The first input after it is the waking one, as after any alarm.
    expect(key('keydown', 'Enter')).toBe(false);
    key('keyup', 'Enter');
    expect(clearTime()).toBeLessThanOrEqual(WAKE_MAX_MS + 2 * STEP);
  });

  it('a start by itself has no such wait', () => {
    guard();
    key('keydown', 'KeyA');
    expect(woke).toBe(1);
  });
});

describe('wake guard: when it goes, it is gone', () => {
  it('takes every listener and its timer off the window', () => {
    const counts = new Map<string, number>();
    const count = (name: string, by: number) => counts.set(name, (counts.get(name) ?? 0) + by);
    const spies = [
      vi.spyOn(window, 'addEventListener').mockImplementation((name) => count(name, 1)),
      vi.spyOn(window, 'removeEventListener').mockImplementation((name) => count(name, -1)),
      vi.spyOn(document, 'addEventListener').mockImplementation((name) => count(`doc:${name}`, 1)),
      vi
        .spyOn(document, 'removeEventListener')
        .mockImplementation((name) => count(`doc:${name}`, -1)),
    ];
    const timersBefore = vi.getTimerCount();
    let done = 0;
    const { stop } = installWakeGuard({ onWake: () => {}, onClear: () => (done += 1) });
    const held = [...counts.entries()].filter(([, n]) => n !== 0).map(([name]) => name);
    // It listens for all of these while it stands.
    for (const name of ['keydown', 'beforeinput', 'compositionstart', 'click', 'wheel', 'blur']) {
      expect(held).toContain(name);
    }
    expect(held).toContain('focus');
    expect(held).toContain('doc:visibilitychange');
    stop();
    for (const spy of spies) spy.mockRestore();
    expect([...counts.entries()].filter(([, n]) => n !== 0)).toEqual([]);
    expect(vi.getTimerCount()).toBe(timersBefore);
    expect(done).toBe(0);
  });

  it('after it has let go by itself no timer is left and nothing is swallowed', () => {
    const timersBefore = vi.getTimerCount();
    guard();
    typed('KeyX');
    expect(vi.getTimerCount()).toBe(timersBefore + 1);
    clearTime();
    expect(cleared).toBe(1);
    expect(vi.getTimerCount()).toBe(timersBefore);
    pass(10_000);
    expect(cleared).toBe(1);
    expect(typed('Enter')).toBe(true);
    expect(fire('mousedown')).toBe(true);
    expect(fire('wheel')).toBe(true);
  });

  it('ended by the host after the wake: gone at once, and it does not report a settle', () => {
    guard();
    key('keydown', 'KeyX');
    end();
    pass(5000);
    expect(cleared).toBe(0);
    expect(key('keydown', 'KeyX')).toBe(true);
  });

  it('ended before any input, it holds on to nothing', () => {
    guard();
    end();
    expect(key('keydown', 'KeyX')).toBe(true);
    expect(fire('click')).toBe(true);
    expect(woke).toBe(0);
  });

  it('the settle wait is not cut short by the cap while a key is down', () => {
    guard();
    key('keydown', 'KeyZ');
    pass(WAKE_MAX_MS + 200);
    expect(cleared).toBe(0);
  });
});

describe('when the screensaver may not start by itself', () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.body.style.pointerEvents = '';
  });
  const add = (attrs: Record<string, string>) => {
    const el = document.createElement('div');
    for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
    document.body.append(el);
  };

  it('a real modal blocks it', () => {
    expect(idleStartBlocked(false)).toBe(false);
    add({ role: 'alertdialog' });
    expect(idleStartBlocked(false)).toBe(true);
    document.body.replaceChildren();
    add({ role: 'dialog', 'aria-modal': 'true' });
    expect(idleStartBlocked(false)).toBe(true);
    document.body.replaceChildren();
    // A modal layer that switches the page under it off.
    document.body.style.pointerEvents = 'none';
    expect(idleStartBlocked(false)).toBe(true);
  });

  it('a card or panel that leaves the page usable does not', () => {
    add({ role: 'dialog', 'aria-modal': 'false' });
    add({ role: 'dialog' });
    expect(idleStartBlocked(false)).toBe(false);
  });

  it('the cursor in a field other than the message box does: taking the focus would save it', () => {
    const add = (html: string) => {
      document.body.insertAdjacentHTML('beforeend', html);
      const element = document.body.lastElementChild as HTMLElement;
      element.focus();
      return element;
    };
    const made: HTMLElement[] = [];
    try {
      for (const html of [
        '<input type="number" value="1" />',
        '<input value="" />',
        '<textarea></textarea>',
        '<select><option>a</option></select>',
        '<div contenteditable="true" tabindex="0">note</div>',
        '<div contenteditable tabindex="0"><span tabindex="0">inner</span></div>',
      ]) {
        made.push(add(html));
        expect(document.activeElement).toBe(made[made.length - 1]);
        expect(idleStartBlocked(false), html).toBe(true);
      }
      for (const html of [
        '<textarea name="chat-message-input"></textarea>',
        '<input type="checkbox" />',
        '<button type="button">b</button>',
        '<div contenteditable="false" tabindex="0">fixed</div>',
      ]) {
        made.push(add(html));
        expect(document.activeElement).toBe(made[made.length - 1]);
        expect(idleStartBlocked(false), html).toBe(false);
      }
    } finally {
      for (const element of made) element.remove();
    }
  });

  it('a running map screensaver does', () => {
    expect(idleStartBlocked(true)).toBe(true);
  });
});
