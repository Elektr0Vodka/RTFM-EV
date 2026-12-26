import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WAKE_KEY_STALE_MS,
  WAKE_MAX_MS,
  WAKE_PRESS_KEEP_MS,
  WAKE_SETTLE_MS,
  WAKE_WHEEL_MAX_MS,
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

function guard() {
  end = installWakeGuard({ onWake: () => (woke += 1), onClear: () => (cleared += 1) });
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

  it('a key held down: no repeat ever reaches the page, the guard stays until it is let go', () => {
    guard();
    key('keydown', 'Enter');
    for (let t = 0; t < 6000; t += 33) {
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
    // However long it is away: nothing is taken as let go in the background.
    pass(60_000);
    expect(cleared).toBe(0);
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
    pass(30_000);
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
    pass(60_000);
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
    pass(WAKE_PRESS_KEEP_MS - 500);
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
    expect(took).toBeGreaterThan(WAKE_PRESS_KEEP_MS - STEP);
    expect(took).toBeLessThanOrEqual(WAKE_PRESS_KEEP_MS + 2 * STEP);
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
    for (let t = 0; t < WAKE_WHEEL_MAX_MS + 400; t += 16) {
      const scrolled = fire('wheel', { deltaY: 30 } as WheelEventInit);
      if (t < WAKE_WHEEL_MAX_MS - 100) expect(scrolled).toBe(false);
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
    const stop = installWakeGuard({ onWake: () => {}, onClear: () => (done += 1) });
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

  it('a running map screensaver does', () => {
    expect(idleStartBlocked(true)).toBe(true);
  });
});
