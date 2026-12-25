import type { CvdMode } from '../../utils/accessibility';
import { getDataColors } from '../../utils/cvd/palettes';
import { loadAtlasLook } from '../atlasLook';
import type { CardBrand } from '../brand';
import { drawCardChrome, type CardText } from '../cardChrome';
import { drawCardBackground, prepareMapView, visualArea, type MapView } from '../cardView';
import type { PxRect } from '../geo';
import { drawLabel, drawMarker, drawSegment, snrColor, type Box, type Px } from '../marks';
import { renderCard, type RenderedCard } from '../renderCard';
import type { ShareBuildOptions } from '../ShareCardDialog';
import type { NodeReachModel } from './nodeReach';

/** Radius of the diagram's ring for a node that was barely heard. */
const RING = 250;

const centerOf = (area: PxRect): Px => ({ x: area.x + area.w / 2, y: area.y + area.h / 2 });

/** Diagram position: neighbours evenly round a ring in the order heard; a
 *  stronger signal sits closer to the centre. No real direction or distance. */
function ringPoint(area: PxRect, i: number, n: number, snr: number | null): Px {
  const center = centerOf(area);
  const scale = Math.min(1, (area.h / 2 - 20) / RING);
  const angle = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, n);
  const strength = snr == null ? 0 : Math.max(0, Math.min(1, (snr + 15) / 25));
  const r = (RING - strength * 160) * scale;
  return { x: center.x + Math.cos(angle) * r * 1.15, y: center.y + Math.sin(angle) * r };
}

/** One frame: neighbours appear one by one in the order first heard. */
export function drawNodeReachFrame(
  ctx: CanvasRenderingContext2D,
  model: NodeReachModel,
  view: MapView & { cvd: CvdMode },
  text: CardText,
  brand: CardBrand,
  progress: number
): void {
  const colors = getDataColors(view.cvd, view.tone);
  ctx.save();
  drawCardBackground(ctx, view.tone, view.mapImage, view.atlas);
  const area = visualArea(view);
  const center = view.diagram
    ? centerOf(area)
    : model.center && view.project
      ? view.project(model.center)
      : null;
  if (center) {
    const n = model.nodes.length;
    const shown = Math.max(0, Math.min(1, progress)) * n;
    const reached: { at: Px; name: string; color: string }[] = [];
    model.nodes.forEach((node, i) => {
      const at = view.diagram
        ? ringPoint(area, i, n, node.snr)
        : node.point && view.project
          ? view.project(node.point)
          : null;
      if (!at) return;
      const frac = Math.max(0, Math.min(1, shown - i));
      if (frac <= 0) return;
      const color = snrColor(node.snr, colors.signal, colors.receiver);
      drawSegment(ctx, center, at, frac, color, false);
      if (frac >= 1) reached.push({ at, name: node.name, color });
    });
    for (const r of reached) drawMarker(ctx, r.at, 7, r.color);
    drawMarker(ctx, center, 12, colors.sender);
    if (!view.hideNames) {
      const taken: Box[] = [];
      for (const r of reached) drawLabel(ctx, r.at, r.name, view.tone, taken, view.atlas);
    }
  }
  ctx.restore();
  drawCardChrome(ctx, text, brand, view.tone, view.atlas);
}

/**
 * Without my own position, or with it hidden, the neighbours are a ring
 * diagram (names kept only when the position was not hidden).
 */
export async function renderNodeReachCard(
  model: NodeReachModel,
  text: CardText,
  brand: CardBrand,
  opts: ShareBuildOptions & { cvd: CvdMode }
): Promise<RenderedCard> {
  const look = await loadAtlasLook();
  const map: MapView = model.center
    ? await prepareMapView(model.located, opts, look)
    : {
        ...(await prepareMapView([], { ...opts, hidePosition: true }, look)),
        hideNames: opts.hidePosition,
      };
  const view = { ...map, cvd: opts.cvd };
  const cardText: CardText = { ...text, credit: map.credit };
  return renderCard((ctx, p) => drawNodeReachFrame(ctx, model, view, cardText, brand, p), {
    animate: true,
  });
}
