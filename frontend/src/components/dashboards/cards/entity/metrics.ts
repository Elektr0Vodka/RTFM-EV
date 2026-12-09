/**
 * What an entity card can show: labels, units, ranges, which metrics a node
 * offers, and where collection is switched on when nothing is stored.
 */
import type { TFn } from '../../../../i18n';
import type { Contact, SnmpHistoryEntry, TelemetryHistoryEntry } from '../../../../types';
import { getConversationHash } from '../../../../utils/urlHash';
import { formatLppLabel, LPP_UNIT_MAP } from '../../../repeater/repeaterPaneShared';
import {
  SNMP_FIELDS,
  isSnmpSentinel,
  type SnmpField,
  type SnmpUnit,
} from '../../../snmp/snmpFields';
import type { EntityBaseConfig, EntityMetricRef, EntitySource } from './entityConfig';
import { RELAY_TYPES } from './relayPrefixes';

export const OWN_RADIO_KEYS = [
  'battery_volts',
  'noise_floor_dbm',
  'airtime_tx_pct',
  'airtime_rx_pct',
  'rx_errors',
  'packets_per_hour',
] as const;

export const REPEATER_KEYS = [
  'battery_volts',
  'noise_floor_dbm',
  'last_rssi_dbm',
  'last_snr_db',
  'packets_received',
  'packets_sent',
  'recv_errors',
  'uptime_seconds',
  'tx_queue_len',
] as const;

const CONTACT_TYPE_REPEATER = 2;
const CONTACT_TYPE_SENSOR = 4;

/** Metric keys with their own label key (`dashboards_entity_metric_<key>`). */
const LABELLED_KEYS = new Set<string>([
  ...OWN_RADIO_KEYS,
  ...REPEATER_KEYS,
  'snr',
  'rssi',
  'last_heard',
  'open_events',
]);

const SNMP_UNITS: Record<SnmpUnit, string> = {
  seconds: 's',
  milliseconds: 'ms',
  dbm: 'dBm',
  db: 'dB',
  bytes: 'B',
  millivolts: 'mV',
  celsius: '°C',
  percent: '%',
};

const KEY_UNITS: Record<string, string> = {
  battery_volts: 'V',
  noise_floor_dbm: 'dBm',
  last_rssi_dbm: 'dBm',
  rssi: 'dBm',
  last_snr_db: 'dB',
  snr: 'dB',
  airtime_tx_pct: '%',
  airtime_rx_pct: '%',
  uptime_seconds: 's',
};

const RANGES: Record<string, { min: number; max: number }> = {
  battery_volts: { min: 3, max: 4.3 },
  noise_floor_dbm: { min: -125, max: -80 },
  last_snr_db: { min: -20, max: 15 },
  snr: { min: -20, max: 15 },
  last_rssi_dbm: { min: -130, max: -40 },
  rssi: { min: -130, max: -40 },
};

const SNMP_BY_KEY = new Map(SNMP_FIELDS.map((field) => [field.key, field]));

export function snmpField(key: string): SnmpField | undefined {
  return SNMP_BY_KEY.get(key);
}

export function metricId(m: EntityMetricRef): string {
  return `${m.source}:${m.key}:${m.channel ?? ''}`;
}

export function metricLabel(m: EntityMetricRef, t: TFn): string {
  if (m.channel !== null) {
    return t('dashboards_entity_metric_lpp', { name: formatLppLabel(m.key), channel: m.channel });
  }
  if (m.source === 'snmp') {
    const field = snmpField(m.key);
    return field ? t(field.labelKey) : formatLppLabel(m.key);
  }
  return LABELLED_KEYS.has(m.key) ? t(`dashboards_entity_metric_${m.key}`) : formatLppLabel(m.key);
}

export function metricUnit(m: EntityMetricRef): string {
  if (m.channel !== null) return LPP_UNIT_MAP[m.key] ?? '';
  if (m.source === 'snmp') {
    const unit = snmpField(m.key)?.unit;
    return unit ? SNMP_UNITS[unit] : '';
  }
  return KEY_UNITS[m.key] ?? '';
}

function decimals(m: EntityMetricRef, unit: string): number {
  if (unit === 'V') return 2;
  if (unit === 'dB' || unit === '°C' || unit === '%' || m.channel !== null) return 1;
  return 0;
}

