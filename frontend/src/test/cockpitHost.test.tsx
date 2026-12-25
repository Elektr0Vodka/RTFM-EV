import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CockpitAppData } from '../cockpit/cockpitAppData';
import { CockpitHost } from '../cockpit/CockpitHost';
import { setCockpitPrefs, setIdleMinutes, setScreensaverChoice } from '../cockpit/cockpitSettings';
import { setMapScreensaverRunning } from '../map/screensaverRunning';
import { stopAllWakeGuards } from '../cockpit/wakeGuard';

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
  setMapScreensaverRunning(false);
  stopAllWakeGuards();
  document.body.style.pointerEvents = '';
  delete (document as { fullscreenElement?: Element | null }).fullscreenElement;
});

/** A real key event on what has the focus, as the browser sends it. True when the page may act on it. */
function key(type: 'keydown' | 'keyup', name: string, repeat = false): boolean {
  const target = document.activeElement ?? document.body;
  let allowed = true;
  const event = new KeyboardEvent(type, {
    key: name,
    code: name,
    repeat,
    bubbles: true,
    cancelable: true,
  });
  // When the system made it: on the test's clock, like everything else here.
  Object.defineProperty(event, 'timeStamp', { value: performance.now() });
  act(() => {
    allowed = target.dispatchEvent(event);
  });
  return allowed;
}

/**
 * A real mouse press and release on an element: the events in the browser's
 * order, and its default action for a press that nobody cancelled, which is
 * that a non-focusable target takes the focus away from the message box.
 */
