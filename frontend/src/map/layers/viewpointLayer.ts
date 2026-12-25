import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';

import { circleColorExpr, circleRadiusExpr, nodeLabelLayout, strokeColorExpr } from './nodesLayer';

// The nodes and links of a viewpoint (LAN observers, or merged). Draws what it is given
// and moves nothing: see components/viewpoint/ViewpointMap.

export const VIEWPOINT_LINKS = 'viewpoint-links';
export const VIEWPOINT_NODES = 'viewpoint-nodes';
const EXTRA = 'viewpoint-extra';
const LABELS = 'viewpoint-labels';

/** The ring around a node, and a link, that our own radio does not have. */
export const VIEWPOINT_EXTRA_COLOR = '#d946ef';
const LINK_COLOR = '#3b82f6';
const LIGHT = '#f8fafc';
const DARK = '#0f172a';

type Data = Exclude<Parameters<GeoJSONSource['setData']>[0], string>;

/** Put the layers on the map, or give the ones that are there new data. */
export function drawViewpoint(map: MlMap, nodes: Data, links: Data, tone: 'light' | 'dark'): void {
  for (const [id, data] of [
    [VIEWPOINT_LINKS, links],
    [VIEWPOINT_NODES, nodes],
  ] as const) {
    const source = map.getSource(id) as GeoJSONSource | undefined;
    if (source) source.setData(data);
    else map.addSource(id, { type: 'geojson', data });
  }
  if (!map.getLayer(VIEWPOINT_LINKS)) {
    map.addLayer({
      id: VIEWPOINT_LINKS,
      type: 'line',
      source: VIEWPOINT_LINKS,
      layout: { 'line-cap': 'round' },
      paint: {
        'line-color': ['case', ['get', 'extra'], VIEWPOINT_EXTRA_COLOR, LINK_COLOR],
        'line-width': 2,
        'line-opacity': 0.55,
      },
    });
  }
  if (!map.getLayer(EXTRA)) {
    map.addLayer({
      id: EXTRA,
      type: 'circle',
      source: VIEWPOINT_NODES,
      filter: ['get', 'extra'],
      paint: {
        'circle-radius': circleRadiusExpr(9, 11),
        'circle-color': 'transparent',
        'circle-stroke-color': VIEWPOINT_EXTRA_COLOR,
        'circle-stroke-width': 2,
      },
    });
  }
  if (!map.getLayer(VIEWPOINT_NODES)) {
    map.addLayer({
      id: VIEWPOINT_NODES,
      type: 'circle',
      source: VIEWPOINT_NODES,
      paint: {
        'circle-radius': circleRadiusExpr(6, 8),
        'circle-color': circleColorExpr(),
        'circle-stroke-color': strokeColorExpr(),
        'circle-stroke-width': 2,
      },
    });
  }
  if (!map.getLayer(LABELS)) {
    map.addLayer({
      id: LABELS,
      type: 'symbol',
      source: VIEWPOINT_NODES,
      minzoom: 9,
      layout: nodeLabelLayout(),
      paint: { 'text-halo-width': 1.5 },
    });
  }
  map.setPaintProperty(LABELS, 'text-color', tone === 'dark' ? LIGHT : DARK);
  map.setPaintProperty(LABELS, 'text-halo-color', tone === 'dark' ? DARK : LIGHT);
}
