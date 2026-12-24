import {
  EV_FACE_MIN_COLS,
  EV_FACE_MIN_ROWS,
  layoutEvFace,
  type EvFaceState,
  type EvFaceStyle,
  type EvLevel,
} from './evFace';

/**
 * ElektroVodka as character cells, for a terminal-look theme. Each cell is a
 * half block: an upper and a lower half with one of four brightness steps
 * (0 = nothing there). His screen is not sampled from the picture: the face is
 * laid out again for the cells it covers and handed over as text, so it stays
 * readable at any grid size.
 */
export interface EvCellFrame {
  cols: number;
  rows: number;
  /** Brightness 0..3 of each cell's upper and lower half, row-major. */
  top: Uint8Array;
  bottom: Uint8Array;
  /**
   * The one accent colour that survives in cells (his neckwear), or null; and
   * which halves have it. A renderer with colours paints those halves in it.
   */
  accent: number | null;
  accentTop: Uint8Array;
  accentBottom: Uint8Array;
  /** A character to show instead of the half block (the face), or null. */
  glyphs: (string | null)[];
  glyphLevels: Uint8Array;
  /** The cells his screen covers, when it faces the viewer. */
  face: EvCellRect | null;
}

export interface EvCellRect {
  col: number;
  row: number;
  cols: number;
  rows: number;
}

/** 4 x 4 ordered dither thresholds. Fixed to the grid, so nothing crawls between frames. */
const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** One brightness range for every frame: no per-frame stretching. */
export const EV_CELL_LUMA_MIN = 0.17;
export const EV_CELL_LUMA_MAX = 0.63;

export interface EvPixelFormat {
  /** Rows run bottom to top (a WebGL read-back). */
  flipY?: boolean;
  /** Colour is multiplied by alpha. */
  premultiplied?: boolean;
  /** Colour is linear light, not sRGB. */
  linear?: boolean;
  /** A colour (0xRRGGBB) to keep as the accent wherever the picture has it. */
  accent?: number | null;
}

/**
 * A colour reduced to its hue: each channel as a share of the strongest one.
 * Null for greys and near-blacks, which have no hue to speak of. Shading
 * scales all three alike, so a lit and a shaded red give the same answer.
 */
function hueOf(r: number, g: number, b: number): [number, number, number] | null {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max <= 0 || (max - min) / max < 0.4) return null;
  return [r / max, g / max, b / max];
}

/** Brightness step (0..3) of one pixel at grid position (x, y). */
export function evCellLevel(luma: number, alpha: number, x: number, y: number): EvLevel {
  if (alpha < 0.5) return 0;
  const v = Math.max(
    0,
    Math.min(1, (luma - EV_CELL_LUMA_MIN) / (EV_CELL_LUMA_MAX - EV_CELL_LUMA_MIN))
  );
  const scaled = v * 2;
  const base = Math.min(2, Math.floor(scaled));
  // Half-strength: a flat colour near a step stays solid, only the middle band mixes.
  const threshold = 0.25 + (BAYER4[(x & 3) + (y & 3) * 4] + 0.5) / 32;
  const step = base < 2 && scaled - base > threshold ? 1 : 0;
  return (1 + base + step) as EvLevel;
}

/**
 * Turn an RGBA picture of `cols` x `rows * 2` pixels into half-block cells.
 * Anything he covers is at least step 1, so dark shoes still show.
 */
export function evCellsFromPixels(
  rgba: ArrayLike<number>,
  cols: number,
  rows: number,
  format: EvPixelFormat = {}
): EvCellFrame {
  const height = rows * 2;
  const top = new Uint8Array(cols * rows);
  const bottom = new Uint8Array(cols * rows);
  const accentTop = new Uint8Array(cols * rows);
  const accentBottom = new Uint8Array(cols * rows);
  const accent = format.accent ?? null;
  const wanted =
    accent === null ? null : hueOf((accent >> 16) & 255, (accent >> 8) & 255, accent & 255);
  for (let y = 0; y < height; y++) {
    const sourceY = format.flipY ? height - 1 - y : y;
    for (let x = 0; x < cols; x++) {
      const i = (sourceY * cols + x) * 4;
      const alpha = rgba[i + 3] / 255;
      let r = rgba[i] / 255;
      let g = rgba[i + 1] / 255;
      let b = rgba[i + 2] / 255;
      if (format.premultiplied && alpha > 0) {
        r /= alpha;
        g /= alpha;
        b /= alpha;
      }
      if (wanted && alpha >= 0.5) {
        const tone = format.linear ? 1 / 2.2 : 1;
        const seen = hueOf(Math.pow(r, tone), Math.pow(g, tone), Math.pow(b, tone));
        if (seen && seen.every((part, k) => Math.abs(part - wanted[k]) < 0.2)) {
          if (y & 1) accentBottom[(y >> 1) * cols + x] = 1;
          else accentTop[(y >> 1) * cols + x] = 1;
        }
      }
      let luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (format.linear) luma = Math.pow(Math.max(0, Math.min(1, luma)), 1 / 2.2);
      const level = evCellLevel(luma, alpha, x, y);
      const cell = (y >> 1) * cols + x;
      if (y & 1) bottom[cell] = level;
      else top[cell] = level;
    }
  }
  return {
    cols,
    rows,
    top,
    bottom,
    accent,
    accentTop,
    accentBottom,
    glyphs: new Array<string | null>(cols * rows).fill(null),
    glyphLevels: new Uint8Array(cols * rows),
    face: null,
  };
}

/**
 * Lay the face over the cells his screen covers. A screen too small for a
 * face (fewer than 6 x 3 cells) is left as sampled.
 */
export function evPlaceFace(
  frame: EvCellFrame,
  rect: EvCellRect,
  face: EvFaceState,
  style?: EvFaceStyle
): boolean {
  const col = Math.max(0, rect.col);
  const row = Math.max(0, rect.row);
  const cols = Math.min(frame.cols, rect.col + rect.cols) - col;
  const rows = Math.min(frame.rows, rect.row + rect.rows) - row;
  if (cols < EV_FACE_MIN_COLS || rows < EV_FACE_MIN_ROWS) return false;
  const grid = layoutEvFace(face, cols, rows, false, style);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cell = grid.cells[r * cols + c];
      const i = (row + r) * frame.cols + col + c;
      frame.glyphs[i] = cell.ch;
      frame.glyphLevels[i] = cell.level;
      frame.top[i] = 0;
      frame.bottom[i] = 0;
      frame.accentTop[i] = 0;
      frame.accentBottom[i] = 0;
    }
  }
  frame.face = { col, row, cols, rows };
  return true;
}

const SHADES = [' ', '░', '▒', '█'];

/**
 * The frame as plain text lines, one shade character per cell (the mean of its
 * halves). A renderer with colours draws the halves itself; this is for logs
 * and tests.
 */
export function evCellText(frame: EvCellFrame): string[] {
  const lines: string[] = [];
  for (let r = 0; r < frame.rows; r++) {
    let line = '';
    for (let c = 0; c < frame.cols; c++) {
      const i = r * frame.cols + c;
      const glyph = frame.glyphs[i];
      line += glyph ?? SHADES[Math.round((frame.top[i] + frame.bottom[i]) / 2)];
    }
    lines.push(line);
  }
  return lines;
}
