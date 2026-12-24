import { describe, expect, it } from 'vitest';
import {
  EV_EXPRESSIONS,
  EV_FACE_COLS,
  EV_FACE_ROWS,
  evFaceKey,
  evFaceLines,
  evMessageLine,
  layoutEvFace,
  wrapEvText,
  type EvFaceState,
} from '../buddy/own/evFace';
import { EV_CELL_H, EV_CELL_W, evGlyph, hasEvGlyph, toEvText } from '../buddy/own/evFont';

const lines = (state: EvFaceState, cols?: number, rows?: number, big?: boolean) =>
  evFaceLines(layoutEvFace(state, cols, rows, big));

describe('ElektroVodka screen font', () => {
  it('has a 6 x 8 cell for every glyph', () => {
    for (const ch of 'AZaz09>_[]#.!?█▄━─┏┛') {
      expect(hasEvGlyph(ch)).toBe(true);
      expect(evGlyph(ch)).toHaveLength(EV_CELL_W * EV_CELL_H);
    }
  });

  it('draws letters in the left 5 x 7 dots and blocks over the whole cell', () => {
    const letter = evGlyph('H');
    for (let y = 0; y < EV_CELL_H; y++) expect(letter[y * EV_CELL_W + 5]).toBe(0);
    for (let x = 0; x < EV_CELL_W; x++) expect(letter[7 * EV_CELL_W + x]).toBe(0);
    // H: both uprights on every row, the bar on row 3.
    expect([...letter.slice(0, 5)]).toEqual([1, 0, 0, 0, 1]);
    expect([...letter.slice(3 * EV_CELL_W, 3 * EV_CELL_W + 5)]).toEqual([1, 1, 1, 1, 1]);
    expect(evGlyph('█').every((dot) => dot === 1)).toBe(true);
    expect(evGlyph(' ').every((dot) => dot === 0)).toBe(true);
  });

  it('covers Dutch and German letters and falls back for the rest', () => {
    expect(toEvText('Grüße, één moment')).toBe('Grüße, één moment');
    expect(toEvText('señor')).toBe('senor');
    expect(toEvText('a\tb')).toBe('a b');
    expect(toEvText('5 €')).toBe('5 ?');
    expect(evGlyph('€')).toBe(evGlyph('?'));
  });
});

