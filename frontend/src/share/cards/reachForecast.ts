// Card 7, "Reach forecast": the forecast raster of the Reach forecast tool.
// Pure model: what the card shows, and what it leaves out when the position
// is hidden (no base map, no coordinates, no site name).

import type { LatLon } from '../geo';

export interface ReachCardBand {
  label: string;
  color: string;
  alpha: number;
}

export interface ReachCardInput {
  /** Band pixels as drawn on the map (RGBA, width x height). */
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  /** Raster corners as [lon, lat]: top-left, top-right, bottom-right, bottom-left. */
  corners: [[number, number], [number, number], [number, number], [number, number]];
  /** The site's place in the raster, 0..1 from the left and from the top. */
  siteFrac: { x: number; y: number };
  site: LatLon;
  siteLabel?: string;
  /** Formatted coordinates of the site. */
  siteCoords: string;
  bands: ReachCardBand[];
  /** Already formatted, e.g. "SF8 / 62.5 kHz, 22 dBm, antenna 10 m". */
  settingsLine: string;
  figures: Array<{ value: string; label: string }>;
  /** "Forecast from terrain only, ..." */
  note: string;
  terrainCredit: string;
  /** When the card is made (Unix ms), for the MCEU look. */
  at?: number;
}

export interface ReachCardModel {
  title: string;
  quote: string;
  figures: Array<{ value: string; label: string }>;
  /** The raster's geographic box; null when the position is hidden. */
  box: { nw: LatLon; se: LatLon } | null;
  site: LatLon | null;
}

/** With the position hidden the site name and coordinates go, and so does the box. */
export function buildReachCardModel(
  input: ReachCardInput,
  hidePosition: boolean,
  hiddenTitle: string
): ReachCardModel {
  const [tl, , br] = input.corners;
  const named = input.siteLabel ? `${input.siteLabel} (${input.siteCoords})` : input.siteCoords;
  return {
    title: hidePosition ? hiddenTitle : named,
    quote: input.settingsLine,
    figures: input.figures.slice(0, 4),
    box: hidePosition ? null : { nw: { lat: tl[1], lon: tl[0] }, se: { lat: br[1], lon: br[0] } },
    site: hidePosition ? null : input.site,
  };
}
