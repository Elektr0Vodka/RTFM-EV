import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const initAgentMock = vi.hoisted(() => vi.fn());
vi.mock('clippyjs', () => ({ initAgent: initAgentMock }));

/** Stand-in for a buddy converted from an .acs file (scripts/buddy/acs_to_clippy.py). */
const tester = vi.hoisted(() => ({
  name: 'Tester',
  agent: async () => ({ default: { framesize: [6, 4] } }),
  map: async () => ({ default: 'data:image/png;base64,AAAA' }),
}));
vi.mock('../buddy/customAgents', () => ({ CUSTOM_BUDDY_AGENTS: { tester } }));

const clippyLoaders = vi.hoisted(() => ({
  agent: async () => ({ default: { framesize: [124, 93] } }),
  map: async () => ({ default: 'data:image/png;base64,BBBB' }),
}));
vi.mock('clippyjs/agents/clippy', () => ({ default: clippyLoaders }));

import { BuddyPlayer } from '../buddy/buddyPlayer';
import {
  BUDDY_AGENT_IDS,
  BUDDY_AGENT_NAMES,
  isBuddyAgentId,
  loadBuddyAgent,
  loadSpriteBuddyAssets,
  type BuddyAgentId,
} from '../buddy/agents';
import { stubSheets } from './helpers/stubSheets';

const TESTER = 'tester' as BuddyAgentId;

beforeEach(() => {
  stubSheets();
  const el = document.createElement('div');
  initAgentMock.mockReset().mockResolvedValue({
    _el: el,
    _animator: { _data: { framesize: [6, 4], animations: {} }, _mapUrl: '' },
    _balloon: {
      _balloon: document.createElement('div'),
      _content: document.createElement('div'),
      _tip: document.createElement('div'),
    },
  });
});

describe('the mouth of a custom buddy', () => {
  const mouths = { size: [2, 1], poses: [{ at: [0, 0], box: [1, 1, 2, 1], shapes: [null, 0] }] };
  const load = async (mouth?: () => Promise<{ default: string }>) => {
    const agent = await initAgentMock.getMockImplementation()?.();
    agent._animator._data = {
      framesize: [6, 4],
      mouths,
      animations: { Show: { frames: [{ duration: 100, images: [[0, 0]] }] } },
    };
    agent._balloon.speak = vi.fn();
    agent.reposition = vi.fn();
    Object.assign(tester, { mouth });
    const player = await loadBuddyAgent(TESTER);
    vi.useFakeTimers();
    const interval = vi.spyOn(window, 'setInterval');
    player.show();
    player.say('Hello', () => {});
    const talks = interval.mock.calls.length > 0;
    vi.useRealTimers();
    return talks;
  };
  afterEach(() => {
    vi.useRealTimers();
    Object.assign(tester, { mouth: undefined });
  });

  it('is loaded with it and moves', async () => {
    expect(await load(async () => ({ default: 'data:image/png;base64,CCCC' }))).toBe(true);
  });

  it('is left out when there is none, or it cannot be loaded', async () => {
    expect(await load()).toBe(false);
    expect(await load(() => Promise.reject(new Error('gone')))).toBe(false);
  });
});

describe('custom buddy agents', () => {
  it('lists a converted buddy after the clippyjs ones', () => {
    expect(BUDDY_AGENT_IDS.slice(0, 2)).toEqual(['clippy', 'merlin']);
    expect(BUDDY_AGENT_IDS[BUDDY_AGENT_IDS.length - 1]).toBe('tester');
    expect(BUDDY_AGENT_NAMES[TESTER]).toBe('Tester');
    expect(BUDDY_AGENT_NAMES.clippy).toBe('Clippy');
    expect(isBuddyAgentId('tester')).toBe(true);
    expect(isBuddyAgentId('nobody')).toBe(false);
  });

  it('hands the converted data and sprite sheet to clippyjs, without sounds', async () => {
    const player = await loadBuddyAgent(TESTER);
    expect(player).toBeInstanceOf(BuddyPlayer);
    expect(player.size).toEqual({ width: 6, height: 4 });
    const loaders = initAgentMock.mock.calls[0][0];
    expect(loaders.agent).toBe(tester.agent);
    expect(loaders.map).toBe(tester.map);
    await expect(loaders.sound()).resolves.toEqual({ default: {} });
  });

  it('comes in the chosen size', async () => {
    const { size } = await loadBuddyAgent(TESTER, { size: 'large', motion: 'system' });
    expect(size.width).toBeCloseTo(6 * 1.4, 0);
    expect(size.height).toBeCloseTo(4 * 1.4, 0);
  });

  it('still loads a clippyjs buddy from the library', async () => {
    await loadBuddyAgent('clippy');
    const loaders = initAgentMock.mock.calls[0][0];
    expect(loaders.agent).toBe(clippyLoaders.agent);
    expect(loaders.map).toBe(clippyLoaders.map);
  });
});

describe('the pictures of a sprite buddy, without putting it on the page', () => {
  it('come from a converted buddy and from the library', async () => {
    const converted = await loadSpriteBuddyAssets(TESTER);
    expect(converted?.data).toEqual({ framesize: [6, 4] });
    const library = await loadSpriteBuddyAssets('clippy');
    expect(library?.data).toEqual({ framesize: [124, 93] });
    expect(initAgentMock).not.toHaveBeenCalled();
  });

  it('are null for an own 3D buddy and for an id that names no buddy', async () => {
    await expect(loadSpriteBuddyAssets('elektrovodka')).resolves.toBeNull();
    // Stored settings can hold anything: names every object has must not be called.
    for (const id of ['nobody', 'constructor', 'toString', 'hasOwnProperty', '__proto__']) {
      await expect(loadSpriteBuddyAssets(id as BuddyAgentId)).resolves.toBeNull();
    }
  });
});
