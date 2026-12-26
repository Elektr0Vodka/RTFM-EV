import { defineCard, type CardDefinition, type CardRenderProps } from '../../cardTypes';
import {
  AirtimeChartCard,
  BatteryChartCard,
  BytesChartCard,
  NoiseFloorChartCard,
  PacketTypesChartCard,
  PacketsChartCard,
  RssiChartCard,
  RxErrorsChartCard,
  SnrChartCard,
  useAirtimeHidden,
  useBatteryHidden,
  useRxErrorsHidden,
} from './ChartCards';
import { ChartTimeRangeSettings } from './ChartTimeRangeSettings';
import { defaultChartConfig, type ChartConfig } from './common';
import {
  BusiestChannelsCard,
  CliConsoleCard,
  DetailsCard,
  NetworkTotalsCard,
  NodesHeardCard,
  PathHashWidthCard,
  useBusiestChannelsHidden,
  useCliConsoleHidden,
  useDetailsHidden,
  usePathHashWidthHidden,
  useStatsMissing,
} from './DetailsCards';
import {
  ActivitySummaryCard,
  IdentityCard,
  LiveSignalDashCard,
  MostActiveNeighborsCard,
  RadarCard,
  SessionBreakdownsCard,
  StatsCard,
  StrongestNeighborsCard,
  useSessionBreakdownsHidden,
  useStatsHidden,
} from './SectionCards';

// My Node cards (phase 2 of dashboards): the old My Node page, one card per
// section and per chart. All draw their own border, fit their content, and
// read the shared My Node data (cards/mynode/data). Read-only, except the
// radio command line, which runs commands on the connected radio itself.

type NoConfig = Record<string, never>;
type Section = {
  name: string;
  titleKey: string;
  size: [number, number];
  Render: CardDefinition<NoConfig>['Render'];
  useHidden?: (props: CardRenderProps<NoConfig>) => boolean;
};
type Chart = {
  name: string;
  titleKey: string;
  Render: CardDefinition<ChartConfig>['Render'];
  useHidden?: (props: CardRenderProps<ChartConfig>) => boolean;
  usesRadioFilter?: boolean;
};

const descKey = (name: string) => `dashboards_card_mynode_${name}_desc`;

function section({ name, titleKey, size, Render, useHidden }: Section): CardDefinition {
  return defineCard<NoConfig>({
    type: `mynode.${name}`,
    family: 'mynode',
    titleKey,
    descriptionKey: descKey(name),
    defaultSize: { w: size[0], h: size[1] },
    minSize: { w: 3, h: 1 },
    defaultConfig: () => ({}),
    Render,
    useHidden,
    chrome: 'own',
    fitContent: true,
  });
}

function chart({ name, titleKey, Render, useHidden, usesRadioFilter }: Chart): CardDefinition {
  return defineCard<ChartConfig>({
    type: `mynode.${name}`,
    family: 'mynode',
    titleKey,
    descriptionKey: descKey(name),
    defaultSize: { w: 4, h: 3 },
    minSize: { w: 2, h: 2 },
    defaultConfig: defaultChartConfig,
    Render,
    Settings: ChartTimeRangeSettings,
    marks: true,
    useHidden,
    usesRadioFilter,
    chrome: 'own',
    fitContent: true,
  });
}

export const CARDS: CardDefinition[] = [
  section({
    name: 'identity',
    titleKey: 'dashboards_card_mynode_identity_title',
    size: [12, 2],
    Render: IdentityCard,
  }),
  section({
    name: 'activity_summary',
    titleKey: 'node_live_activity_heading',
    size: [12, 2],
    Render: ActivitySummaryCard,
  }),
  chart({ name: 'bytes_chart', titleKey: 'node_chart_bytes_received', Render: BytesChartCard }),
  chart({
    name: 'packets_chart',
    titleKey: 'settings_radio_stat_packets_received',
    Render: PacketsChartCard,
  }),
  chart({
    name: 'packet_types_chart',
    titleKey: 'node_chart_packets_by_type',
    Render: PacketTypesChartCard,
  }),
  chart({ name: 'snr_chart', titleKey: 'node_chart_snr_title', Render: SnrChartCard }),
  chart({
    name: 'rssi_chart',
    titleKey: 'node_chart_rssi_title',
    Render: RssiChartCard,
    usesRadioFilter: true,
  }),
  chart({
    name: 'noise_floor_chart',
    titleKey: 'settings_radio_stat_noise_floor',
    Render: NoiseFloorChartCard,
    usesRadioFilter: true,
  }),
  chart({
    name: 'airtime_chart',
    titleKey: 'node_chart_airtime_title',
    Render: AirtimeChartCard,
    useHidden: useAirtimeHidden,
    usesRadioFilter: true,
  }),
  chart({
    name: 'rx_errors_chart',
    titleKey: 'node_chart_rx_errors_title',
    Render: RxErrorsChartCard,
    useHidden: useRxErrorsHidden,
    usesRadioFilter: true,
  }),
  chart({
    name: 'battery_chart',
    titleKey: 'settings_radio_stat_battery',
    Render: BatteryChartCard,
    useHidden: useBatteryHidden,
    usesRadioFilter: true,
  }),
  section({
    name: 'stats',
    titleKey: 'node_stats_heading',
    size: [12, 4],
    Render: StatsCard,
    useHidden: useStatsHidden,
  }),
  section({
    name: 'session_breakdowns',
    titleKey: 'node_session_breakdown_heading',
    size: [12, 5],
    Render: SessionBreakdownsCard,
    useHidden: useSessionBreakdownsHidden,
  }),
  section({
    name: 'live_signal',
    titleKey: 'node_signal_title',
    size: [12, 6],
    Render: LiveSignalDashCard,
  }),
  section({ name: 'radar', titleKey: 'node_radar_title', size: [12, 6], Render: RadarCard }),
  section({
    name: 'neighbors_active',
    titleKey: 'node_neighbors_most_active',
    size: [6, 5],
    Render: MostActiveNeighborsCard,
  }),
  section({
    name: 'neighbors_strongest',
    titleKey: 'node_neighbors_strongest_signal',
    size: [6, 5],
    Render: StrongestNeighborsCard,
  }),
  section({
    name: 'details',
    titleKey: 'node_details_heading',
    size: [12, 6],
    Render: DetailsCard,
    useHidden: useDetailsHidden,
  }),
  section({
    name: 'cli_console',
    titleKey: 'companion_cli_title_radio',
    size: [12, 6],
    Render: CliConsoleCard,
    useHidden: useCliConsoleHidden,
  }),
  section({
    name: 'network_totals',
    titleKey: 'node_network_totals_heading',
    size: [12, 5],
    Render: NetworkTotalsCard,
    useHidden: useStatsMissing,
  }),
  section({
    name: 'nodes_heard',
    titleKey: 'node_nodes_heard_heading',
    size: [12, 2],
    Render: NodesHeardCard,
    useHidden: useStatsMissing,
  }),
  section({
    name: 'busiest_channels',
    titleKey: 'node_busiest_channels_24h',
    size: [12, 3],
    Render: BusiestChannelsCard,
    useHidden: useBusiestChannelsHidden,
  }),
  section({
    name: 'path_hash_width',
    titleKey: 'node_path_hash_width_24h_heading',
    size: [12, 2],
    Render: PathHashWidthCard,
    useHidden: usePathHashWidthHidden,
  }),
];
