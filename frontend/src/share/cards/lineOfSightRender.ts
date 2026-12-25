import { loadAtlasLook } from '../atlasLook';
import type { CardBrand } from '../brand';
import {
  CARD_H,
  CARD_W,
  cardPalette,
  wrapLines,
  type CardFigure,
  type CardTone,
} from '../cardChrome';
import { renderCard, type RenderedCard } from '../renderCard';
import type { PxBox } from './chartCapture';
import { drawAtlasLosCard } from './lineOfSightAtlas';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PAD = 36;
const TOP = 140;
/** Left column: the ends, the verdict and the figures. */
const SIDE_W = 380;
/** Right column: the profile chart and its legend. */
const CHART_X = PAD + SIDE_W + 28;
const CHART_W = CARD_W - PAD - CHART_X;
const LEGEND_H = 64;
const NOTE_LINE_H = 17;
const NOTE_BASELINE = CARD_H - 22;
const MAX_NOTE_LINES = 5;

export interface LosLegendItem {
  label: string;
  /** A CSS colour the canvas understands (resolved, no `var()`). */
  color: string;
  /** Dash pattern in screen px, as on the chart; none for a solid line. */
  dash?: number[];
  /** Drawn as a filled block (the ground) instead of a line. */
  area?: boolean;
}

export interface LosCardText {
  kicker: string;
  title: string;
  /** "A" and "B" with what the dialog shows for each end. */
  ends: { tag: string; text: string }[];
  verdict: { label: string; detail: string | null; color: string };
  figures: CardFigure[];
  legend: LosLegendItem[];
  /** Footnotes: the assumptions and the elevation source. */
  notes: string[];
  /** When the result was made (Unix ms), for the MCEU look. */
  at?: number;
}

export interface LosChart {
  /** Size of the chart on screen, in CSS px. */
  width: number;
  height: number;
  /** The page background behind the chart, as a CSS colour. */
  background: string;
  tone: CardTone;
}

function noteLines(ctx: CanvasRenderingContext2D, notes: string[]): string[] {
  ctx.font = `400 13px ${FONT}`;
  const measure = (s: string) => ctx.measureText(s).width;
  const lines: string[] = [];
  for (const note of notes) {
    const left = MAX_NOTE_LINES - lines.length;
    if (left <= 0) break;
    lines.push(...wrapLines(measure, note, CARD_W - 2 * PAD, left));
  }
  return lines;
}

/** Top of the footnotes' separator line, for `count` note lines. */
function footerTop(count: number): number {
  return NOTE_BASELINE - (Math.max(1, count) - 1) * NOTE_LINE_H - 13 - 14;
}

/** Where the chart goes on the card: as wide as its column, no taller than leaves room for the legend. */
export function fitLosChart(chart: Pick<LosChart, 'width' | 'height'>, noteCount = 2): PxBox {
  const maxH = footerTop(noteCount) - 16 - LEGEND_H - TOP;
  const scale = Math.min(CHART_W / chart.width, maxH / chart.height);
  const w = chart.width * scale;
  const h = chart.height * scale;
  return { x: CHART_X + (CHART_W - w) / 2, y: TOP, w, h };
}

