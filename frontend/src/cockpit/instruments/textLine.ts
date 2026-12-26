import { clearGlass, fitText, font, title, wrapText } from './drawKit';
import type { Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The text instrument: one line the user typed in the editor (a call sign, a
 * note). It is the user's own text, short and cleaned when the cockpit file
 * was read, and it is drawn as plain text like everything else on a screen.
 *
 * It always carries its mark ("your text"), so what somebody typed can never
 * pass for a reading: "12:34" is not the clock and "RADIO LOST" is not an
 * alarm. The text is drawn in the dimmer of the two instrument colours for
 * the same reason; the bright one is for what the cockpit measures.
 */
function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, label } = frame;
  // One space between words, however it was typed.
  const text = (frame.text ?? '').split(/\s+/).filter(Boolean).join(' ');
  const strip = frame.size === 'strip';
  const mark = label('cockpit_i_text').toUpperCase();
  // Where the text may go: under the title, or right of the mark on the strip.
  let left = w * 0.06;
  let top = 0;
  if (strip) {
    ctx.font = font(frame, h * 0.2, 700);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const shown = fitText(ctx, mark, w * 0.16);
    const markWidth = ctx.measureText(shown).width + h * 0.24;
    ctx.strokeStyle = style.glowDim;
    ctx.lineWidth = Math.max(1, h * 0.02);
    ctx.strokeRect(h * 0.16, h * 0.3, markWidth, h * 0.4);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(shown, h * 0.28, h * 0.5);
    left = h * 0.16 + markWidth + h * 0.2;
  } else {
    title(frame, mark);
    top = w * 0.11;
  }
  const room = w - left - w * 0.06;
  const middleX = left + room / 2;
  const middleY = top + (h - top) / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!text) {
    ctx.font = font(frame, Math.min((h - top) * 0.3, w * 0.05), 600);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(fitText(ctx, label('cockpit_i_text_empty'), room), middleX, middleY);
    return;
  }
  const maxLines = strip ? 1 : 3;
  // The largest size at which the text fits the glass.
  let size = strip ? h * 0.56 : Math.min((h - top) * 0.3, w * 0.16);
  let lines: string[] = [text];
  for (let i = 0; i < 8; i++) {
    ctx.font = font(frame, size, 700);
    lines = wrapText(ctx, text, room, maxLines);
    const fits =
      lines.join(' ') === text && lines.every((line) => ctx.measureText(line).width <= room);
    if (fits) break;
    size *= 0.86;
  }
  ctx.fillStyle = style.glowDim;
  const lineH = size * 1.2;
  const first = middleY - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) => ctx.fillText(line, middleX, first + i * lineH));
}

class TextLine implements Instrument {
  draw = draw;
}

export const textInstrument: InstrumentDef = {
  id: 'text',
  nameKey: 'cockpit_instrument_text',
  fits: ['small', 'medium', 'large', 'strip'],
  face: 'rect',
  intervalMs: 2000,
  create: () => new TextLine(),
};
