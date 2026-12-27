import type { ReactNode } from 'react';
import { useT } from '../../../i18n';
import { UNKNOWN_TYPE } from '../../layers/nodeRoleColors';
import { NODE_RECENCY_COLORS, NODE_TYPE_STROKE, type RecencyTier } from '../../layers/nodesLayer';
import { LINK_LINE_COLOR } from '../../layers/linksLayer';
import { TELEMETRY_BATTERY_COLORS } from '../../layers/telemetryLayer';
import { HIGH_CONFIDENCE_COLOR, LOW_CONFIDENCE_COLOR } from '../../layers/guessedLocationsLayer';
import { SHARED_LOCATION_FILL, SHARED_LOCATION_POI_FILL } from '../../layers/sharedLocationsLayer';
import { TEAM_BEACON_FILL, TEAM_WAYPOINT_FILL } from '../../layers/teamBeaconsLayer';
import {
  TRACKER_DEFAULT_FILL,
  TRACKER_MESHCORENG_FILL,
  TRACKER_OBJECT_FILL,
  TRACKER_SAR_FILL,
} from '../../layers/trackersLayer';
import { EXTERNAL_FILL, EXTERNAL_STROKE } from '../../layers/externalNodesLayer';
import {
  ANTENNA_433_FILL,
  ANTENNA_868_FILL,
  ANTENNA_AMATEUR_STROKE,
} from '../../layers/antennaRegisterLayer';
import {
  CONTACT_TYPE_CLIENT,
  CONTACT_TYPE_REPEATER,
  CONTACT_TYPE_ROOM,
  CONTACT_TYPE_SENSOR,
} from '../../../types';
import type { PacketMarkColors } from '../../../utils/packetMarkColors';
import { PacketLegend } from './PacketLegend';

function Dot({ color, ring }: { color: string; ring?: string }) {
  return (
    <span
      aria-hidden
      className="inline-block h-3 w-3 rounded-full"
      style={{ backgroundColor: color, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }}
    />
  );
}

function Row({ color, ring, label }: { color: string; ring?: string; label: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground">
      <Dot color={color} ring={ring} />
      <span>{label}</span>
    </div>
  );
}

/** A hollow ring: guessed locations and relay rings are drawn as outlines. */
function RingRow({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground">
      <span
        aria-hidden
        className="inline-block h-3 w-3 rounded-full"
        style={{ border: `2px solid ${color}` }}
      />
      <span>{label}</span>
    </div>
  );
}

function LineRow({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-2 py-0.5 text-xs text-muted-foreground">
      <span aria-hidden className="inline-block h-0.5 w-6" style={{ backgroundColor: color }} />
      <span>{label}</span>
    </div>
  );
}

/** Which layers are on, so the legend explains only what the map draws. */
export interface MapLegendLayers {
  links?: boolean;
  telemetry?: boolean;
  relaySignal?: boolean;
  guessedLocations?: boolean;
  sharedLocations?: boolean;
  beacons?: boolean;
  trackers?: boolean;
  external?: boolean;
  /** The band shown, or false when the antenna layer is off. */
  antennas?: '868' | '433' | false;
  /** Colour for a good SNR on the relay rings (colourblind-aware). */
  signalGood?: string;
}

/** Node types (ring) and recency (fill). */
function NodeRows({
  roleColors,
  recencyColors,
}: {
  roleColors: Record<number, string>;
  recencyColors: Record<RecencyTier, string>;
}) {
  const t = useT();
  const typeRows = [
    { type: CONTACT_TYPE_CLIENT, label: t('map_type_client') },
    { type: CONTACT_TYPE_REPEATER, label: t('map_type_repeater') },
    { type: CONTACT_TYPE_ROOM, label: t('map_type_room') },
    { type: CONTACT_TYPE_SENSOR, label: t('map_type_sensor') },
    // Only a set with its own colour for unknown nodes (MCEU) gets the row.
    ...(roleColors[UNKNOWN_TYPE] ? [{ type: UNKNOWN_TYPE, label: t('common_unknown') }] : []),
  ];
  const recencyRows: { tier: RecencyTier; label: string }[] = [
    { tier: 'recent', label: t('map_lt_1h') },
    { tier: 'today', label: t('map_lt_1d') },
    { tier: 'stale', label: t('map_lt_3d') },
    { tier: 'old', label: t('map_recency_older') },
  ];
  return (
    <>
      <div role="group" aria-label={t('map_node_type_legend_aria')}>
        <div className="mb-1 text-tiny font-semibold uppercase tracking-wide text-muted-foreground">
          {t('map_legend_node_types')}
        </div>
        {typeRows.map((r) => (
          <Row
            key={r.type}
            color="#64748b"
            ring={roleColors[r.type] ?? NODE_TYPE_STROKE[r.type]}
            label={r.label}
          />
        ))}
      </div>
      <div role="group" aria-label={t('map_recency_legend_aria')}>
        <div className="mb-1 text-tiny font-semibold uppercase tracking-wide text-muted-foreground">
          {t('map_legend_recency')}
        </div>
        {recencyRows.map((r) => (
          <Row key={r.tier} color={recencyColors[r.tier]} label={r.label} />
        ))}
      </div>
    </>
  );
}

/** Node-type and recency legend for the map. Optional extra content (e.g. a
 *  packet-type legend) can be appended by the caller. Type-ring colours come
 *  from `roleColors` so the legend stays in sync with the node-colour picker;
 *  defaults to NODE_TYPE_STROKE when unset. */
