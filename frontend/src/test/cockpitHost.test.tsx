import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CockpitAppData } from '../cockpit/cockpitAppData';
import { CockpitHost } from '../cockpit/CockpitHost';
import { setCockpitPrefs, setIdleMinutes, setScreensaverChoice } from '../cockpit/cockpitSettings';

const webgl = vi.hoisted(() => ({ available: true }));
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => webgl.available }));
// The scene itself needs WebGL; the host is what is under test.
vi.mock('../cockpit/CockpitStage', () => ({
  default: () => <div data-testid="cockpit-stage" />,
}));

const DATA: CockpitAppData = {
  contacts: [],
  channels: [],
  health: null,
  config: null,
  unreadCounts: {},
  mentions: {},
};

const MINUTE = 60_000;
let reducedMotion = false;
let mounts = 0;

/** A page with a message box, as the app has under the cockpit. */
function Page({ onKey }: { onKey?: () => void }) {
  const [draft, setDraft] = useState('half a mess');
  useEffect(() => {
    mounts += 1;
  }, []);
  return (
    <main>
      <div data-testid="scroller" style={{ overflow: 'auto', height: 50 }}>
        <div style={{ height: 500 }} />
      </div>
      <textarea
        aria-label="message"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={onKey}
      />
      <button type="button" onClick={onKey}>
        send
      </button>
    </main>
  );
}

function App({
  pageOpen = false,
  onClosePage = () => {},
  onKey,
}: {
  pageOpen?: boolean;
  onClosePage?: () => void;
  onKey?: () => void;
}) {
  return (
    <>
      <Page onKey={onKey} />
      <CockpitHost data={DATA} pageOpen={pageOpen} onClosePage={onClosePage} />
    </>
  );
}

const pass = async (ms: number) => {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
};

const saver = () => screen.queryByTestId('cockpit-screensaver');
const stage = () => screen.queryByTestId('cockpit-stage');

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  webgl.available = true;
  reducedMotion = false;
  mounts = 0;
  vi.stubGlobal(
    'matchMedia',
    (query: string) =>
      ({
        matches: query.includes('prefers-reduced-motion') ? reducedMotion : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.cockpitOn;
});

describe('cockpit screensaver: starting', () => {
  it('never starts on a fresh install', async () => {
    render(<App />);
    await pass(60 * MINUTE);
    expect(saver()).toBeNull();
  });

  it('starts after the idle time once it is switched on', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(2);
    render(<App />);
    await pass(2 * MINUTE - 5000);
    expect(saver()).toBeNull();
    await pass(10_000);
    expect(saver()).not.toBeNull();
    expect(stage()).not.toBeNull();
    expect(document.documentElement.dataset.cockpitOn).toBe('1');
  });

  it('does not start while the map camera is the screensaver', async () => {
    setScreensaverChoice('map');
    setIdleMinutes(1);
    render(<App />);
    await pass(10 * MINUTE);
    expect(saver()).toBeNull();
  });

  it('input starts the idle clock again, a pointer move under four pixels does not', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(2);
    render(<App />);
    fireEvent.pointerMove(window, { clientX: 100, clientY: 100 });
    await pass(MINUTE);
    fireEvent.keyDown(window, { key: 'a' });
    await pass(MINUTE + 30_000);
    expect(saver()).toBeNull();
    // A jitter of the mouse is not activity.
    fireEvent.pointerMove(window, { clientX: 102, clientY: 101 });
    await pass(40_000);
    expect(saver()).not.toBeNull();
  });

  it('the idle clock only runs while the tab is visible', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    const visibility = vi.spyOn(document, 'visibilityState', 'get');
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    await pass(30 * MINUTE);
    expect(saver()).toBeNull();
    visibility.mockReturnValue('visible');
    fireEvent(document, new Event('visibilitychange'));
    await pass(30_000);
    expect(saver()).toBeNull();
    await pass(40_000);
    expect(saver()).not.toBeNull();
    visibility.mockRestore();
  });

  it('never starts without WebGL', async () => {
    webgl.available = false;
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    await pass(10 * MINUTE);
    expect(saver()).toBeNull();
  });

  it('under a reduce-motion system it needs a motion choice made by hand', async () => {
    reducedMotion = true;
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    await pass(5 * MINUTE);
    expect(saver()).toBeNull();
    act(() => setCockpitPrefs({ motion: 'calm' }));
    await pass(MINUTE + 5000);
    expect(saver()).not.toBeNull();
  });
});

