import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { restLayers, SpriteFigure, type SpriteData } from '../buddy/buddyFigure';
import {
  BLEND_MS,
  BuddyPainter,
  measurePose,
  scaleFor,
  toPhosphor,
  type Layers,
} from '../buddy/buddyPainter';
import { THEME_CHANGE_EVENT } from '../utils/theme';

/** Pixels from rows of characters: `#` dark, `o` light, `.` see-through. */
function pixels(...rows: string[]): ImageData {
  const data = [...rows.join('')].flatMap((c) =>
    c === '.' ? [0, 0, 0, 0] : c === '#' ? [10, 10, 10, 255] : [240, 240, 240, 255]
  );
  return {
    data: new Uint8ClampedArray(data),
    width: rows[0].length,
    height: rows.length,
  } as ImageData;
}

describe('measurePose', () => {
  it('gives the box of what is drawn', () => {
    expect(measurePose(pixels('.....', '..oo.', '..o..', '.....'))).toMatchObject({
      width: 2,
      height: 2,
    });
  });

  it('gives the share of dark pixels along the edge, not those inside', () => {
    expect(measurePose(pixels('ooo', 'o#o', 'ooo')).darkEdge).toBe(0);
    expect(measurePose(pixels('##', 'oo')).darkEdge).toBe(0.5);
  });

  it('copes with an empty picture', () => {
    expect(measurePose(pixels('..', '..'))).toEqual({ width: 0, height: 0, darkEdge: 0 });
  });
});

describe('scaleFor', () => {
  it('makes characters equally tall', () => {
    expect(scaleFor({ width: 60, height: 55 })).toBe(2);
    expect(scaleFor({ width: 114, height: 168 })).toBeCloseTo(110 / 168);
  });

  it('limits a wide one by its width', () => {
    expect(scaleFor({ width: 280, height: 100 })).toBe(0.5);
  });

  it('leaves one alone that is about right, or that cannot be measured', () => {
    expect(scaleFor({ width: 60, height: 120 })).toBe(1);
    expect(scaleFor({ width: 0, height: 0 })).toBe(1);
  });
});

describe('toPhosphor', () => {
  const recolour = (level: number) => {
    const data = new Uint8ClampedArray([level, level, level, 255]);
    toPhosphor(data, [0, 200, 40]);
    return [...data];
  };

  it('maps brightness to the phosphor colour, up to near its full strength', () => {
    expect(recolour(0)).toEqual([0, 20, 4, 255]);
    expect(recolour(204)).toEqual([0, 164, 33, 255]);
  });

  it('keeps the hue of the brightest parts green', () => {
    const [r, g, b] = recolour(255);
    expect(g).toBeGreaterThan(200);
    expect(g - b).toBeGreaterThan(90);
    expect(b).toBeGreaterThanOrEqual(r);
  });

  it('leaves see-through pixels alone', () => {
    const data = new Uint8ClampedArray([1, 2, 3, 0]);
    toPhosphor(data, [0, 200, 40]);
    expect([...data]).toEqual([1, 2, 3, 0]);
  });
});