export function MapLegend({
  extra,
  roleColors = NODE_TYPE_STROKE,
  recencyColors = NODE_RECENCY_COLORS,
  layers,
}: {
  extra?: ReactNode;
  layers?: MapLegendLayers;
  roleColors?: Record<number, string>;
  /** Fill per recency tier (the colourblind palette when a mode is on). */
  recencyColors?: Record<RecencyTier, string>;
}) {
  return (
    <div className="space-y-3">
      <NodeRows roleColors={roleColors} recencyColors={recencyColors} />
      {extra}
      {layers && <LayerRows layers={layers} />}
    </div>
  );
}

/** Layer id (MapLayerRow) to its flag in the legend. */
const LAYER_FLAGS: Readonly<Record<string, keyof Omit<MapLegendLayers, 'signalGood'>>> = {
  links: 'links',
  telemetry: 'telemetry',
  'relay-signal': 'relaySignal',
  'guessed-locations': 'guessedLocations',
  'shared-locations': 'sharedLocations',
  beacons: 'beacons',
  trackers: 'trackers',
  external: 'external',
  'antenna-register': 'antennas',
};

/** The legend of some layers only, for a layer's own card. `nodes` stands for
 *  the nodes themselves, `packets` for the live packets. */
export function MapLayerLegend({
  layers,
  roleColors,
  recencyColors,
  packetColors,
  signalColors,
  antennaBand,
}: {
  layers: readonly string[];
  roleColors: Record<number, string>;
  recencyColors: Record<RecencyTier, string>;
  packetColors: PacketMarkColors;
  signalColors: { bad: string; mid: string; good: string };
  antennaBand: '868' | '433';
}) {
  const t = useT();
  const flags: MapLegendLayers = { signalGood: signalColors.good };
  for (const id of layers) {
    const flag = LAYER_FLAGS[id];
    if (flag === 'antennas') flags.antennas = antennaBand;
    else if (flag) flags[flag] = true;
  }
  return (
    <div className="space-y-3">
      {layers.includes('nodes') && (
        <NodeRows roleColors={roleColors} recencyColors={recencyColors} />
      )}
      {layers.includes('packets') && (
        <PacketLegend typeColors={packetColors} signalColors={signalColors} />
      )}
      <LayerRows layers={flags} title={t('map_legend')} />
    </div>
  );
}

function LayerRows({ layers, title }: { layers: MapLegendLayers; title?: string }) {
  const t = useT();
  const rows: ReactNode[] = [];
  if (layers.links)
    rows.push(<LineRow key="links" color={LINK_LINE_COLOR} label={t('map_legend_link_line')} />);
  if (layers.telemetry) {
    rows.push(
      <Row
        key="bat-good"
        color={TELEMETRY_BATTERY_COLORS.good}
        label={t('map_legend_battery_good')}
      />,
      <Row
        key="bat-half"
        color={TELEMETRY_BATTERY_COLORS.half}
        label={t('map_legend_battery_half')}
      />,
      <Row key="bat-low" color={TELEMETRY_BATTERY_COLORS.low} label={t('map_legend_battery_low')} />
    );
  }
  if (layers.relaySignal && layers.signalGood) {
    rows.push(<RingRow key="relay" color={layers.signalGood} label={t('map_legend_relay_ring')} />);
  }
  if (layers.guessedLocations) {
    rows.push(
      <RingRow
        key="guess-high"
        color={HIGH_CONFIDENCE_COLOR}
        label={t('map_legend_guessed_high')}
      />,
      <RingRow key="guess-low" color={LOW_CONFIDENCE_COLOR} label={t('map_legend_guessed_low')} />
    );
  }
  if (layers.sharedLocations) {
    rows.push(
      <Row key="shared" color={SHARED_LOCATION_FILL} label={t('map_legend_shared_location')} />,
      <Row key="shared-poi" color={SHARED_LOCATION_POI_FILL} label={t('map_legend_shared_place')} />
    );
  }
  if (layers.beacons) {
    rows.push(
      <Row key="beacon" color={TEAM_BEACON_FILL} label={t('map_legend_team_beacon')} />,
      <Row key="waypoint" color={TEAM_WAYPOINT_FILL} label={t('map_legend_team_waypoint')} />
    );
  }
  if (layers.trackers) {
    rows.push(
      <Row key="atak" color={TRACKER_DEFAULT_FILL} label={t('map_legend_tracker_atak')} />,
      <Row key="sar" color={TRACKER_SAR_FILL} label={t('map_legend_tracker_sar')} />,
      <Row key="ng" color={TRACKER_MESHCORENG_FILL} label={t('map_legend_tracker_ng')} />,
      <RingRow
        key="ng-keyless"
        color={TRACKER_MESHCORENG_FILL}
        label={t('map_legend_tracker_ng_keyless')}
      />,
      <Row key="object" color={TRACKER_OBJECT_FILL} label={t('map_legend_tracker_object')} />
    );
  }
  if (layers.external) {
    rows.push(
      <Row
        key="external"
        color={EXTERNAL_FILL}
        ring={EXTERNAL_STROKE}
        label={t('map_external_nodes_label')}
      />
    );
  }
  if (layers.antennas === '868') {
    rows.push(<Row key="ant-868" color={ANTENNA_868_FILL} label={t('map_legend_antenna_868')} />);
  } else if (layers.antennas === '433') {
    rows.push(
      <Row key="ant-433" color={ANTENNA_433_FILL} label={t('map_legend_antenna_433')} />,
      <RingRow
        key="ant-ham"
        color={ANTENNA_AMATEUR_STROKE}
        label={t('map_legend_antenna_amateur')}
      />
    );
  }
  if (rows.length === 0) return null;
  const heading = title ?? t('map_legend_layers');
  return (
    <div role="group" aria-label={heading}>
      <div className="mb-1 text-tiny font-semibold uppercase tracking-wide text-muted-foreground">
        {heading}
      </div>
      {rows}
    </div>
  );
}
