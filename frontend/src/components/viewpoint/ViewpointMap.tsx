/**
 * The Node Map while the viewpoint is an observer or Merged: the nodes those sources
 * heard and the links in what they reported. Its own component, not the Node Map with
 * other data, because that one can share, export and message what it shows.
 *
 * Map pictures and letters come from outside servers, which see which part of the world
 * is asked for. So the map never moves to a node by itself: it opens where the Node Map
 * would, from the user's own settings, and only the user moves it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as MlMap } from 'maplibre-gl';
import { Map as MapIcon, X } from 'lucide-react';

import { useT } from '../../i18n';
import { cn } from '../../lib/utils';
import { MapSurface } from '../../map/MapSurface';
import type { FabConfig } from '../../map/controls/MapControls';
import { readLastView, resolveHomeView, type MapHomeSettings } from '../../map/homeView';
import { NODE_RECENCY_COLORS } from '../../map/layers/nodesLayer';
import {
  VIEWPOINT_EXTRA_COLOR,
  VIEWPOINT_LINKS,
  VIEWPOINT_NODES,
  drawViewpoint,
} from '../../map/layers/viewpointLayer';
import { setViewpointWalk, useViewpoint } from '../../stores/viewpointStore';
import type { Contact, RadioConfig } from '../../types';
import { contactTypeLabel } from '../../utils/contactTypeLabel';
import { errorText } from '../../utils/localizedError';
import { formatTime } from '../../utils/messageParser';
import { isPlaced, type PlacedNode } from '../../utils/viewpointMesh';
import { Button } from '../ui/button';
import { Checkbox } from '../ui/checkbox';
import { PageBody, PageHeader, PageShell } from '../ui/page';
import { AddNodeButton } from './AddNodeButton';
import { ViewpointLinkDetail } from './ViewpointLinkDetail';
import { useViewpointLinks, useViewpointNodes } from './useViewpointMesh';
import { ViewpointHeardWithin } from './ViewpointHeardWithin';
import { linkFeatures, nodeFeatures } from './viewpointMapData';
import { useHeardWithin } from './viewpointRanges';
import { ViewpointReports } from './ViewpointReports';

const FABS: FabConfig = { layers: true, nav: true };
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

type Picked = { node: string } | { a: string; b: string } | null;

export interface ViewpointMapProps {
  contacts: Contact[];
  config: RadioConfig | null;
  home: MapHomeSettings;
  /** Opens Link walk; the node is in the viewpoint store. */
  onOpenLinkWalk: () => void;
}

