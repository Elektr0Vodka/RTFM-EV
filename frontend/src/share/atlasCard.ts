/**
 * The share card under the MCEU themes: one grid for every card, after the
 * share images of the EU MeshCore Analyzer. The map fills the card, the text
 * stands in a column on a fade at the left, and what floats (who sent it, the
 * time in UTC, the figures) is glass.
 */
import { formatDateTime } from '../utils/dateTimeFormat';
import type { AtlasLook } from './atlasLook';
import type { CardBrand } from './brand';
import { CARD_H, CARD_W, wrapLines, type CardFigure, type CardText } from './cardChrome';
import type { PxRect } from './geo';

type Ctx = CanvasRenderingContext2D;

export const EDGE = 32;
export const PILL_H = 52;
/** Bottom edge of the figures, and of anything else along the bottom. */
export const FLOOR = CARD_H - EDGE;
/** The text column. */
const COPY = { x: 48, y: 136, w: 520 };
/** The figures stay left of the subject's area. */
const BAR_MAX_W = 560;
/** The fade over the map, and the shorter one over the subject: a marker next
 *  to the text stays bright, one behind it goes. */
const MAP_FADE_W = 744;
const SUBJECT_FADE_W = 600;

/** Where a card's subject goes: the part of the map no text lies on. */
export const ATLAS_AREA: PxRect = { x: 600, y: 112, w: 568, h: 474 };
/** Where a subject that is a single point goes. */
export const ATLAS_ANCHOR = { x: 720, y: 330 };

const measurer = (ctx: Ctx) => (s: string) => ctx.measureText(s).width;
const clear = (r: PxRect, by: number): PxRect => ({
  x: r.x - by,
  y: r.y - by,
  w: r.w + 2 * by,
  h: r.h + 2 * by,
});
const touches = (a: PxRect, b: PxRect) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

