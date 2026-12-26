import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, waitFor } from '@testing-library/react';

const initAgentMock = vi.hoisted(() => vi.fn());
vi.mock('clippyjs', () => ({ initAgent: initAgentMock }));
vi.mock('clippyjs/agents/clippy', () => ({
  default: {
    agent: async () => ({ default: { framesize: [124, 93] } }),
    map: async () => ({ default: 'data:image/png;base64,BBBB' }),
  },
}));
const loadBuddyAgentMock = vi.hoisted(() => vi.fn());
vi.mock('../buddy/agents', async (importOriginal) => {
  const real = await importOriginal<typeof import('../buddy/agents')>();
  loadBuddyAgentMock.mockImplementation(real.loadBuddyAgent);
  return { ...real, loadBuddyAgent: loadBuddyAgentMock };
});

vi.mock('../api', () => ({
  api: {
    getLatestTelemetry: () => Promise.resolve({}),
    snmpNodes: () => Promise.resolve([]),
    getOpenHopStatus: () => Promise.resolve({ configured: false }),
  },
}));

vi.mock('../hooks/useUpdateStatus', () => ({ useUpdateStatus: () => ({ status: null }) }));

import { loadBuddyAgent } from '../buddy/agents';
import { BuddyHost, __resetBuddySessionState } from '../buddy/BuddyHost';
import type { EvBuddy } from '../buddy/own/evBuddy';
import { createOwnPlayer } from '../buddy/own/evFigure';
import { endBuddyTour, startBuddyTour } from '../buddy/buddyTour';
import { resetSharedSettingsForTests } from '../utils/sharedSettings';
import { applyTheme } from '../utils/theme';
import { makeFakeBuddy } from './helpers/fakeBuddy';
import { stubSheets } from './helpers/stubSheets';

const windowSize = (width: number, height: number) => {
  vi.stubGlobal('innerWidth', width);
  vi.stubGlobal('innerHeight', height);
};
const rect = (left: number, top: number, width: number, height: number) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  windowSize(1120, 846);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a 3D buddy’s balloon', () => {
  it.each([
    ['there is room neither above nor below', 0],
    ['it is below the window', 700],
  ])('keeps its balloon inside when %s', (_name, top) => {
    vi.useFakeTimers();
    windowSize(400, 300);
    const player = createOwnPlayer('elektrovodka');
    player.el.getBoundingClientRect = () => rect(20, top, 195, 225);
    player.balloonEl.getBoundingClientRect = () => rect(0, 0, 200, 120);
    player.show();
    player.say('Found another spam node...', () => {});
    const at = parseFloat(player.balloonEl.style.top);
    expect(at).toBeGreaterThanOrEqual(5);
    expect(at + 120).toBeLessThanOrEqual(300 - 5);
    player.dispose();
  });
});

describe('a sprite buddy’s balloon', () => {
  it('stays inside the window when no side of the buddy has room', async () => {
    stubSheets();
    windowSize(400, 300);
    const balloonEl = document.createElement('div');
    Object.defineProperties(balloonEl, {
      offsetWidth: { value: 218 },
      offsetHeight: { value: 160 },
    });
    const balloon = {
      _balloon: balloonEl,
      _content: document.createElement('div'),
      _tip: document.createElement('div'),
      // As clippyjs does when every side is out: the last one stays.
      reposition() {
        balloonEl.style.left = '-60px';
        balloonEl.style.top = '250px';
      },
    };
    initAgentMock.mockResolvedValue({
      _el: document.createElement('div'),
      _animator: { _data: { framesize: [124, 93], animations: {} }, _mapUrl: '' },
      _balloon: balloon,
    });
    await loadBuddyAgent('clippy');
    balloon.reposition();
    expect(balloonEl.style.left).toBe('5px');
    expect(balloonEl.style.top).toBe('135px');
  });
});

