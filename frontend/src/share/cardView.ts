import { ATLAS_ANCHOR, ATLAS_AREA, AtlasCard } from './atlasCard';
import type { AtlasLook } from './atlasLook';
import { BasemapLoadError } from './basemapLoadError';
import { CARD_H, CARD_W, VISUAL_RECT, cardPalette, type CardTone } from './cardChrome';
import { fitProjector, mercatorProjector, type LatLon, type Projector, type PxRect } from './geo';
import type { ShareBuildOptions } from './ShareCardDialog';

const MAP_PADDING = 48;
/** The MCEU look keeps its area clear of text already. */
const ATLAS_PADDING = 24;

/** How a map card's visual area is drawn: on a captured basemap, on a plain
 *  background in true shape, or (position hidden) as a diagram. */
export interface MapView {
  project: Projector | null;
  mapImage: CanvasImageSource | null;
  tone: CardTone;
  /** Base map credit; only with a map image. */
  credit?: string;
  /** Hidden position: the card draws a diagram, no real direction or scale. */
  diagram: boolean;
  hideNames: boolean;
  /** The MCEU look; absent under every other theme. */
  atlas?: AtlasCard;
}

/** The part of the card the subject is drawn in. */
export const visualArea = (view: { atlas?: AtlasCard }): PxRect => view.atlas?.area ?? VISUAL_RECT;

/**
 * With the position hidden, "without the map" chosen, or nothing located, no
 * base map is fetched. Throws `BasemapLoadError` when a map was wanted but did
 * not load (the dialog then offers the card without it). With an MCEU look the
 * map fills the card and `area` is the free part the points are fitted in;
 * `panels` are glass boxes the card fills in itself.
 */
export async function prepareMapView(
  located: LatLon[],
  opts: Pick<ShareBuildOptions, 'hidePosition' | 'noMap' | 'view'>,
  look: AtlasLook | null = null,
  { area = ATLAS_AREA, panels }: { area?: PxRect; panels?: PxRect[] } = {}
): Promise<MapView> {
  if (look) return prepareAtlasView(located, opts, look, area, panels);
  const size = { w: VISUAL_RECT.w, h: VISUAL_RECT.h };
  if (opts.hidePosition) {
    return { project: null, mapImage: null, tone: 'dark', diagram: true, hideNames: true };
  }
  if (opts.noMap || located.length === 0) {
    return {
      project: opts.view
        ? mercatorProjector(opts.view.center, opts.view.zoom, size)
        : fitProjector(located, VISUAL_RECT, MAP_PADDING),
      mapImage: null,
      tone: 'dark',
      diagram: false,
      hideNames: false,
    };
  }
  const captureBasemap = await loadCapture();
  const cap = await captureBasemap(located, size, MAP_PADDING, undefined, opts.view);
  return {
    project: cap.project,
    mapImage: cap.image,
    tone: cap.tone,
    credit: cap.credit || undefined,
    diagram: false,
    hideNames: false,
  };
}

/** The map engine (maplibre) is loaded only when a card with a map is made, so
 *  the share dialog does not bring it into the app's first download. */
async function loadCapture(): Promise<(typeof import('./basemapCapture'))['captureBasemap']> {
  try {
    return (await import('./basemapCapture')).captureBasemap;
  } catch {
    throw new BasemapLoadError('map engine did not load');
  }
}

async function prepareAtlasView(
  located: LatLon[],
  opts: Pick<ShareBuildOptions, 'hidePosition' | 'noMap' | 'view'>,
  look: AtlasLook,
  area: PxRect,
  panels?: PxRect[]
): Promise<MapView> {
  const plain = {
    mapImage: null,
    tone: look.tone,
    diagram: opts.hidePosition,
    hideNames: opts.hidePosition,
    atlas: new AtlasCard(look, area, null, panels),
  };
  if (opts.hidePosition) return { ...plain, project: null };
  if (opts.noMap || located.length === 0) {
    const project = opts.view
      ? // A projector centres its view in the size it is given.
        mercatorProjector(opts.view.center, opts.view.zoom, {
          w: 2 * area.x + area.w,
          h: 2 * area.y + area.h,
        })
      : fitProjector(located, area, ATLAS_PADDING);
    return { ...plain, project };
  }
  const captureBasemap = await loadCapture();
  const cap = await captureBasemap(
    located,
    { w: CARD_W, h: CARD_H },
    ATLAS_PADDING,
    undefined,
    opts.view,
    { area, anchor: ATLAS_ANCHOR, tone: look.tone }
  );
  return {
    project: cap.project,
    mapImage: cap.image,
    tone: look.tone,
    credit: cap.credit || undefined,
    diagram: false,
    hideNames: false,
    atlas: new AtlasCard(look, area, cap.image, panels),
  };
}

/** Card background plus the base map image when there is one. */
export function drawCardBackground(
  ctx: CanvasRenderingContext2D,
  tone: CardTone,
  mapImage: CanvasImageSource | null,
  atlas?: AtlasCard | null
): void {
  if (atlas) {
    atlas.drawBackground(ctx);
    return;
  }
  ctx.fillStyle = cardPalette(tone).bg;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  if (mapImage) {
    ctx.drawImage(mapImage, VISUAL_RECT.x, VISUAL_RECT.y, VISUAL_RECT.w, VISUAL_RECT.h);
  }
}
