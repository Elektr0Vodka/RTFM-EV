import { Suspense, lazy } from 'react';
import { useT } from '../../../../i18n';
import type { CardRenderProps, CardSettingsProps } from '../../cardTypes';
import { useSharedQuery } from '../../data/sharedQuery';
import { withManualLocation } from '../../../../utils/pathUtils';
import { CONTACTS_KEY, RADIO_CONFIG_KEY, fetchAllContacts, fetchRadioConfig } from './appData';
import { CardEmpty, CardError, CardLoading } from './CardState';
import { NodePicker } from '../../NodePicker';
import { findNode, parseNodeRef, type NodeRef } from './nodeRef';
import { SettingSelect } from './SettingSelect';
import { UnknownNodeNotice } from './UnknownNodeNotice';

const MapCardMap = lazy(() => import('./MapCardMap'));

export type MapTarget = 'own' | 'node';

export interface MapConfig {
  target: MapTarget;
  node: NodeRef | null;
  zoom: number;
}

export const MAP_ZOOM_MIN = 3;
export const MAP_ZOOM_MAX = 16;
const DEFAULT_ZOOM = 11;

export function parseMapConfig(v: unknown): MapConfig {
  const raw = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
  const zoom =
    typeof raw.zoom === 'number' && Number.isFinite(raw.zoom)
      ? Math.min(MAP_ZOOM_MAX, Math.max(MAP_ZOOM_MIN, Math.round(raw.zoom)))
      : DEFAULT_ZOOM;
  return { target: raw.target === 'node' ? 'node' : 'own', node: parseNodeRef(raw.node), zoom };
}

/** A usable position: both numbers set and not the "no fix" 0,0. */
function located(lat: number | null | undefined, lon: number | null | undefined) {
  return typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    !(lat === 0 && lon === 0)
    ? { lat, lon }
    : null;
}

function MapOrEmpty({
  pos,
  zoom,
  name,
}: {
  pos: { lat: number; lon: number } | null;
  zoom: number;
  name: string;
}) {
  const t = useT();
  if (!pos) return <CardEmpty text={t('dashboards_app_map_no_location', { name })} />;
  return (
    <Suspense fallback={<CardLoading />}>
      <MapCardMap
        key={`${pos.lat},${pos.lon},${zoom}`}
        lat={pos.lat}
        lon={pos.lon}
        zoom={zoom}
        label={t('dashboards_app_map_label', { name })}
      />
    </Suspense>
  );
}

function OwnMap({ zoom }: { zoom: number }) {
  const t = useT();
  const { data, error, loading } = useSharedQuery(RADIO_CONFIG_KEY, fetchRadioConfig);
  if (loading) return <CardLoading />;
  if (error && !data) return <CardError />;
  return (
    <MapOrEmpty
      pos={located(data?.lat, data?.lon)}
      zoom={zoom}
      name={data?.name || t('dashboards_app_map_own')}
    />
  );
}

function NodeMap({ node, zoom, editing }: { node: NodeRef; zoom: number; editing: boolean }) {
  const { data, error, loading } = useSharedQuery(CONTACTS_KEY, fetchAllContacts);
  if (loading) return <CardLoading />;
  if (error && !data) return <CardError />;
  const stored = findNode(data, node.public_key);
  if (!stored) return <UnknownNodeNotice hint={node.name_hint} editing={editing} />;
  const contact = withManualLocation(stored);
  return (
    <MapOrEmpty
      pos={located(contact.lat, contact.lon)}
      zoom={zoom}
      name={contact.name || node.name_hint || contact.public_key.slice(0, 8)}
    />
  );
}

/** A small map on the own radio or one node. Read-only; nothing is sent. */
export function MapCard({ card, editing }: CardRenderProps<MapConfig>) {
  const t = useT();
  const config = parseMapConfig(card.config);
  if (config.target === 'own') return <OwnMap zoom={config.zoom} />;
  if (!config.node) return <CardEmpty text={t('dashboards_app_pick_node')} />;
  return <NodeMap node={config.node} zoom={config.zoom} editing={editing} />;
}

export function MapSettings({ config, onChange }: CardSettingsProps<MapConfig>) {
  const t = useT();
  const c = parseMapConfig(config);
  const contacts = useSharedQuery(c.target === 'node' ? CONTACTS_KEY : null, fetchAllContacts);
  const withLocation = contacts.data
    ?.map((x) => withManualLocation(x))
    .filter((x) => located(x.lat, x.lon));
  return (
    <div className="space-y-3">
      <SettingSelect
        label={t('dashboards_app_map_target_label')}
        value={c.target}
        options={[
          { value: 'own', label: t('dashboards_app_map_own') },
          { value: 'node', label: t('dashboards_app_map_node') },
        ]}
        onChange={(target) => onChange({ ...c, target })}
      />
      {c.target === 'node' && (
        <NodePicker
          nodes={withLocation}
          error={Boolean(contacts.error)}
          value={c.node?.public_key ?? null}
          onChange={(n) =>
            onChange({ ...c, node: { public_key: n.public_key, name_hint: n.name ?? '' } })
          }
        />
      )}
      <SettingSelect
        label={t('dashboards_app_map_zoom_label')}
        value={String(c.zoom)}
        options={Array.from({ length: MAP_ZOOM_MAX - MAP_ZOOM_MIN + 1 }, (_, i) => {
          const z = String(MAP_ZOOM_MIN + i);
          return { value: z, label: z };
        })}
        onChange={(z) => onChange({ ...c, zoom: Number(z) })}
      />
    </div>
  );
}
