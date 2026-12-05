// Map side of the Line of sight tool: the A and B pins (draggable), the path
// between them and the worst point. MapView owns the points; this hook owns
// the drawing and turns a map click into a point. Nothing is sent anywhere
// except the elevation tile requests the panel makes.

import { useCallback, useEffect, useRef } from 'react';
import { Marker as MlMarker, type Map as MlMap, type MapMouseEvent } from 'maplibre-gl';
import { samplePath, type LatLon, type LosVerdict } from './geometry';
import type { LosEndpoint, LosWorstPoint } from './LineOfSightPanel';

const SOURCE_ID = 'rt-los';
const LINE_LAYER_ID = 'rt-los-line';
const CASING_LAYER_ID = 'rt-los-line-casing';
const WORST_LAYER_ID = 'rt-los-worst';
/** Node circles: a click on one is handled by the node layer, not as a map point. */
const NODE_LAYER_ID = 'rt-nodes';

const VERDICT_COLOR: Record<LosVerdict, string> = {
  clear: '#16a34a',
  fresnel: '#f59e0b',
  blocked: '#dc2626',
};

export interface UseLineOfSightMapOptions {
  enabled: boolean;
  a: LosEndpoint | null;
  b: LosEndpoint | null;
  worst: LosWorstPoint | null;
  /** A click on the map (not on a node) while the tool is on. */
  onPick: (p: LatLon) => void;
  /** A pin was dragged to a new place. */
  onMove: (which: 'a' | 'b', p: LatLon) => void;
}

function pinElement(letter: string): HTMLElement {
  const el = document.createElement('div');
  el.className =
    'flex h-7 w-7 cursor-grab items-center justify-center rounded-full border-2 border-white ' +
    'bg-sky-600 text-xs font-bold text-white shadow-lg';
  el.textContent = letter;
  el.dataset.testid = `los-pin-${letter.toLowerCase()}`;
  return el;
}

function buildData(
  a: LatLon | null,
  b: LatLon | null,
  worst: LosWorstPoint | null
): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  if (a && b) {
    features.push({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: samplePath(a, b, 64).map((p) => [p.lon, p.lat]),
      },
    });
  }
  if (a && b && worst) {
    features.push({
      type: 'Feature',
      properties: { color: VERDICT_COLOR[worst.verdict] },
      geometry: { type: 'Point', coordinates: [worst.lon, worst.lat] },
    });
  }
  return { type: 'FeatureCollection', features };
}

function addOrUpdate(map: MlMap, opts: UseLineOfSightMapOptions) {
  const { enabled, a, b, worst } = opts;
  const data = enabled ? buildData(a, b, worst) : buildData(null, null, null);
  const src = map.getSource(SOURCE_ID) as { setData?: (d: GeoJSON.FeatureCollection) => void };
  if (src?.setData) {
    src.setData(data);
  } else {
    map.addSource(SOURCE_ID, { type: 'geojson', data });
  }
  if (!map.getLayer(CASING_LAYER_ID)) {
    map.addLayer({
      id: CASING_LAYER_ID,
      type: 'line',
      source: SOURCE_ID,
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.8 },
      layout: { 'line-cap': 'round' },
    });
  }
  if (!map.getLayer(LINE_LAYER_ID)) {
    map.addLayer({
      id: LINE_LAYER_ID,
      type: 'line',
      source: SOURCE_ID,
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: { 'line-color': '#0284c7', 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
      layout: { 'line-cap': 'round' },
    });
  }
  if (!map.getLayer(WORST_LAYER_ID)) {
    map.addLayer({
      id: WORST_LAYER_ID,
      type: 'circle',
      source: SOURCE_ID,
      filter: ['==', ['geometry-type'], 'Point'],
      paint: {
        'circle-radius': 7,
        'circle-color': ['get', 'color'],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2,
      },
    });
  }
}

export function useLineOfSightMap(opts: UseLineOfSightMapOptions) {
  const mapRef = useRef<MlMap | null>(null);
  const markersRef = useRef<{ a: MlMarker | null; b: MlMarker | null }>({ a: null, b: null });
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const ensureLayers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      addOrUpdate(map, optsRef.current);
    } catch {
      // Style mid-switch: the basemap reapply adds the layers again.
    }
  }, []);

  const syncMarkers = useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const { enabled } = optsRef.current;
    for (const which of ['a', 'b'] as const) {
      const p = enabled ? optsRef.current[which] : null;
      const existing = markersRef.current[which];
      if (!p) {
        existing?.remove();
        markersRef.current[which] = null;
        continue;
      }
      if (existing) {
        existing.setLngLat([p.lon, p.lat]);
        continue;
      }
      const marker = new MlMarker({ element: pinElement(which.toUpperCase()), draggable: true })
        .setLngLat([p.lon, p.lat])
        .addTo(map);
      marker.on('dragend', () => {
        const ll = marker.getLngLat();
        optsRef.current.onMove(which, { lat: ll.lat, lon: ll.lng });
      });
      markersRef.current[which] = marker;
    }
  }, []);

  const attach = useCallback(
    (map: MlMap) => {
      mapRef.current = map;
      map.on('click', (e: MapMouseEvent) => {
        if (!optsRef.current.enabled) return;
        if (map.getLayer(NODE_LAYER_ID)) {
          const hits = map.queryRenderedFeatures(e.point, { layers: [NODE_LAYER_ID] });
          if (hits.length > 0) return;
        }
        optsRef.current.onPick({ lat: e.lngLat.lat, lon: e.lngLat.lng });
      });
      ensureLayers();
      syncMarkers();
    },
    [ensureLayers, syncMarkers]
  );

  /** After a basemap switch (setStyle drops custom sources and layers). */
  const reattach = useCallback(() => ensureLayers(), [ensureLayers]);

  const { enabled, a, b, worst } = opts;
  useEffect(() => {
    ensureLayers();
    syncMarkers();
    const map = mapRef.current;
    if (map) map.getCanvas().style.cursor = enabled ? 'crosshair' : '';
  }, [enabled, a, b, worst, ensureLayers, syncMarkers]);

  // Remove the pins on unmount (the map itself goes with MapView).
  useEffect(
    () => () => {
      markersRef.current.a?.remove();
      markersRef.current.b?.remove();
      markersRef.current = { a: null, b: null };
    },
    []
  );

  return { attach, reattach };
}