describe('the buddy on the page', () => {
  const props = {
    health: null,
    contacts: [],
    channels: [],
    activePage: null,
    onSelectConversation: vi.fn(),
    onOpenSettings: vi.fn(),
    onNavigateMentionToMessage: vi.fn(),
  };

  beforeEach(() => {
    localStorage.clear();
    resetSharedSettingsForTests();
    localStorage.setItem('rtfm-own-settings', JSON.stringify({ own: ['theme', 'buddy'] }));
    applyTheme('windows-95');
    __resetBuddySessionState();
  });

  const mount = async () => {
    const fake = makeFakeBuddy();
    loadBuddyAgentMock.mockResolvedValueOnce(fake.agent);
    render(<BuddyHost {...props} />);
    await waitFor(() => expect(fake.agent.show).toHaveBeenCalled());
    return fake;
  };

  const resize = async (width: number, height: number) => {
    windowSize(width, height);
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
  };
  const at = (el: HTMLElement) => [parseFloat(el.style.left), parseFloat(el.style.top)];

  /** The real players: a sprite on stand-in library elements, and the 3D one. */
  const real = {
    sprite: async () => {
      stubSheets();
      const el = document.createElement('div');
      document.body.append(el);
      initAgentMock.mockResolvedValue({
        _el: el,
        _animator: { _data: { framesize: [124, 93], animations: {} }, _mapUrl: '' },
        _balloon: {
          _balloon: document.createElement('div'),
          _content: document.createElement('div'),
          _tip: document.createElement('div'),
          reposition() {},
          hide() {},
        },
        // As the library: it keeps its element on screen, from where it is.
        reposition() {
          const inside = (value: string, room: number) =>
            `${Math.max(5, Math.min(parseFloat(value), room - 5))}px`;
          el.style.left = inside(el.style.left, window.innerWidth - 124);
          el.style.top = inside(el.style.top, window.innerHeight - 93);
        },
        dispose: () => el.remove(),
      });
      return loadBuddyAgent('clippy');
    },
    '3D': async () => createOwnPlayer('elektrovodka'),
  };

  it.each(['sprite', '3D'] as const)(
    'keeps the saved spot of a %s buddy and shows it there again when the window grows back',
    async (kind) => {
      localStorage.setItem('rtfm-buddy-position', JSON.stringify({ x: 900, y: 600 }));
      const player = await real[kind]();
      const show = vi.spyOn(player, 'show');
      loadBuddyAgentMock.mockResolvedValueOnce(player);
      const { unmount } = render(<BuddyHost {...props} />);
      await waitFor(() => expect(show).toHaveBeenCalled());
      expect(at(player.el)).toEqual([900, 600]);
      const { width, height } = player.size;

      await resize(400, 500);
      expect(at(player.el)).toEqual([400 - width - 5, 500 - height - 5]);
      // A click on it where the small window shows it is not a new spot.
      fireEvent.mouseDown(player.el, { clientX: 10, clientY: 10 });
      fireEvent.mouseUp(window, { clientX: 10, clientY: 10 });

      await resize(1120, 846);
      expect(at(player.el)).toEqual([900, 600]);
      expect(JSON.parse(localStorage.getItem('rtfm-buddy-position')!)).toEqual({ x: 900, y: 600 });
      unmount();
    }
  );

  const saved = () => JSON.parse(localStorage.getItem('rtfm-buddy-position') ?? 'null');
  /** Press, move the element as the library's drag would, release `by` px further. */
  const drag = (el: HTMLElement, to: [number, number], by: number) => {
    fireEvent.mouseDown(el, { clientX: 10, clientY: 10 });
    el.style.left = `${to[0]}px`;
    el.style.top = `${to[1]}px`;
    fireEvent.mouseUp(window, { clientX: 10 + by, clientY: 10 });
  };

  it('saves a drag in a small window, and nothing for a press that barely moved', async () => {
    localStorage.setItem('rtfm-buddy-position', JSON.stringify({ x: 900, y: 600 }));
    const fake = await mount();
    fake.el.style.left = '271px';
    fake.el.style.top = '402px';
    drag(fake.el, [273, 402], 2);
    expect(at(fake.el)).toEqual([271, 402]);
    expect(saved()).toEqual({ x: 900, y: 600 });
    drag(fake.el, [100, 200], 171);
    expect(saved()).toEqual({ x: 100, y: 200 });
  });

  it.each([
    ['the window loses focus', () => fireEvent.blur(window)],
    ['the pointer is cancelled', () => fireEvent(window, new Event('pointercancel'))],
    ['the pointer moves with no button held', () => fireEvent.mouseMove(window, { buttons: 0 })],
  ])('does not take a later release for a drag after %s', async (_name, lose) => {
    const fake = await mount();
    fireEvent.mouseDown(fake.el, { clientX: 10, clientY: 10 });
    lose();
    fireEvent.mouseUp(window, { clientX: 300, clientY: 300 });
    expect(saved()).toBeNull();
  });

  it('returns to the saved spot after a walkthrough in which the window changed', async () => {
    localStorage.setItem('rtfm-buddy-position', JSON.stringify({ x: 900, y: 600 }));
    windowSize(400, 500);
    const fake = await mount();
    fake.el.style.left = '271px';
    fake.el.style.top = '402px';
    act(() => startBuddyTour());
    await waitFor(() => expect(fake.agent.goTo).toHaveBeenCalled());
    await resize(1120, 846);
    act(() => endBuddyTour());
    await waitFor(() =>
      expect(fake.agent.goTo.mock.lastCall?.[0]).toMatchObject({ x: 900, y: 600 })
    );
  });

  it.each(['sprite', '3D'] as const)(
    'takes a %s buddy without a saved spot back to the default corner',
    async (kind) => {
      const player = await real[kind]();
      const show = vi.spyOn(player, 'show');
      loadBuddyAgentMock.mockResolvedValueOnce(player);
      const { unmount } = render(<BuddyHost {...props} />);
      await waitFor(() => expect(show).toHaveBeenCalled());
      const corner = at(player.el);
      await resize(400, 500);
      await resize(1120, 846);
      expect(at(player.el)).toEqual(corner);
      expect(corner[0]).toBe(1120 - player.size.width - 40);
      unmount();
    }
  );

  it('takes a buddy without a saved spot back to its corner when the window grows', async () => {
    const fake = await mount();
    const settled = vi.spyOn(fake.agent, 'settleAt');
    await resize(400, 500);
    await resize(1120, 846);
    expect(settled).toHaveBeenLastCalledWith({ x: 1120 - 124 - 40, y: expect.any(Number) });
  });

  it('stays put while its menu is open', async () => {
    const fake = await mount();
    fireEvent.mouseDown(fake.el);
    fireEvent.click(fake.el);
    await waitFor(() => expect(fake.agent.holdStill).toHaveBeenLastCalledWith(true));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(fake.agent.holdStill).toHaveBeenLastCalledWith(false));
  });
});

