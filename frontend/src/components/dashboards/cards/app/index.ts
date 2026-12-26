import { defineCard, type CardDefinition } from '../../cardTypes';
import {
  ChannelFeedCard,
  ChannelFeedSettings,
  exportChannelFeedConfig,
  parseChannelFeedConfig,
  type ChannelFeedConfig,
} from './ChannelFeedCard';
import { MapCard, MapSettings, parseMapConfig, type MapConfig } from './MapCard';
import {
  RecentEventsCard,
  RecentEventsSettings,
  parseRecentEventsConfig,
  type RecentEventsConfig,
} from './RecentEventsCard';
import {
  MeshFilterTrendCard,
  MeshFilterTrendSettings,
  parseFilterTrendConfig,
  type FilterTrendConfig,
} from './MeshFilterTrendCard';
import {
  MeshPacketTypesCard,
  MeshPacketTypesSettings,
  parsePacketTypesConfig,
  type PacketTypesConfig,
} from './MeshPacketTypesCard';
import {
  MeshRequestsCard,
  MeshRequestsSettings,
  parseRequestsConfig,
  type RequestsConfig,
} from './MeshRequestsCard';
import {
  NodeWatchCard,
  NodeWatchCardSettings,
  parseNodeWatchConfig,
  type NodeWatchConfig,
} from './NodeWatchCard';
import {
  SnmpLatestCard,
  SnmpLatestSettings,
  parseSnmpLatestConfig,
  type SnmpLatestConfig,
} from './SnmpLatestCard';

const CHART_SIZE = { w: 6, h: 5 };
const CHART_MIN = { w: 3, h: 4 };

// App cards: views from elsewhere in the app (Mesh Health, SNMP, map, channel
// feed, Node watch). All read-only; data goes through useSharedQuery.
export const CARDS: CardDefinition[] = [
  defineCard<PacketTypesConfig>({
    type: 'app.mesh_packet_types',
    family: 'app',
    titleKey: 'dashboards_card_mesh_packet_types_title',
    descriptionKey: 'dashboards_card_mesh_packet_types_desc',
    defaultSize: CHART_SIZE,
    minSize: CHART_MIN,
    defaultConfig: () => parsePacketTypesConfig({}),
    Render: MeshPacketTypesCard,
    Settings: MeshPacketTypesSettings,
    marks: true,
  }),
  defineCard<RequestsConfig>({
    type: 'app.mesh_requests',
    family: 'app',
    titleKey: 'dashboards_card_mesh_requests_title',
    descriptionKey: 'dashboards_card_mesh_requests_desc',
    defaultSize: CHART_SIZE,
    minSize: CHART_MIN,
    defaultConfig: () => parseRequestsConfig({}),
    Render: MeshRequestsCard,
    Settings: MeshRequestsSettings,
    marks: true,
  }),
  defineCard<FilterTrendConfig>({
    type: 'app.mesh_filter_trend',
    family: 'app',
    titleKey: 'dashboards_card_mesh_filter_trend_title',
    descriptionKey: 'dashboards_card_mesh_filter_trend_desc',
    defaultSize: CHART_SIZE,
    minSize: CHART_MIN,
    defaultConfig: () => parseFilterTrendConfig({}),
    Render: MeshFilterTrendCard,
    Settings: MeshFilterTrendSettings,
    marks: true,
  }),
  defineCard<SnmpLatestConfig>({
    type: 'app.snmp_latest',
    family: 'app',
    titleKey: 'dashboards_card_snmp_latest_title',
    descriptionKey: 'dashboards_card_snmp_latest_desc',
    defaultSize: { w: 4, h: 6 },
    minSize: { w: 3, h: 3 },
    defaultConfig: () => parseSnmpLatestConfig({}),
    Render: SnmpLatestCard,
    Settings: SnmpLatestSettings,
  }),
  defineCard<ChannelFeedConfig>({
    type: 'app.channel_feed',
    family: 'app',
    titleKey: 'dashboards_card_channel_feed_title',
    descriptionKey: 'dashboards_card_channel_feed_desc',
    defaultSize: { w: 4, h: 8 },
    minSize: { w: 3, h: 4 },
    defaultConfig: () => parseChannelFeedConfig({}),
    Render: ChannelFeedCard,
    Settings: ChannelFeedSettings,
    exportConfig: exportChannelFeedConfig,
  }),
  defineCard<MapConfig>({
    type: 'app.map',
    family: 'app',
    titleKey: 'dashboards_card_map_title',
    descriptionKey: 'dashboards_card_map_desc',
    defaultSize: { w: 4, h: 5 },
    minSize: { w: 2, h: 3 },
    defaultConfig: () => parseMapConfig({}),
    Render: MapCard,
    Settings: MapSettings,
  }),
  defineCard<NodeWatchConfig>({
    type: 'app.node_watch',
    family: 'app',
    titleKey: 'dashboards_card_node_watch_title',
    descriptionKey: 'dashboards_card_node_watch_desc',
    defaultSize: { w: 4, h: 5 },
    minSize: { w: 3, h: 3 },
    defaultConfig: () => parseNodeWatchConfig({}),
    Render: NodeWatchCard,
    Settings: NodeWatchCardSettings,
  }),
  defineCard<RecentEventsConfig>({
    type: 'app.recent_events',
    family: 'app',
    titleKey: 'dashboards_card_recent_events_title',
    descriptionKey: 'dashboards_card_recent_events_desc',
    defaultSize: { w: 4, h: 5 },
    minSize: { w: 3, h: 3 },
    defaultConfig: () => parseRecentEventsConfig({}),
    Render: RecentEventsCard,
    Settings: RecentEventsSettings,
  }),
];
