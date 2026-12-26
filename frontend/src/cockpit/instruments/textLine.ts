import { clearGlass, font, wrapText } from './drawKit';
import type { Instrument, InstrumentDef, InstrumentFrame } from './types';

/**
 * The text instrument: one line the user typed in the editor (a call sign, a
 * note). It is the user's own text, short and cleaned when the cockpit file
 * was read, and it is drawn as plain text like everything else on a screen.
 */
function draw(frame: InstrumentFrame): void {
  clearGlass(frame);
  const { ctx, width: w, height: h, style, label } = frame;
  // One space between words, however it was typed.
  const text = (frame.text ?? '').split(/\s+/).filter(Boolean).join(' ');
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (!text) {
    ctx.font = font(frame, Math.min(h * 0.3, w * 0.05), 600);
    ctx.fillStyle = style.glowDim;
    ctx.fillText(label('cockpit_i_text_empty'), w / 2, h / 2);
    return;
  }
  const strip = frame.size === 'strip';
  const maxLines = strip ? 1 : 3;
  // The largest size at which the text fits the glass.
  let size = strip ? h * 0.6 : Math.min(h * 0.3, w * 0.16);
  let lines: string[] = [text];
  for (let i = 0; i < 8; i++) {
    ctx.font = font(frame, size, 700);
    lines = wrapText(ctx, text, w * 0.88, maxLines);
    const fits =
      lines.join(' ') === text && lines.every((line) => ctx.measureText(line).width <= w * 0.88);
    if (fits) break;
    size *= 0.86;
  }
  ctx.fillStyle = style.glow;
  const lineH = size * 1.2;
  const top = h / 2 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, i) => ctx.fillText(line, w / 2, top + i * lineH));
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
