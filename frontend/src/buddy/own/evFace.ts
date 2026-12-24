import { toEvText } from './evFont';

/**
 * A face is terminal text: a grid of character cells that the screen canvas
 * draws dot by dot and that a character-cell renderer can show as it is.
 * `layoutEvFace` is the only place that decides what is on screen. The
 * expressions are shared by all characters; a character's `EvFaceStyle` says
 * what his eyes look like and what his prompt and stock words are.
 */

export const EV_EXPRESSIONS = [
  'idle',
  'unimpressed',
  'message',
  'rtfm',
  'pleased',
  'asleep',
  'talk',
  'startled',
  'squint',
  'listen',
  'wink',
  'question',
  'music',
] as const;

export type EvExpression = (typeof EV_EXPRESSIONS)[number];
export type EvArrow = 'left' | 'right' | 'up' | 'down';

export interface EvFaceState {
  expr: EvExpression;
  /** Replaces the bottom line (talk: the words said so far). */
  text?: string;
  /** `message`: the unread count and where it is, shown as `[3] #test`. */
  count?: number;
  label?: string;
  /** The prompt cursor's blink phase. */
  cursorOn?: boolean;
  /** Eyes shut for a moment. */
  blink?: boolean;
  /** `asleep`: how many z's are out, 0..2. `music`: how many notes. */
  zPhase?: number;
  /** Eyes shifted one cell toward something. */
  lookX?: -1 | 0 | 1;
  lookY?: -1 | 0 | 1;
  /** Calm mode points with an arrow on the bottom line instead of walking. */
  arrow?: EvArrow;
}

/** Brightness of a cell: 0 off, 1 dim, 2 normal, 3 bright. */
export type EvLevel = 0 | 1 | 2 | 3;

export interface EvFaceCell {
  ch: string;
  level: EvLevel;
}

/** A double-size character: it covers 2 x 2 cells from (col, row). */
export interface EvBigGlyph extends EvFaceCell {
  col: number;
  row: number;
}

export interface EvFaceGrid {
  cols: number;
  rows: number;
  /** Row-major, `cols * rows` cells. */
  cells: EvFaceCell[];
  big: EvBigGlyph[];
}

/** The screen as built into the model: 16 x 9 cells of 6 x 8 dots (4:3). */
export const EV_FACE_COLS = 16;
export const EV_FACE_ROWS = 9;
/** The smallest grid a face still fits in (brows, eyes, one line). */
export const EV_FACE_MIN_COLS = 6;
export const EV_FACE_MIN_ROWS = 3;

const ARROWS: Record<EvArrow, string> = { left: '←', right: '→', up: '↑', down: '↓' };

export const EV_EYE_SHAPES = ['block', 'slant', 'round'] as const;
export type EvEyeShape = (typeof EV_EYE_SHAPES)[number];

/** How one character's face differs from another's. */
export interface EvFaceStyle {
  /**
   * `block`: upright block cursors with brow bars. `slant`: wide half-lidded
   * shapes with a slanted lower edge, no brows. `round`: round dots, no brows
   * (they sit behind glasses).
   */
  eyes: EvEyeShape;
  /** The prompt in front of his own lines, a `>` or a shell's dollar sign. */
  prompt: string;
  /** The large word of the `rtfm` expression. */
  bigWord: string;
  /** His own bottom line for an expression, prompt included; '' for none. */
  lines: Partial<Record<EvExpression, string>>;
}

/** ElektroVodka's face, and the default everywhere. */
export const EV_FACE_STYLE: EvFaceStyle = {
  eyes: 'block',
  prompt: '>',
  bigWord: 'RTFM.',
  lines: {},
};

/** What follows the prompt when a character has no line of his own. */
const STANDARD_LINE: Partial<Record<EvExpression, string>> = {
  unimpressed: 'sigh',
  pleased: 'ok.',
  startled: '!',
  listen: '?',
};

/**
 * Greedy word wrap to `width` cells; a word longer than a line is cut. Returns
 * the last `maxLines` lines, so long speech scrolls like a terminal.
 */
export function wrapEvText(text: string, width: number, maxLines: number): string[] {
  const lines: string[] = [];
  let line = '';
  const push = () => {
    lines.push(line);
    line = '';
  };
  for (const word of toEvText(text).split(' ')) {
    let rest = word;
    if (rest === '') continue;
    while (rest.length > 0) {
      const room = width - line.length - (line ? 1 : 0);
      if (rest.length <= room) {
        line += (line ? ' ' : '') + rest;
        rest = '';
      } else if (!line && rest.length > width) {
        line = rest.slice(0, width);
        rest = rest.slice(width);
        push();
      } else {
        push();
      }
    }
  }
  if (line) push();
  return lines.slice(-maxLines);
}

