import { ATLAS_AREA, FLOOR, drawLines } from '../atlasCard';
import { loadAtlasLook, type AtlasLook } from '../atlasLook';
import type { CardBrand } from '../brand';
import {
  CARD_W,
  VISUAL_RECT,
  cardPalette,
  drawCardChrome,
  wrapLines,
  type CardText,
  type CardTone,
} from '../cardChrome';
import { drawCardBackground, prepareMapView, visualArea } from '../cardView';
import type { PxRect } from '../geo';
import { drawMarker, type Px } from '../marks';
import { renderCard, type RenderedCard } from '../renderCard';
import type { ShareBuildOptions } from '../ShareCardDialog';
import { buildReachCardModel, type ReachCardInput } from './reachForecast';

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const PLAIN_PAD = 48;

function rasterCanvas(input: ReachCardInput): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = input.width;
  c.height = input.height;
  const ctx = c.getContext('2d');
  if (ctx)
    ctx.putImageData(
      new ImageData(new Uint8ClampedArray(input.rgba), input.width, input.height),
      0,
      0
    );
  return c;
}

function drawLegend(ctx: CanvasRenderingContext2D, input: ReachCardInput, tone: CardTone): void {
  const pal = cardPalette(tone);
  const x = VISUAL_RECT.x + 16;
  const rowH = 22;
  const h = 16 + input.bands.length * rowH + 20;
  const y = VISUAL_RECT.y + VISUAL_RECT.h - h - 16;
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = pal.panel;
  ctx.fillRect(x, y, 300, h);
  ctx.globalAlpha = 1;
  ctx.font = `15px ${FONT}`;
  ctx.textBaseline = 'middle';
  input.bands.forEach((b, i) => {
    const cy = y + 16 + i * rowH + rowH / 2 - 4;
    ctx.globalAlpha = Math.max(0.5, b.alpha);
    ctx.fillStyle = b.color;
    ctx.fillRect(x + 12, cy - 7, 22, 14);
    ctx.globalAlpha = 1;
    ctx.fillStyle = pal.text;
    ctx.fillText(b.label, x + 44, cy);
  });
  ctx.font = `12px ${FONT}`;
  ctx.fillStyle = pal.muted;
  ctx.fillText(input.note, x + 12, y + h - 14, 280);
  ctx.restore();
}

/** The legend's glass panel under the MCEU look, bottom right. */
function atlasLegendRect(input: ReachCardInput): PxRect {
  const h = 26 + input.bands.length * 25 + 38;
  return { x: CARD_W - 32 - 250, y: FLOOR - h, w: 250, h };
}

/** The forecast goes left of that legend. */
const ATLAS_MAP_AREA: PxRect = { ...ATLAS_AREA, x: 584, w: 436 };

function drawAtlasLegend(
  ctx: CanvasRenderingContext2D,
  input: ReachCardInput,
  look: AtlasLook
): void {
  const { x, y, w } = atlasLegendRect(input);
  const measure = (s: string) => ctx.measureText(s).width;
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  input.bands.forEach((b, i) => {
    const base = y + 30 + i * 25;
    ctx.globalAlpha = Math.max(0.5, b.alpha);
    ctx.fillStyle = b.color;
    ctx.fillRect(x + 18, base - 12, 22, 14);
    ctx.globalAlpha = 1;
    ctx.font = `500 15px ${look.sans}`;
    ctx.fillStyle = look.palette.text;
    for (const l of wrapLines(measure, b.label, w - 68, 1)) ctx.fillText(l, x + 50, base);
  });
  ctx.font = `400 13px ${look.sans}`;
  ctx.fillStyle = look.palette.muted;
  const note = wrapLines(measure, input.note, w - 36, 2);
  drawLines(ctx, note, x + 18, y + 28 + input.bands.length * 25, 16);
  ctx.restore();
}

/** PNG only: the raster on the base map, or on a plain background with the position hidden. */
export async function renderReachForecastCard(
  input: ReachCardInput,
  labels: { kicker: string; hiddenTitle: string },
  brand: CardBrand,
  opts: ShareBuildOptions
): Promise<RenderedCard> {
  const model = buildReachCardModel(input, opts.hidePosition, labels.hiddenTitle);
  const located = model.box ? [model.box.nw, model.box.se] : [];
  const look = await loadAtlasLook();
  const view = await prepareMapView(located, opts, look, {
    area: ATLAS_MAP_AREA,
    panels: [atlasLegendRect(input)],
  });
  const area = visualArea(view);
  const raster = rasterCanvas(input);
  const credit = [view.credit, input.terrainCredit].filter(Boolean).join(' · ');
  const text: CardText = {
    kicker: labels.kicker,
    title: model.title,
    quote: model.quote,
    figures: model.figures,
    credit,
    at: input.at,
  };
  return renderCard(
    (ctx) => {
      drawCardBackground(ctx, view.tone, view.mapImage, view.atlas);
      let site: Px;
      if (view.project && model.box) {
        const a = view.project(model.box.nw);
        const b = view.project(model.box.se);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(raster, a.x, a.y, b.x - a.x, b.y - a.y);
        site = view.project(model.site!);
      } else {
        // Hidden position: the shape alone, centred, no scale or place.
        const size = Math.min(area.w, area.h) - 2 * (view.atlas ? 16 : PLAIN_PAD);
        const scale = size / Math.max(input.width, input.height);
        const w = input.width * scale;
        const h = input.height * scale;
        const x = area.x + (area.w - w) / 2;
        const y = area.y + (area.h - h) / 2;
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(raster, x, y, w, h);
        site = { x: x + input.siteFrac.x * w, y: y + input.siteFrac.y * h };
      }
      drawMarker(ctx, site, 9, '#0284c7');
      if (!look) drawLegend(ctx, input, view.tone);
      drawCardChrome(ctx, text, brand, view.tone, view.atlas);
      if (look) drawAtlasLegend(ctx, input, look);
    },
    { animate: false }
  );
}
