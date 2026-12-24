import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BUDDY_AGENT_IDS, isOwnBuddy, loadBuddyAgent } from '../buddy/agents';
import { SpriteFigure, type SpriteData } from '../buddy/buddyFigure';

/** The data of every character, without the sprite sheets. */
const CUSTOM = import.meta.glob<SpriteData>('../buddy/custom/*/agent.json', { import: 'default' });

async function dataOf(id: string): Promise<SpriteData> {
  const custom = CUSTOM[`../buddy/custom/${id}/agent.json`];
  if (custom) return custom();
  const { default: loaders } = await import(
    `../../node_modules/clippyjs/dist/agents/${id}/index.mjs`
  );
  return (await loaders.agent()).default;
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the animations of every character', () => {
  // The sprite sheet characters; RTFM-EV's own 3D buddies have no sprite data
  // (their movements are covered by the ev*.test.ts files).
  it.each(BUDDY_AGENT_IDS.filter((id) => !isOwnBuddy(id)))(
    '%s: all of them end soon once asked to, without a throw',
    async (id) => {
      const data = await dataOf(id);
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

describe('with the clippyjs library', () => {
  beforeEach(() => {
    vi.spyOn(HTMLMediaElement.prototype, 'canPlayType').mockReturnValue('');
  });

  it('draws on its elements, but leaves its animator and double-click alone', async () => {
    const player = await loadBuddyAgent('gourdy');
    // In a hidden tab the player runs nothing, so a timer is the library's.
    vi.useFakeTimers();
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    player.show();
    expect(player.el.style.display).toBe('block');
    expect(player.el.style.backgroundPosition).not.toBe('');
    // The library would start a random animation of its own here.
    player.el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(vi.getTimerCount()).toBe(0);
    player.dispose();
    expect(document.body.childElementCount).toBe(0);
  });

  it('keeps the buddy where it is on a click after it was moved', async () => {
    const player = await loadBuddyAgent('gourdy');
    const { el } = player;
    el.getBoundingClientRect = () =>
      ({ left: parseFloat(el.style.left), top: parseFloat(el.style.top) }) as DOMRect;
    player.show();
    vi.useFakeTimers();
    const press = (x: number, y: number) =>
      el.dispatchEvent(new MouseEvent('mousedown', { clientX: x, clientY: y, bubbles: true }));
    press(100, 100);
    window.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 300 }));
    vi.advanceTimersByTime(50);
    window.dispatchEvent(new MouseEvent('mouseup'));
    el.style.left = '500px';
    el.style.top = '60px';
    press(510, 70);
    vi.advanceTimersByTime(50);
    window.dispatchEvent(new MouseEvent('mouseup'));
    expect([el.style.left, el.style.top]).toEqual(['500px', '60px']);
    player.dispose();
  });
});
