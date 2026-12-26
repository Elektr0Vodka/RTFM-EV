import { describe, expect, it } from 'vitest';

import { IdleTracker } from '../cockpit/idleTracker';

const MINUTE = 60_000;

describe('idle tracker', () => {
  it('is idle after the set time without input', () => {
    const idle = new IdleTracker({ idleMs: 5 * MINUTE, now: 0 });
    expect(idle.isIdle(4 * MINUTE)).toBe(false);
    expect(idle.isIdle(5 * MINUTE)).toBe(true);
  });

  it('any key, click, touch or wheel starts the clock again', () => {
    const idle = new IdleTracker({ idleMs: 5 * MINUTE, now: 0 });
    idle.activity(4 * MINUTE);
    expect(idle.isIdle(5 * MINUTE)).toBe(false);
    expect(idle.isIdle(9 * MINUTE)).toBe(true);
  });

  it('ignores pointer moves under four pixels', () => {
    const idle = new IdleTracker({ idleMs: 5 * MINUTE, now: 0 });
    expect(idle.pointerMove(100, 100, 1000)).toBe(true);
    expect(idle.pointerMove(102, 101, 4 * MINUTE)).toBe(false);
    expect(idle.pointerMove(103, 103, 4 * MINUTE + 1)).toBe(false);
    expect(idle.isIdle(5 * MINUTE + 1000)).toBe(true);
  });

  it('counts a slow drag made of small steps from where the pointer last counted', () => {
    const idle = new IdleTracker({ idleMs: 5 * MINUTE, now: 0 });
    idle.pointerMove(100, 100, 0);
    expect(idle.pointerMove(101, 100, 10)).toBe(false);
    expect(idle.pointerMove(102, 100, 20)).toBe(false);
    expect(idle.pointerMove(103, 100, 30)).toBe(false);
    expect(idle.pointerMove(104, 100, 4 * MINUTE)).toBe(true);
    expect(idle.isIdle(5 * MINUTE)).toBe(false);
  });

  it('the first pointer position only sets the anchor when asked to', () => {
    const idle = new IdleTracker({ idleMs: MINUTE, now: 0 });
    // A screensaver that just started must not end on the first move event a
    // browser sends for a mouse that did not move.
    idle.forgetPointer();
    expect(idle.pointerMove(500, 500, 10, { anchorOnly: true })).toBe(false);
    expect(idle.pointerMove(501, 500, 20)).toBe(false);
    expect(idle.pointerMove(510, 500, 30)).toBe(true);
  });

  it('never idle while the tab is hidden, and the clock starts again when it shows', () => {
    const idle = new IdleTracker({ idleMs: 5 * MINUTE, now: 0 });
    idle.visibility(false, 1 * MINUTE);
    expect(idle.isIdle(30 * MINUTE)).toBe(false);
    idle.visibility(true, 30 * MINUTE);
    expect(idle.isIdle(31 * MINUTE)).toBe(false);
    expect(idle.isIdle(35 * MINUTE)).toBe(true);
  });

  it('takes a new idle time', () => {
    const idle = new IdleTracker({ idleMs: 5 * MINUTE, now: 0 });
    idle.setIdleMs(1 * MINUTE);
    expect(idle.isIdle(1 * MINUTE)).toBe(true);
  });
});
