import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  WAKE_MAX_MS,
  WAKE_SHIELD_MS,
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
/** How long the shield stood after the wake, to the next 40 ms. */
function shieldTime(limit = 5000): number {
  let t = 0;
  while (cleared === 0 && t < limit) {
    pass(40);
    t += 40;
  }
  return t;
}

beforeEach(() => {
  vi.useFakeTimers();
  seen = [];
  woke = 0;
  cleared = 0;
  for (const name of PAGE_EVENTS) document.addEventListener(name, note);
});

afterEach(() => {
  end();
  stopAllWakeGuards();
  for (const name of PAGE_EVENTS) document.removeEventListener(name, note);
  vi.useRealTimers();
});

describe('wake guard: keys', () => {
  it('a plain key: swallowed, the shield goes soon after it is let go', () => {
    guard();
    expect(key('keydown', 'KeyX')).toBe(false);
    expect(woke).toBe(1);
    pass(100);
    expect(key('keyup', 'KeyX')).toBe(false);
    expect(shieldTime()).toBeLessThanOrEqual(WAKE_SHIELD_MS + 80);
    expect(seen).toEqual([]);
    // The next press is the user's.
    expect(key('keydown', 'KeyX')).toBe(true);
    expect(seen).toEqual(['keydown:KeyX']);
  });

  it('a key held down: no repeat ever reaches the page, and the shield still goes after a second', () => {
    guard();
    key('keydown', 'Enter');
    let shieldStood = 0;
    for (let t = 0; t < 6000; t += 30) {
      pass(30);
      if (cleared === 0) shieldStood = t + 30;
      expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
    }
    expect(shieldStood).toBeLessThanOrEqual(WAKE_MAX_MS + 80);
    expect(cleared).toBe(1);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(seen).toEqual([]);
    pass(300);
    expect(key('keydown', 'Enter')).toBe(true);
  });

  it('two keys: each is followed until its own release', () => {
    guard();
    key('keydown', 'KeyA');
    pass(50);
    key('keydown', 'KeyB');
    pass(50);
    expect(key('keyup', 'KeyB')).toBe(false);
    pass(1500);
    expect(cleared).toBe(1);
    // A is still down: its repeats are not the page's.
    expect(key('keydown', 'KeyA', { repeat: true })).toBe(false);
    // B was let go and is pressed anew.
    expect(key('keydown', 'KeyB')).toBe(true);
    expect(key('keyup', 'KeyA')).toBe(false);
    pass(200);
    expect(key('keydown', 'KeyA')).toBe(true);
    expect(seen).toEqual(['keydown:KeyB', 'keydown:KeyA']);
  });

  it('a modifier tapped while Enter is held does not let the late first repeat through', () => {
    guard();
    key('keydown', 'Enter');
    pass(60);
    key('keydown', 'ShiftRight');
    pass(60);
    key('keyup', 'ShiftRight');
    // The first repeat about 660 ms after the press, as on X11, and on past the shield's limit.
    pass(560);
    for (let i = 0; i < 40; i++) {
      expect(key('keydown', 'Enter', { repeat: true })).toBe(false);
      pass(40);
    }
    expect(cleared).toBe(1);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(seen).toEqual([]);
  });

  it('a repeat that comes as a release and a press right behind it is still a repeat', () => {
    guard();
    key('keydown', 'Enter');
    pass(1200);
    expect(cleared).toBe(1);
    for (let i = 0; i < 10; i++) {
      pass(40);
      expect(key('keyup', 'Enter')).toBe(false);
      pass(5);
      expect(key('keydown', 'Enter')).toBe(false);
    }
    expect(key('keyup', 'Enter')).toBe(false);
    pass(200);
    expect(seen).toEqual([]);
    expect(key('keydown', 'Enter')).toBe(true);
  });

  it('Meta and a letter whose release is never reported: the shield goes, the mouse works', () => {
    guard();
    key('keydown', 'MetaLeft', { key: 'Meta' });
    key('keydown', 'KeyV', { metaKey: true });
    pass(80);
    key('keyup', 'MetaLeft', { key: 'Meta' });
    expect(shieldTime()).toBeLessThanOrEqual(WAKE_SHIELD_MS + 80);
    // No keyup for V ever comes. A click is the user's all the same.
    pass(3000);
    expect(fire('mousedown')).toBe(true);
    expect(fire('click')).toBe(true);
    expect(seen).toEqual(['mousedown', 'click']);
    // And V pressed anew types again.
    expect(key('keydown', 'KeyV')).toBe(true);
  });

  it('a key with no release and no Meta: the shield goes at its limit', () => {
    guard();
    key('keydown', 'KeyQ');
    const stood = shieldTime();
    expect(stood).toBeGreaterThanOrEqual(WAKE_MAX_MS);
    expect(stood).toBeLessThanOrEqual(WAKE_MAX_MS + 80);
    expect(fire('click')).toBe(true);
  });

  it('the window loses the keyboard while a key is held: nothing is waited for', () => {
    guard();
    key('keydown', 'KeyX');
    pass(100);
    window.dispatchEvent(new Event('blur'));
    expect(shieldTime()).toBeLessThanOrEqual(WAKE_SHIELD_MS + 80);
    expect(fire('click')).toBe(true);
  });

  it('Tab does not move the focus, and a paste shortcut does not paste', () => {
    guard();
    expect(key('keydown', 'Tab')).toBe(false);
    expect(key('keyup', 'Tab')).toBe(false);
    end();
    guard();
    expect(key('keydown', 'ControlLeft')).toBe(false);
    expect(key('keydown', 'KeyV', { ctrlKey: true })).toBe(false);
    // The paste would follow the key; it is cancelled with it.
    const paste = new Event('beforeinput', { bubbles: true, cancelable: true });
    document.body.dispatchEvent(paste);
    expect(paste.defaultPrevented).toBe(true);
    key('keyup', 'KeyV', { ctrlKey: true });
    key('keyup', 'ControlLeft');
    expect(seen).toEqual([]);
  });
});

