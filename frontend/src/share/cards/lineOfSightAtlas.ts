import {
  AtlasCard,
  EDGE,
  balancedLines,
  drawFigures,
  drawLines,
  endHeading,
  fitHeadline,
  headingFont,
  layoutFigures,
  roundRectPath,
} from '../atlasCard';
import type { AtlasLook } from '../atlasLook';
import type { CardBrand } from '../brand';
import { CARD_H, CARD_W, wrapLines } from '../cardChrome';
import type { PxRect } from '../geo';
import type { PxBox } from './chartCapture';
import { drawLosLegend, type LosCardText, type LosChart } from './lineOfSightRender';

/** The line of sight card under the MCEU themes: ends and verdict in the text
 *  column, the profile in a panel, the figures in the bar, footnotes below. */
const COPY = { x: 48, y: 108, w: 408 };
const PANEL_X = 480;
const PANEL_W = CARD_W - EDGE - PANEL_X;
const PAD = 16;
const LEGEND_H = 58;
const NOTE_H = 16;
const MAX_NOTES = 5;

/** The chart scaled into the panel, for a panel `h` px high. */
function fitChart(chart: Pick<LosChart, 'width' | 'height'>, h: number): PxBox {
  const maxW = PANEL_W - 2 * PAD;
  const maxH = h - 2 * PAD - LEGEND_H;
  const scale = Math.min(maxW / chart.width, maxH / chart.height);
  const w = chart.width * scale;
  const drawnH = chart.height * scale;
  return {
    x: PANEL_X + PAD + (maxW - w) / 2,
    y: COPY.y + PAD + (maxH - drawnH) / 2,
    w,
    h: drawnH,
  };
}

/** The largest size the chart gets on the card, to rasterise it at. */
export const atlasLosChartSize = (chart: Pick<LosChart, 'width' | 'height'>): PxBox =>
  fitChart(chart, 370);

function drawCopy(
  ctx: CanvasRenderingContext2D,
  look: AtlasLook,
  text: LosCardText,
  bottom: number
): void {
  const measure = (s: string) => ctx.measureText(s).width;
  ctx.font = `600 20px ${look.sans}`;
  ctx.fillStyle = look.palette.accent;
  drawLines(ctx, wrapLines(measure, text.kicker, COPY.w, 1), COPY.x, COPY.y + 16, 0);

  ctx.font = `400 16px ${look.sans}`;
  const ends = text.ends.map((e) => ({
    tag: e.tag,
    lines: wrapLines(measure, e.text, COPY.w - 26, 2),
  }));
  const endsH = ends.reduce((h, e) => h + Math.max(1, e.lines.length) * 21 + 5, 0);
  const detailAll = text.verdict.detail
    ? wrapLines(measure, text.verdict.detail, COPY.w - 28, 5)
    : [];

  // The headline takes what the ends and the verdict leave it.
  const boxH = (lines: number) => 44 + lines * 20 + (lines ? 10 : 0);
  let y = COPY.y + 34;
  const title = fitHeadline(ctx, look, text.title, {
    w: COPY.w,
    maxH: bottom - y - 14 - endsH - 8 - boxH(Math.min(2, detailAll.length)),
    maxLines: 3,
    sizes: [38, 33, 28, 24],
  });
  headingFont(ctx, look, title.size);
  ctx.fillStyle = look.palette.text;
  drawLines(ctx, title.lines, COPY.x, y + Math.round(title.size * 0.84), title.lineH);
  endHeading(ctx);
  y += title.lines.length * title.lineH + 14;

  for (const end of ends) {
    ctx.font = `700 16px ${look.sans}`;
    ctx.fillStyle = look.palette.accent;
    const [tag] = wrapLines(measure, end.tag, 22, 1);
    if (tag) ctx.fillText(tag, COPY.x, y + 14);
    ctx.font = `400 16px ${look.sans}`;
    ctx.fillStyle = look.palette.text;
    drawLines(ctx, end.lines, COPY.x + 26, y + 14, 21);
    y += Math.max(1, end.lines.length) * 21 + 5;
  }

  y += 8;
  const room = Math.max(0, Math.floor((bottom - y - 54) / 20));
  const detail = text.verdict.detail
    ? balancedLines(measure, text.verdict.detail, COPY.w - 28, Math.min(5, room))
    : [];
  const box: PxRect = { x: COPY.x, y, w: COPY.w, h: boxH(detail.length) };
  ctx.save();
  roundRectPath(ctx, box, 12);
  ctx.fillStyle = look.palette.panel;
  ctx.fill();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = text.verdict.color;
  ctx.fill();
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = text.verdict.color;
  ctx.stroke();
  ctx.restore();
  ctx.font = `700 21px ${look.sans}`;
  ctx.fillStyle = text.verdict.color;
  for (const l of wrapLines(measure, text.verdict.label, COPY.w - 28, 1))
    ctx.fillText(l, box.x + 14, y + 29);
  ctx.font = `400 16px ${look.sans}`;
  ctx.fillStyle = look.palette.text;
  drawLines(ctx, detail, box.x + 14, y + 53, 20);
}

export function drawAtlasLosCard(
  ctx: CanvasRenderingContext2D,
  look: AtlasLook,
  chart: LosChart,
  image: CanvasImageSource,
  text: LosCardText,
  brand: CardBrand
): void {
  const measure = (s: string) => ctx.measureText(s).width;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // From the bottom up: footnotes, figures, then the rest gets what is left.
  ctx.font = `400 13px ${look.sans}`;
  const notes: string[] = [];
  for (const note of text.notes) {
    notes.push(...wrapLines(measure, note, CARD_W - 2 * EDGE, MAX_NOTES - notes.length));
  }
  const firstNote = CARD_H - 14 - Math.max(0, notes.length - 1) * NOTE_H;
  const floor = notes.length ? firstNote - 22 : CARD_H - EDGE;
  const figures = text.figures.slice(0, 6);
  const bar = layoutFigures(ctx, look, figures, floor, CARD_W - 2 * EDGE, 6);
  const bottom = (bar ? bar.rect.y : floor) - 16;

  const panel: PxRect = { x: PANEL_X, y: COPY.y, w: PANEL_W, h: bottom - COPY.y };
  const card = new AtlasCard(look, panel);
  card.drawBackground(ctx);
  card.drawPills(ctx, brand, text.at);
  drawCopy(ctx, look, text, bottom);

  card.drawGlass(ctx, panel, 16);
  const at = fitChart(chart, panel.h);
  ctx.drawImage(image, at.x, at.y, at.w, at.h);
  drawLosLegend(ctx, text.legend, look.palette.muted, look.sans, {
    x: panel.x + PAD,
    y: panel.y + panel.h - LEGEND_H - 4,
    w: panel.w - 2 * PAD,
    h: LEGEND_H,
  });

  if (bar) {
    card.drawGlass(ctx, bar.rect, 16);
    drawFigures(ctx, look, figures, bar);
  }
  ctx.font = `400 13px ${look.sans}`;
  ctx.fillStyle = look.palette.muted;
  notes.forEach((l, i) => ctx.fillText(l, EDGE, firstNote + i * NOTE_H));
  ctx.restore();
}