describe('BuddyPainter', () => {
  const REST: Layers = [[0, 0]];
  const OTHER: Layers = [[10, 0]];
  /** Pictures that were drawn, and from where: the number of arguments tells. */
  let draws: unknown[][];
  /** Outline colours that were painted with. */
  let fills: unknown[];
  let pose: ImageData;
  let el: HTMLElement;
  let painter: BuddyPainter;

  const make = () =>
    new BuddyPainter(el, document.createElement('canvas'), { width: 10, height: 11 }, REST);

  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout'],
    });
    fills = [];
    draws = [];
    pose = pixels(...Array.from({ length: 11 }, () => 'oooooooooo'));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement
    ) {
      const ctx = {
        canvas: this,
        clearRect() {},
        drawImage: (...args: unknown[]) => draws.push(args),
        putImageData() {},
        getImageData: () => pose,
        fillStyle: '',
        fillRect() {
          fills.push(ctx.fillStyle);
        },
      };
      return ctx as unknown as CanvasRenderingContext2D;
    } as never);
    el = document.createElement('div');
    document.body.append(el);
    painter = make();
  });

  afterEach(() => {
    painter.dispose();
    el.remove();
    document.documentElement.removeAttribute('style');
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('gives the element the size it is drawn at', () => {
    expect(painter.size).toEqual({ width: 100, height: 110 });
    expect([el.style.width, el.style.height]).toEqual(['100px', '110px']);
    expect(el.querySelectorAll('canvas')).toHaveLength(1);
  });

  it('hides the element when there is no picture, and keeps its box', () => {
    painter.paint(REST, true);
    painter.paint([], false);
    expect(el.style.visibility).toBe('hidden');
    expect(el.style.width).toBe('100px');
    painter.paint(REST, true);
    expect(el.style.visibility).toBe('');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('blends into another pose at a cut, and only then', () => {
    painter.paint(REST, true);
    painter.paint(OTHER, false);
    expect(vi.getTimerCount()).toBe(0);
    painter.paint(REST, true);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(BLEND_MS + 40);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not blend into the same picture, a mirror image, or in a hidden tab', () => {
    painter.paint(REST, true);
    painter.paint([[0, 0]], true);
    expect(vi.getTimerCount()).toBe(0);
    el.style.scale = '-1 1';
    painter.paint(OTHER, true);
    expect(vi.getTimerCount()).toBe(0);
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    painter.paint(REST, true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('outlines a dark character on a dark theme only, also after a theme change', () => {
    const { style } = document.documentElement;
    style.setProperty('--buddy-outline', 'white');
    style.setProperty('--background', '224 14% 8%');
    painter.paint(REST, true);
    expect(fills).toEqual([]);

    painter.dispose();
    pose = pixels(...Array.from({ length: 11 }, () => '##########'));
    painter = make();
    painter.paint(REST, true);
    expect(fills).toEqual(['white']);

    style.setProperty('--background', '0 0% 98%');
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT));
    expect(fills).toEqual(['white']);
  });

  describe('with a mouth sheet', () => {
    const mouths = document.createElement('canvas');
    const drawn = () => draws.filter(([image]) => image === mouths).map((args) => args.slice(1));

    beforeEach(() => {
      painter.dispose();
      painter = new BuddyPainter(
        el,
        document.createElement('canvas'),
        { width: 10, height: 11 },
        REST,
        { image: mouths, height: 3 }
      );
      painter.paint(REST, true);
      draws = [];
    });

    it('draws a patch in its place, and nothing when it stays the same', () => {
      painter.paint(REST, false, { patch: 2, box: [1, 5, 4, 3] });
      expect(drawn()).toEqual([[0, 6, 4, 3, 1, 5, 4, 3]]);
      draws = [];
      painter.paint(REST, false, { patch: 2, box: [1, 5, 4, 3] });
      expect(draws).toEqual([]);
      painter.paint(REST, false, null);
      expect(draws.length).toBeGreaterThan(0);
      expect(drawn()).toEqual([]);
    });

    it('moves the mouth during a blend without cutting it short', () => {
      painter.paint(OTHER, true);
      vi.advanceTimersByTime(40);
      painter.paint(OTHER, false, { patch: 0, box: [1, 5, 4, 3] });
      expect(drawn()).toHaveLength(1);
      expect(vi.getTimerCount()).toBe(1);
      vi.advanceTimersByTime(BLEND_MS);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  it('leaves nothing behind', () => {
    painter.paint(REST, true);
    painter.paint(OTHER, true);
    painter.dispose();
    expect(vi.getTimerCount()).toBe(0);
    expect(el.childElementCount).toBe(0);
  });
});

describe('the pictures of a sprite figure', () => {
  const data: SpriteData = {
    framesize: [10, 10],
    animations: {
      Show: { frames: [{ duration: 10 }, { duration: 10, images: [[5, 0]] }] },
      Wave: {
        useExitBranching: true,
        frames: [
          { duration: 100, images: [[10, 0]], exitBranch: 3 },
          { duration: 100, images: [[20, 0]] },
          { duration: 100, images: [[30, 0]] },
          { duration: 100, images: [[40, 0]] },
          { duration: 0 },
        ],
      },
    },
  };
  const calls = { onHold: () => {}, onEnd: () => {} };

  it('are a cut when an animation starts or jumps to its exit, not in between', () => {
    vi.useFakeTimers();
    const painted: [number, boolean][] = [];
    const figure = new SpriteFigure(data, '', (layers, cut) => {
      if (layers.length > 0) painted.push([layers[0][0], cut]);
    });
    figure.stand();
    figure.play('Wave', calls);
    vi.advanceTimersByTime(100);
    figure.play('Wave', calls);
    figure.exit();
    vi.advanceTimersByTime(100);
    figure.stop();
    vi.useRealTimers();
    expect(painted).toEqual([
      [5, true],
      [10, true],
      [20, false],
      [10, true],
      [40, true],
    ]);
  });

  it('keep the size of the sheet, whatever the size on screen', () => {
    const figure = new SpriteFigure(data, 'sheet', () => {}, { width: 25, height: 25 });
    figure.stand();
    expect(figure.size).toEqual({ width: 25, height: 25 });
    expect(figure.picture()).toEqual({
      image: 'sheet',
      width: 10,
      height: 10,
      layers: restLayers(data),
    });
  });
});
