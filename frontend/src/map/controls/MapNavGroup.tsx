import { useEffect, useState } from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import { Compass, Home, Minus, Plus, Rotate3d } from 'lucide-react';
import { useT } from '../../i18n';
import { MapControlButton, MapControlGroup } from '../../components/ui/map-control';

export interface MapNavGroupProps {
  map: MlMap | null;
  /** 3D view (tilt and rotate; buildings follow it from zoom 12). */
  tilt3D?: boolean;
  onToggleTilt?: (on: boolean) => void;
  /** 3D view is on but buildings are not drawn at this zoom. */
  buildingsBelowZoom?: boolean;
  /** Fly to the map's start view. */
  onHome?: () => void;
  /** Leave out zoom in/out (touch screens pinch to zoom; saves height on a phone). */
  hideZoom?: boolean;
  /** Replaces the compass's reset of north and tilt, with its own name
   *  (Wardrive keeps its 3D tilt and only turns north). */
  resetNorth?: { label: string; onReset: () => void };
  className?: string;
}

/** Zoom, compass (reset north and tilt), 3D view and Home, as one group. */
export function MapNavGroup({
  map,
  tilt3D = false,
  onToggleTilt,
  buildingsBelowZoom = false,
  onHome,
  hideZoom = false,
  resetNorth,
  className,
}: MapNavGroupProps) {
  const t = useT();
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

  const turned = Math.abs(bearing) > 0.5 || pitch > 0.5;
  return (
    <MapControlGroup label={t('map_nav_group')} variant="attached" className={className}>
      {!hideZoom && (
        <>
          <MapControlButton label={t('map_zoom_in')} size="sm" onClick={() => map?.zoomIn()}>
            <Plus size={16} aria-hidden />
          </MapControlButton>
          <MapControlButton label={t('map_zoom_out')} size="sm" onClick={() => map?.zoomOut()}>
            <Minus size={16} aria-hidden />
          </MapControlButton>
        </>
      )}
      <MapControlButton
        label={resetNorth?.label ?? t('map_reset_north')}
        size="sm"
        dimmed={!turned}
        onClick={() => (resetNorth ? resetNorth.onReset() : map?.resetNorthPitch())}
      >
        <Compass
          size={16}
          aria-hidden
          // The needle points north: turn it against the map's bearing.
          style={{ transform: `rotate(${-bearing - 45}deg)` }}
        />
      </MapControlButton>
      {onToggleTilt && (
        <MapControlButton
          label={tilt3D && buildingsBelowZoom ? t('map_3d_view_zoom_hint') : t('map_3d_view')}
          size="sm"
          pressed={tilt3D}
          onClick={() => onToggleTilt(!tilt3D)}
        >
          <Rotate3d size={16} aria-hidden />
        </MapControlButton>
      )}
      {onHome && (
        <MapControlButton label={t('map_home')} size="sm" onClick={onHome}>
          <Home size={16} aria-hidden />
        </MapControlButton>
      )}
    </MapControlGroup>
  );
}
