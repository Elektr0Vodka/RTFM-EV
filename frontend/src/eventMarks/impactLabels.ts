/** Names, units and number texts of the before and after view. */
import { metricLabel, metricUnit } from '../components/dashboards/cards/entity/metrics';
import { SNMP_FIELDS } from '../components/snmp/snmpFields';
import type { TFn } from '../i18n';
import type { ImpactMetric } from '../types';

const OWN_UNITS: Record<string, string> = {
  noise_floor: 'dBm',
  tx_airtime: '%',
  rx_airtime: '%',
  battery: 'V',
};

/** Counters of seconds on air: their rate is a share of the time. */
const AIRTIME: Record<string, 'tx_airtime' | 'rx_airtime'> = {
  airtime_seconds: 'tx_airtime',
  rx_airtime_seconds: 'rx_airtime',
  total_air_time_secs: 'tx_airtime',
  rx_air_time_secs: 'rx_airtime',
};

/** Repeater telemetry names that the SNMP fields or the repeater pane already name. */
const REPEATER_LABELS: Record<string, string> = {
  // The dashboard names of these three say "(total)", which a rate is not.
  packets_received: 'snmp_field_packets_recv',
  packets_sent: 'snmp_field_packets_sent',
  recv_errors: 'snmp_field_recv_errors',
  sent_flood: 'snmp_field_sent_flood',
  sent_direct: 'snmp_field_sent_direct',
  recv_flood: 'snmp_field_recv_flood',
  recv_direct: 'snmp_field_recv_direct',
  flood_dups: 'snmp_field_flood_dups',
  direct_dups: 'snmp_field_direct_dups',
  neighbor_count: 'repeater_metric_neighbor_count',
  full_events: 'event_impact_metric_full_events',
  room_posted: 'event_impact_metric_room_posted',
  room_post_pushes: 'event_impact_metric_room_post_pushes',
};

const isAirtime = (metric: ImpactMetric) => metric.kind === 'rate' && metric.key in AIRTIME;

export function impactLabel(metric: ImpactMetric, t: TFn): string {
  const { source, key, channel, kind } = metric;
  if (source === 'own') return t(`event_impact_metric_${key}`);
  if (source === 'channel') return t('event_impact_metric_messages');
  if (source === 'link') return t('event_impact_metric_snr');
  let name: string;
  if (isAirtime(metric)) name = t(`event_impact_metric_${AIRTIME[key]}`);
  else if (source === 'repeater_telemetry' && channel === null && key in REPEATER_LABELS) {
    name = t(REPEATER_LABELS[key]);
  } else name = metricLabel({ source, key, channel }, t);
  if (kind === 'rate' && !isAirtime(metric)) name = t('event_impact_metric_per_hour', { name });
  return t(`event_impact_from_${source}`, { name });
}

export function impactUnit(metric: ImpactMetric): string {
  if (metric.source === 'own') return OWN_UNITS[metric.key] ?? '';
  if (metric.source === 'link') return 'dB';
  if (metric.source === 'channel') return '';
  if (isAirtime(metric)) return '%';
  // A counter's rate is a number per hour; only the SNMP time saved has a unit.
  if (metric.kind === 'rate') {
    return SNMP_FIELDS.find((f) => f.key === metric.key)?.unit === 'milliseconds' ? 'ms' : '';
  }
  return metricUnit({ source: metric.source, key: metric.key, channel: metric.channel });
}

function decimals(unit: string): number {
  if (unit === 'V' || unit === '%') return 2;
  if (unit === 'mV' || unit === 'B') return 0;
  return 1;
}

export function impactValue(metric: ImpactMetric, value: number): string {
  const unit = impactUnit(metric);
  const text = value.toFixed(decimals(unit));
  return unit ? `${text} ${unit}` : text;
}

/**
 * After minus before, with its sign; nothing left after rounding has none. Two
 * dBm levels differ in dB, two percentages in percentage points.
 */
export function impactDifference(metric: ImpactMetric, value: number, t: TFn): string {
  const unit = impactUnit(metric);
  const digits = value.toFixed(decimals(unit));
  const none = !/[1-9]/.test(digits);
  const number = none ? digits.replace('-', '') : value > 0 ? `+${digits}` : digits;
  if (unit === '%') return t('event_impact_percentage_points', { value: number });
  const differenceUnit = unit === 'dBm' ? 'dB' : unit;
  return differenceUnit ? `${number} ${differenceUnit}` : number;
}

/** "3 d", "1 d 4 h", "5 h". */
export function impactLength(seconds: number, t: TFn): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const parts = [];
  if (days) parts.push(t('event_impact_length_days', { count: days }));
  if (hours || !days) parts.push(t('event_impact_length_hours', { count: hours }));
  return parts.join(' ');
}
