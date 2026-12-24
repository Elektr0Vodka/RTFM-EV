import { useEffect, useState } from 'react';
import type { Map as MlMap } from 'maplibre-gl';

/** The map's bearing and tilt, followed live, for the compass. */
export function useMapTurn(map: MlMap | null): { bearing: number; turned: boolean } {
  const [bearing, setBearing] = useState(0);
  const [pitch, setPitch] = useState(0);

  useEffect(() => {
    if (!map) return;
    const sync = () => {
      setBearing(map.getBearing?.() ?? 0);
      setPitch(map.getPitch?.() ?? 0);
    };
    sync();
    map.on('rotate', sync);
    map.on('pitch', sync);
    return () => {
      map.off('rotate', sync);
      map.off('pitch', sync);
    };
  }, [map]);

  return { bearing, turned: Math.abs(bearing) > 0.5 || pitch > 0.5 };
}