describe('wake guard: what is left of the waking input never gets in the way of typing', () => {
  /** The app must be fully usable: typing, deleting, a line break, a paste from the menu. */
  function expectUsable() {
    expect(typed('KeyY')).toBe(true);
    expect(typed('Backspace')).toBe(true);
    expect(key('keydown', 'Enter', { shiftKey: true })).toBe(true);
    expect(beforeInput()).toBe(true);
    key('keyup', 'Enter');
    // A paste from the menu: text going in with no key at all.
    expect(beforeInput()).toBe(true);
  }

  it('Alt+Tab away: the key that was down is forgotten, typing works at once and later', () => {
    guard();
    key('keydown', 'AltLeft');
    pass(30);
    window.dispatchEvent(new Event('blur'));
    // The release of Alt goes to the other window. Back by mouse:
    pass(1500);
    expectUsable();
    pass(10 * 60_000);
    expectUsable();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('Cmd+V whose letter is never released: typing works', () => {
    guard();
    key('keydown', 'MetaLeft', { key: 'Meta' });
    key('keydown', 'KeyV', { metaKey: true });
    pass(80);
    key('keyup', 'MetaLeft', { key: 'Meta' });
    pass(1200);
    expect(cleared).toBe(1);
    expectUsable();
    pass(5000);
    expectUsable();
    // Nothing of the guard is left on the window.
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a key with no release and no repeat (a lock key): typing works', () => {
    guard();
    key('keydown', 'CapsLock');
    pass(1200);
    expectUsable();
  });

  it('a key still held and repeating: its own repeats are swallowed, every other key is typed', () => {
    guard();
    key('keydown', 'KeyA');
    for (let t = 0; t < 3000; t += 30) {
      pass(30);
      // The repeat of A, with the character and the text it would put in.
      expect(key('keydown', 'KeyA', { repeat: true })).toBe(false);
      expect(key('keypress', 'KeyA', { repeat: true })).toBe(false);
      expect(beforeInput()).toBe(false);
      if (cleared === 1) expect(typed('KeyB')).toBe(true);
    }
    expect(cleared).toBe(1);
    expect(seen.filter((name) => name.endsWith('KeyA'))).toEqual([]);
    key('keyup', 'KeyA');
  });

  it('a key held without repeating is let go of after a while, with nothing left on the window', () => {
    guard();
    key('keydown', 'KeyQ');
    pass(4000);
    expect(vi.getTimerCount()).toBe(0);
    expect(typed('KeyQ')).toBe(true);
  });

  it('a repeat that is not marked as one (after a modifier was tapped) is still a repeat', () => {
    guard();
    key('keydown', 'Enter');
    for (let t = 0; t < 1500; t += 30) {
      pass(30);
      key('keydown', 'Enter', { repeat: true });
    }
    expect(cleared).toBe(1);
    typed('ShiftRight');
    // The browser lost track: the next repeats say they are new presses.
    for (let i = 0; i < 20; i++) {
      pass(30);
      expect(key('keydown', 'Enter')).toBe(false);
    }
    expect(key('keyup', 'Enter')).toBe(false);
    expect(seen.filter((name) => name === 'keydown:Enter')).toEqual([]);
    pass(200);
    expect(typed('Enter')).toBe(true);
  });

  it('a press long after the last repeat is a new press, also without a release in between', () => {
    guard();
    key('keydown', 'Enter');
    pass(1200);
    key('keydown', 'Enter', { repeat: true });
    pass(900);
    expect(key('keydown', 'Enter')).toBe(true);
  });

  it('a release and press pair is told by when the system made them, not by when the page got them', () => {
    guard();
    key('keydown', 'Enter');
    pass(1200);
    const at = performance.now();
    expect(key('keyup', 'Enter', {}, at)).toBe(false);
    // The page was busy for a moment: the press is handled late, but was made 4 ms after the release.
    pass(150);
    expect(key('keydown', 'Enter', {}, at + 4)).toBe(false);
    expect(key('keyup', 'Enter', {}, at + 40)).toBe(false);
    pass(300);
    expect(typed('Enter')).toBe(true);
  });

  it('a finger whose lift never arrives: the keyboard still presses buttons, and the guard lets go', () => {
    guard();
    touch('touchstart', 1);
    pass(1200);
    expect(cleared).toBe(1);
    // Enter or Space on a button is a click with no pointer behind it.
    expect(fire('click', { detail: 0 })).toBe(true);
    expect(typed('Space')).toBe(true);
    pass(6000);
    expect(vi.getTimerCount()).toBe(0);
    expect(fire('click', { detail: 1 })).toBe(true);
  });
});

describe('wake guard: mouse, touch and wheel', () => {
  it('a click: nothing of it reaches the page, the press is cancelled so the focus stays', () => {
    guard();
    // A pointer press is only stopped (cancelling it would take the mouse press away).
    expect(fire('pointerdown')).toBe(true);
    expect(fire('mousedown')).toBe(false);
    pass(90);
    fire('pointerup');
    expect(fire('mouseup')).toBe(false);
    expect(fire('click')).toBe(false);
    expect(seen).toEqual([]);
    expect(shieldTime()).toBeLessThanOrEqual(WAKE_SHIELD_MS + 80);
    expect(fire('click')).toBe(true);
  });

  it('a button held for long: the shield goes at its limit, its late release presses nothing', () => {
    guard();
    fire('pointerdown');
    fire('mousedown');
    expect(shieldTime()).toBeLessThanOrEqual(WAKE_MAX_MS + 80);
    pass(2000);
    fire('pointerup');
    expect(fire('mouseup')).toBe(false);
    expect(fire('click')).toBe(false);
    expect(seen).toEqual([]);
    pass(200);
    expect(fire('mousedown')).toBe(true);
    expect(fire('click')).toBe(true);
  });

  it('a touch: followed until the last finger is lifted', () => {
    guard();
    expect(touch('touchstart', 1)).toBe(false);
    expect(touch('touchstart', 2)).toBe(false);
    pass(200);
    expect(touch('touchend', 1)).toBe(false);
    pass(400);
    // One finger is still down.
    expect(cleared).toBe(0);
    expect(touch('touchend', 0)).toBe(false);
    expect(shieldTime()).toBeLessThanOrEqual(120);
  });

  it('a spin of the wheel with momentum scrolls nothing, a new spin after a pause does', () => {
    guard();
    // Two seconds of events, sixty a second: longer than the shield stands.
    for (let t = 0; t < 2000; t += 16) {
      expect(fire('wheel', { deltaY: 30 } as WheelEventInit)).toBe(false);
      pass(16);
    }
    expect(cleared).toBe(1);
    expect(seen).toEqual([]);
    pass(400);
    expect(fire('wheel', { deltaY: 30 } as WheelEventInit)).toBe(true);
    expect(seen).toEqual(['wheel']);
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
    expect(shieldTime()).toBeLessThanOrEqual(WAKE_SHIELD_MS + 80);
  });
});

describe('wake guard: it always ends', () => {
  const inputs: [string, () => void][] = [
    ['a key that is never let go', () => key('keydown', 'KeyZ')],
    ['a key that keeps repeating', () => key('keydown', 'Enter')],
    ['a button that is never let go', () => fire('mousedown')],
    ['a finger that is never lifted', () => touch('touchstart', 1)],
    ['a wheel', () => fire('wheel')],
    [
      'text from an input method',
      () => document.body.dispatchEvent(new Event('compositionstart', { bubbles: true })),
    ],
  ];
  for (const [name, input] of inputs) {
    it(`${name}: the shield is gone within about a second`, () => {
      guard();
      input();
      expect(woke).toBe(1);
      let t = 0;
      while (cleared === 0 && t < 5000) {
        pass(30);
        t += 30;
        if (name.includes('repeating')) key('keydown', 'Enter', { repeat: true });
      }
      expect(t).toBeLessThanOrEqual(WAKE_MAX_MS + 80);
      // And a click gets through from then on.
      pass(300);
      expect(fire('pointerdown')).toBe(true);
      expect(fire('mousedown')).toBe(true);
    });
  }

  it('ended before any input, it holds on to nothing', () => {
    guard();
    end();
    expect(key('keydown', 'KeyX')).toBe(true);
    expect(fire('click')).toBe(true);
    expect(woke).toBe(0);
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