describe('ElektroVodka face layout', () => {
  it('idle: block eyes, brows that slope toward the middle, a prompt', () => {
    expect(lines({ expr: 'idle', cursorOn: true })).toEqual([
      '                ',
      '                ',
      '  ⎺⎻─      ─⎻⎺  ',
      '   ██      ██   ',
      '   ██      ██   ',
      '   ██      ██   ',
      '                ',
      ' > _            ',
      '                ',
    ]);
  });

  it('blinks the cursor and the eyes without moving anything else', () => {
    const on = lines({ expr: 'idle', cursorOn: true });
    const off = lines({ expr: 'idle', cursorOn: false });
    expect(off[7]).toBe(' >              ');
    expect(off.filter((_, i) => i !== 7)).toEqual(on.filter((_, i) => i !== 7));
    const shut = lines({ expr: 'idle', cursorOn: true, blink: true });
    expect(shut[3].trim()).toBe('');
    expect(shut[4]).toBe('   ──      ──   ');
    expect(shut[5].trim()).toBe('');
  });

  it('shows each designed expression', () => {
    const unimpressed = lines({ expr: 'unimpressed' });
    expect(unimpressed[7]).toBe(' > sigh         ');
    expect(unimpressed[4]).toBe('   ━━      ━━   ');
    // One brow up: the right one sits a row higher than the left.
    expect(unimpressed[1].trim()).toBe('⎼⎼⎼');
    expect(unimpressed[2].trim()).toBe('⎺⎻─');

    const messageGrid = layoutEvFace({ expr: 'message', count: 3, label: '#test' });
    const message = evFaceLines(messageGrid);
    expect(message[3]).toBe('   ┏┓      ┏┓   ');
    expect(message[4]).toBe('   ┗┛      ┗┛   ');
    // The count double size (it has to read at 110 px), the place after it.
    expect(messageGrid.big.map((glyph) => [glyph.ch, glyph.col, glyph.row])).toEqual([
      ['[', 1, 6],
      ['3', 3, 6],
      [']', 5, 6],
    ]);
    expect(message[6]).toBe(' [ 3 ]          ');
    expect(message[7]).toBe('        #test   ');
    // Without a count, or with fixed text, it is one normal line.
    expect(lines({ expr: 'message', label: 'radio' })[7]).toBe(' radio          ');
    expect(lines({ expr: 'message', count: 3, label: '#test' }, 16, 9, false)[7]).toBe(
      ' [3] #test      '
    );
    // A long place name is cut, a big count leaves less room for it.
    const many = lines({ expr: 'message', count: 250, label: '#kanaal' });
    expect(many[6]).toBe(' [ 9 9 + ]      ');
    expect(many[7]).toBe('            #k… ');

    const rtfm = layoutEvFace({ expr: 'rtfm' });
    expect(rtfm.big.map((glyph) => glyph.ch).join('')).toBe('RTFM.');
    expect(new Set(rtfm.big.map((glyph) => glyph.row))).toEqual(new Set([6]));
    // Half-closed: a lid bar, then half an eye, then the rest.
    const rtfmLines = evFaceLines(rtfm);
    expect(rtfmLines[2]).toContain('━━━');
    expect(rtfmLines[3]).toBe('   ▄▄      ▄▄   ');
    expect(rtfmLines[4]).toBe('   ██      ██   ');

    const pleased = layoutEvFace({ expr: 'pleased' });
    expect(pleased.big.map((glyph) => glyph.ch)).toEqual(['^', '^']);
    expect(evFaceLines(pleased)[7]).toBe(' > ok.          ');
  });

  it('asleep is dim all over and lets the z s out one by one', () => {
    for (const phase of [0, 1, 2]) {
      const grid = layoutEvFace({ expr: 'asleep', zPhase: phase });
      expect(grid.cells.every((cell) => cell.level <= 1)).toBe(true);
      const zs = grid.cells.filter((cell) => cell.ch === 'z' || cell.ch === 'Z');
      expect(zs).toHaveLength(phase + 1);
    }
    expect(lines({ expr: 'asleep' })[4]).toBe('   ──      ──   ');
  });

  it('uses only characters the font can draw, at every size', () => {
    const sizes: [number, number][] = [
      [EV_FACE_COLS, EV_FACE_ROWS],
      [13, 5],
      [10, 4],
      [8, 3],
      [6, 3],
    ];
    for (const expr of EV_EXPRESSIONS) {
      for (const [cols, rows] of sizes) {
        const grid = layoutEvFace(
          { expr, count: 12, label: '#kanaal', text: undefined },
          cols,
          rows
        );
        expect(grid.cells).toHaveLength(cols * rows);
        for (const cell of grid.cells) expect(hasEvGlyph(cell.ch)).toBe(true);
        for (const glyph of grid.big) {
          expect(hasEvGlyph(glyph.ch)).toBe(true);
          expect(glyph.col + 2).toBeLessThanOrEqual(cols);
          expect(glyph.row + 2).toBeLessThanOrEqual(rows);
        }
      }
    }
  });

  it('gives every expression its own picture', () => {
    const pictures = EV_EXPRESSIONS.map((expr) => {
      const grid = layoutEvFace({ expr, count: 3, label: '#test' });
      return evFaceLines(grid).join('\n') + grid.cells.map((cell) => cell.level).join('');
    });
    expect(new Set(pictures).size).toBe(EV_EXPRESSIONS.length);
  });

  it('fits a face in the smallest grid: brows, eyes, one line', () => {
    expect(lines({ expr: 'idle', cursorOn: true }, 8, 3)).toEqual([
      ' ⎺─  ─⎺ ',
      '  █  █  ',
      '> _     ',
    ]);
    const tiny = layoutEvFace({ expr: 'pleased' }, 8, 3);
    expect(tiny.big).toHaveLength(0);
    expect(evFaceLines(tiny)[1]).toBe('  ^  ^  ');
  });

  it('leaves double-size characters out when asked', () => {
    const plain = layoutEvFace({ expr: 'rtfm' }, 16, 9, false);
    expect(plain.big).toHaveLength(0);
    expect(evFaceLines(plain)[7]).toBe(' RTFM.          ');
  });

  it('moves the eyes a cell toward what he looks at', () => {
    const ahead = lines({ expr: 'idle', cursorOn: true });
    const right = lines({ expr: 'idle', cursorOn: true, lookX: 1 });
    expect(right[4]).toBe(` ${ahead[4].slice(0, -1)}`);
    const up = lines({ expr: 'idle', cursorOn: true, lookY: -1 });
    expect(up[2]).toBe(ahead[3]);
  });

  it('cuts a long label to the line and wraps speech like a terminal', () => {
    expect(evMessageLine(3, '#test', 14)).toBe('[3] #test');
    expect(evMessageLine(250, '#een-heel-lang-kanaal', 14)).toBe('[99+] #een-he…');
    expect(evMessageLine(undefined, 'radio', 14)).toBe('radio');
    expect(wrapEvText('Het staat in de handleiding.', 14, 2)).toEqual(
      ['Het staat in', 'de', 'handleiding.'].slice(-2)
    );
    expect(wrapEvText('abcdefghijklmnopqrstuvwxyz', 10, 5)).toEqual([
      'abcdefghij',
      'klmnopqrst',
      'uvwxyz',
    ]);
    const talk = lines({ expr: 'talk', text: 'Lees het eerst.' });
    expect(talk[7]).toBe(' Lees het       ');
    expect(talk[8]).toBe(' eerst.         ');
  });

  it('points with an arrow in calm mode', () => {
    const row = lines({ expr: 'message', count: 3, label: '#test', arrow: 'left' })[7];
    expect(row).toBe('        #test ← ');
  });

  it('keys equal faces equally and different faces differently', () => {
    expect(evFaceKey({ expr: 'idle', cursorOn: true })).toBe(evFaceKey({ expr: 'idle' }));
    expect(evFaceKey({ expr: 'idle', cursorOn: false })).not.toBe(evFaceKey({ expr: 'idle' }));
    expect(evFaceKey({ expr: 'message', count: 3 })).not.toBe(
      evFaceKey({ expr: 'message', count: 4 })
    );
  });
});
