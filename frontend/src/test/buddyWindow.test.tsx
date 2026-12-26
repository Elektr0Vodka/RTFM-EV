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
import { createOwnPlayer } from '../buddy/own/evFigure';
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

describe('a 3D buddy when the window shrinks', () => {
  it('is put back inside it', () => {
    vi.useFakeTimers();
    const player = createOwnPlayer('elektrovodka');
    player.el.style.left = '900px';
    player.el.style.top = '600px';
    player.show();
    vi.advanceTimersByTime(5000);
    windowSize(400, 500);
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(100);
    const { width, height } = player.size;
    expect(parseFloat(player.el.style.left)).toBe(400 - width - 5);
    expect(parseFloat(player.el.style.top)).toBe(500 - height - 5);
    player.dispose();
  });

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

  it('corrects its stored position when the window shrinks', async () => {
    localStorage.setItem('rtfm-buddy-position', JSON.stringify({ x: 900, y: 600 }));
    await mount();
    windowSize(400, 500);
    await act(async () => window.dispatchEvent(new Event('resize')));
    expect(JSON.parse(localStorage.getItem('rtfm-buddy-position')!)).toEqual({
      x: 400 - 124 - 5,
      y: 500 - 93 - 5,
    });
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
