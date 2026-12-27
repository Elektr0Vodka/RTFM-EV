import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDDY_AGENT_IDS, loadBuddyAgent } from '../buddy/agents';
import { actingFor, type BuddyCue } from '../buddy/buddyActing';
import { SpriteFigure } from '../buddy/buddyFigure';
import { BuddyPlayer } from '../buddy/buddyPlayer';
import { buddyAgentData } from './helpers/buddyAgentData';
import { drag } from './helpers/pointer';
import { stubSheets } from './helpers/stubSheets';

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the animations of every character', () => {
  it.each(BUDDY_AGENT_IDS)(
    '%s: all of them end soon once asked to, without a throw',
    async (id) => {
      const data = await buddyAgentData(id);
      vi.useFakeTimers();
      const figure = new SpriteFigure(data, '', () => {});
      const slow: string[] = [];
      for (const name of figure.names()) {
        const onEnd = vi.fn();
        figure.play(name, { onHold: () => figure.exit(), onEnd });
        vi.advanceTimersByTime(3000);
        if (onEnd.mock.calls.length > 0) continue;
        figure.exit();
        vi.advanceTimersByTime(30_000);
        if (onEnd.mock.calls.length !== 1) slow.push(name);
      }
      expect(slow).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    }
  );
});

const CUES: BuddyCue[] = [
  ...(['attention', 'happy', 'alert', 'info', 'explain'] as const),
  ...(['pointLeft', 'pointRight', 'pointUp', 'pointDown'] as const),
  ...(['moveLeft', 'moveRight', 'moveUp', 'moveDown'] as const),
];

describe('everything every character acts out', () => {
  it.each(BUDDY_AGENT_IDS)('%s: ends in time and in sight', async (id) => {
    const data = await buddyAgentData(id);
    vi.useFakeTimers();
    const figure = new SpriteFigure(data, '', () => {});
    const el = document.createElement('div');
    const player = new BuddyPlayer({
      el,
      balloon: { el: document.createElement('div'), speak: () => {}, hide: () => {} },
      figure,
      acting: actingFor(id, figure),
      reposition: () => {},
      dispose: () => {},
    });
    for (const cue of CUES) {
      const onEnd = vi.fn();
      player.act(cue, { maxMs: 3000, onEnd });
      // Its time, the exit frames, and a return animation after those.
      vi.advanceTimersByTime(3000 + 1500 + 1500);
      expect(onEnd, cue).toHaveBeenCalledTimes(1);
      expect(figure.visible, cue).toBe(true);
      expect(el.style.scale, cue).toBe('');
    }
    expect(vi.getTimerCount()).toBe(0);
    player.dispose();
  });
});

describe('with the clippyjs library', () => {
  beforeEach(() => {
    stubSheets();
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
  });

  it('draws on a canvas in its element and gives the balloon a side', async () => {
    const player = await loadBuddyAgent('gourdy');
    expect(player.el.style.background).toBe('');
    expect(player.el.querySelectorAll('canvas')).toHaveLength(1);
    player.show();
    player.say('Hello', () => {});
    expect(player.balloonEl.dataset.side).toMatch(/^(top|bottom)-(left|right)$/);
    expect(player.balloonEl.style.background).toBe('');
    player.dispose();
  });

  it('leaves nothing on the page when its picture cannot be loaded', async () => {
    vi.spyOn(HTMLImageElement.prototype, 'decode').mockRejectedValue(new Error('no picture'));
    await expect(loadBuddyAgent('gourdy')).rejects.toThrow('no picture');
    expect(document.body.childElementCount).toBe(0);
  });

  it('is shown by the player, which leaves its animator and double-click alone', async () => {
    const player = await loadBuddyAgent('gourdy');
    // In a hidden tab the player runs nothing, so a timer is the library's.
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    player.show();
    expect(player.el.style.display).toBe('block');
    // The library would start a random animation of its own here.
    player.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(vi.getTimerCount()).toBe(0);
    player.dispose();
    expect(document.body.childElementCount).toBe(0);
  });

  it('is dragged with a finger', async () => {
    const player = await loadBuddyAgent('gourdy');
    const { el } = player;
    el.getBoundingClientRect = () =>
      ({
        left: parseFloat(el.style.left),
        top: parseFloat(el.style.top),
        ...player.size,
      }) as DOMRect;
    player.show();
    el.style.left = '100px';
    el.style.top = '100px';
    drag(el, 40, 60, { x: 120, y: 120, type: 'touch' });
    expect(player.spot()).toEqual({ x: 140, y: 160 });
    expect(el.style.touchAction).toBe('none');
    player.dispose();
  });

  it('keeps the buddy where it is on a click after it was moved', async () => {
    const player = await loadBuddyAgent('gourdy');
    const { el } = player;
    el.getBoundingClientRect = () =>
      ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) }) as DOMRect;
    player.show();
    vi.useFakeTimers();
    drag(el, 200, 200, { x: 100, y: 100 });
    el.style.left = '500px';
    el.style.top = '60px';
    drag(el, 0, 0, { x: 510, y: 70 });
    expect([el.style.left, el.style.top]).toEqual(['500px', '60px']);
    player.dispose();
  });
});