export function roundRectPath(ctx: Ctx, { x, y, w, h }: PxRect, radius: number): void {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function setSpacing(ctx: Ctx, px: number): void {
  // Not in every browser yet; without it the headline is a little wider.
  if ('letterSpacing' in ctx) (ctx as { letterSpacing: string }).letterSpacing = `${px}px`;
}

/** Sets the heading font. Measure and draw between this and `endHeading`. */
export function headingFont(ctx: Ctx, look: AtlasLook, size: number): void {
  ctx.font = `700 ${size}px ${look.heading}`;
  setSpacing(ctx, size * look.headingSpacing);
}
export const endHeading = (ctx: Ctx): void => setSpacing(ctx, 0);

/** Text that starts with a right-to-left letter (Arabic, Hebrew and kin). */
export function isRtl(text: string): boolean {
  const first = text.match(/\p{L}/u)?.[0];
  return !!first && /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/.test(first);
}

/** Lines under each other from the left edge `x`; right-to-left text lines up
 *  on the right side of its own block. */
export function drawLines(
  ctx: Ctx,
  lines: string[],
  x: number,
  baseline: number,
  lineH: number
): void {
  const rtl = isRtl(lines.join(' '));
  const measure = measurer(ctx);
  const blockW = rtl ? Math.max(0, ...lines.map(measure)) : 0;
  ctx.direction = rtl ? 'rtl' : 'ltr';
  ctx.textAlign = rtl ? 'right' : 'left';
  lines.forEach((l, i) => ctx.fillText(l, x + blockW, baseline + i * lineH));
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
}

/** `wrapLines`, with the lines about as long as each other: no single word left
 *  on the last one. */
export function balancedLines(
  measure: (s: string) => number,
  text: string,
  maxW: number,
  maxLines: number
): string[] {
  let lines = wrapLines(measure, text, maxW, maxLines);
  if (lines.length < 2 || wrapLines(measure, text, maxW, maxLines + 1).length > lines.length)
    return lines;
  const longest = Math.max(...text.trim().split(/\s+/).map(measure));
  for (let w = maxW - 10; w >= longest; w -= 10) {
    const next = wrapLines(measure, text, w, maxLines + 1);
    if (next.length > lines.length) break;
    lines = next;
  }
  return lines;
}

/** The headline at the largest size where it fits: whole words, `maxLines`
 *  lines and `maxH` px. The smallest size cuts it off instead. */
export function fitHeadline(
  ctx: Ctx,
  look: AtlasLook,
  text: string,
  box: { w: number; maxH: number; maxLines: number; sizes: number[] }
): { size: number; lineH: number; lines: string[] } {
  const words = text.trim().split(/\s+/);
  let fit = { size: 0, lineH: 0, lines: [] as string[] };
  for (const size of box.sizes) {
    headingFont(ctx, look, size);
    const measure = measurer(ctx);
    const lineH = Math.round(size * 1.08);
    const room = Math.max(1, Math.min(box.maxLines, Math.floor(box.maxH / lineH)));
    const all = wrapLines(measure, text, box.w, room + 1);
    fit = { size, lineH, lines: balancedLines(measure, text, box.w, room) };
    if (all.length <= room && words.every((word) => measure(word) <= box.w)) break;
  }
  endHeading(ctx);
  return fit;
}

const BAR = { padX: 18, padY: 14, value: 34, labelH: 18, gap: 7 };
const labelFont = (look: AtlasLook) => `500 15px ${look.sans}`;

export interface FigureBar {
  rect: PxRect;
  cols: number;
  /** Text width per column. */
  widths: number[];
  rowHeights: number[];
}

/**
 * The figures as cells in one bar: up to `maxCols` next to each other, else in
 * two rows, so none of a card's six is dropped. A column is as wide as its
 * content asks for; when the bar would get too wide the widest give in first.
 */
export function layoutFigures(
  ctx: Ctx,
  look: AtlasLook,
  figures: CardFigure[],
  floor: number,
  maxW = BAR_MAX_W,
  maxCols = 4
): FigureBar | null {
  const n = figures.length;
  if (n === 0) return null;
  const cols = n <= maxCols ? n : Math.ceil(n / 2);
  const rows = Math.ceil(n / cols);
  const measure = measurer(ctx);
  const inner = maxW - cols * 2 * BAR.padX;

  const need = (f: CardFigure, oneLine: boolean) => {
    headingFont(ctx, look, BAR.value);
    const value = measure(f.value);
    endHeading(ctx);
    ctx.font = labelFont(look);
    const whole = measure(f.label);
    if (oneLine) return Math.max(value, whole);
    const longest = Math.max(0, ...f.label.split(/\s+/).map(measure));
    let w = Math.max(longest, whole / 2);
    while (w < whole && wrapLines(measure, f.label, w, 3).length > 2) w += 6;
    return Math.max(value, w);
  };
  const columns = (oneLine: boolean) => {
    const widths = Array.from({ length: cols }, () => 40);
    figures.forEach((f, i) => {
      widths[i % cols] = Math.max(widths[i % cols], Math.ceil(need(f, oneLine)) + 1);
    });
    return widths;
  };
  const total = (w: number[]) => w.reduce((sum, v) => sum + v, 0);
  let widths = columns(true);
  if (total(widths) > inner) widths = columns(false);
  if (total(widths) > inner) {
    // The narrow columns keep their width, the rest share what is left.
    let left = inner;
    const order = widths.map((w, i) => ({ w, i })).sort((a, b) => a.w - b.w);
    order.forEach(({ w, i }, k) => {
      widths[i] = Math.floor(Math.min(w, left / (cols - k)));
      left -= widths[i];
    });
  }

  ctx.font = labelFont(look);
  const rowHeights = Array.from({ length: rows }, (_, r) => {
    const lines = figures
      .slice(r * cols, (r + 1) * cols)
      .map((f, i) => wrapLines(measure, f.label, widths[i], 2).length);
    return 2 * BAR.padY + 27 + BAR.gap + Math.max(1, ...lines) * BAR.labelH;
  });
  const h = total(rowHeights);
  const w = total(widths) + cols * 2 * BAR.padX;
  return { rect: { x: EDGE, y: floor - h, w, h }, cols, widths, rowHeights };
}

export function drawFigures(
  ctx: Ctx,
  look: AtlasLook,
  figures: CardFigure[],
  bar: FigureBar
): void {
  const measure = measurer(ctx);
  let y = bar.rect.y;
  bar.rowHeights.forEach((rowH, r) => {
    let x = bar.rect.x;
    if (r > 0) {
      ctx.fillStyle = look.color('--border');
      ctx.fillRect(bar.rect.x, y, bar.rect.w, 1);
    }
    figures.slice(r * bar.cols, (r + 1) * bar.cols).forEach((f, i) => {
      const w = bar.widths[i];
      if (i > 0) {
        ctx.fillStyle = look.color('--border');
        ctx.fillRect(x, y + BAR.padY, 1, rowH - 2 * BAR.padY);
      }
      const value = fitHeadline(ctx, look, f.value, {
        w,
        maxH: 40,
        maxLines: 1,
        sizes: [BAR.value, 31, 28, 24, 20],
      });
      headingFont(ctx, look, value.size);
      ctx.fillStyle = look.palette.text;
      const baseline = y + BAR.padY + 26;
      drawLines(ctx, value.lines, x + BAR.padX, baseline, 0);
      endHeading(ctx);
      ctx.font = labelFont(look);
      ctx.fillStyle = look.palette.muted;
      const label = wrapLines(measure, f.label, w, 2);
      drawLines(ctx, label, x + BAR.padX, baseline + BAR.gap + 15, BAR.labelH);
      x += w + 2 * BAR.padX;
    });
    y += rowH;
  });
}

/** "25 Nov 2026, 16:47 UTC", in the app's date format. */
export function utcTime(at: number): string {
  const time = formatDateTime(at, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  return `${time} UTC`;
}

/** One card in the MCEU look. Made per card: it keeps what does not change
 *  between the frames of an animation. */
export class AtlasCard {
  private blurred: HTMLCanvasElement | null = null;
  private chrome: { text: CardText; canvas: HTMLCanvasElement } | null = null;

  constructor(
    readonly look: AtlasLook,
    /** Where the subject goes. */
    readonly area: PxRect,
    private readonly mapImage: CanvasImageSource | null = null,
    /** Glass the card draws on itself, on top of the chrome. */
    private readonly panels: PxRect[] = []
  ) {}

  /** The map over the whole card, or the ground with a faint grid. */
  drawBackground(ctx: Ctx): void {
    ctx.fillStyle = this.look.palette.bg;
    ctx.fillRect(0, 0, CARD_W, CARD_H);
    if (this.mapImage) {
      ctx.drawImage(this.mapImage, 0, 0, CARD_W, CARD_H);
      this.drawFade(ctx, MAP_FADE_W, 0.45);
      return;
    }
    ctx.fillStyle = this.look.color('--border', 0.55);
    const step = 60;
    for (let x = step; x < CARD_W; x += step) ctx.fillRect(x, 0, 1, CARD_H);
    for (let y = step / 2; y < CARD_H; y += step) ctx.fillRect(0, y, CARD_W, 1);
  }

  /** True when a map label at `box` would end up under text or glass. */
  covers(box: PxRect): boolean {
    const timePill = { x: 840, y: 0, w: CARD_W - 840, h: EDGE + PILL_H + 6 };
    return box.x < COPY.x + COPY.w || [timePill, ...this.panels].some((r) => touches(r, box));
  }

  /** The map behind glass: scaled down hard and back up, which blurs it the
   *  same in every browser (`ctx.filter` is not everywhere). */
  private backdrop(): HTMLCanvasElement | null {
    if (!this.mapImage || this.blurred) return this.blurred;
    const shrink = (src: CanvasImageSource, w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(src, 0, 0, w, h);
      return c;
    };
    const half = shrink(this.mapImage, CARD_W / 6, CARD_H / 6);
    this.blurred = half && shrink(half, CARD_W / 30, CARD_H / 30);
    return this.blurred;
  }

  drawGlass(ctx: Ctx, rect: PxRect, radius: number): void {
    const { look } = this;
    ctx.save();
    ctx.shadowColor = look.color('--overlay', look.tone === 'light' ? 0.16 : 0.5);
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = look.palette.panel;
    roundRectPath(ctx, rect, radius);
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, rect, radius);
    ctx.clip();
    const behind = this.backdrop();
    if (behind) {
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(behind, 0, 0, CARD_W, CARD_H);
      ctx.fillStyle = look.color('--card', 0.78);
      ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
    }
    ctx.fillStyle = `rgba(255,255,255,${look.tone === 'light' ? 0.7 : 0.1})`;
    ctx.fillRect(rect.x, rect.y, rect.w, 1);
    ctx.restore();

    ctx.lineWidth = 1;
    ctx.strokeStyle = look.color('--border');
    roundRectPath(ctx, clear(rect, -0.5), radius);
    ctx.stroke();
  }

  /** Who made the card at the top left, when the data is from at the top right. */
  drawPills(ctx: Ctx, brand: CardBrand, at: number | undefined): void {
    const { look } = this;
    const measure = measurer(ctx);
    const mid = EDGE + PILL_H / 2;
    ctx.font = `600 21px ${look.sans}`;
    const [name] = brand.name ? wrapLines(measure, brand.name, 420, 1) : [];
    if (brand.icon || name) {
      const iconW = brand.icon ? 34 : 0;
      const nameW = name ? measure(name) : 0;
      const w = 10 + iconW + (iconW && nameW ? 10 : 0) + nameW + (nameW ? 20 : 8);
      this.drawGlass(ctx, { x: EDGE, y: EDGE, w: Math.max(w, PILL_H), h: PILL_H }, PILL_H / 2);
      if (brand.icon) ctx.drawImage(brand.icon, EDGE + 9, mid - 17, 34, 34);
      if (name) {
        ctx.fillStyle = look.palette.text;
        drawLines(ctx, [name], EDGE + (iconW ? 20 + iconW : 20), mid + 7, 0);
      }
    }
    if (at !== undefined && Number.isFinite(at)) {
      const time = utcTime(at);
      ctx.font = `600 18px ${look.sans}`;
      const w = measure(time) + 40;
      this.drawGlass(ctx, { x: CARD_W - EDGE - w, y: EDGE, w, h: PILL_H }, PILL_H / 2);
      ctx.fillStyle = look.palette.text;
      ctx.fillText(time, CARD_W - EDGE - w + 20, mid + 6);
    }
  }

  /** Ground colour that is solid up to `solid` of its width and runs out. */
  private drawFade(ctx: Ctx, width: number, solid: number): void {
    const fade = ctx.createLinearGradient(0, 0, width, 0);
    fade.addColorStop(0, this.look.color('--background'));
    // Eased, so neither end of the fade shows as an edge.
    for (const t of [0, 0.25, 0.5, 0.75, 1]) {
      const alpha = 1 - t * t * (3 - 2 * t);
      fade.addColorStop(solid + (1 - solid) * t, this.look.color('--background', alpha));
    }
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, CARD_H);
  }

  /** Label, headline and quote, from the top of the column down to `bottom`. */
  private drawCopy(ctx: Ctx, text: CardText, bottom: number): void {
    const { look } = this;
    const measure = measurer(ctx);
    ctx.font = `600 20px ${look.sans}`;
    ctx.fillStyle = look.palette.accent;
    const label = wrapLines(measure, text.label ?? text.kicker, COPY.w, 2);
    drawLines(ctx, label, COPY.x, COPY.y + 16, 26);
    let y = COPY.y + label.length * 26 + 8;

    const quoteLineH = 30;
    // The quote keeps at least one line, two when the headline allows.
    const keep = text.quote ? 20 + quoteLineH : 0;
    const title = fitHeadline(ctx, look, text.title, {
      w: COPY.w,
      maxH: bottom - y - keep,
      maxLines: 3,
      sizes: [56, 50, 44, 38, 32],
    });
    headingFont(ctx, look, title.size);
    ctx.fillStyle = look.palette.text;
    drawLines(ctx, title.lines, COPY.x, y + Math.round(title.size * 0.84), title.lineH);
    endHeading(ctx);
    y += title.lines.length * title.lineH + 18;

    if (!text.quote) return;
    ctx.font = `400 22px ${look.sans}`;
    const room = Math.max(1, Math.min(5, Math.floor((bottom - y) / quoteLineH)));
    const quote = balancedLines(measure, text.quote, COPY.w - 20, room);
    if (quote.length === 0) return;
    ctx.fillStyle = look.palette.quoteBar;
    ctx.fillRect(COPY.x, y, 4, quote.length * quoteLineH);
    ctx.fillStyle = look.palette.text;
    drawLines(ctx, quote, COPY.x + 20, y + 22, quoteLineH);
  }

  /** The map's credit in the margin under everything, in one line. */
  private drawCredit(ctx: Ctx, credit: string): void {
    const { look } = this;
    const measure = measurer(ctx);
    const maxW = CARD_W - 2 * EDGE;
    for (const size of [13, 12, 11, 10]) {
      ctx.font = `500 ${size}px ${look.sans}`;
      if (measure(credit) <= maxW) break;
    }
    const [line] = wrapLines(measure, credit, maxW, 1);
    if (!line) return;
    const x = CARD_W - EDGE - measure(line);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 4;
    ctx.strokeStyle = look.color('--background', 0.85);
    ctx.strokeText(line, x, CARD_H - 12);
    ctx.fillStyle = look.palette.muted;
    ctx.fillText(line, x, CARD_H - 12);
  }

  /** Everything but the subject. Drawn once and laid over every frame. */
  drawChrome(target: Ctx, text: CardText, brand: CardBrand): void {
    if (this.chrome?.text !== text) {
      const canvas = document.createElement('canvas');
      canvas.width = CARD_W;
      canvas.height = CARD_H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      if (this.mapImage) this.drawFade(ctx, SUBJECT_FADE_W, 0.85);
      const figures = text.figures.slice(0, 6);
      const bar = layoutFigures(ctx, this.look, figures, FLOOR);
      this.drawCopy(ctx, text, (bar ? bar.rect.y : FLOOR) - 24);
      this.drawPills(ctx, brand, text.at);
      if (bar) {
        this.drawGlass(ctx, bar.rect, 16);
        drawFigures(ctx, this.look, figures, bar);
      }
      for (const panel of this.panels) this.drawGlass(ctx, panel, 16);
      if (text.credit) this.drawCredit(ctx, text.credit);
      this.chrome = { text, canvas };
    }
    target.drawImage(this.chrome.canvas, 0, 0);
  }
}
