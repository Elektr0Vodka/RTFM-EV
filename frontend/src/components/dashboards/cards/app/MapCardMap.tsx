import { useCallback, useEffect, useRef } from 'react';
import { Marker as MlMarker, type Map as MlMap } from 'maplibre-gl';
import { MiniMap } from '../../../../map/MiniMap';

/**
 * The map inside the map card: one marker on a MiniMap, filling the card.
 * Loaded lazily so a dashboard without a map card never loads MapLibre.
 */
export default function MapCardMap({
  lat,
  lon,
  zoom,
  label,
}: {
  lat: number;
  lon: number;
  zoom: number;
  label: string;
}) {
  const mapRef = useRef<MlMap | null>(null);
  const markerRef = useRef<MlMarker | null>(null);

  const addMarker = useCallback(
    (map: MlMap) => {
      markerRef.current?.remove();
      markerRef.current = new MlMarker({ color: '#3b82f6' }).setLngLat([lon, lat]).addTo(map);
    },
    [lat, lon]
  );
  const onReady = useCallback(
    (map: MlMap) => {
      mapRef.current = map;
      addMarker(map);
    },
    [addMarker]
  );
  useEffect(
    () => () => {
      markerRef.current?.remove();
      markerRef.current = null;
    },
    []
  );

  return (
    <div className="h-full min-h-24 overflow-hidden rounded" role="img" aria-label={label}>
      {/* No Layers button: a control inside role="img" is hidden from screen
          readers, and the card is too small for it. */}
      <MiniMap
        fabs={{}}
        center={[lon, lat]}
        zoom={zoom}
        onReady={onReady}
        onBasemapReapply={() => {
          if (mapRef.current) addMarker(mapRef.current);
        }}
      />
    </div>
  );
}
