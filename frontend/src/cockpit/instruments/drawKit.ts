import type { InstrumentFrame } from './types';

/**
 * Helpers the instruments draw with. Text is always drawn with `fillText`:
 * names and messages from the mesh reach the glass as plain text and nothing
 * else. Sizes are in hundredths of the canvas width, so an instrument looks
 * the same at any resolution.
 */

export interface Kit {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** One hundredth of the width. */
  u: number;
}

export function kitOf(frame: InstrumentFrame): Kit {
  return { ctx: frame.ctx, w: frame.width, h: frame.height, u: frame.width / 100 };
}

/** Clear the glass: the dark of the screen, a little lighter in the middle. */
export function clearGlass(frame: InstrumentFrame): void {
  const { ctx, width: w, height: h, style } = frame;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.fillStyle = style.screen;
  ctx.fillRect(0, 0, w, h);
  const g = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, style.glowAt(0.07));
  g.addColorStop(1, style.glowAt(0));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

export function font(frame: InstrumentFrame, px: number, weight: 400 | 600 | 700 = 600): string {
  return `${weight} ${Math.max(6, Math.round(px))}px ${frame.style.font}`;
}

/** `text` cut to fit `maxWidth` in the current font, with an ellipsis. */
export function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  const points = Array.from(text);
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = `${points.slice(0, mid).join('').trimEnd()}\u2026`;
    if (ctx.measureText(candidate).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo === 0 ? '\u2026' : `${points.slice(0, lo).join('').trimEnd()}\u2026`;
}

/** `text` broken into at most `maxLines` lines of `maxWidth`; the last one is cut to fit. */
export function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(next).width <= maxWidth) {
      line = next;
      continue;
    }
    if (lines.length === maxLines - 1) {
      // No room for another line: what is left goes on this one, cut.
      lines.push(fitText(ctx, `${line ? `${line} ` : ''}${words.slice(i).join(' ')}`, maxWidth));
      return lines;
    }
    if (line) lines.push(line);
    line = words[i];
    if (ctx.measureText(line).width > maxWidth) line = fitText(ctx, line, maxWidth);
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

/** The small title in the top left corner, with a line to the right edge. */
export function title(frame: InstrumentFrame, text: string, colour?: string): void {
  const { ctx, w, u } = kitOf(frame);
  ctx.font = font(frame, 4.6 * u, 700);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.fillStyle = colour ?? frame.style.glowDim;
  const label = fitText(ctx, text.toUpperCase(), w - 12 * u);
  ctx.fillText(label, 5 * u, 7.2 * u);
  const end = 5 * u + ctx.measureText(label).width + 2.5 * u;
  ctx.fillStyle = colour ?? frame.style.screenLine;
  ctx.fillRect(end, 7 * u, Math.max(0, w - end - 5 * u), Math.max(1, 0.35 * u));
}

/** A horizontal meter: a track with a filled part (0..1). */
export function meter(
  frame: InstrumentFrame,
  x: number,
  y: number,
  width: number,
  height: number,
  share: number,
  colour: string
): void {
  const { ctx } = frame;
  ctx.fillStyle = frame.style.screenLine;
  ctx.fillRect(x, y, width, height);
  ctx.fillStyle = colour;
  ctx.fillRect(x, y, width * Math.max(0, Math.min(1, share)), height);
}

/** A number with a fixed count of decimals, or two dashes when there is none. */
export function num(value: number | null | undefined, decimals = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '--';
  return value.toFixed(decimals);
}
