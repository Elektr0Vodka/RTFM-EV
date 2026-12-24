/**
 * The terminal font of ElektroVodka's screen, drawn for this project: 5 x 7
 * dots per letter in a 6 x 8 cell, plus a few full-cell block shapes for the
 * eyes and brows. It is data, not a font file, so nothing is downloaded and the
 * face looks the same on every machine.
 */

export const EV_CELL_W = 6;
export const EV_CELL_H = 8;

/** Seven rows per glyph, two hex digits each; bit 4 is the leftmost dot. */
const LETTERS: Record<string, string> = {
  ' ': '00000000000000',
  '!': '04040404040004',
  '"': '0a0a0a00000000',
  '#': '0a0a1f0a1f0a0a',
  $: '040f140e051e04',
  '%': '18190204081303',
  '&': '0c12140815120d',
  "'": '0c040800000000',
  '(': '02040808080402',
  ')': '08040202020408',
  '*': '0004150e150400',
  '+': '0004041f040400',
  ',': '000000000c0408',
  '-': '0000001f000000',
  '.': '00000000000c0c',
  '/': '00010204081000',
  '0': '0e11131519110e',
  '1': '040c040404040e',
  '2': '0e11010204081f',
  '3': '1f02040201110e',
  '4': '02060a121f0202',
  '5': '1f101e0101110e',
  '6': '0608101e11110e',
  '7': '1f010204080808',
  '8': '0e11110e11110e',
  '9': '0e11110f01020c',
  ':': '000c0c000c0c00',
  ';': '000c0c000c0408',
  '<': '02040810080402',
  '=': '00001f001f0000',
  '>': '08040201020408',
  '?': '0e110102040004',
  '@': '0e11010d15150e',
  A: '0e11111f111111',
  B: '1e11111e11111e',
  C: '0e11101010110e',
  D: '1e11111111111e',
  E: '1f10101e10101f',
  F: '1f10101e101010',
  G: '0e11101711110f',
  H: '1111111f111111',
  I: '0e04040404040e',
  J: '0702020202120c',
  K: '11121418141211',
  L: '1010101010101f',
  M: '111b1515111111',
  N: '11191513111111',
  O: '0e11111111110e',
  P: '1e11111e101010',
  Q: '0e11111115120d',
  R: '1e11111e141211',
  S: '0f10100e01011e',
  T: '1f040404040404',
  U: '1111111111110e',
  V: '11111111110a04',
  W: '1111111515150a',
  X: '11110a040a1111',
  Y: '11110a04040404',
  Z: '1f01020408101f',
  '[': '0e08080808080e',
  '\\': '00100804020100',
  ']': '0e02020202020e',
  '^': '040a1100000000',
  _: '0000000000001f',
  '`': '08040200000000',
  a: '00000e010f110f',
  b: '1010161911111e',
  c: '00000e1010110e',
  d: '01010d1311110f',
  e: '00000e111f100e',
  f: '0609081c080808',
  g: '000f11110f010e',
  h: '10101619111111',
  i: '04000c0404040e',
  j: '0200060202120c',
  k: '10101214181412',
  l: '0c04040404040e',
  m: '00001a15151111',
  n: '00001619111111',
  o: '00000e1111110e',
  p: '00001e111e1010',
  q: '00000d130f0101',
  r: '00001619101010',
  s: '00000e100e011e',
  t: '08081c08080906',
  u: '0000111111130d',
  v: '00001111110a04',
  w: '0000111115150a',
  x: '0000110a040a11',
  y: '000011110f010e',
  z: '00001f0204081f',
  '{': '02040408040402',
  '|': '04040404040404',
  '}': '08040402040408',
  '~': '00000815020000',
  // Dutch and German letters, and the few symbols the face uses.
  ä: '0a000e010f110f',
  ö: '0a000e1111110e',
  ü: '0a00111111130d',
  Ä: '0a000e111f1111',
  Ö: '0a000e1111110e',
  Ü: '0a00111111110e',
  ß: '0c121216111116',
  é: '02040e111f100e',
  è: '08040e111f100e',
  ë: '0a000e111f100e',
  ï: '0a000c0404040e',
  '→': '0004021f020400',
  '←': '0004081f080400',
  '↑': '040e1504040404',
  '↓': '04040404150e04',
  '…': '00000000001500',
  '·': '00000004000000',
  '□': '001f1111111f00',
  '●': '000e1f1f1f0e00',
  '♪': '040605040c1c08',
  '♫': '0f0909091b1b00',
};

/**
 * Full-cell shapes, as [first row, last row] of a bar across the whole cell.
 * The keys are the Unicode characters a real terminal would show for them, so
 * the same grid can be written out as text.
 */
