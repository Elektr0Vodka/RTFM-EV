// Reach forecast on the main map: the band raster as a MapLibre image source
// (`rt-reach`) under the node layers, the site as a draggable pin, and map
// clicks as site picks. It listens to the map itself (click, styledata), so
// MapView only mounts the tool; a basemap switch re-adds the layer.

import { useEffect, useRef, type RefObject } from 'react';
import {
  Marker as MlMarker,
  type ImageSource,
  type Map as MlMap,
  type MapMouseEvent,
} from 'maplibre-gl';
import type { LatLon } from '../los/geometry';

export const REACH_SOURCE_ID = 'rt-reach';
const LAYER_ID = 'rt-reach';
/** Lowest app layers the raster must stay under, in order of preference. */
const BELOW_LAYER_IDS = ['rt-antenna-register', 'rt-relay-signal', 'rt-external', 'rt-nodes'];
/** Node circles: a click on one is routed by MapView (pick that node), not handled here. */
const NODE_LAYER_ID = 'rt-nodes';

export type Corners = [[number, number], [number, number], [number, number], [number, number]];

export interface ReachRaster {
  url: string;
  corners: Corners;
}

export interface UseReachMapLayerOptions {
  site: LatLon | null;
  raster: ReachRaster | null;
  opacity: number;
  onPick: (p: LatLon) => void;
}

function pinElement(): HTMLElement {
  const el = document.createElement('div');
  el.className =
    'flex h-7 w-7 cursor-grab items-center justify-center rounded-full border-2 border-white ' +
    'bg-sky-600 shadow-lg';
  el.dataset.testid = 'reach-site-pin';
  const dot = document.createElement('div');
  dot.className = 'h-2 w-2 rounded-full bg-white';
  el.appendChild(dot);
  return el;
}

function syncRaster(map: MlMap, raster: ReachRaster | null, opacity: number) {
  const src = map.getSource(REACH_SOURCE_ID) as ImageSource | undefined;
  if (!raster) {
    if (map.getLayer(LAYER_ID)) map.removeLayer(LAYER_ID);
    if (src) map.removeSource(REACH_SOURCE_ID);
    return;
  }
  if (src) {
    src.updateImage({ url: raster.url, coordinates: raster.corners });
  } else {
    map.addSource(REACH_SOURCE_ID, { type: 'image', url: raster.url, coordinates: raster.corners });
  }
  if (!map.getLayer(LAYER_ID)) {
    const before = BELOW_LAYER_IDS.find((id) => map.getLayer(id));
    map.addLayer(
      {
        id: LAYER_ID,
        type: 'raster',
        source: REACH_SOURCE_ID,
        paint: {
          'raster-opacity': opacity,
          'raster-fade-duration': 0,
          'raster-resampling': 'nearest',
        },
      },
      before
    );
  } else {
    map.setPaintProperty(LAYER_ID, 'raster-opacity', opacity);
  }
}

export function useReachMapLayer(mapRef: RefObject<MlMap | null>, opts: UseReachMapLayerOptions) {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const markerRef = useRef<MlMarker | null>(null);

  // Listeners for the tool's lifetime.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const onClick = (e: MapMouseEvent) => {
      if (map.getLayer(NODE_LAYER_ID)) {
        const hits = map.queryRenderedFeatures(e.point, { layers: [NODE_LAYER_ID] });
        if (hits.length > 0) return;
      }
      optsRef.current.onPick({ lat: e.lngLat.lat, lon: e.lngLat.lng });
    };
    // setStyle drops custom sources: add the raster again once the new style is in.
    const onStyle = () => {
      if (!map.isStyleLoaded() || map.getSource(REACH_SOURCE_ID)) return;
      try {
        syncRaster(map, optsRef.current.raster, optsRef.current.opacity);
      } catch {
        // Style still switching: the next styledata event tries again.
      }
    };
    map.on('click', onClick);
    map.on('styledata', onStyle);
    map.getCanvas().style.cursor = 'crosshair';
    return () => {
      map.off('click', onClick);
      map.off('styledata', onStyle);
      map.getCanvas().style.cursor = '';
      markerRef.current?.remove();
      markerRef.current = null;
      try {
        syncRaster(map, null, 1);
      } catch {
        // The map is going away.
      }
    };
  }, [mapRef]);

  const { raster, opacity, site } = opts;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    try {
      syncRaster(map, raster, opacity);
    } catch {
      // Style mid-switch: the styledata listener adds it.
    }
  }, [mapRef, raster, opacity]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!site) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    if (markerRef.current) {
      markerRef.current.setLngLat([site.lon, site.lat]);
      return;
    }
    const marker = new MlMarker({ element: pinElement(), draggable: true })
      .setLngLat([site.lon, site.lat])
      .addTo(map);
    marker.on('dragend', () => {
      const ll = marker.getLngLat();
      optsRef.current.onPick({ lat: ll.lat, lon: ll.lng });
    });
    markerRef.current = marker;
  }, [mapRef, site]);
}