/** The value with its unit, e.g. `4.02 V`. */
export function formatMetricValue(m: EntityMetricRef, value: number): string {
  const unit = metricUnit(m);
  const text = value.toFixed(decimals(m, unit));
  return unit ? `${text} ${unit}` : text;
}

/** A sensible gauge scale, or null when there is none to suggest. */
export function suggestedRange(m: EntityMetricRef): { min: number; max: number } | null {
  if (m.channel === null && RANGES[m.key]) return RANGES[m.key];
  if (metricUnit(m) === '%') return { min: 0, max: 100 };
  return null;
}

function ref(source: EntitySource, key: string): EntityMetricRef {
  return { source, key, channel: null };
}

/** Metrics offered for a node (or the own radio) whether or not data is stored yet. */
export function staticMetrics(target: Contact | 'own'): EntityMetricRef[] {
  if (target === 'own') return OWN_RADIO_KEYS.map((key) => ref('own_radio', key));
  const out = [ref('contact', 'last_heard'), ref('node_watch', 'open_events')];
  if (target.type === CONTACT_TYPE_REPEATER) {
    out.push(...REPEATER_KEYS.map((key) => ref('repeater_telemetry', key)));
  }
  if (RELAY_TYPES.includes(target.type)) out.push(ref('signal', 'snr'), ref('signal', 'rssi'));
  return out;
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function telemetryMetrics(
  source: 'contact_telemetry' | 'repeater_telemetry',
  entries: TelemetryHistoryEntry[] | undefined,
  push: (m: EntityMetricRef) => void
): void {
  for (const entry of entries ?? []) {
    for (const [key, value] of Object.entries(entry.data)) {
      if (key !== 'lpp_sensors' && isNumber(value)) push(ref(source, key));
    }
    for (const sensor of entry.data.lpp_sensors ?? []) {
      if (isNumber(sensor.value)) push({ source, key: sensor.type_name, channel: sensor.channel });
    }
  }
}

/** Metrics with at least one stored number, each once. */
export function discoverMetrics(input: {
  contactTelemetry?: TelemetryHistoryEntry[];
  repeaterTelemetry?: TelemetryHistoryEntry[];
  snmp?: SnmpHistoryEntry[];
}): EntityMetricRef[] {
  const seen = new Map<string, EntityMetricRef>();
  const push = (m: EntityMetricRef) => {
    if (!seen.has(metricId(m))) seen.set(metricId(m), m);
  };
  telemetryMetrics('contact_telemetry', input.contactTelemetry, push);
  telemetryMetrics('repeater_telemetry', input.repeaterTelemetry, push);
  for (const entry of input.snmp ?? []) {
    for (const [key, value] of Object.entries(entry.values)) {
      const field = snmpField(key);
      if (!isNumber(value) || field?.format) continue;
      if (field && isSnmpSentinel(field, value)) continue;
      push(ref('snmp', key));
    }
  }
  return [...seen.values()];
}

/** Where collection for this metric is switched on, or null when nothing can be. */
export function collectionLink(
  contact: Contact,
  m: EntityMetricRef
): { href: string; labelKey: string } | null {
  const name = contact.name ?? contact.public_key.slice(0, 12);
  if (m.source === 'snmp') {
    return {
      href: getConversationHash({ type: 'snmp', id: contact.public_key, name }),
      labelKey: 'dashboards_entity_link_snmp',
    };
  }
  if (m.source === 'contact_telemetry' && contact.type === CONTACT_TYPE_SENSOR) {
    return {
      href: getConversationHash({ type: 'contact', id: contact.public_key, name }),
      labelKey: 'dashboards_entity_link_sensor',
    };
  }
  if (
    m.source === 'contact_telemetry' ||
    m.source === 'repeater_telemetry' ||
    m.source === 'node_watch'
  ) {
    return {
      href: getConversationHash({ type: 'contact-info', id: contact.public_key, name }),
      labelKey: 'dashboards_entity_link_contact_info',
    };
  }
  return null;
}

/**
 * What a card shows as its heading: its own label, else `<node> · <metric>`
 * (the node's current name when known, else the stored name hint). Null
 * until a metric is picked.
 */
export function entityHeading(
  config: EntityBaseConfig,
  t: TFn,
  currentName?: string | null
): string | null {
  if (!config.metric) return null;
  if (config.label) return config.label;
  const node = config.node
    ? currentName || config.node.name_hint || config.node.public_key.slice(0, 12)
    : t('dashboards_entity_own_radio');
  return `${node} · ${metricLabel(config.metric, t)}`;
}