function drawHeader(
  ctx: CanvasRenderingContext2D,
  text: LosCardText,
  brand: CardBrand,
  tone: CardTone
) {
  const pal = cardPalette(tone);
  const measure = (s: string) => ctx.measureText(s).width;
  let brandLeft = CARD_W - PAD;
  if (brand.name) {
    ctx.font = `700 22px ${FONT}`;
    const [name] = wrapLines(measure, brand.name, 260, 1);
    if (name) {
      brandLeft -= measure(name);
      ctx.fillStyle = pal.accent;
      ctx.fillText(name, brandLeft, 62);
    }
  }
  if (brand.icon) {
    brandLeft -= brand.name ? 40 : 32;
    ctx.drawImage(brand.icon, brandLeft, 40, 32, 32);
  }
  const width = brandLeft - PAD - 24;
  ctx.font = `600 20px ${FONT}`;
  ctx.fillStyle = pal.muted;
  for (const l of wrapLines(measure, text.kicker, width, 1)) ctx.fillText(l, PAD, 56);
  ctx.font = `700 34px ${FONT}`;
  ctx.fillStyle = pal.text;
  for (const l of wrapLines(measure, text.title, CARD_W - 2 * PAD, 1)) ctx.fillText(l, PAD, 100);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

/** The left column; returns nothing, it stops above `bottom`. */
function drawSide(
  ctx: CanvasRenderingContext2D,
  text: LosCardText,
  tone: CardTone,
  bottom: number
) {
  const pal = cardPalette(tone);
  const measure = (s: string) => ctx.measureText(s).width;
  let y = TOP + 4;

  // A and B, each up to two lines.
  for (const end of text.ends) {
    ctx.font = `700 17px ${FONT}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText(end.tag, PAD, y + 13);
    ctx.font = `400 17px ${FONT}`;
    ctx.fillStyle = pal.text;
    const lines = wrapLines(measure, end.text, SIDE_W - 24, 2);
    lines.forEach((l, i) => ctx.fillText(l, PAD + 24, y + 13 + i * 22));
    y += Math.max(1, lines.length) * 22 + 6;
  }

  // The verdict box.
  y += 8;
  ctx.font = `400 16px ${FONT}`;
  const detail = text.verdict.detail ? wrapLines(measure, text.verdict.detail, SIDE_W - 28, 4) : [];
  const boxH = 14 + 26 + detail.length * 21 + 12;
  ctx.save();
  roundRect(ctx, PAD, y, SIDE_W, boxH, 8);
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = text.verdict.color;
  ctx.fill();
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = text.verdict.color;
  ctx.stroke();
  ctx.restore();
  ctx.font = `700 22px ${FONT}`;
  ctx.fillStyle = text.verdict.color;
  for (const l of wrapLines(measure, text.verdict.label, SIDE_W - 28, 1))
    ctx.fillText(l, PAD + 14, y + 34);
  ctx.font = `400 16px ${FONT}`;
  ctx.fillStyle = pal.text;
  detail.forEach((l, i) => ctx.fillText(l, PAD + 14, y + 40 + 19 + i * 21));
  y += boxH + 18;

  // Figures, two per row, as long as they fit above the footnotes.
  const cellW = SIDE_W / 2;
  const rowH = 50;
  text.figures.forEach((f, i) => {
    const cy = y + Math.floor(i / 2) * rowH;
    if (cy + rowH > bottom) return;
    const cx = PAD + (i % 2) * cellW;
    ctx.font = `700 24px ${FONT}`;
    ctx.fillStyle = pal.text;
    for (const l of wrapLines(measure, f.value, cellW - 12, 1)) ctx.fillText(l, cx, cy + 24);
    ctx.font = `400 14px ${FONT}`;
    ctx.fillStyle = pal.muted;
    for (const l of wrapLines(measure, f.label, cellW - 12, 1)) ctx.fillText(l, cx, cy + 44);
  });
}

export function drawLosLegend(
  ctx: CanvasRenderingContext2D,
  items: LosLegendItem[],
  color: string,
  font: string,
  box: PxBox
) {
  const measure = (s: string) => ctx.measureText(s).width;
  ctx.font = `400 15px ${font}`;
  let x = box.x;
  let y = box.y + 14;
  for (const item of items) {
    const w = 28 + 8 + measure(item.label);
    if (x + w > box.x + box.w && x > box.x) {
      x = box.x;
      y += 26;
      if (y > box.y + box.h) break;
    }
    ctx.save();
    if (item.area) {
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = item.color;
      ctx.fillRect(x, y - 11, 28, 12);
    } else {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 2.5;
      ctx.setLineDash((item.dash ?? []).map((d) => d * 1.6));
      ctx.beginPath();
      ctx.moveTo(x, y - 5);
      ctx.lineTo(x + 28, y - 5);
      ctx.stroke();
    }
    ctx.restore();
    ctx.fillStyle = color;
    ctx.fillText(item.label, x + 36, y);
    x += w + 20;
  }
}

/** The whole card: header, ends, verdict and figures left, profile and legend right, footnotes below. */
export function drawLosCard(
  ctx: CanvasRenderingContext2D,
  chart: LosChart,
  image: CanvasImageSource,
  text: LosCardText,
  brand: CardBrand
): void {
  const pal = cardPalette(chart.tone);
  ctx.save();
  ctx.fillStyle = chart.background;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  drawHeader(ctx, text, brand, chart.tone);

  const notes = noteLines(ctx, text.notes);
  const fTop = footerTop(notes.length);
  drawSide(ctx, text, chart.tone, fTop - 8);

  const at = fitLosChart(chart, notes.length);
  ctx.drawImage(image, at.x, at.y, at.w, at.h);
  drawLosLegend(ctx, text.legend, pal.muted, FONT, {
    x: CHART_X,
    y: at.y + at.h + 8,
    w: CHART_W,
    h: LEGEND_H,
  });

  ctx.fillStyle = pal.muted;
  ctx.globalAlpha = 0.5;
  ctx.fillRect(PAD, fTop, CARD_W - 2 * PAD, 1);
  ctx.globalAlpha = 1;
  ctx.font = `400 13px ${FONT}`;
  ctx.fillStyle = pal.muted;
  const first = NOTE_BASELINE - (notes.length - 1) * NOTE_LINE_H;
  notes.forEach((l, i) => ctx.fillText(l, PAD, first + i * NOTE_LINE_H));
  ctx.restore();
}

/** A still picture: the profile has no time axis to play along. */
export async function renderLosCard(
  chart: LosChart,
  image: CanvasImageSource,
  text: LosCardText,
  brand: CardBrand
): Promise<RenderedCard> {
  const look = await loadAtlasLook();
  return renderCard(
    (ctx) =>
      look
        ? drawAtlasLosCard(ctx, look, chart, image, text, brand)
        : drawLosCard(ctx, chart, image, text, brand),
    { animate: false }
  );
}
