import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WinterSettings } from '../components/settings/WinterSettings';
import {
  getWinterState,
  inHand,
  measureWinterFloor,
  mountWinter,
  ownWinterValues,
  resetWinterForTests,
  setGentle,
  setSnow,
  setWinter,
  setWinterTool,
  tryWinterCheat,
} from '../winter/controller';
import { receiveSharedSettings, resetSharedSettingsForTests } from '../utils/sharedSettings';
import { WINTER_KEYS } from '../winter/prefs';

const { engine, createSnowfall } = vi.hoisted(() => {
  const methods = [
    'start',
    'stop',
    'setFall',
    'setPile',
    'setIntensity',
    'setBuildup',
    'setFrost',
    'setPace',
    'setFloor',
    'setLines',
    'setPalette',
    'setTool',
    'setSound',
    'setTalk',
    'setSwearing',
    'setGentle',
    'setSnowman',
    'setRunner',
    'welcome',
    'arriveLate',
    'announce',
    'startHunt',
    'stopHunt',
    'addFound',
  ] as const;
  const engine = Object.fromEntries(methods.map((m) => [m, vi.fn()])) as Record<
    (typeof methods)[number],
    ReturnType<typeof vi.fn>
  >;
  return { engine, createSnowfall: vi.fn((_options: Record<string, () => void>) => engine) };
});
vi.mock('../winter/engine', () => ({
  createSnowfall,
  SNOW_PARTS: { hat: 2, nose: 1, scarf: 1, arm: 1, glasses: 1, antenna: 1 },
}));

const t = (key: string) => key;
const inJuly = () => vi.setSystemTime(new Date(2026, 6, 1, 12));
let unmount: (() => void) | null = null;
const mount = () => {
  unmount = mountWinter(t, 'en');
};