/** `[3]`, or nothing without a count; over 99 it reads `[99+]`. */
export function evCountText(count: number | undefined): string {
  if (count === undefined) return '';
  return count > 99 ? '[99+]' : `[${Math.max(0, Math.floor(count))}]`;
}

const cutToWidth = (text: string, width: number) =>
  text.length <= width ? text : `${text.slice(0, Math.max(0, width - 1))}…`;

/** `[3] #test`, cut to the line with an ellipsis. */
export function evMessageLine(count: number | undefined, label: string | undefined, width: number) {
  const text = toEvText([evCountText(count), label ?? ''].filter(Boolean).join(' '));
  return cutToWidth(text, width);
}

/**
 * Lay the face out on a grid of `cols` x `rows` cells. With `big2x` off no
 * double-size characters are used, for a renderer that only has plain cells.
 */
export function layoutEvFace(
  state: EvFaceState,
  cols = EV_FACE_COLS,
  rows = EV_FACE_ROWS,
  big2x = true,
  style: EvFaceStyle = EV_FACE_STYLE
): EvFaceGrid {
  const C = Math.max(EV_FACE_MIN_COLS, Math.floor(cols));
  const R = Math.max(EV_FACE_MIN_ROWS, Math.floor(rows));
  const cells: EvFaceCell[] = Array.from({ length: C * R }, () => ({ ch: ' ', level: 0 }));
  const big: EvBigGlyph[] = [];
  const dim = state.expr === 'asleep';
  const lv = (level: EvLevel): EvLevel => (dim ? (Math.min(level, 1) as EvLevel) : level);
  const put = (col: number, row: number, ch: string, level: EvLevel = 3) => {
    if (col < 0 || col >= C || row < 0 || row >= R || ch === ' ') return;
    cells[row * C + col] = { ch, level: lv(level) };
  };
  const write = (col: number, row: number, text: string, level: EvLevel = 2) => {
    for (let i = 0; i < text.length; i++) put(col + i, row, text[i], level);
  };

  const wide = C >= 12;
  const tall = R >= 8;
  const ew = wide ? 2 : 1;
  const eh = tall ? 3 : R >= 5 ? 2 : 1;
  const margin = wide ? 1 : 0;
  const textRow = tall ? R - 2 : R - 1;
  const textWidth = C - 2 * margin;
  const bigOk = big2x && wide && eh >= 2;
  const block = style.eyes === 'block';

  const { expr } = state;
  const bigWord = expr === 'rtfm' ? (state.text ?? style.bigWord) : '';
  // The eyes move up one row when a large word needs the room below them.
  const lift = expr === 'rtfm' && tall ? 1 : 0;
  const maxDown = Math.max(0, textRow - 1 - ((tall ? 3 : 1) + eh));
  const dy = Math.max(-1, Math.min(maxDown, state.lookY ?? 0));
  const eyeTop = (tall ? 3 : 1) - lift + dy;
  const browRow = eyeTop - 1;
  const midRow = eyeTop + Math.floor(eh / 2);
  const baseLeft = Math.max(wide ? 2 : 1, Math.round(C * 0.28 - ew / 2));
  const dx = Math.max(-1, Math.min(1, state.lookX ?? 0));
  const eyes = [baseLeft + dx, C - baseLeft - ew + dx];

  /** A brow over eye `i`; `shape` lists its cells from the outer end inward. Block eyes only. */
  const brow = (i: number, row: number, shape: string[]) => {
    if (!block) return;
    const outerCol = i === 0 ? eyes[0] - 1 : eyes[1] + ew;
    const step = i === 0 ? 1 : -1;
    shape.forEach((ch, k) => put(outerCol + step * k, row, ch));
  };
  const angled = ew === 2 ? ['⎺', '⎻', '─'] : ['⎺', '─'];
  const flat = angled.map(() => '⎻');
  const low = angled.map(() => '⎼');
  const eyeRow = (row: number, ch: string) => {
    for (const x of eyes) for (let k = 0; k < ew; k++) put(x + k, row, ch);
  };
  /** Slanted eyes are a cell wider than the others, toward the outside. */
  const slantRow = (row: number, left: string, right: string) => {
    if (ew === 2) {
      write(eyes[0] - 1, row, left, 3);
      write(eyes[1], row, right, 3);
    } else {
      put(eyes[0], row, left[left.length - 1]);
      put(eyes[1], row, right[0]);
    }
  };
  /**
   * The eyes this character normally has. `low` is the half-shut version
   * (unimpressed), `only` draws one eye (the other one winks).
   */
  const ownEyes = (mode: 'open' | 'low' = 'open', only?: 0 | 1) => {
    const shut = state.blink === true;
    if (style.eyes === 'slant') {
      // A flat lid on top, the lower edge slanting down toward the middle.
      const first = eh >= 3 ? eyeTop + 1 : eyeTop;
      if (shut) return slantRow(first + (eh >= 2 ? 1 : 0), '───', '───');
      if (mode === 'low' || eh < 2) return slantRow(first + (eh >= 2 ? 1 : 0), '▀▀▀', '▀▀▀');
      slantRow(first, '███', '███');
      slantRow(first + 1, '◥██', '██◤');
      return;
    }
    if (style.eyes === 'round') {
      const each = only === undefined ? [0, 1] : [only];
      for (const i of each) {
        const x = eyes[i];
        if (shut || mode === 'low') {
          for (let k = 0; k < ew; k++) put(x + k, bigOk ? eyeTop + 1 : midRow, shut ? '─' : '━');
        } else if (bigOk) {
          big.push({ col: x, row: eyeTop, ch: '●', level: lv(3) });
        } else if (ew === 2) {
          write(x, midRow, '◖◗', 3);
        } else {
          put(x, midRow, '●');
        }
      }
      return;
    }
    if (shut) return eyeRow(midRow, '─');
    if (mode === 'low') return eyeRow(midRow, '━');
    for (let r = 0; r < eh; r++) eyeRow(eyeTop + r, '█');
  };
  const hollowEyes = () => {
    if (!block) return ownEyes();
    if (ew === 2 && eh >= 2) {
      for (const x of eyes) {
        write(x, eyeTop, '┏┓', 3);
        write(x, eyeTop + 1, '┗┛', 3);
      }
    } else {
      eyeRow(midRow, '□');
    }
  };
  const bigEyes = (left: string | null, right: string | null) => {
    if (bigOk) {
      if (left) big.push({ col: eyes[0], row: eyeTop, ch: left, level: lv(3) });
      if (right) big.push({ col: eyes[1], row: eyeTop, ch: right, level: lv(3) });
    } else {
      if (left) put(eyes[0], midRow, left);
      if (right) put(eyes[1] + ew - 1, midRow, right);
    }
  };
  /** A word in double-size letters on the two bottom rows; false when it does not fit. */
  const bigLine = (word: string, start = Math.floor((C - word.length * 2) / 2)) => {
    if (!bigOk || !tall || word.length * 2 > textWidth) return false;
    [...word].forEach((ch, i) => {
      if (ch !== ' ') big.push({ col: start + i * 2, row: textRow - 1, ch, level: lv(3) });
    });
    return true;
  };

  const ownLine = style.lines[expr];
  let line: string | null = state.text ?? (ownLine === undefined ? null : ownLine);
  if (state.text === undefined && ownLine === undefined) {
    const standard = STANDARD_LINE[expr];
    if (standard) line = `${style.prompt} ${standard}`;
  }
  switch (expr) {
    case 'idle':
    case 'talk':
      brow(0, browRow, angled);
      brow(1, browRow, angled);
      ownEyes();
      break;
    case 'listen':
      brow(0, browRow, angled);
      brow(1, browRow - 1, low);
      ownEyes();
      break;
    case 'unimpressed':
      brow(0, browRow, angled);
      brow(1, browRow - 1, low);
      ownEyes('low');
      break;
    case 'message': {
      brow(0, browRow, flat);
      brow(1, browRow, flat);
      hollowEyes();
      const counted = evCountText(state.count);
      const arrowRoom = state.arrow ? 2 : 0;
      // The count is what matters at a glance, so it is double size; where
      // it is follows in normal letters on the lower of its two rows.
      if (state.text === undefined && counted && bigLine(counted, margin)) {
        const start = margin + counted.length * 2 + 1;
        const room = C - margin - start - arrowRoom;
        if (room > 0) write(start, textRow, cutToWidth(toEvText(state.label ?? ''), room), 3);
        line = null;
      } else {
        line = state.text ?? evMessageLine(state.count, state.label, textWidth - arrowRoom);
      }
      break;
    }
    case 'startled':
      brow(0, browRow - 1, low);
      brow(1, browRow - 1, low);
      hollowEyes();
      break;
    case 'rtfm': {
      if (block) {
        // Heavy lids: a flat bar where the top of each eye was.
        const lid = angled.map(() => '━');
        brow(0, eyeTop, lid);
        brow(1, eyeTop, lid);
        if (eh >= 2) {
          eyeRow(eyeTop + 1, '▄');
          if (eh >= 3) eyeRow(eyeTop + 2, '█');
        }
      } else {
        ownEyes('low');
      }
      line = bigLine(bigWord) ? null : bigWord;
      break;
    }
    case 'pleased':
      brow(0, browRow, flat);
      brow(1, browRow, flat);
      bigEyes('^', '^');
      break;
    case 'squint':
      brow(0, browRow, angled);
      brow(1, browRow, angled);
      bigEyes('>', '<');
      break;
    case 'wink':
      brow(0, browRow, angled);
      brow(1, browRow, flat);
      if (style.eyes === 'round') ownEyes('open', 0);
      else if (block)
        for (let r = 0; r < eh; r++) for (let k = 0; k < ew; k++) put(eyes[0] + k, eyeTop + r, '█');
      else ownEyes();
      if (style.eyes !== 'slant') bigEyes(null, '<');
      break;
    case 'question':
      brow(0, browRow, angled);
      brow(1, browRow - 1, low);
      ownEyes();
      if (state.text === undefined) line = bigLine('?') ? null : '?';
      break;
    case 'music': {
      brow(0, browRow, flat);
      brow(1, browRow, flat);
      eyeRow(midRow, '─');
      const phase = Math.max(0, Math.min(2, Math.floor(state.zPhase ?? 0)));
      const notes: [number, number, string][] = [
        [C - 4, 0, '♪'],
        [1, textRow - 1, '♫'],
        [C - 6, textRow - 1, '♪'],
      ];
      for (let i = 0; i <= phase; i++) {
        const [col, row, ch] = notes[i];
        if (bigOk && tall) big.push({ col, row, ch, level: lv(3) });
        else put(Math.min(C - 1, col), Math.min(R - 1, row), ch);
      }
      line = null;
      break;
    }
    case 'asleep': {
      brow(0, browRow, flat);
      brow(1, browRow, flat);
      eyeRow(midRow, '─');
      const phase = Math.max(0, Math.min(2, Math.floor(state.zPhase ?? 0)));
      const spots: [number, number, string][] = tall
        ? [
            [C - 6, 1, 'z'],
            [C - 4, 0, 'z'],
            [C - 2, 0, 'Z'],
          ]
        : [
            [C - 3, 0, 'z'],
            [C - 2, 0, 'z'],
            [C - 1, 0, 'Z'],
          ];
      for (let i = 0; i <= phase; i++) put(spots[i][0], spots[i][1], spots[i][2], 2);
      break;
    }
  }

  if (expr === 'idle' && state.text === undefined) {
    line = state.cursorOn === false ? style.prompt : `${style.prompt} _`;
  }
  if (expr === 'talk') {
    const said = (state.text ?? '') + (state.cursorOn ? '_' : '');
    const lines = wrapEvText(said, textWidth, tall ? 2 : 1);
    const first = textRow - (lines.length - 1) + (tall && lines.length === 2 ? 1 : 0);
    lines.forEach((text, i) => write(margin, first + i, text, 3));
  } else if (line) {
    const text = toEvText(line);
    write(margin, textRow, text.slice(0, textWidth), expr === 'message' ? 3 : 2);
  }
  if (state.arrow) put(C - 1 - margin, textRow, ARROWS[state.arrow], 3);

  return { cols: C, rows: R, cells, big };
}

/** The grid as plain text lines; a double-size character sits at its top-left cell. */
export function evFaceLines(grid: EvFaceGrid): string[] {
  const rows = Array.from({ length: grid.rows }, (_, r) =>
    grid.cells.slice(r * grid.cols, (r + 1) * grid.cols).map((cell) => cell.ch)
  );
  for (const glyph of grid.big) {
    if (rows[glyph.row]?.[glyph.col] !== undefined) rows[glyph.row][glyph.col] = glyph.ch;
  }
  return rows.map((row) => row.join(''));
}

/** A stable key for a face: equal keys draw the same picture. */
export function evFaceKey(state: EvFaceState): string {
  return [
    state.expr,
    state.text ?? '',
    state.count ?? '',
    state.label ?? '',
    state.cursorOn === false ? 0 : 1,
    state.blink ? 1 : 0,
    state.zPhase ?? 0,
    state.lookX ?? 0,
    state.lookY ?? 0,
    state.arrow ?? '',
  ].join('|');
}