function mouseClick(target: Element): void {
  act(() => {
    fireEvent.pointerDown(target, { pointerType: 'mouse', buttons: 1 });
    const pressAllowed = fireEvent.mouseDown(target, { buttons: 1 });
    if (pressAllowed && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    fireEvent.pointerUp(target, { pointerType: 'mouse' });
    fireEvent.mouseUp(target);
    fireEvent.click(target);
  });
}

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

  it('does not start while a dialog is open, and starts once it is closed', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    // A confirm dialog waits for an answer: the page under it is switched off.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'alertdialog');
    document.body.append(dialog);
    document.body.style.pointerEvents = 'none';
    await pass(5 * MINUTE);
    expect(saver()).toBeNull();
    dialog.remove();
    document.body.style.pointerEvents = '';
    await pass(2000);
    expect(saver()).not.toBeNull();
  });

  it('a card that is not modal does not keep it from starting', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    // The buddy's tour card: a bar in the layout that stays until it is answered.
    const card = document.createElement('div');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'false');
    document.body.append(card);
    try {
      await pass(MINUTE + 2000);
      expect(saver()).not.toBeNull();
    } finally {
      card.remove();
    }
  });

  it('does not start on top of a map screensaver that is running', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    // An orbit started by hand from a node: the map camera is the screensaver now.
    setMapScreensaverRunning(true);
    await pass(5 * MINUTE);
    expect(saver()).toBeNull();
    setMapScreensaverRunning(false);
    await pass(2000);
    expect(saver()).not.toBeNull();
  });

  it('does not start behind a part of the page that is in full screen', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    let full: Element | null = screen.getByTestId('scroller');
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => full });
    await pass(5 * MINUTE);
    expect(saver()).toBeNull();
    // The whole page in full screen has the cockpit layer inside it.
    full = document.documentElement;
    await pass(2000);
    expect(saver()).not.toBeNull();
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
    act(() => {
      box.dispatchEvent(new KeyboardEvent('keyup', { key: 'x', bubbles: true, cancelable: true }));
    });
    await pass(500);
    expect(saver()).toBeNull();
    expect(document.documentElement.dataset.cockpitOn).toBeUndefined();
  });

  it('a key held down to wake never reaches the message box, however long it is held', async () => {
    const onKey = vi.fn();
    const { box } = await started(onKey);
    const seenByPage = vi.fn();
    document.addEventListener('keydown', seenByPage);
    try {
      expect(key('keydown', 'Enter')).toBe(false);
      // Held: the system repeats the key, well past the time the layer used to stay.
      for (let i = 0; i < 60; i++) {
        await pass(33);
        expect(key('keydown', 'Enter', true)).toBe(false);
      }
      expect(onKey).not.toHaveBeenCalled();
      expect(seenByPage).not.toHaveBeenCalled();
      // The scene is gone, and so is the layer (it never stays longer than a second):
      // the repeats are caught without it.
      expect(stage()).toBeNull();
      expect(saver()).toBeNull();
      expect(key('keyup', 'Enter')).toBe(false);
      await pass(500);
      expect(saver()).toBeNull();
      expect(document.activeElement).toBe(box);
      // From here a key is the user's again.
      expect(key('keydown', 'Enter')).toBe(true);
      expect(onKey).toHaveBeenCalledTimes(1);
    } finally {
      document.removeEventListener('keydown', seenByPage);
    }
  });

  it('Enter held with a modifier tapped meanwhile still never reaches the message box', async () => {
    const onKey = vi.fn();
    await started(onKey);
    expect(key('keydown', 'Enter')).toBe(false);
    await pass(60);
    expect(key('keydown', 'ShiftRight')).toBe(false);
    await pass(60);
    expect(key('keyup', 'ShiftRight')).toBe(false);
    // The first repeat comes late on some systems, after the layer has gone.
    await pass(700);
    for (let i = 0; i < 40; i++) {
      expect(key('keydown', 'Enter', true)).toBe(false);
      await pass(33);
    }
    expect(onKey).not.toHaveBeenCalled();
    expect(key('keyup', 'Enter')).toBe(false);
    await pass(300);
    expect(saver()).toBeNull();
    expect(key('keydown', 'Enter')).toBe(true);
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('a key whose release is never reported does not leave the app covered', async () => {
    const onKey = vi.fn();
    await started(onKey);
    // Cmd+V on a Mac: the letter's release is not reported while Cmd is down.
    key('keydown', 'MetaLeft');
    key('keydown', 'KeyV');
    key('keyup', 'MetaLeft');
    await pass(1200);
    expect(saver()).toBeNull();
    // A mouse-only user can go on: the click presses the button.
    fireEvent.click(screen.getByText('send'));
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('text that came in without a key is taken out of the draft again', async () => {
    const { box } = await started();
    // An input method or a soft keyboard: no key to swallow, and the text cannot be cancelled.
    act(() => {
      fireEvent.compositionStart(box);
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        box,
        'half a mess\u3042'
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
      fireEvent.compositionEnd(box);
    });
    // It woke the app.
    expect(stage()).toBeNull();
    await pass(1200);
    expect(saver()).toBeNull();
    expect(box.value).toBe('half a mess');
    expect([box.selectionStart, box.selectionEnd]).toEqual([3, 7]);
    // And typing works as before.
    fireEvent.change(box, { target: { value: 'half a message' } });
    expect(box.value).toBe('half a message');
  });

  it('with an input method still at work the draft is put back when it is done, not before', async () => {
    const { box } = await started();
    const put = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        box,
        value
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    };
    act(() => {
      fireEvent.compositionStart(box);
      put('half a mess\u304b');
    });
    await pass(1200);
    // The layer is gone, the candidate is still open: its text is not touched yet.
    expect(saver()).toBeNull();
    expect(box.value).toBe('half a mess\u304b');
    act(() => {
      put('half a mess\u6f22');
      fireEvent.compositionEnd(box);
    });
    await pass(50);
    expect(box.value).toBe('half a mess');
  });

  it('a mouse click to wake leaves the focus in the message box', async () => {
    const onKey = vi.fn();
    const { box } = await started(onKey);
    const seenByPage = vi.fn();
    document.addEventListener('click', seenByPage);
    try {
      mouseClick(saver() as HTMLElement);
      expect(stage()).toBeNull();
      expect(document.activeElement).toBe(box);
      expect(seenByPage).not.toHaveBeenCalled();
      await pass(500);
      expect(saver()).toBeNull();
      expect(document.activeElement).toBe(box);
      expect([box.selectionStart, box.selectionEnd]).toEqual([3, 7]);
    } finally {
      document.removeEventListener('click', seenByPage);
    }
  });

  it('a press on the layer does not reach a dialog that opened under it', async () => {
    await started();
    // A modal layer came up while the screensaver ran: it switches the page off
    // and closes on a press it sees outside itself.
    document.body.style.pointerEvents = 'none';
    const outsidePress = vi.fn();
    document.addEventListener('pointerdown', outsidePress);
    try {
      const layer = saver() as HTMLElement;
      // The layer takes presses itself instead of letting them fall through.
      expect(layer.className).toContain('pointer-events-auto');
      mouseClick(layer);
      expect(outsidePress).not.toHaveBeenCalled();
      // The empty layer that stays for the release takes presses too.
      expect((saver() as HTMLElement).className).toContain('pointer-events-auto');
    } finally {
      document.removeEventListener('pointerdown', outsidePress);
    }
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
    fireEvent.pointerUp(saver() as HTMLElement);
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
      fireEvent.keyUp(window, { key: 'a' });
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
