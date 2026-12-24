import { useState, type ReactNode } from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import { Compass, Home, Maximize, Minimize, Minus, Plus, Rotate3d, Share2 } from 'lucide-react';
import { useT } from '../../i18n';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu';
import { MapControlButton } from '../../components/ui/map-control';
import { useMapTurn } from './useMapTurn';
import type { MapToolItem } from './MapToolsMenu';

export interface MapButtonsProps {
  map: MlMap | null;
  /** Actions of the share menu (Copy map link, Export GPX). */
  shareItems: MapToolItem[];
  zoom?: boolean;
  tilt3D?: boolean;
  onToggleTilt?: (on: boolean) => void;
  buildingsBelowZoom?: boolean;
  onHome?: () => void;
  fullscreen?: boolean;
  onToggleFullscreen?: () => void;
}

function ShareMenu({ items }: { items: MapToolItem[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (items.length === 0) return null;
  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <MapControlButton label={t('map_share')} size="square" expanded={open}>
          <Share2 size={18} aria-hidden />
        </MapControlButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        aria-label={t('map_share')}
        className="pointer-events-auto right-full top-0 mr-2 w-48"
      >
        {items.map((item) => (
          <DropdownMenuItem
            key={item.id}
            className="text-sm pointer-coarse:min-h-11"
            onClick={item.onSelect}
          >
            <span aria-hidden className="flex w-4 justify-center text-muted-foreground">
              {item.icon}
            </span>
            {item.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The square buttons at the bottom right of the map. On a short map they
 *  continue in a second column to the left. */
export function MapButtons({
  map,
  shareItems,
  zoom = false,
  tilt3D = false,
  onToggleTilt,
  buildingsBelowZoom = false,
  onHome,
  fullscreen = false,
  onToggleFullscreen,
}: MapButtonsProps) {
  const t = useT();
  const { bearing, turned } = useMapTurn(map);
  const button = (label: string, icon: ReactNode, onClick: () => void, className?: string) => (
    <MapControlButton label={label} size="square" className={className} onClick={onClick}>
      {icon}
    </MapControlButton>
  );
  return (
    <div
      role="group"
      aria-label={t('map_nav_group')}
      data-slot="map-buttons"
      data-testid="map-buttons"
      className="grid h-full grid-flow-col content-end gap-2"
    >
      <ShareMenu items={shareItems} />
      {turned && (
        <MapControlButton
          label={t('map_reset_north')}
          size="square"
          onClick={(e) => {
            // The button goes away once the map is level: keep the focus here.
            (e.currentTarget.nextElementSibling as HTMLElement | null)?.focus();
            map?.resetNorthPitch();
          }}
        >
          <Compass size={18} aria-hidden style={{ transform: `rotate(${-bearing - 45}deg)` }} />
        </MapControlButton>
      )}
      {onToggleTilt && (
        <MapControlButton
          label={tilt3D && buildingsBelowZoom ? t('map_3d_view_zoom_hint') : t('map_3d_view')}
          size="square"
          pressed={tilt3D}
          onClick={() => onToggleTilt(!tilt3D)}
        >
          <Rotate3d size={18} aria-hidden />
        </MapControlButton>
      )}
      {onHome && button(t('map_home'), <Home size={18} aria-hidden />, onHome)}
      {onToggleFullscreen &&
        button(
          fullscreen ? t('map_fullscreen_exit') : t('map_fullscreen_enter'),
          fullscreen ? <Minimize size={18} aria-hidden /> : <Maximize size={18} aria-hidden />,
          onToggleFullscreen
        )}
      {/* Touch screens pinch to zoom. */}
      {zoom && (
        <>
          {button(
            t('map_zoom_in'),
            <Plus size={18} aria-hidden />,
            () => map?.zoomIn(),
            'pointer-coarse:hidden'
          )}
          {button(
            t('map_zoom_out'),
            <Minus size={18} aria-hidden />,
            () => map?.zoomOut(),
            'pointer-coarse:hidden'
          )}
        </>
      )}
    </div>
  );
}
