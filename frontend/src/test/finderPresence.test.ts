import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  FINDER_PROBE_TIMEOUT_MS,
  announceFinderWindow,
  watchFinderWindow,
} from '../popout/finderPresence';

type Listener = ((event: { data: unknown }) => void) | null;

/** Two ends of an in-memory channel: a message posted on one reaches the other. */
function channelPair() {
  const a = { onmessage: null as Listener, postMessage: vi.fn(), close: vi.fn() };
  const b = { onmessage: null as Listener, postMessage: vi.fn(), close: vi.fn() };
  a.postMessage.mockImplementation((data: unknown) => b.onmessage?.({ data }));
  b.postMessage.mockImplementation((data: unknown) => a.onmessage?.({ data }));
  return { a, b };
}

afterEach(() => vi.useRealTimers());

describe('finderPresence', () => {
  it('a watcher sees a window that opens later, its search state and its goodbye', () => {
    const { a, b } = channelPair();
    const onChange = vi.fn();
    const watcher = watchFinderWindow(onChange, a);
    expect(onChange).not.toHaveBeenCalled();

    const announcer = announceFinderWindow(b);
    expect(onChange).toHaveBeenLastCalledWith({ open: true, running: false });
    announcer.setRunning(true);
    expect(onChange).toHaveBeenLastCalledWith({ open: true, running: true });
    announcer.close();
    expect(onChange).toHaveBeenLastCalledWith({ open: false, running: false });
    watcher.close();
  });

  it('a watcher opened later finds a window by probing', () => {
    const { a, b } = channelPair();
    const announcer = announceFinderWindow(b);
    announcer.setRunning(true);
    const onChange = vi.fn();
    watchFinderWindow(onChange, a);
    expect(onChange).toHaveBeenLastCalledWith({ open: true, running: true });
  });

  it('a window that stops answering counts as closed after the probe timeout', () => {
    vi.useFakeTimers();
    const { a, b } = channelPair();
    const onChange = vi.fn();
    const watcher = watchFinderWindow(onChange, a);
    announceFinderWindow(b);
    expect(onChange).toHaveBeenLastCalledWith({ open: true, running: false });

    // The window crashed: nothing answers any more.
    b.onmessage = null;
    watcher.probe();
    vi.advanceTimersByTime(FINDER_PROBE_TIMEOUT_MS + 10);
    expect(onChange).toHaveBeenLastCalledWith({ open: false, running: false });
  });
});