export function ViewpointMap({ contacts, config, home, onOpenLinkWalk }: ViewpointMapProps) {
  const t = useT();
  const { ownRadio, observers } = useViewpoint();
  const within = useHeardWithin();
  const { nodes, resolve, ours, loaded, error, more, filling } = useViewpointNodes(
    contacts,
    config
  );
  const found = useViewpointLinks(within.hours, resolve);
  const [showLinks, setShowLinks] = useState(true);
  const [picked, setPicked] = useState<Picked>(null);
  /** The link whose page is over the map; only here, never in the address. */
  const [opened, setOpened] = useState<{ a: string; b: string } | null>(null);
  const [tone, setTone] = useState<'light' | 'dark'>('dark');
  const mapRef = useRef<MlMap | null>(null);

  const { heard, placed, features } = useMemo(() => {
    const now = Math.floor(Date.now() / 1000);
    const heard = nodes.filter((node) => node.heard_at >= now - within.hours * 3600);
    const placed = new Map<string, PlacedNode>(
      heard.filter(isPlaced).map((node) => [node.node_key, node])
    );
    return { heard, placed, features: nodeFeatures([...placed.values()], now, ownRadio) };
  }, [nodes, within.hours, ownRadio]);
  const lines = useMemo(
    () => (showLinks ? linkFeatures(found.links, placed, ownRadio) : EMPTY),
    [showLinks, found.links, placed, ownRadio]
  );

  // The camera at the start: our own settings, else our own position. Never a LAN node.
  const [start] = useState(() => {
    const view = resolveHomeView(home, readLastView());
    if (view) return view;
    const { lat, lon } = config ?? {};
    return lat != null && lon != null && !(lat === 0 && lon === 0)
      ? { center: [lon, lat] as [number, number], zoom: 9 }
      : null;
  });

  const draw = useCallback(
    (map: MlMap) => drawViewpoint(map, features, lines, tone),
    [features, lines, tone]
  );
  const drawRef = useRef(draw);
  useEffect(() => {
    drawRef.current = draw;
    if (mapRef.current) draw(mapRef.current);
  }, [draw]);

  // The map is gone with this component; nothing draws on it after that.
  useEffect(
    () => () => {
      mapRef.current = null;
    },
    []
  );
  const onReady = useCallback((map: MlMap) => {
    mapRef.current = map;
    drawRef.current(map);
    map.on('click', ({ point: { x, y } }) => {
      // A finger-sized area; a node goes before the link under it.
      const hit = (layer: string) =>
        map.queryRenderedFeatures(
          [
            [x - 8, y - 8],
            [x + 8, y + 8],
          ],
          { layers: [layer] }
        )[0];
      const node = hit(VIEWPOINT_NODES);
      const link = node ? undefined : hit(VIEWPOINT_LINKS);
      if (node) setPicked({ node: String(node.properties.id) });
      else if (link) setPicked({ a: String(link.properties.a), b: String(link.properties.b) });
      else setPicked(null);
    });
    for (const layer of [VIEWPOINT_NODES, VIEWPOINT_LINKS]) {
      map.on('mouseenter', layer, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layer, () => {
        map.getCanvas().style.cursor = '';
      });
    }
  }, []);
  const onBasemapReapply = useCallback(() => {
    if (mapRef.current) drawRef.current(mapRef.current);
  }, []);

  const nameOf = (key: string) =>
    nodes.find((node) => node.node_key === key)?.name ??
    observers.find(({ public_key }) => public_key === key)?.name ??
    key.slice(0, 12);
  const node = picked && 'node' in picked ? placed.get(picked.node) : undefined;
  const link =
    picked && 'a' in picked
      ? found.links.find(({ a, b }) => a === picked.a && b === picked.b)
      : undefined;
  const failed = error ?? found.error;

  return (
    <PageShell>
      <PageHeader icon={MapIcon} title={t('nav_node_map')} />
      <PageBody padded={false} scroll={false} className="relative flex flex-col overflow-hidden">
        {opened && (
          <div className="absolute inset-0 z-20 overflow-y-auto p-4">
            <ViewpointLinkDetail
              {...opened}
              contacts={contacts}
              config={config}
              onBack={() => setOpened(null)}
            />
          </div>
        )}
        {/* Hidden, not gone, under the page of a link: the map stays where it was. */}
        <div className={cn('space-y-1 border-b border-border px-3 py-2', opened && 'invisible')}>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <ViewpointHeardWithin within={within} />
            <label className="flex items-center gap-1.5 text-sm">
              <Checkbox size="sm" checked={showLinks} onCheckedChange={setShowLinks} />
              {t('viewpoint_map_links')}
            </label>
            <span className="text-xs text-muted-foreground" data-testid="viewpoint-map-counts">
              {t('viewpoint_map_counts', { count: heard.length, placed: placed.size })}
              {showLinks && ` · ${t('viewpoint_map_link_count', { count: lines.features.length })}`}
            </span>
          </div>
          <ul className="flex flex-wrap gap-x-3 gap-y-1 text-tiny text-muted-foreground">
            {(
              [
                ['recent', 'viewpoint_map_hour'],
                ['today', 'viewpoint_map_day'],
                ['stale', 'viewpoint_map_three_days'],
                ['old', 'viewpoint_map_older'],
              ] as const
            ).map(([tier, label]) => (
              <li key={tier} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: NODE_RECENCY_COLORS[tier] }}
                />
                {t(label)}
              </li>
            ))}
            {ownRadio && (
              <li className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="h-2.5 w-2.5 rounded-full border-2"
                  style={{ borderColor: VIEWPOINT_EXTRA_COLOR }}
                />
                {t('viewpoint_map_extra')}
              </li>
            )}
          </ul>
          {failed != null && (
            <p className="text-xs text-destructive" role="alert">
              {errorText(failed, t)}
            </p>
          )}
          {!loaded && failed == null && (
            <p className="text-xs text-muted-foreground">{t('common_loading')}</p>
          )}
          {filling && (
            <p className="text-xs text-muted-foreground" role="status">
              {t('viewpoint_mesh_filling')}
            </p>
          )}
          {(more || found.more) && (
            <p className="text-xs text-muted-foreground" role="status">
              {t('viewpoint_mesh_more')}
            </p>
          )}
          {showLinks && found.unknown > 0 && (
            <p className="text-xs text-muted-foreground">
              {t('viewpoint_map_unknown', { count: found.unknown })}
            </p>
          )}
        </div>
        <div className={cn('relative min-h-0 flex-1', opened && 'invisible')}>
          <MapSurface
            fabs={FABS}
            initialCenter={start?.center}
            initialZoom={start?.zoom}
            onReady={onReady}
            onBasemapReapply={onBasemapReapply}
            onBasemapTone={setTone}
          />
          {(node || link) && (
            <section
              aria-label={t('viewpoint_map_details')}
              className="absolute inset-x-3 bottom-8 z-10 max-h-[60%] space-y-1.5 overflow-y-auto rounded-md border border-border bg-popover p-3 text-sm text-popover-foreground shadow-md sm:right-auto sm:w-80"
            >
              <div className="flex items-start gap-2">
                <h3 className="min-w-0 flex-1 break-words font-semibold">
                  {node ? nameOf(node.node_key) : `${nameOf(link!.a)} - ${nameOf(link!.b)}`}
                </h3>
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  aria-label={t('common_close')}
                  onClick={() => setPicked(null)}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
              {node && (
                <>
                  <p className="text-xs text-muted-foreground">
                    {contactTypeLabel(node.role, t)} ·{' '}
                    <span className="font-mono">{node.node_key.slice(0, 12)}</span> ·{' '}
                    {formatTime(node.heard_at)}
                  </p>
                  <ViewpointReports node={node} />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => {
                        setViewpointWalk(node.node_key);
                        onOpenLinkWalk();
                      }}
                    >
                      {t('viewpoint_show_links')}
                    </Button>
                    <AddNodeButton node={node} ours={ours} />
                  </div>
                </>
              )}
              {link && (
                <p className="text-xs text-muted-foreground">
                  {[
                    link.snr !== null && t('viewpoint_snr', { value: link.snr.toFixed(1) }),
                    formatTime(link.heard_at),
                    t('viewpoint_link_from', {
                      names: [
                        ...(link.own ? [t('viewpoint_own')] : []),
                        ...link.observers.map(nameOfObserver),
                      ].join(', '),
                    }),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
              {link && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setOpened({ a: link.a, b: link.b })}
                >
                  {t('viewpoint_link_open')}
                </Button>
              )}
            </section>
          )}
        </div>
      </PageBody>
    </PageShell>
  );

  function nameOfObserver(key: string): string {
    return observers.find(({ public_key }) => public_key === key)?.name ?? key.slice(0, 12);
  }
}
