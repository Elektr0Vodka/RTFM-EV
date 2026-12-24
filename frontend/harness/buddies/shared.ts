import {
  EV_CHARACTERS,
  EV_SCREEN_COLOURS,
  type EvActionName,
  type EvBuddy,
  type EvCellFrame,
  type EvCharacterId,
  type EvExpression,
  type EvFaceState,
} from '../../src/buddy/own';

/** One example of every expression, for the buttons and the screenshots. */
export const SAMPLE_FACES: Record<EvExpression, EvFaceState> = {
  idle: { expr: 'idle', cursorOn: true },
  unimpressed: { expr: 'unimpressed' },
  message: { expr: 'message', count: 3, label: '#test' },
  rtfm: { expr: 'rtfm' },
  pleased: { expr: 'pleased' },
  asleep: { expr: 'asleep', zPhase: 2 },
  talk: { expr: 'talk', text: 'Staat in de handleiding.' },
  startled: { expr: 'startled' },
  squint: { expr: 'squint', text: '' },
  listen: { expr: 'listen', lookX: 1, lookY: -1, text: '+1 node' },
  wink: { expr: 'wink' },
  question: { expr: 'question' },
  music: { expr: 'music', zPhase: 2 },
};

/** What each of them says in the preview: his signature line. */
const SIGNATURE: Record<string, string> = {
  elektrovodka: 'Have you tried reading the manual?',
  sarkasper: 'Seriously? Again?',
  richard: 'Found another spam node...',
};

/** What he says when he is back from wandering off (English here; three languages in the docs). */
const EXCUSES: Record<string, string[]> = {
  elektrovodka: [
    'I was checking the antenna.',
    'There was a cable. It needed straightening.',
    'I went for coffee. For the record: there was none.',
    'I was reading the manual. Somebody has to.',
    'A repeater was blinking at me.',
    'I stepped out. You were not doing anything either.',
  ],
  sarkasper: [
    'I was gone? Nobody noticed. Interesting.',
    'I went to look at a better designed page.',
    'I was checking how this looks on the analyzer.',
    'I was rewording a label in my head.',
    'The spacing over there needed me.',
    'I am back. Try to contain your joy.',
  ],
  richard: [
    'I was tailing a log.',
    'A spam node was acting up. Handled.',
    'Something was compiling. I went to watch.',
    'I was refilling the mug. Priorities.',
    'cron called.',
    'I was only idle. Technically I never left.',
  ],
};

/** The poses that belong to one character, shown first in his own screenshots. */
const OWN_ACTIONS: Record<string, EvActionName[]> = {
  elektrovodka: ['sip', 'bowtie', 'crossArms', 'chin', 'hips'],
  sarkasper: ['shrug', 'facepalm', 'leanBack', 'crossArms', 'judge', 'wince'],
  richard: ['sip', 'type', 'fistPump', 'wink'],
};

export const nameOf = (id: EvCharacterId) => EV_CHARACTERS[id].name;

// A character that is new has no sample texts here yet: he borrows some, so the
// page and the screenshots work before his lines are written.
export const signatureOf = (id: string): string => SIGNATURE[id] ?? 'Hello. I am new here.';
export const excusesOf = (id: string): string[] => EXCUSES[id] ?? EXCUSES.elektrovodka;
/** The poses that belong to one character: the listed ones, or his idle habits. */
export const ownActionsOf = (id: EvCharacterId): EvActionName[] =>
  OWN_ACTIONS[id] ?? EV_CHARACTERS[id].habits.map((habit) => habit.action);

const CELL_W = 8;
const CELL_H = 16;
const CELL_SHADES = ['#0b0f0c', '#4b4d44', '#96978a', '#e4e2d2'];

export function drawCells(
  canvas: HTMLCanvasElement,
  frame: EvCellFrame,
  screenCss: string[]
): void {
  canvas.width = frame.cols * CELL_W;
  canvas.height = frame.rows * CELL_H;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = CELL_SHADES[0];
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.font = `${CELL_H - 2}px ui-monospace, Consolas, monospace`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  for (let r = 0; r < frame.rows; r++) {
    for (let c = 0; c < frame.cols; c++) {
      const i = r * frame.cols + c;
      const glyph = frame.glyphs[i];
      if (glyph !== null) {
        if (glyph !== ' ') {
          ctx.fillStyle = screenCss[frame.glyphLevels[i]];
          ctx.fillText(glyph, c * CELL_W + CELL_W / 2, r * CELL_H + CELL_H / 2 + 1);
        }
        continue;
      }
      const accent = frame.accent === null ? '' : '#' + frame.accent.toString(16).padStart(6, '0');
      if (frame.top[i]) {
        ctx.fillStyle = frame.accentTop[i] ? accent : CELL_SHADES[frame.top[i]];
        ctx.fillRect(c * CELL_W, r * CELL_H, CELL_W, CELL_H / 2);
      }
      if (frame.bottom[i]) {
        ctx.fillStyle = frame.accentBottom[i] ? accent : CELL_SHADES[frame.bottom[i]];
        ctx.fillRect(c * CELL_W, r * CELL_H + CELL_H / 2, CELL_W, CELL_H / 2);
      }
    }
  }
}

export function screenShades(buddy: EvBuddy): string[] {
  const options = buddy.getOptions();
  const colour =
    typeof options.screen === 'number' ? options.screen : EV_SCREEN_COLOURS[options.screen];
  const css = (scale: number) =>
    `rgb(${[16, 8, 0].map((s) => Math.round(((colour >> s) & 255) * scale)).join(' ')})`;
  return [css(0), css(0.4), css(0.78), css(1)];
}