const BARS: Record<string, [number, number]> = {
  '█': [0, 7],
  '▀': [0, 3],
  '▄': [4, 7],
  '━': [2, 5],
  '⎺': [1, 2],
  '⎻': [2, 3],
  '─': [3, 4],
  '⎼': [4, 5],
  '⎽': [5, 6],
};

/** Heavy box corners and sides for the hollow eyes: which arms each one has. */
const BOXES: Record<string, { up?: true; down?: true; left?: true; right?: true }> = {
  '┏': { down: true, right: true },
  '┓': { down: true, left: true },
  '┗': { up: true, right: true },
  '┛': { up: true, left: true },
  '┃': { up: true, down: true },
};

function build(): Map<string, Uint8Array> {
  const glyphs = new Map<string, Uint8Array>();
  const blank = () => new Uint8Array(EV_CELL_W * EV_CELL_H);
  for (const [ch, hex] of Object.entries(LETTERS)) {
    const cell = blank();
    for (let row = 0; row < 7; row++) {
      const bits = parseInt(hex.slice(row * 2, row * 2 + 2), 16);
      for (let col = 0; col < 5; col++) {
        if (bits & (0x10 >> col)) cell[row * EV_CELL_W + col] = 1;
      }
    }
    glyphs.set(ch, cell);
  }
  for (const [ch, [from, to]] of Object.entries(BARS)) {
    const cell = blank();
    for (let row = from; row <= to; row++) cell.fill(1, row * EV_CELL_W, (row + 1) * EV_CELL_W);
    glyphs.set(ch, cell);
  }
  // Slanted shapes: a full-cell triangle per corner, and two half discs that
  // make one round eye side by side.
  const shapes: Record<string, (x: number, y: number) => boolean> = {
    '◥': (x, y) => x * EV_CELL_H >= y * EV_CELL_W,
    '◤': (x, y) => (EV_CELL_W - 1 - x) * EV_CELL_H >= y * EV_CELL_W,
    '◢': (x, y) => x * EV_CELL_H >= (EV_CELL_H - 1 - y) * EV_CELL_W,
    '◣': (x, y) => (EV_CELL_W - 1 - x) * EV_CELL_H >= (EV_CELL_H - 1 - y) * EV_CELL_W,
    '◖': (x, y) => ((x - 5.5) / 5) ** 2 + ((y - 3.5) / 3.6) ** 2 <= 1,
    '◗': (x, y) => ((x + 0.5) / 5) ** 2 + ((y - 3.5) / 3.6) ** 2 <= 1,
  };
  for (const [ch, inside] of Object.entries(shapes)) {
    const cell = blank();
    for (let y = 0; y < EV_CELL_H; y++) {
      for (let x = 0; x < EV_CELL_W; x++) if (inside(x, y)) cell[y * EV_CELL_W + x] = 1;
    }
    glyphs.set(ch, cell);
  }
  for (const [ch, arms] of Object.entries(BOXES)) {
    const cell = blank();
    const set = (x: number, y: number) => {
      cell[y * EV_CELL_W + x] = 1;
    };
    // Two dots thick, through the cell's middle (columns 2-3, rows 3-4).
    for (let y = 0; y < EV_CELL_H; y++) {
      if ((arms.up && y <= 4) || (arms.down && y >= 3)) {
        set(2, y);
        set(3, y);
      }
    }
    for (let x = 0; x < EV_CELL_W; x++) {
      if ((arms.left && x <= 3) || (arms.right && x >= 2)) {
        set(x, 3);
        set(x, 4);
      }
    }
    glyphs.set(ch, cell);
  }
  return glyphs;
}

const GLYPHS = build();
const UNKNOWN = GLYPHS.get('?')!;

/** True when the font has its own shape for this character. */
export function hasEvGlyph(ch: string): boolean {
  return GLYPHS.has(ch);
}

/** The 6 x 8 dot pattern (row-major, 1 = lit) of a character; `?` when unknown. */
export function evGlyph(ch: string): Uint8Array {
  return GLYPHS.get(ch) ?? UNKNOWN;
}

/** Text reduced to what the screen can show: unknown characters become `?`. */
export function toEvText(text: string): string {
  let out = '';
  for (const ch of text.normalize('NFC')) {
    if (GLYPHS.has(ch)) out += ch;
    else if (/\s/.test(ch)) out += ' ';
    else {
      // An accented letter the font lacks keeps its base letter.
      const base = ch.normalize('NFD')[0];
      out += GLYPHS.has(base) ? base : '?';
    }
  }
  return out;
}
