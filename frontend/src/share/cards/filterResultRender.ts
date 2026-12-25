import type { CvdMode } from '../../utils/accessibility';
import { getDataColors } from '../../utils/cvd/palettes';
import { drawBarList, drawSparkline } from '../bars';
import { ATLAS_AREA, AtlasCard, FLOOR, endHeading, headingFont } from '../atlasCard';
import { loadAtlasLook } from '../atlasLook';
import type { CardBrand } from '../brand';
import {
  VISUAL_RECT,
  cardPalette,
  drawCardChrome,
  wrapLines,
  type CardText,
  type CardTone,
} from '../cardChrome';
import { drawCardBackground } from '../cardView';
import { renderCard, type RenderedCard } from '../renderCard';
import type { FilterResultModel } from './filterResult';

export interface FilterView {
  /** What the big number counts, e.g. "packets not repeated". */
  heroLabel: string;
  tone: CardTone;
  cvd: CvdMode;
  /** The MCEU look; absent under every other theme. */
  atlas?: AtlasCard;
}

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PAD = 40;
/** The MCEU look has no map here: the numbers get a panel in its place. */
const ATLAS_PANEL = { ...ATLAS_AREA, h: FLOOR - ATLAS_AREA.y };
/** Height of the history line; lower in that panel, which leaves the bars more. */
const LINE_H = 80;
const ATLAS_LINE_H = 60;

/**
 * One frame: the total counts up, the reason bars grow, and the per-bin line
 * draws along (day by day or hour by hour, whatever the bins are).
 */
export function drawFilterFrame(
  ctx: CanvasRenderingContext2D,
  model: FilterResultModel,
  view: FilterView,
  text: CardText,
  brand: CardBrand,
  progress: number,
  formatValue: (n: number) => string
): void {
  const look = view.atlas?.look;
  const pal = look?.palette ?? cardPalette(view.tone);
  const area = view.atlas ? ATLAS_PANEL : VISUAL_RECT;
  const pad = view.atlas ? 28 : PAD;
  const colors = getDataColors(view.cvd, view.tone);
  const p = Math.max(0, Math.min(1, progress));
  ctx.save();
  drawCardBackground(ctx, view.tone, null, view.atlas);
  if (view.atlas) drawCardChrome(ctx, text, brand, view.tone, view.atlas);
  const left = area.x + pad;
  const top = area.y + pad;
  const bottom = area.y + area.h;
  const width = area.w - 2 * pad;

  ctx.textBaseline = 'alphabetic';
  if (look) headingFont(ctx, look, 60);
  else ctx.font = `800 64px ${FONT}`;
  const hero = look && view.cvd === 'off' ? pal.accent : (colors.series[2] ?? pal.accent);
  ctx.fillStyle = hero;
  ctx.fillText(formatValue(Math.round(model.total * p)), left, top + 60);
  if (look) endHeading(ctx);
  ctx.font = `500 20px ${look?.sans ?? FONT}`;
  ctx.fillStyle = pal.muted;
  const measure = (s: string) => ctx.measureText(s).width;
  const heroLabel = look ? wrapLines(measure, view.heroLabel, width, 1)[0] : view.heroLabel;
  if (heroLabel) ctx.fillText(heroLabel, left, top + 92);

  const hasLine = model.bins.length > 1;
  const lineH = look ? ATLAS_LINE_H : LINE_H;
  const lineTop = bottom - pad - lineH;
  const barsBottom = hasLine ? lineTop - (look ? 20 : 30) : bottom - pad;
  drawBarList(
    ctx,
    { x: left, y: top + 124, w: width, h: barsBottom - (top + 124) },
    model.reasons.slice(0, 7).map((r, i) => ({
      label: r.label,
      value: r.value,
      color: colors.series[i % colors.series.length] ?? pal.accent,
    })),
    p,
    view.tone,
    formatValue,
    look
  );
  if (hasLine) {
    drawSparkline(ctx, { x: left, y: lineTop, w: width, h: lineH }, model.bins, p, hero);
  }
  ctx.restore();
  if (!view.atlas) drawCardChrome(ctx, text, brand, view.tone);
}

/** No map and no position on these cards; animated only when there is history. */
export async function renderFilterCard(
  model: FilterResultModel,
  text: CardText,
  brand: CardBrand,
  view: FilterView,
  formatValue: (n: number) => string = (n) => String(n)
): Promise<RenderedCard> {
  const look = await loadAtlasLook();
  const styled: FilterView = look
    ? { ...view, tone: look.tone, atlas: new AtlasCard(look, ATLAS_AREA, null, [ATLAS_PANEL]) }
    : view;
  return renderCard((ctx, p) => drawFilterFrame(ctx, model, styled, text, brand, p, formatValue), {
    animate: model.bins.length > 1,
  });
}