describe('a 3D buddy that is on its way when the window changes', () => {
  const figureOf = (player: ReturnType<typeof createOwnPlayer>) =>
    (player as unknown as { figure: { buddy: EvBuddy } }).figure.buddy;
  const at = (player: ReturnType<typeof createOwnPlayer>) => [
    parseFloat(player.el.style.left),
    parseFloat(player.el.style.top),
  ];

  const standing = (motion: 'calm' | 'full') => {
    vi.useFakeTimers();
    const player = createOwnPlayer('elektrovodka', { size: 'normal', motion });
    player.el.style.left = '800px';
    player.el.style.top = '550px';
    player.show();
    vi.advanceTimersByTime(8000);
    return player;
  };

  it.each(['calm', 'full'] as const)(
    'brings a wandered-off buddy inside without its excuse (%s motion)',
    (motion) => {
      const player = standing(motion);
      const back = vi.fn();
      player.onBack(back);
      const { animator } = figureOf(player);
      animator.wanderSoon(0);
      for (let i = 0; i < 600 && !animator.isAway; i += 1) vi.advanceTimersByTime(100);
      expect(animator.isAway).toBe(true);

      windowSize(400, 500);
      player.settleAt({ x: 800, y: 550 });
      vi.advanceTimersByTime(5000);
      expect(animator.isAway).toBe(false);
      expect(at(player)).toEqual([400 - player.size.width - 5, 500 - player.size.height - 5]);
      expect(back).not.toHaveBeenCalled();
      player.dispose();
    }
  );

  it('walks to the spot it gets when the window grows during its walk home', () => {
    const player = standing('full');
    windowSize(400, 500);
    const arrived = vi.fn();
    player.goTo({ x: 800, y: 550, ms: 700, target: null }, arrived);
    windowSize(1120, 846);
    player.settleAt({ x: 800, y: 550 });
    vi.advanceTimersByTime(20000);
    expect(arrived).toHaveBeenCalled();
    expect(at(player)).toEqual([800, 550]);
    player.dispose();
  });

  it('keeps the destination of a walkthrough trip, inside the window', () => {
    const player = standing('full');
    player.goTo({ x: 600, y: 100, ms: 700, target: null });
    windowSize(400, 500);
    player.settleAt(null);
    vi.advanceTimersByTime(20000);
    expect(at(player)).toEqual([400 - player.size.width - 5, 100]);
    player.dispose();
  });
});
