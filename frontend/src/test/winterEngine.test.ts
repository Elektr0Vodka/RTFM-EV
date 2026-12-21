import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createSnowfall, type Snowfall, type SnowfallOptions } from '../winter/engine';
import { lines } from '../winter/lines/en';

// jsdom has no canvas: a context that takes every call and draws nothing.
function fakeContext(): CanvasRenderingContext2D {
  const gradient = { addColorStop: () => {} };
  const target: Record<string, unknown> = {
    measureText: (s: string) => ({ width: s.length * 7 }),
    createRadialGradient: () => gradient,
    createLinearGradient: () => gradient,
  };
  return new Proxy(target, {
    get: (o, key: string) => (key in o ? o[key] : () => {}),
    set: (o, key: string, value) => {
      o[key] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

let snow: Snowfall | null = null;
const make = (options: SnowfallOptions = {}) => {
  snow = createSnowfall({ lines: { ...lines, excuses: [] }, shovel: true, ...options });
  return snow;
};

const press = (target: Element, x: number, y: number) => {
  const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
  // jsdom has no PointerEvent; the engine reads isPrimary and pointerType as given.
  target.dispatchEvent(new MouseEvent('pointerdown', init));
  target.dispatchEvent(new MouseEvent('pointerup', init));
  target.dispatchEvent(new MouseEvent('click', init));
};

describe('winter engine', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() =>
      fakeContext()) as never);
    vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
    document.body.innerHTML = '';
  });
  afterEach(() => {
    snow?.stop();
    snow = null;
    vi.restoreAllMocks();
  });

  it('puts one canvas on the page that takes no clicks, and takes it away', () => {
    const s = make().start({ fall: true, pile: true });
    expect(document.querySelectorAll('canvas.winter-snow')).toHaveLength(1);
    expect(s.canvas.style.pointerEvents).toBe('none');
    s.stop();
    expect(document.querySelector('canvas.winter-snow')).toBeNull();
  });

  it('settles snow while it falls', () => {
    const s = make({ intensity: 'heavy', buildup: 'fast' }).start({ fall: true, pile: true });
    expect(s.step(20).pileMean).toBeGreaterThan(0);
  });

  it('keeps the snow and the snowman above the floor, also when it moves', () => {
    const s = make({ floor: 60 }).start({ fall: true, pile: false });
    s.setSnowman(true);
    s.step(0.1);
    expect(s.stats().height).toBe(window.innerHeight - 60);
    expect(s.snowman()?.ground).toBe(window.innerHeight - 60);
    s.setFloor(140);
    expect(s.canvas.style.height).toBe(`${window.innerHeight - 140}px`);
    expect(s.snowman()?.ground).toBe(window.innerHeight - 140);
  });

  it('keeps the settled snow under the room it is given', () => {
    const s = make({ intensity: 'heavy', buildup: 'fast' }).start({ fall: true, pile: true });
    s.step(400);
    expect(s.stats().pileMax).toBeGreaterThan(20);
    s.setFloor(0, 20);
    expect(s.stats().pileMax).toBeLessThanOrEqual(20);
    expect(s.step(60).pileMax).toBeLessThanOrEqual(20);
    s.setFloor(0);
    expect(s.step(400).pileMax).toBeGreaterThan(20);
  });

  describe('a press', () => {
    const clicked = vi.fn();
    const pressed = vi.fn();
    const place = (html: string) => {
      document.body.innerHTML = html;
      const el = document.body.firstElementChild!;
      el.addEventListener('pointerdown', pressed);
      el.addEventListener('click', clicked);
      return el;
    };
    beforeEach(() => {
      clicked.mockReset();
      pressed.mockReset();
    });

    it('on the snowman does not reach what lies under him', () => {
      const under = place('<div>row</div>');
      const s = make().start({ fall: false, pile: false });
      s.setSnowman(true);
      s.step(1);
      const man = s.snowman()!;
      press(under, man.x, man.ground - 12);
      expect(s.snowman()!.hp).toBeLessThan(100);
      expect(pressed).not.toHaveBeenCalled();
      expect(clicked).not.toHaveBeenCalled();
      // and the next press is the app's again
      press(under, 5, 5);
      expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('on a button under the snowman is the button only', () => {
      const under = place('<button type="submit">Send</button>');
      const s = make().start({ fall: false, pile: false });
      s.setSnowman(true);
      s.step(1);
      const man = s.snowman()!;
      press(under, man.x, man.ground - 12);
      expect(s.snowman()!.hp).toBe(100);
      expect(clicked).toHaveBeenCalledTimes(1);
    });

    it('on a present opens it and not the button under it', () => {
      const under = place('<button type="submit">Send</button>');
      const onUnlock = vi.fn();
      const s = make({ waiting: 1, onUnlock }).start({ fall: false, pile: false });
      s.setSnowman(true);
      s.setRunner(true);
      const gift = s.present()!;
      press(under, gift.x, gift.y);
      expect(onUnlock).toHaveBeenCalledTimes(1);
      expect(pressed).not.toHaveBeenCalled();
      expect(clicked).not.toHaveBeenCalled();
    });

    it.each(['<button>x</button>', '<a href="#x">x</a>', '<div class="cursor-pointer">x</div>'])(
      'with a snowball in hand throws nothing at %s',
      (html) => {
        const onThrow = vi.fn();
        const under = place(html);
        const s = make({ onThrow }).start({ fall: true, pile: false });
        s.setTool('ball');
        press(under, 100, 100);
        expect(onThrow).not.toHaveBeenCalled();
        expect(clicked).toHaveBeenCalledTimes(1);
      }
    );
  });

  it('covers the page during a hunt, so no press reaches the app', () => {
    const onHuntEnd = vi.fn();
    const s = make({ onHuntEnd }).start({ fall: false, pile: false });
    expect(s.startHunt(60)).toBe(true);
    const sheet = document.querySelector<HTMLElement>('.winter-hunt')!;
    expect(sheet.style.position).toBe('fixed');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.winter-hunt')).toBeNull();
    expect(onHuntEnd).toHaveBeenCalledWith(0, false);
  });

  it('speaks the language it was given last', () => {
    const s = make().start({ fall: false, pile: false });
    s.setLines({ idle: ['Dag!'] });
    s.setSnowman(true);
    s.step(3);
    expect(s.snowman()?.says).toBe('Dag!');
  });
});