describe('winter layer', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 21, 12));
    localStorage.clear();
    resetSharedSettingsForTests();
    // A browser with its own choice: that is what is stored under these keys.
    localStorage.setItem('rtfm-own-settings', JSON.stringify({ own: ['winter'], ask: false }));
    resetWinterForTests();
    vi.clearAllMocks();
  });
  afterEach(() => {
    unmount?.();
    unmount = null;
    resetWinterForTests();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('is on in the season and draws once mounted', async () => {
    expect(getWinterState()).toMatchObject({ winter: true, fall: true, pile: true, snowman: true });
    expect(createSnowfall).not.toHaveBeenCalled();
    mount();
    await waitFor(() => expect(engine.start).toHaveBeenCalledWith({ fall: true, pile: true }));
    // the first snowman is still on his way
    expect(engine.setSnowman).toHaveBeenCalledWith(false);
  });

  it('is off outside the season and loads nothing', async () => {
    inJuly();
    mount();
    await Promise.resolve();
    expect(getWinterState()).toMatchObject({ winter: false, fall: false, snowman: false });
    expect(createSnowfall).not.toHaveBeenCalled();
  });

  it('stays off with reduced motion until it is chosen', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced-motion') }));
    mount();
    expect(getWinterState().winter).toBe(false);
    act(() => setWinter(true));
    expect(getWinterState()).toMatchObject({ winter: true, fall: true, snowman: true });
    await waitFor(() => expect(createSnowfall).toHaveBeenCalled());
    expect(createSnowfall.mock.calls[0][0]).toMatchObject({ reduced: false });
  });

  describe('shared with the other browsers', () => {
    beforeEach(() => {
      localStorage.clear();
      resetSharedSettingsForTests();
      resetWinterForTests();
    });

    it('goes off and on again with the shared choice', async () => {
      mount();
      await waitFor(() => expect(engine.start).toHaveBeenCalled());
      act(() => receiveSharedSettings({ winter: { winter: false } }));
      expect(getWinterState().winter).toBe(false);
      expect(engine.stop).toHaveBeenCalled();
      act(() => receiveSharedSettings({ winter: { winter: true, frost: 'fast' } }));
      expect(getWinterState()).toMatchObject({ winter: true, frost: 'fast' });
      await waitFor(() => expect(createSnowfall).toHaveBeenCalledTimes(2));
      act(() => receiveSharedSettings({ winter: { winter: true, frost: 'off' } }));
      expect(engine.setFrost).toHaveBeenLastCalledWith('off');
      // What came from elsewhere is not stored as a choice of this browser.
      expect(localStorage.getItem(WINTER_KEYS.frost)).toBeNull();
    });

    it('does not start to move with reduced motion because another device switched it on', () => {
      vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduced-motion') }));
      mount();
      act(() => receiveSharedSettings({ winter: { winter: true, fall: true } }));
      expect(getWinterState().winter).toBe(false);
      act(() => setWinter(true));
      expect(getWinterState().winter).toBe(true);
      // Remembered here, for the next load.
      resetWinterForTests();
      expect(getWinterState().winter).toBe(true);
    });

    it('starts "This device only" from what is on screen', () => {
      receiveSharedSettings({ winter: { winter: true, pace: 'busy' } });
      expect(ownWinterValues()).toMatchObject({ winter: '1', pace: 'busy', fall: null });
    });
  });

  it('takes everything away when switched off and keeps the choices', async () => {
    mount();
    await waitFor(() => expect(engine.start).toHaveBeenCalled());
    setSnow('pile', false);
    setWinter(false);
    expect(engine.stop).toHaveBeenCalled();
    expect(localStorage.getItem(WINTER_KEYS.pile)).toBe('0');
    setWinter(true);
    expect(getWinterState()).toMatchObject({ winter: true, pile: false });
  });

  it('wins the snowball by bringing the snowman down, and takes it in hand', async () => {
    mount();
    await waitFor(() => expect(createSnowfall).toHaveBeenCalled());
    setWinterTool('ball');
    expect(getWinterState().tool).toBeNull(); // not won yet
    createSnowfall.mock.calls[0][0].onDestroyed();
    expect(inHand(getWinterState())).toBe('ball');
    expect(engine.setTool).toHaveBeenLastCalledWith('ball');
    setGentle(true);
    expect(inHand(getWinterState())).toBe('unarmed');
    expect(engine.setTool).toHaveBeenLastCalledWith(null);
  });

  it('unlocks everything with the cheat code only', async () => {
    mount();
    tryWinterCheat('snow');
    expect(getWinterState().ball).toBe(false);
    tryWinterCheat(' LetItSnow ');
    await waitFor(() => expect(getWinterState()).toMatchObject({ ball: true, blower: true }));
    expect(JSON.parse(localStorage.getItem(WINTER_KEYS.parts)!)).toContain('hat:1');
  });

  it('lays the snow on the bars that span the window, else on its bottom edge', () => {
    const h = window.innerHeight;
    const w = window.innerWidth;
    const add = (left: number, top: number, bottom: number, fieldBottom?: number) => {
      const el = document.createElement('div');
      el.dataset.winterFloor = '';
      el.getBoundingClientRect = () => new DOMRect(left, top, w - left, bottom - top);
      if (fieldBottom !== undefined) {
        const field = document.createElement('textarea');
        field.getBoundingClientRect = () => new DOMRect(left, top, 100, fieldBottom - top);
        el.append(field);
      }
      document.body.append(el);
      return el;
    };
    expect(measureWinterFloor()).toEqual({ floor: 0 });
    // Phone: message box on top of the walkthrough offer.
    const box = add(0, h - 140, h - 60, h - 90);
    expect(measureWinterFloor()).toEqual({ floor: 0 }); // nothing holds it at the bottom
    const bar = add(0, h - 60, h);
    expect(measureWinterFloor()).toEqual({ floor: 140 });
    box.remove();
    bar.remove();
    // Desktop: the message box beside the sidebar. Low snow, under the text field.
    const beside = add(540, h - 86, h, h - 36);
    expect(measureWinterFloor()).toEqual({ floor: 0, pileRoom: 32 });
    beside.remove();
    add(540, h - 86, h, h - 2);
    expect(measureWinterFloor()).toEqual({ floor: 0, pileRoom: 12 });
  });

  it('shows the rest of the settings only while Winter is on', () => {
    inJuly();
    render(<WinterSettings />);
    expect(screen.queryByRole('switch', { name: 'Snowfall' })).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: 'Winter fun' }));
    expect(screen.getByRole('switch', { name: 'Snowfall' })).toBeChecked();
    expect(screen.getByRole('slider', { name: 'Frost' })).toHaveValue('0');
    expect(screen.queryByRole('switch', { name: 'Snowball' })).toBeNull();
    expect(screen.queryByRole('switch', { name: 'Swearing' })).toBeNull();
    fireEvent.change(screen.getByRole('slider', { name: 'Amount' }), { target: { value: '2' } });
    expect(localStorage.getItem(WINTER_KEYS.intensity)).toBe('heavy');
  });
});