describe('cockpit screensaver: waking', () => {
  async function started(onKey?: () => void) {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    const view = render(<App onKey={onKey} />);
    const box = screen.getByLabelText('message') as HTMLTextAreaElement;
    box.focus();
    box.setSelectionRange(3, 7);
    const scroller = screen.getByTestId('scroller');
    scroller.scrollTop = 120;
    await pass(MINUTE + 2000);
    expect(stage()).not.toBeNull();
    return { view, box, scroller };
  }

  it('a key ends it and the page is exactly as it was', async () => {
    const onKey = vi.fn();
    const { box, scroller } = await started(onKey);
    // It never took the focus.
    expect(document.activeElement).toBe(box);
    const event = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
    act(() => {
      box.dispatchEvent(event);
    });
    // The key that woke the app is not also typed into it.
    expect(event.defaultPrevented).toBe(true);
    expect(onKey).not.toHaveBeenCalled();
    expect(stage()).toBeNull();
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe('half a mess');
    expect([box.selectionStart, box.selectionEnd]).toEqual([3, 7]);
    expect(scroller.scrollTop).toBe(120);
    // Nothing under it was mounted again.
    expect(mounts).toBe(1);
    await pass(500);
    expect(saver()).toBeNull();
    expect(document.documentElement.dataset.cockpitOn).toBeUndefined();
  });

  it('a click ends it without pressing what is under it', async () => {
    const onKey = vi.fn();
    await started(onKey);
    const layer = saver() as HTMLElement;
    act(() => {
      fireEvent.pointerDown(layer);
    });
    expect(stage()).toBeNull();
    // The layer is still there, empty, for the click that follows the press.
    expect(saver()).not.toBeNull();
    fireEvent.click(saver() as HTMLElement);
    expect(onKey).not.toHaveBeenCalled();
    await pass(500);
    expect(saver()).toBeNull();
    // And the page works again.
    fireEvent.click(screen.getByText('send'));
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('a real pointer move ends it, the first position and a jitter do not', async () => {
    await started();
    fireEvent.pointerMove(window, { clientX: 400, clientY: 300 });
    fireEvent.pointerMove(window, { clientX: 402, clientY: 301 });
    expect(stage()).not.toBeNull();
    act(() => {
      fireEvent.pointerMove(window, { clientX: 420, clientY: 300 });
    });
    expect(stage()).toBeNull();
  });

  it('a touch ends it', async () => {
    await started();
    act(() => {
      fireEvent.touchStart(window);
    });
    expect(stage()).toBeNull();
  });

  it('starts again after the next idle time', async () => {
    await started();
    act(() => {
      fireEvent.keyDown(window, { key: 'a' });
    });
    // In steps: React applies a change of state when a step of the clock ends.
    await pass(500);
    expect(saver()).toBeNull();
    await pass(30_000);
    expect(stage()).toBeNull();
    for (let i = 0; i < 4; i++) await pass(10_000);
    expect(stage()).not.toBeNull();
  });

  it('switching the screensaver off while it runs ends it', async () => {
    await started();
    act(() => setScreensaverChoice('off'));
    expect(saver()).toBeNull();
  });
});

describe('the Cockpit page', () => {
  it('covers the window until the user leaves', async () => {
    const onClose = vi.fn();
    render(<App pageOpen onClosePage={onClose} />);
    await pass(10);
    expect(screen.getByTestId('cockpit-page-layer')).not.toBeNull();
    expect(stage()).not.toBeNull();
    // It stays: input does not end a page.
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    expect(stage()).not.toBeNull();
    fireEvent.click(screen.getByTestId('cockpit-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('Escape closes the settings first', async () => {
    const onClose = vi.fn();
    render(<App pageOpen onClosePage={onClose} />);
    await pass(10);
    fireEvent.click(screen.getByTestId('cockpit-settings-button'));
    expect(screen.getByTestId('cockpit-settings-drawer')).not.toBeNull();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('cockpit-settings-drawer')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('takes the focus and gives it back', async () => {
    const { rerender } = render(<App />);
    const box = screen.getByLabelText('message') as HTMLTextAreaElement;
    box.focus();
    rerender(<App pageOpen />);
    await pass(10);
    expect(document.activeElement).toBe(screen.getByTestId('cockpit-page-layer'));
    rerender(<App />);
    await pass(10);
    expect(document.activeElement).toBe(box);
    expect(mounts).toBe(1);
  });

  it('shows nothing over the app without WebGL', async () => {
    webgl.available = false;
    render(<App pageOpen />);
    await pass(10);
    expect(screen.queryByTestId('cockpit-page-layer')).toBeNull();
    expect(stage()).toBeNull();
  });

  it('the screensaver does not start on top of the page', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App pageOpen />);
    await pass(5 * MINUTE);
    expect(saver()).toBeNull();
    expect(screen.getAllByTestId('cockpit-stage')).toHaveLength(1);
  });
});
