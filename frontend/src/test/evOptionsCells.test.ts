import { describe, expect, it } from 'vitest';
import { evCellLevel, evCellsFromPixels, evCellText, evPlaceFace } from '../buddy/own/evCells';
import {
  EV_DEFAULT_OPTIONS,
  EV_HAIR_STYLES,
  EV_MOUSTACHE_STYLES,
  normaliseEvOptions,
  resolveEvColours,
} from '../buddy/own/evOptions';
import {
  colourLuma,
  cssColour,
  EV_SCREEN_COLOURS,
  EV_TOP_COLOURS,
  shade,
} from '../buddy/own/evPalette';

describe('ElektroVodka options', () => {
  it('keeps the approved design as the default', () => {
    expect(EV_DEFAULT_OPTIONS).toEqual({
      screen: 'green',
      eyes: 'block',
      caseColour: 'cream',
      antenna: 'stub',
      badge: 'EV-1',
      moustache: 'walrus',
      moustacheColour: 'brown',
      hair: 'tuft',
      hairColour: 'brown',
      headwear: 'none',
      headwearColour: 'black',
      glasses: 'none',
      top: 'vest',
      topColour: 'petrol',
      chestText: '',
      neckwear: 'bowtie',
      neckwearColour: 'red',
      trousers: 'brown',
      shoes: 'plain',
      mug: 'plain',
      mugText: '',
      handItem: 'none',
      balloon: 'bubble',
      outline: 'dark',
    });
    expect(normaliseEvOptions()).toEqual(EV_DEFAULT_OPTIONS);
    expect(Object.isFrozen(EV_DEFAULT_OPTIONS)).toBe(true);
  });

  it('accepts preset names and plain colour numbers', () => {
    const options = normaliseEvOptions({
      screen: 'amber',
      topColour: 0x123456,
      moustache: 'handlebar',
      hair: 'none',
      mug: 'none',
      glasses: 'round',
      outline: 'sticker',
    });
    expect(options).toMatchObject({
      screen: 'amber',
      topColour: 0x123456,
      moustache: 'handlebar',
      hair: 'none',
      mug: 'none',
      glasses: 'round',
      outline: 'sticker',
      neckwearColour: 'red',
    });
    const colours = resolveEvColours(options);
    expect(colours.screen).toBe(EV_SCREEN_COLOURS.amber);
    expect(colours.top).toBe(0x123456);
  });

  it('replaces anything it does not know by the default, without throwing', () => {
    const junk = [
      null,
      42,
      'x',
      [],
      { screen: 'pink', topColour: -1, mug: 'yes', moustache: 3, glasses: 1, top: 'cape' },
      { topColour: 0x1000000 },
      { hair: 'toString', screen: 'constructor' },
    ];
    for (const input of junk) expect(normaliseEvOptions(input)).toEqual(EV_DEFAULT_OPTIONS);
    expect(normaliseEvOptions({ topColour: 1.5 }).topColour).toBe('petrol');
  });

  it('offers every listed style', () => {
    for (const moustache of EV_MOUSTACHE_STYLES) {
      expect(normaliseEvOptions({ moustache }).moustache).toBe(moustache);
    }
    for (const hair of EV_HAIR_STYLES) expect(normaliseEvOptions({ hair }).hair).toBe(hair);
  });

  it('turns colour numbers into CSS and shades them', () => {
    expect(cssColour(0xff8000)).toBe('rgb(255 128 0)');
    expect(cssColour(0xff8000, 0.5)).toBe('rgb(128 64 0)');
    expect(shade(0xffffff, 0.5)).toBe(0x808080);
    expect(colourLuma(0xffffff)).toBeCloseTo(1);
    expect(colourLuma(0x000000)).toBe(0);
    // The screen colours are bright, the default vest is a mid tone.
    for (const colour of Object.values(EV_SCREEN_COLOURS))
      expect(colourLuma(colour)).toBeGreaterThan(0.45);
    expect(colourLuma(EV_TOP_COLOURS.petrol)).toBeGreaterThan(0.25);
    expect(colourLuma(EV_TOP_COLOURS.petrol)).toBeLessThan(0.5);
  });
});

/** A picture of `cols` x `rows * 2` pixels from a function of (x, y). */
function picture(cols: number, rows: number, at: (x: number, y: number) => [number, number]) {
  const rgba = new Uint8Array(cols * rows * 2 * 4);
  for (let y = 0; y < rows * 2; y++) {
    for (let x = 0; x < cols; x++) {
      const [grey, alpha] = at(x, y);
      rgba.set([grey, grey, grey, alpha], (y * cols + x) * 4);
    }
  }
  return rgba;
}

