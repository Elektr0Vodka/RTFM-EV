import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setVisibleInterval } from '../utils/visibleInterval';

let hidden = false;

function setHidden(value: boolean) {
  hidden = value;
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('setVisibleInterval', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ticks while visible and makes no calls while hidden', () => {
    const fn = vi.fn();
    const stop = setVisibleInterval(fn, 1000);
    vi.advanceTimersByTime(3000);
    expect(fn).toHaveBeenCalledTimes(3);

    setHidden(true);
    vi.advanceTimersByTime(60_000);
     
    console.log(
      `[visible interval] calls during 60 s hidden at 1 s cadence: ${fn.mock.calls.length - 3}`
    );
    expect(fn).toHaveBeenCalledTimes(3);

    // Back in view: one catch-up call, then the normal cadence.
    setHidden(false);
    expect(fn).toHaveBeenCalledTimes(4);
    vi.advanceTimersByTime(2000);
    expect(fn).toHaveBeenCalledTimes(6);
    stop();
    vi.advanceTimersByTime(5000);
    expect(fn).toHaveBeenCalledTimes(6);
  });

  it('does not catch up after a short hide that missed no tick', () => {
    const fn = vi.fn();
    const stop = setVisibleInterval(fn, 30_000);
    vi.advanceTimersByTime(10_000);
    setHidden(true);
    vi.advanceTimersByTime(5_000);
    setHidden(false);
    expect(fn).not.toHaveBeenCalled();
    stop();
  });

  it('starts paused in a hidden tab and stops listening after stop()', () => {
    hidden = true;
    const fn = vi.fn();
    const stop = setVisibleInterval(fn, 1000);
    vi.advanceTimersByTime(5000);
    expect(fn).not.toHaveBeenCalled();
    stop();
    setHidden(false);
    vi.advanceTimersByTime(5000);
    expect(fn).not.toHaveBeenCalled();
  });
});
