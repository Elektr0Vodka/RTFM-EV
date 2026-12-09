/**
 * The built-in My Node dashboard's default document: the old My Node page in
 * its order and widths. Shown whenever the built-in dashboard has no stored
 * document (never edited, or reset).
 */
import { DASHBOARD_FORMAT, DASHBOARD_FORMAT_VERSION } from '../../../../lib/dashboards/shareFormat';
import type { DashboardCard, DashboardDoc, DashboardTimeRange } from '../../../../types';
import { getCardDefinition } from '../../cardRegistry';

export const MY_NODE_DEFAULT_RANGE: DashboardTimeRange = { window: '20m', start: null, end: null };

/** [card name, x, y]; width and height come from the card's default size. */
const LAYOUT: [string, number, number][] = [
  ['identity', 0, 0],
  ['activity_summary', 0, 2],
  ['bytes_chart', 0, 4],
  ['packets_chart', 4, 4],
  ['packet_types_chart', 8, 4],
  ['snr_chart', 0, 7],
  ['rssi_chart', 4, 7],
  ['noise_floor_chart', 8, 7],
  ['airtime_chart', 0, 10],
  ['rx_errors_chart', 4, 10],
  ['battery_chart', 8, 10],
  ['stats', 0, 13],
  ['session_breakdowns', 0, 17],
  ['live_signal', 0, 22],
  ['radar', 0, 28],
  ['neighbors_active', 0, 34],
  ['neighbors_strongest', 6, 34],
  ['details', 0, 39],
  ['cli_console', 0, 45],
  ['network_totals', 0, 51],
  ['nodes_heard', 0, 56],
  ['busiest_channels', 0, 58],
  ['path_hash_width', 0, 61],
];

export function myNodeDefaultDoc(
  timeRange: DashboardTimeRange = MY_NODE_DEFAULT_RANGE
): DashboardDoc {
  const cards: DashboardCard[] = LAYOUT.map(([name, x, y]) => {
    const def = getCardDefinition(`mynode.${name}`);
    if (!def) throw new Error(`My Node card mynode.${name} is not registered`);
    return {
      id: name,
      type: def.type,
      x,
      y,
      w: def.defaultSize.w,
      h: def.defaultSize.h,
      config: def.defaultConfig(),
    };
  });
  return {
    format: DASHBOARD_FORMAT,
    version: DASHBOARD_FORMAT_VERSION,
    time_range: { ...timeRange },
    cards,
  };
}
