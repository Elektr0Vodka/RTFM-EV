import { act, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CockpitAppData } from '../cockpit/cockpitAppData';
import { CockpitHost } from '../cockpit/CockpitHost';
import {
  effectiveMotion,
  getCockpitPrefs,
  getScreensaverChoice,
  setCockpitPrefs,
  setIdleMinutes,
  setScreensaverChoice,
} from '../cockpit/cockpitSettings';
import { CockpitSettingsPanel } from '../cockpit/CockpitSettingsPanel';
import { startCockpitScreensaver } from '../cockpit/startNow';
import { MessageInput } from '../components/MessageInput';
import { setMapScreensaverRunning } from '../map/screensaverRunning';
import { stopAllWakeGuards } from '../cockpit/wakeGuard';
import {
  markDistressAcknowledged,
  mergeDistressEvents,
  recordDistressEvent,
  resetDistressStore,
} from '../stores/distressStore';
import type { DistressEvent } from '../types';

const webgl = vi.hoisted(() => ({ available: true }));
vi.mock('../map/engine/webgl', () => ({ isWebglAvailable: () => webgl.available }));
// The scene itself needs WebGL; the host is what is under test.
const stageProps = vi.hoisted(() => ({ onLost: null as null | (() => void) }));
vi.mock('../cockpit/CockpitStage', () => ({
  default: ({ onLost }: { onLost: () => void }) => {
    stageProps.onLost = onLost;
    return <div data-testid="cockpit-stage" />;
  },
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
        name="chat-message-input"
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
  resetDistressStore();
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

/** A distress call that raises an alarm and that nobody acknowledged. */
const alarm = (id: number) =>
  ({
    id,
    message_id: null,
    msg_type: 'CHAN',
    conversation_key: 'k',
    conversation_name: 'Public',
    sender_key: null,
    sender_name: 'Ann',
    kind: 'keyword',
    severity: null,
    codes: [],
    drill: false,
    alarm: true,
    throttled: false,
    lat: null,
    lon: null,
    battery: null,
    text: 'help',
    received_at: 1000 + id,
    acknowledged_at: null,
  }) as unknown as DistressEvent;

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

  it('does not start while the cursor is in a settings field: taking the focus would save it', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(
      <>
        <input aria-label="days" defaultValue="1" />
        <App />
      </>
    );
    const field = screen.getByLabelText('days') as HTMLInputElement;
    const onBlur = vi.fn();
    field.addEventListener('blur', onBlur);
    act(() => field.focus());
    await pass(5 * MINUTE);
    expect(saver()).toBeNull();
    expect(onBlur).not.toHaveBeenCalled();
    // In the message box it starts: a draft is not stored by leaving it.
    act(() => screen.getByLabelText('message').focus());
    await pass(2000);
    expect(saver()).not.toBeNull();
  });

  it('does not start while a distress call is open', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    act(() => mergeDistressEvents([alarm(1)]));
    await pass(5 * MINUTE);
    expect(saver()).toBeNull();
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

  it('holds the focus itself and switches the app under it off', async () => {
    const { view, box } = await started();
    const layer = saver() as HTMLElement;
    // No text field has the keyboard: neither a key nor an input method can write into the draft.
    expect(document.activeElement).toBe(layer);
    expect(layer.getAttribute('role')).toBe('img');
    expect(layer.getAttribute('aria-label')).toBeTruthy();
    // The layer is beside the app, not in it, so the app can be switched off as a whole.
    expect(view.container.contains(layer)).toBe(false);
    expect(view.container.hasAttribute('inert')).toBe(true);
    expect(layer.hasAttribute('inert')).toBe(false);
    expect(box.value).toBe('half a mess');
  });

  it('a key ends it and the page is exactly as it was', async () => {
    const onKey = vi.fn();
    const { view, box, scroller } = await started(onKey);
    const event = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
    act(() => {
      (saver() as HTMLElement).dispatchEvent(event);
    });
    // The key that woke the app is not also typed into it.
    expect(event.defaultPrevented).toBe(true);
    expect(onKey).not.toHaveBeenCalled();
    expect(stage()).toBeNull();
    // Until the key has settled the app stays off and the focus stays on the layer.
    expect(document.activeElement).toBe(saver());
    expect(view.container.hasAttribute('inert')).toBe(true);
    key('keyup', 'x');
    await pass(700);
    expect(saver()).toBeNull();
    expect(view.container.hasAttribute('inert')).toBe(false);
    expect(document.querySelector('[inert]')).toBeNull();
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe('half a mess');
    expect([box.selectionStart, box.selectionEnd]).toEqual([3, 7]);
    expect(scroller.scrollTop).toBe(120);
    // Nothing under it was mounted again.
    expect(mounts).toBe(1);
    expect(document.documentElement.dataset.cockpitOn).toBeUndefined();
  });

  it('a key held down to wake never reaches the message box, however long it is held', async () => {
    const onKey = vi.fn();
    const { view, box } = await started(onKey);
    const seenByPage = vi.fn();
    document.addEventListener('keydown', seenByPage);
    try {
      expect(key('keydown', 'Enter')).toBe(false);
      // Held: the system repeats the key, for two seconds here.
      for (let i = 0; i < 60; i++) {
        await pass(33);
        expect(key('keydown', 'Enter', true)).toBe(false);
      }
      expect(onKey).not.toHaveBeenCalled();
      expect(seenByPage).not.toHaveBeenCalled();
      // The scene is gone; the app stays off, and the box without the keyboard, while the key is down.
      expect(stage()).toBeNull();
      expect(document.activeElement).not.toBe(box);
      expect(view.container.hasAttribute('inert')).toBe(true);
      expect(key('keyup', 'Enter')).toBe(false);
      await pass(700);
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
    // The first repeat comes late on some systems, and after a modifier it is
    // not marked as a repeat any more.
    await pass(900);
    for (let i = 0; i < 40; i++) {
      expect(key('keydown', 'Enter', false)).toBe(false);
      await pass(33);
    }
    expect(onKey).not.toHaveBeenCalled();
    expect(key('keyup', 'Enter')).toBe(false);
    await pass(700);
    expect(saver()).toBeNull();
    expect(key('keydown', 'Enter')).toBe(true);
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('a second tap of the waking key, right behind the first, is still the wake', async () => {
    const onKey = vi.fn();
    await started(onKey);
    key('keydown', 'Enter');
    await pass(80);
    key('keyup', 'Enter');
    await pass(380);
    expect(key('keydown', 'Enter')).toBe(false);
    await pass(80);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(onKey).not.toHaveBeenCalled();
    await pass(700);
    expect(saver()).toBeNull();
  });

  it('a key whose release is never reported does not leave the app covered', async () => {
    const onKey = vi.fn();
    const { view, box } = await started(onKey);
    // Cmd+V on a Mac: the letter's release is not reported while Cmd is down.
    key('keydown', 'MetaLeft');
    act(() => {
      (saver() as HTMLElement).dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'v',
          code: 'KeyV',
          metaKey: true,
          bubbles: true,
          cancelable: true,
        })
      );
    });
    key('keyup', 'MetaLeft');
    await pass(1200);
    expect(saver()).toBeNull();
    expect(view.container.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(box);
    // A mouse-only user can go on: the click presses the button.
    fireEvent.click(screen.getByText('send'));
    expect(onKey).toHaveBeenCalledTimes(1);
  });

  it('what is written after the wake stays: nothing is put back into the draft', async () => {
    const { box } = await started();
    const put = (value: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
        box,
        value
      );
      box.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // The worst case: an input method whose first text is the wake itself and
    // lands in the box all the same, and the user goes on writing for seconds.
    act(() => {
      fireEvent.compositionStart(box);
      put('half a mess\u304b');
    });
    expect(stage()).toBeNull();
    for (const more of ['\u304b\u3093', '\u304b\u3093\u3058', '\u6f22\u5b57']) {
      await pass(1500);
      act(() => put(`half a mess${more}`));
    }
    expect(saver()).toBeNull();
    act(() => {
      fireEvent.compositionEnd(box);
    });
    await pass(200);
    expect(box.value).toBe('half a mess\u6f22\u5b57');
  });

  it('a mouse click to wake leaves the focus in the message box', async () => {
    const onKey = vi.fn();
    const { box } = await started(onKey);
    const seenByPage = vi.fn();
    document.addEventListener('click', seenByPage);
    try {
      mouseClick(saver() as HTMLElement);
      expect(stage()).toBeNull();
      expect(seenByPage).not.toHaveBeenCalled();
      await pass(700);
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
    await pass(700);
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
    await pass(700);
    expect(saver()).toBeNull();
    await pass(30_000);
    expect(stage()).toBeNull();
    for (let i = 0; i < 4; i++) await pass(10_000);
    expect(stage()).not.toBeNull();
  });

  it('switching the screensaver off while it runs ends it and gives the app back', async () => {
    const { view, box } = await started();
    act(() => setScreensaverChoice('off'));
    expect(saver()).toBeNull();
    expect(view.container.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([3, 7]);
  });

  it('gives the selection back as it was, also when the box lost it meanwhile', async () => {
    const { box } = await started();
    // What a browser may do to a field that is switched off.
    box.setSelectionRange(0, 0);
    key('keydown', 'x');
    key('keyup', 'x');
    await pass(700);
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([3, 7]);
  });

  it('a distress call ends it, and a key pressed at that moment is still not for the app', async () => {
    const onKey = vi.fn();
    const { view, box } = await started(onKey);
    act(() => mergeDistressEvents([alarm(7)]));
    // The scene is gone at once; the guard stands until the wake has settled.
    expect(stage()).toBeNull();
    expect(saver()).not.toBeNull();
    expect(key('keydown', 'Enter')).toBe(false);
    expect(key('keyup', 'Enter')).toBe(false);
    expect(onKey).not.toHaveBeenCalled();
    await pass(700);
    expect(saver()).toBeNull();
    // The banner is in the app, which is no longer switched off.
    expect(view.container.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(box);
    // And it does not come back over the alarm.
    await pass(3 * MINUTE);
    expect(saver()).toBeNull();
  });

  it('a distress call ends it and nobody touches anything: the app is back after a few seconds', async () => {
    const { view, box } = await started();
    act(() => mergeDistressEvents([alarm(8)]));
    expect(stage()).toBeNull();
    await pass(3500);
    // Still waiting for the key that somebody presses in answer to the siren.
    expect(saver()).not.toBeNull();
    expect(document.activeElement).not.toBe(box);
    await pass(800);
    expect(saver()).toBeNull();
    expect(view.container.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(box);
  });

  it('a distress call is said at once from outside the app that is switched off', async () => {
    const { view } = await started();
    const region = () => screen.getByTestId('cockpit-alarm-announce');
    // Nothing to say while all is quiet.
    expect(region().textContent).toBe('');
    expect(region().getAttribute('role')).toBe('alert');
    act(() => mergeDistressEvents([alarm(12)]));
    // At once, while the app (and the banner in it) is still inert.
    expect(view.container.hasAttribute('inert')).toBe(true);
    expect(region().textContent).toBe('Distress call from Ann. The screensaver has ended.');
    expect(region().closest('[inert]')).toBeNull();
    expect(view.container.contains(region())).toBe(false);
    await pass(4500);
    // The app is back and says it itself from here.
    expect(screen.queryByTestId('cockpit-alarm-announce')).toBeNull();
    expect(document.querySelector('[inert]')).toBeNull();
  });

  it('a name from the mesh in that line is bounded and plain text', async () => {
    await started();
    act(() =>
      mergeDistressEvents([
        { ...alarm(13), sender_name: `<img src=x onerror=alert(1)>\u202e${'n'.repeat(200)}` },
      ])
    );
    const region = screen.getByTestId('cockpit-alarm-announce');
    expect(region.querySelector('img')).toBeNull();
    expect(region.textContent).toContain('<img src=x');
    expect(region.textContent).not.toContain('\u202e');
    expect(region.textContent?.length).toBeLessThan(120);
    act(() => mergeDistressEvents([{ ...alarm(13), sender_name: null }]));
    expect(region.textContent).toBe('Distress call. The screensaver has ended.');
  });

  it('a distress call that opens just as it starts ends it too', async () => {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    await pass(MINUTE - 500);
    expect(saver()).toBeNull();
    // The start and the alarm in one step: the alarm was not yet open when the start was decided.
    await act(async () => {
      mergeDistressEvents([alarm(9)]);
      vi.advanceTimersByTime(1000);
    });
    expect(saver()).not.toBeNull();
    expect(stage()).toBeNull();
    await pass(4500);
    expect(saver()).toBeNull();
  });

  it('a dialog that took the focus while it ran: when it closes, the focus goes back to the box', async () => {
    const { box } = await started();
    // It comes up by itself under the screensaver, on the body, and takes the focus.
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.innerHTML = '<button type="button">ok</button>';
    document.body.appendChild(dialog);
    const ok = dialog.querySelector('button') as HTMLButtonElement;
    act(() => ok.focus());
    key('keydown', 'x');
    key('keyup', 'x');
    await pass(700);
    expect(saver()).toBeNull();
    // It keeps the focus for as long as it is there.
    expect(document.activeElement).toBe(ok);
    // Closed: what it remembers to give the focus back to is the layer, which is gone.
    await act(async () => {
      dialog.remove();
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(box);
    expect([box.selectionStart, box.selectionEnd]).toEqual([3, 7]);
  });

  it('a dialog that took the focus, then the user went elsewhere: the focus is left alone', async () => {
    const { box } = await started();
    const dialog = document.createElement('div');
    dialog.innerHTML = '<button type="button">ok</button>';
    document.body.appendChild(dialog);
    act(() => (dialog.querySelector('button') as HTMLButtonElement).focus());
    key('keydown', 'x');
    key('keyup', 'x');
    await pass(700);
    const send = screen.getByText('send');
    act(() => send.focus());
    await act(async () => {
      dialog.remove();
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(send);
    expect(document.activeElement).not.toBe(box);
  });

  it('once the user took the focus elsewhere it is never pulled back later', async () => {
    const { box } = await started();
    const dialog = document.createElement('div');
    dialog.innerHTML = '<button type="button">ok</button>';
    document.body.appendChild(dialog);
    act(() => (dialog.querySelector('button') as HTMLButtonElement).focus());
    key('keydown', 'x');
    key('keyup', 'x');
    await pass(700);
    const send = screen.getByText('send');
    // Into the app, and out of it again: the focus rests on nothing, by the user's doing.
    act(() => send.focus());
    act(() => send.blur());
    expect(document.activeElement).toBe(document.body);
    await act(async () => {
      dialog.remove();
      await Promise.resolve();
    });
    expect(document.activeElement).toBe(document.body);
    expect(document.activeElement).not.toBe(box);
  });

  it('the scene lost while it runs: the app is given back at once', async () => {
    const { view, box } = await started();
    act(() => stageProps.onLost?.());
    expect(saver()).toBeNull();
    expect(view.container.hasAttribute('inert')).toBe(false);
    expect(document.activeElement).toBe(box);
    // The guard went with it: a key is the user's.
    expect(key('keydown', 'x')).toBe(true);
  });

  it('switched off while it runs: the guard goes with it', async () => {
    const onKey = vi.fn();
    await started(onKey);
    act(() => setScreensaverChoice('off'));
    expect(key('keydown', 'x')).toBe(true);
    expect(onKey).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText('send'));
    expect(onKey).toHaveBeenCalledTimes(2);
  });

  it('what was switched off before it started stays switched off', async () => {
    const other = document.createElement('div');
    other.setAttribute('inert', '');
    document.body.appendChild(other);
    try {
      const { view } = await started();
      expect(view.container.hasAttribute('inert')).toBe(true);
      key('keydown', 'x');
      key('keyup', 'x');
      await pass(700);
      expect(view.container.hasAttribute('inert')).toBe(false);
      expect(other.hasAttribute('inert')).toBe(true);
    } finally {
      other.remove();
    }
  });

  it('gives the focus back without scrolling, and not to something that is gone', async () => {
    const { view, box } = await started();
    const focus = vi.spyOn(box, 'focus');
    key('keydown', 'x');
    key('keyup', 'x');
    await pass(700);
    expect(focus).toHaveBeenCalledWith({ preventScroll: true });
    // Again, and this time the box is taken away while the screensaver is up.
    await pass(MINUTE + 2000);
    expect(stage()).not.toBeNull();
    focus.mockClear();
    view.unmount();
    expect(focus).not.toHaveBeenCalled();
    expect(document.querySelector('[inert]')).toBeNull();
  });

  it('the Cockpit page opened while it runs gets the focus, and gives it back to the box', async () => {
    // As a browser does: what is switched off cannot take the focus.
    const realFocus = HTMLElement.prototype.focus;
    const focus = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (
      this: HTMLElement,
      options?: FocusOptions
    ) {
      if (!this.closest('[inert]')) realFocus.call(this, options);
    });
    try {
      const { view, box } = await started();
      view.rerender(<App pageOpen />);
      await pass(50);
      const page = screen.getByTestId('cockpit-page-layer');
      expect(saver()).toBeNull();
      expect(view.container.hasAttribute('inert')).toBe(false);
      expect(document.activeElement).toBe(page);
      view.rerender(<App />);
      await pass(50);
      expect(document.activeElement).toBe(box);
    } finally {
      focus.mockRestore();
    }
  });

  it('leaves the focus alone when something else took it meanwhile', async () => {
    const { box } = await started();
    key('keydown', 'x');
    key('keyup', 'x');
    const other = screen.getByText('send');
    act(() => other.focus());
    await pass(700);
    expect(saver()).toBeNull();
    expect(document.activeElement).toBe(other);
    expect(document.activeElement).not.toBe(box);
  });
});

describe('cockpit screensaver over the real message box', () => {
  async function startedOverComposer() {
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    const onSend = vi.fn(async () => {});
    render(
      <>
        <MessageInput conversationType="contact" onSend={onSend} disabled={false} />
        <CockpitHost data={DATA} pageOpen={false} onClosePage={() => {}} />
      </>
    );
    const box = document.querySelector(
      'textarea[name="chat-message-input"]'
    ) as HTMLTextAreaElement;
    act(() => box.focus());
    fireEvent.change(box, { target: { value: 'old draft ' } });
    await pass(MINUTE + 2000);
    expect(stage()).not.toBeNull();
    const put = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(
          box,
          value
        );
        box.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true }));
      });
    return { box, put, onSend };
  }

  it('the box does not have the keyboard while the screensaver is up', async () => {
    const { box } = await startedOverComposer();
    expect(document.activeElement).not.toBe(box);
    expect(box.closest('[inert]')).not.toBeNull();
    expect(box.value).toBe('old draft ');
  });

  it('what goes on air is what the box shows, also with an input method open across the wake', async () => {
    const { box, put, onSend } = await startedOverComposer();
    act(() => {
      fireEvent.compositionStart(box);
    });
    put('old draft a');
    await pass(1500);
    put('old draft see you at 8');
    const send = screen.getByRole('button', { name: /^send$/i });
    // A mouse press on Send with the candidate still open: the press ends the
    // composition, then comes the click.
    fireEvent.pointerDown(send);
    fireEvent.mouseDown(send);
    act(() => {
      fireEvent.compositionEnd(box);
      send.focus();
    });
    await pass(80);
    fireEvent.mouseUp(send);
    await act(async () => {
      fireEvent.click(send);
    });
    await pass(20);
    expect(onSend.mock.calls).toEqual([['old draft see you at 8']]);
  });

  it('Enter pressed in answer to an alarm wakes the screen and sends nothing', async () => {
    const { box, onSend } = await startedOverComposer();
    act(() => mergeDistressEvents([alarm(11)]));
    expect(stage()).toBeNull();
    await pass(700);
    // The box does not have the keyboard yet: the key goes to what has it.
    expect(document.activeElement).not.toBe(box);
    const press = (type: 'keydown' | 'keyup') =>
      act(() => {
        (document.activeElement ?? document.body).dispatchEvent(
          new KeyboardEvent(type, { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true })
        );
      });
    press('keydown');
    await pass(80);
    press('keyup');
    await pass(700);
    expect(saver()).toBeNull();
    expect(document.activeElement).toBe(box);
    expect(onSend).not.toHaveBeenCalled();
    expect(box.value).toBe('old draft ');
  });

  it('Enter held to wake sends nothing, marked as a repeat or not, in front or back from the background', async () => {
    const { box, onSend } = await startedOverComposer();
    const enter = (type: 'keydown' | 'keyup', repeat = false) => {
      const event = new KeyboardEvent(type, {
        key: 'Enter',
        code: 'Enter',
        repeat,
        bubbles: true,
        cancelable: true,
      });
      // At the box itself: the worst case, as if it still had the keyboard.
      act(() => {
        box.dispatchEvent(event);
      });
    };
    enter('keydown');
    await pass(1200);
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    await pass(5000);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    for (let i = 0; i < 30; i++) {
      enter('keydown', i % 2 === 0);
      await pass(33);
    }
    expect(onSend).not.toHaveBeenCalled();
    enter('keyup');
    await pass(700);
    expect(saver()).toBeNull();
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe('old draft ');
  });
});

describe('cockpit screensaver: Enter and Space held with a slow repeat', () => {
  // The guard has long gone and the focus is back when these repeats arrive.
  function Targets({ onSend, onPress }: { onSend: () => Promise<void>; onPress: () => void }) {
    return (
      <>
        <MessageInput conversationType="contact" onSend={onSend} disabled={false} />
        <form
          aria-label="console"
          onSubmit={(event) => {
            event.preventDefault();
            onPress();
          }}
        >
          <button type="button" onClick={onPress} onKeyDown={onPress} onKeyUp={onPress}>
            advert
          </button>
        </form>
        <CockpitHost data={DATA} pageOpen={false} onClosePage={() => {}} />
      </>
    );
  }
  const press = (type: 'keydown' | 'keyup', code: string, repeat = false) => {
    const target = document.activeElement ?? document.body;
    const event = new KeyboardEvent(type, {
      key: code === 'Space' ? ' ' : code,
      code,
      repeat,
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      target.dispatchEvent(event);
    });
    return event.defaultPrevented;
  };

  for (const where of ['the message box', 'a focused button in a form'] as const) {
    for (const code of ['Enter', 'Space']) {
      for (const gap of [1800, 5000, 12_000]) {
        for (const repeat of [true, false]) {
          it(`${code} on ${where}, a repeat every ${gap} ms, ${repeat ? 'marked' : 'not marked'}: nothing is sent or pressed`, async () => {
            setScreensaverChoice('cockpit');
            setIdleMinutes(1);
            const onSend = vi.fn(async () => {});
            const onPress = vi.fn();
            render(<Targets onSend={onSend} onPress={onPress} />);
            const box = document.querySelector('textarea') as HTMLTextAreaElement;
            fireEvent.change(box, { target: { value: 'reboot' } });
            const target = where === 'the message box' ? box : screen.getByText('advert');
            act(() => target.focus());
            await pass(MINUTE + 2000);
            expect(stage()).not.toBeNull();
            expect(press('keydown', code)).toBe(true);
            for (let i = 0; i < 2; i++) {
              await pass(gap);
              // The app is back and the key is still down.
              expect(saver()).toBeNull();
              expect(document.activeElement).toBe(target);
              expect(press('keydown', code, repeat)).toBe(true);
            }
            await pass(200);
            expect(press('keyup', code)).toBe(true);
            expect(onSend).not.toHaveBeenCalled();
            expect(onPress).not.toHaveBeenCalled();
            expect(box.value).toBe('reboot');
          });
        }
      }
    }
  }
});

describe('cockpit screensaver: started by hand', () => {
  const start = (options?: { fullScreen?: boolean }) => {
    let result = '';
    act(() => {
      result = startCockpitScreensaver(options);
    });
    return result;
  };

  it('starts at once, with the screensaver setting off, and changes no setting', async () => {
    const view = render(<App />);
    const box = view.getByLabelText('message') as HTMLTextAreaElement;
    box.focus();
    box.setSelectionRange(4, 4);
    expect(getScreensaverChoice()).toBe('off');
    expect(start()).toBe('started');
    await pass(10);
    expect(saver()?.dataset.state).toBe('on');
    expect(stage()).not.toBeNull();
    expect(document.activeElement).toBe(saver());
    expect(view.container.closest('[inert]') ?? document.querySelector('[inert]')).not.toBeNull();
    // It runs on: nothing ends it but an input.
    await pass(10 * MINUTE);
    expect(saver()?.dataset.state).toBe('on');
    expect(getScreensaverChoice()).toBe('off');
    // Any key ends it, is not typed, and the cursor is back where it was.
    expect(key('keydown', 'a')).toBe(false);
    key('keyup', 'a');
    await pass(2000);
    expect(saver()).toBeNull();
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe('half a mess');
    expect(box.selectionStart).toBe(4);
    expect(mounts).toBe(1);
    // The next one is the idle clock's again: with the setting off there is none.
    await pass(10 * MINUTE);
    expect(saver()).toBeNull();
  });

  it('also while the choice is the map camera', async () => {
    setScreensaverChoice('map');
    render(<App />);
    expect(start()).toBe('started');
    await pass(10);
    expect(stage()).not.toBeNull();
    expect(getScreensaverChoice()).toBe('map');
  });

  it('the click that starts it does not end it; the next one does, and presses nothing', async () => {
    const onKey = vi.fn();
    const view = render(<App onKey={onKey} />);
    const send = view.getByText('send');
    // What follows the click on a start button: a second click of a double click, the mouse moving off.
    expect(start()).toBe('started');
    await pass(10);
    mouseClick(saver() as Element);
    act(() => {
      fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
      fireEvent.pointerMove(window, { clientX: 340, clientY: 320 });
    });
    await pass(200);
    expect(saver()?.dataset.state).toBe('on');
    await pass(1500);
    expect(saver()?.dataset.state).toBe('on');
    mouseClick(send);
    expect(saver()?.dataset.state).toBe('shield');
    await pass(2000);
    expect(saver()).toBeNull();
    expect(onKey).not.toHaveBeenCalled();
  });

  it('Enter that starts it is not what ends it, and does not send', async () => {
    const onKey = vi.fn();
    render(<App onKey={onKey} />);
    expect(start()).toBe('started');
    await pass(10);
    expect(key('keydown', 'Enter', true)).toBe(false);
    expect(key('keyup', 'Enter')).toBe(false);
    await pass(1500);
    expect(saver()?.dataset.state).toBe('on');
    expect(onKey).not.toHaveBeenCalled();
  });

  it('a distress call ends it like any other run', async () => {
    render(<App />);
    start();
    await pass(10);
    act(() => mergeDistressEvents([alarm(3)]));
    expect(stage()).toBeNull();
    await pass(6000);
    expect(saver()).toBeNull();
  });

  it('is refused, with the reason, where it could not be seen or would end at once', async () => {
    render(<App />);
    webgl.available = false;
    expect(start()).toBe('no-webgl');
    webgl.available = true;
    act(() => mergeDistressEvents([alarm(1)]));
    expect(start()).toBe('distress');
    act(() => resetDistressStore());
    setMapScreensaverRunning(true);
    expect(start()).toBe('map-screensaver');
    setMapScreensaverRunning(false);
    const part = document.createElement('div');
    document.body.appendChild(part);
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => part });
    expect(start()).toBe('full-screen');
    await pass(10);
    expect(saver()).toBeNull();
    part.remove();
    // The whole window in full screen is no reason.
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => document.documentElement,
    });
    expect(start()).toBe('started');
  });

  it('starts over an open dialog and with the cursor in a settings field: the user asked', async () => {
    const view = render(<App />);
    const field = document.createElement('input');
    field.type = 'number';
    view.container.appendChild(field);
    field.focus();
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    try {
      expect(start()).toBe('started');
      await pass(10);
      expect(saver()?.dataset.state).toBe('on');
      expect(dialog.hasAttribute('inert')).toBe(true);
    } finally {
      dialog.remove();
    }
  });

  it('under a system that asks for less motion it starts all the same (and calm, by the motion rule)', async () => {
    reducedMotion = true;
    setScreensaverChoice('cockpit');
    setIdleMinutes(1);
    render(<App />);
    // By itself it waits for a motion choice.
    await pass(3 * MINUTE);
    expect(saver()).toBeNull();
    expect(start()).toBe('started');
    await pass(10);
    expect(stage()).not.toBeNull();
    expect(effectiveMotion(getCockpitPrefs(), true)).toBe('calm');
  });

  it('in full screen: asks the browser from the start, and leaves full screen again when it ends', async () => {
    const request = vi.fn(async () => {});
    const exit = vi.fn(async () => {});
    Object.assign(document.documentElement, { requestFullscreen: request });
    Object.assign(document, { exitFullscreen: exit });
    try {
      render(<App />);
      expect(start({ fullScreen: true })).toBe('started');
      expect(request).toHaveBeenCalledTimes(1);
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => document.documentElement,
      });
      await pass(1200);
      key('keydown', 'a');
      key('keyup', 'a');
      await pass(2000);
      expect(saver()).toBeNull();
      expect(exit).toHaveBeenCalledTimes(1);
    } finally {
      delete (document.documentElement as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { exitFullscreen?: unknown }).exitFullscreen;
    }
  });

  it('a browser that refuses full screen: it starts in the window, and leaves nothing later', async () => {
    const request = vi.fn(async () => {
      throw new Error('no');
    });
    const exit = vi.fn(async () => {});
    Object.assign(document.documentElement, { requestFullscreen: request });
    Object.assign(document, { exitFullscreen: exit });
    try {
      render(<App />);
      expect(start({ fullScreen: true })).toBe('started');
      await pass(1200);
      expect(saver()?.dataset.state).toBe('on');
      key('keydown', 'a');
      key('keyup', 'a');
      await pass(2000);
      expect(exit).not.toHaveBeenCalled();
    } finally {
      delete (document.documentElement as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { exitFullscreen?: unknown }).exitFullscreen;
    }
  });

  it('a call during a run started from the Cockpit page is said at once, and the page gives way to the banner', async () => {
    const onClose = vi.fn();
    render(<App pageOpen onClosePage={onClose} />);
    await pass(10);
    mouseClick(screen.getByTestId('cockpit-start-now'));
    await pass(1500);
    expect(saver()?.dataset.state).toBe('on');
    // Everything the announcer says from here on, whether or not it is still there later.
    const said: string[] = [];
    const watch = new MutationObserver(() => {
      const text = screen.queryByTestId('cockpit-alarm-announce')?.textContent ?? '';
      if (text) said.push(text);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    act(() => recordDistressEvent({ ...alarm(9), notify: true }));
    await pass(50);
    watch.disconnect();
    expect(said.join('|')).toMatch(/Distress call from Ann/);
    expect(screen.getByTestId('cockpit-alarm-announce').textContent).toMatch(/Ann/);
    // The Cockpit page would lie over the distress banner: it is left.
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('a new call while the Cockpit page is open leaves the page, so the banner is seen', async () => {
    const onClose = vi.fn();
    render(<App pageOpen onClosePage={onClose} />);
    await pass(10);
    act(() => recordDistressEvent({ ...alarm(4), notify: true }));
    await pass(10);
    expect(onClose).toHaveBeenCalledTimes(1);
    // Also one that makes no sound here (the siren is throttled): the banner is what counts.
    act(() => recordDistressEvent({ ...alarm(5), notify: false }));
    await pass(10);
    expect(onClose).toHaveBeenCalledTimes(2);
    // The same call told twice is one call.
    act(() => recordDistressEvent({ ...alarm(5), notify: true }));
    await pass(10);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('acknowledging the newest of two open calls somewhere else does not close the Cockpit page', async () => {
    const onClose = vi.fn();
    act(() => mergeDistressEvents([alarm(3), alarm(4)]));
    render(<App pageOpen onClosePage={onClose} />);
    await pass(50);
    // Another tab acknowledges call 4: call 3 is now the newest open one.
    act(() => markDistressAcknowledged([4]));
    await pass(50);
    expect(onClose).not.toHaveBeenCalled();
    act(() => markDistressAcknowledged([3]));
    await pass(50);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('cockpit-page-layer')).toBeTruthy();
  });

  it('the app loaded straight on the Cockpit page: open calls that are read after that do not close it', async () => {
    const onClose = vi.fn();
    render(<App pageOpen onClosePage={onClose} />);
    await pass(50);
    // The stored calls arrive from the server a moment after the page is up.
    act(() => mergeDistressEvents([alarm(3), alarm(4)]));
    await pass(50);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('cockpit-page-layer')).toBeTruthy();
  });

  it('a held Enter does not press a start button again, also after the scene was lost', async () => {
    render(
      <>
        <App pageOpen />
        <CockpitSettingsPanel />
      </>
    );
    await pass(10);
    const repeatAllowed = (testid: string) =>
      fireEvent.keyDown(screen.getByTestId(testid), { key: 'Enter', repeat: true });
    // A repeat is not a press: its default (the click) is taken away. A first press is left alone.
    for (const testid of ['cockpit-start-now', 'cockpit-set-start-now']) {
      expect(repeatAllowed(testid), testid).toBe(false);
      expect(fireEvent.keyDown(screen.getByTestId(testid), { key: 'Enter' }), testid).toBe(true);
    }
    // Started with Enter, still held; the browser takes the WebGL context back.
    fireEvent.click(screen.getByTestId('cockpit-start-now'));
    await pass(10);
    expect(saver()?.dataset.state).toBe('on');
    act(() => stageProps.onLost?.());
    await pass(10);
    expect(saver()).toBeNull();
    // The page is back with its button, and Enter is still repeating on it.
    expect(repeatAllowed('cockpit-start-now')).toBe(false);
    await pass(100);
    expect(saver()).toBeNull();
  });

  it('a held Escape (still down after leaving full screen) does not close the Cockpit page', async () => {
    const onClose = vi.fn();
    render(<App pageOpen onClosePage={onClose} />);
    await pass(10);
    fireEvent.keyDown(window, { key: 'Escape', repeat: true });
    fireEvent.keyDown(window, { key: 'Escape', repeat: true });
    expect(onClose).not.toHaveBeenCalled();
    // A press of its own does.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('the words on the page buttons step back below a wide window, so the row never wraps under a drawer', async () => {
    render(<App pageOpen />);
    await pass(10);
    for (const testid of [
      'cockpit-start-now',
      'cockpit-editor-button',
      'cockpit-settings-button',
      'cockpit-close',
    ]) {
      const label = screen.getByTestId(testid).querySelector('span');
      expect(label?.className, testid).toContain('max-lg:sr-only');
      expect(label?.className, testid).not.toContain('max-sm:');
      // The name is still there for a screen reader, and as a tooltip.
      expect(label?.textContent).toBeTruthy();
      expect(screen.getByTestId(testid).getAttribute('title')).toBe(label?.textContent);
    }
  });

  it('a call that was already open does not keep the Cockpit page from being opened', async () => {
    const onClose = vi.fn();
    act(() => mergeDistressEvents([alarm(4)]));
    render(<App pageOpen onClosePage={onClose} />);
    await pass(50);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('cockpit-page-layer')).toBeTruthy();
  });

  it('leaving the full screen it asked for (Escape, which the page never sees) ends it at once', async () => {
    const onKey = vi.fn();
    const request = vi.fn(async () => {});
    const exit = vi.fn(async () => {});
    Object.assign(document.documentElement, { requestFullscreen: request });
    Object.assign(document, { exitFullscreen: exit });
    const fullScreen = (element: Element | null) => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => element,
      });
      act(() => {
        document.dispatchEvent(new Event('fullscreenchange'));
      });
    };
    try {
      const view = render(<App onKey={onKey} />);
      expect(start({ fullScreen: true })).toBe('started');
      await pass(100);
      fullScreen(document.documentElement);
      await pass(2000);
      expect(saver()?.dataset.state).toBe('on');
      // The browser takes Escape for itself: only this reaches the page.
      fullScreen(null);
      await pass(10);
      expect(saver()).toBeNull();
      expect(exit).not.toHaveBeenCalled();
      // The app is back at once: the next click is the user's.
      mouseClick(view.getByText('send'));
      expect(onKey).toHaveBeenCalledTimes(1);
    } finally {
      delete (document.documentElement as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { exitFullscreen?: unknown }).exitFullscreen;
    }
  });

  it('full screen that arrives after the run has ended is left again', async () => {
    const request = vi.fn(async () => {});
    const exit = vi.fn(async () => {});
    Object.assign(document.documentElement, { requestFullscreen: request });
    Object.assign(document, { exitFullscreen: exit });
    try {
      render(<App />);
      expect(start({ fullScreen: true })).toBe('started');
      await pass(50);
      // A call ends the run before the browser has gone full screen.
      act(() => mergeDistressEvents([alarm(5)]));
      await pass(6000);
      expect(saver()).toBeNull();
      expect(exit).not.toHaveBeenCalled();
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => document.documentElement,
      });
      act(() => {
        document.dispatchEvent(new Event('fullscreenchange'));
      });
      expect(exit).toHaveBeenCalledTimes(1);
    } finally {
      delete (document.documentElement as { requestFullscreen?: unknown }).requestFullscreen;
      delete (document as { exitFullscreen?: unknown }).exitFullscreen;
    }
  });

  it('the buttons in the settings start it', async () => {
    render(
      <>
        <App />
        <CockpitSettingsPanel />
      </>
    );
    // There with the choice off, next to where the idle minutes go.
    fireEvent.click(screen.getByTestId('cockpit-set-start-now'));
    await pass(10);
    expect(saver()?.dataset.state).toBe('on');
  });

  it('without the app around it nothing starts, and that is said', () => {
    expect(startCockpitScreensaver()).toBe('no-host');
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

  it('the editor can be moved aside in every window, and is a sheet where a drawer would cover the screens', async () => {
    const before = { width: window.innerWidth, height: window.innerHeight };
    const sized = async (width: number, height: number) => {
      Object.assign(window, { innerWidth: width, innerHeight: height });
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
      });
    };
    try {
      render(<App pageOpen onClosePage={() => {}} />);
      await pass(10);
      fireEvent.click(screen.getByTestId('cockpit-editor-button'));
      const drawer = () => screen.getByTestId('cockpit-editor-drawer');
      // A wide window: a drawer, with the button to move it aside.
      await sized(1440, 810);
      expect(drawer().dataset.shape).toBe('drawer');
      expect(drawer().dataset.folded).toBeUndefined();
      fireEvent.click(screen.getByTestId('cockpit-editor-fold'));
      expect(drawer().dataset.folded).toBe('1');
      expect(screen.getByTestId('cockpit-editor-fold').getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(screen.getByTestId('cockpit-editor-fold'));
      expect(drawer().dataset.folded).toBeUndefined();
      // A phone held sideways: wide and low, the full layout, still a drawer that can step aside.
      await sized(844, 390);
      expect(drawer().dataset.shape).toBe('drawer');
      expect(screen.getByTestId('cockpit-editor-fold')).toBeTruthy();
      // A phone held upright, and an upright window just over the narrow limit that
      // gets the compact layout: a sheet along the bottom.
      await sized(390, 844);
      expect(drawer().dataset.shape).toBe('sheet');
      await sized(660, 1000);
      expect(drawer().dataset.shape).toBe('sheet');
    } finally {
      Object.assign(window, { innerWidth: before.width, innerHeight: before.height });
    }
  });

  it('Start screensaver now on the page covers the page, and waking brings the page back', async () => {
    const onClose = vi.fn();
    // The screensaver setting is off: a start by hand does not ask it.
    render(<App pageOpen onClosePage={onClose} />);
    await pass(10);
    expect(saver()).toBeNull();
    mouseClick(screen.getByTestId('cockpit-start-now'));
    await pass(10);
    expect(saver()?.dataset.state).toBe('on');
    expect(screen.queryByTestId('cockpit-page-layer')).toBeNull();
    expect(stage()).not.toBeNull();
    // It stays: it does not follow the setting, and the open page does not end it.
    await pass(5 * MINUTE);
    expect(saver()?.dataset.state).toBe('on');
    // Escape ends the screensaver, not the page under it.
    expect(key('keydown', 'Escape')).toBe(false);
    key('keyup', 'Escape');
    await pass(2000);
    expect(saver()).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByTestId('cockpit-page-layer')).toBe(document.activeElement);
    // The page's own Escape works again.
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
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