describe('ElektroVodka character cells', () => {
  it('has four steps: nothing, and three brightnesses of something', () => {
    expect(evCellLevel(1, 0.2, 0, 0)).toBe(0);
    expect(evCellLevel(0, 1, 0, 0)).toBe(1);
    expect(evCellLevel(0.4, 1, 0, 0)).toBe(2);
    expect(evCellLevel(1, 1, 0, 0)).toBe(3);
  });

  it('keeps flat colours solid and mixes only between two steps, in a fixed pattern', () => {
    const levelsAt = (luma: number) => {
      const seen = new Set<number>();
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) seen.add(evCellLevel(luma, 1, x, y));
      return [...seen].sort();
    };
    expect(levelsAt(0.4)).toEqual([2]);
    expect(levelsAt(0.9)).toEqual([3]);
    expect(levelsAt(0.18)).toEqual([1]);
    expect(levelsAt(0.285)).toEqual([1, 2]);
    // The same pixel gives the same answer every time: nothing crawls between frames.
    expect(evCellLevel(0.285, 1, 5, 9)).toBe(evCellLevel(0.285, 1, 5, 9));
    expect(evCellLevel(0.285, 1, 1, 1)).toBe(evCellLevel(0.285, 1, 5, 9));
  });

  it('packs two pixel rows into one row of half blocks', () => {
    // Upper pixel row white, lower pixel row empty, in every cell row.
    const rgba = picture(4, 3, (_x, y) => (y % 2 === 0 ? [255, 255] : [0, 0]));
    const frame = evCellsFromPixels(rgba, 4, 3);
    expect([...frame.top]).toEqual(new Array(12).fill(3));
    expect([...frame.bottom]).toEqual(new Array(12).fill(0));
    expect(frame.face).toBeNull();
    expect(evCellText(frame)).toEqual(['▒▒▒▒', '▒▒▒▒', '▒▒▒▒']);
  });

  it('reads a WebGL picture the right way up, with its colour un-multiplied', () => {
    // Bottom-up rows: the first rows in the buffer are the bottom of the picture.
    const rgba = picture(2, 2, (_x, y) => (y < 2 ? [255, 255] : [0, 0]));
    const frame = evCellsFromPixels(rgba, 2, 2, { flipY: true });
    expect([...frame.top]).toEqual([0, 0, 3, 3]);
    // Half-transparent white, premultiplied, is still white where it counts.
    const soft = new Uint8Array([140, 140, 140, 140]);
    expect(
      evCellsFromPixels(new Uint8Array([...soft, ...soft]), 1, 1, { premultiplied: true }).top[0]
    ).toBe(3);
  });

  it('lays the face over his screen as text and clears the blocks under it', () => {
    const frame = evCellsFromPixels(
      picture(40, 20, () => [255, 255]),
      40,
      20
    );
    const placed = evPlaceFace(
      frame,
      { col: 13, row: 4, cols: 13, rows: 5 },
      { expr: 'message', count: 3, label: '#test' }
    );
    expect(placed).toBe(true);
    expect(frame.face).toEqual({ col: 13, row: 4, cols: 13, rows: 5 });
    const text = evCellText(frame);
    expect(text[8].slice(13, 26)).toBe(' [3] #test   ');
    expect(text[8].slice(0, 13)).toBe('█'.repeat(13));
    expect(frame.top[4 * 40 + 13]).toBe(0);
    expect(frame.glyphs[0]).toBeNull();
    // Plain cells only: no double-size characters in a terminal grid.
    const rtfm = evCellsFromPixels(
      picture(40, 20, () => [255, 255]),
      40,
      20
    );
    evPlaceFace(rtfm, { col: 12, row: 4, cols: 16, rows: 9 }, { expr: 'rtfm' });
    expect(evCellText(rtfm).some((line) => line.includes('RTFM.'))).toBe(true);
  });

  it('leaves a screen that is too small for a face as it was sampled', () => {
    const frame = evCellsFromPixels(
      picture(12, 6, () => [255, 255]),
      12,
      6
    );
    expect(evPlaceFace(frame, { col: 4, row: 1, cols: 4, rows: 2 }, { expr: 'idle' })).toBe(false);
    expect(frame.face).toBeNull();
    expect(frame.glyphs.every((glyph) => glyph === null)).toBe(true);
  });

  it('clips a screen that hangs over the edge of the grid', () => {
    const frame = evCellsFromPixels(
      picture(20, 10, () => [255, 255]),
      20,
      10
    );
    expect(evPlaceFace(frame, { col: 12, row: 6, cols: 14, rows: 8 }, { expr: 'idle' })).toBe(true);
    expect(frame.face).toEqual({ col: 12, row: 6, cols: 8, rows: 4 });
  });
});

describe('ElektroVodka character cells: one accent colour', () => {
  const red = 0xc23a2e;
  const pixels = (colours: [number, number, number][]) => {
    const rgba = new Uint8Array(colours.length * 2 * 4);
    colours.forEach(([r, g, b], x) => {
      for (const y of [0, 1]) rgba.set([r, g, b, 255], (y * colours.length + x) * 4);
    });
    return rgba;
  };

  it('marks the halves that have the accent colour, lit or shaded, and nothing else', () => {
    const frame = evCellsFromPixels(
      pixels([
        [194, 58, 46], // the bow tie, lit
        [97, 29, 23], // the bow tie, in shade
        [216, 161, 60], // the mustard mug: another hue
        [230, 220, 195], // the cream case: no hue to speak of
        [47, 111, 119], // the petrol vest
      ]),
      5,
      1,
      { accent: red }
    );
    expect(frame.accent).toBe(red);
    expect([...frame.accentTop]).toEqual([1, 1, 0, 0, 0]);
    expect([...frame.accentBottom]).toEqual([1, 1, 0, 0, 0]);
    // Brightness is still there for a renderer without colour.
    expect(frame.top[0]).toBeGreaterThan(0);
  });

  it('has no accent when none is asked for, and none under the face', () => {
    const plain = evCellsFromPixels(pixels([[194, 58, 46]]), 1, 1);
    expect(plain.accent).toBeNull();
    expect([...plain.accentTop]).toEqual([0]);
    const big = new Uint8Array(12 * 12 * 4);
    for (let i = 0; i < 12 * 12; i++) big.set([194, 58, 46, 255], i * 4);
    const frame = evCellsFromPixels(big, 12, 6, { accent: red });
    evPlaceFace(frame, { col: 2, row: 1, cols: 8, rows: 3 }, { expr: 'idle' });
    expect(frame.accentTop[1 * 12 + 2]).toBe(0);
    expect(frame.accentTop[0]).toBe(1);
  });
});
