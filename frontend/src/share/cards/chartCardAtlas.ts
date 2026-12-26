import {
  AtlasCard,
  EDGE,
  FLOOR,
  drawLines,
  endHeading,
  fitHeadline,
  headingFont,
} from '../atlasCard';
import type { AtlasLook } from '../atlasLook';
import type { CardBrand } from '../brand';
import { CARD_W, wrapLines } from '../cardChrome';
import type { PxRect } from '../geo';
import type { ChartSnapshot, PxBox } from './chartCapture';
import { drawChartPlot, type ChartCardText, type ChartImages } from './chartCardRender';
import { drawMarksLine } from './chartMarksDraw';

/** The graph card under the MCEU themes: no map, so the chart gets a panel of
 *  the page's own colour, as wide as the card, on the plain ground. */
const TEXT = { x: 48, w: CARD_W - 96 };
const PANEL: PxRect = { x: EDGE, y: 178, w: CARD_W - 2 * EDGE, h: FLOOR - 178 };
const PLOT: PxBox = { x: PANEL.x + 20, y: PANEL.y + 16, w: PANEL.w - 40, h: PANEL.h - 72 };

/** One frame, as `drawChartFrame`. `card` is kept between the frames. */
export function drawAtlasChartFrame(
  ctx: CanvasRenderingContext2D,
  card: AtlasCard,
  snap: ChartSnapshot,
  images: ChartImages,
  text: ChartCardText,
  brand: CardBrand,
  progress: number
): void {
  const { look } = card;
  const measure = (s: string) => ctx.measureText(s).width;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  card.drawBackground(ctx);
  card.drawPills(ctx, brand, text.at);

  ctx.font = `600 20px ${look.sans}`;
  ctx.fillStyle = look.palette.accent;
  drawLines(ctx, wrapLines(measure, text.kicker, TEXT.w, 1), TEXT.x, 116, 0);
  const title = fitHeadline(ctx, look, text.title, {
    w: TEXT.w,
    maxH: 48,
    maxLines: 1,
    sizes: [38, 32, 27, 23],
  });
  headingFont(ctx, look, title.size);
  ctx.fillStyle = look.palette.text;
  drawLines(ctx, title.lines, TEXT.x, 157, 0);
  endHeading(ctx);

  card.drawGlass(ctx, PANEL, 16);
  drawChartPlot(ctx, snap, images, PLOT, look.palette.accent, progress);
  drawFooter(ctx, look, snap, text, progress);
  ctx.restore();
}

/** Legend left, speed and clock right, inside the panel. */
function drawFooter(
  ctx: CanvasRenderingContext2D,
  look: AtlasLook,
  snap: ChartSnapshot,
  text: ChartCardText,
  progress: number
): void {
  const measure = (s: string) => ctx.measureText(s).width;
  const y = PANEL.y + PANEL.h - 20;
  let right = PANEL.x + PANEL.w - 20;
  if (text.clock) {
    // Fixed-width digits: the clock does not jitter while it runs.
    ctx.font = `500 19px ${look.mono}`;
    ctx.fillStyle = look.palette.text;
    const clock = text.clock(progress);
    right -= measure(clock);
    ctx.fillText(clock, right, y);
  }
  ctx.font = `400 16px ${look.sans}`;
  ctx.fillStyle = look.palette.muted;
  if (text.speed) {
    right -= measure(text.speed) + 16;
    ctx.fillText(text.speed, right, y);
  }
  if (snap.marks?.flags.length) {
    drawMarksLine(ctx, snap.marks, {
      x: PANEL.x + 20,
      y: y - 24,
      right: PANEL.x + PANEL.w - 20,
      colour: look.palette.muted,
      heading: text.marks ?? '',
      more: text.marksMore ?? ((count) => `+${count}`),
    });
  }
  let x = PANEL.x + 20;
  for (const item of snap.legend) {
    const w = 20 + measure(item.label);
    if (x + w > right - 24) break;
    ctx.fillStyle = item.color;
    ctx.fillRect(x, y - 11, 12, 12);
    ctx.fillStyle = look.palette.muted;
    ctx.fillText(item.label, x + 20, y);
    x += w + 20;
  }
}
