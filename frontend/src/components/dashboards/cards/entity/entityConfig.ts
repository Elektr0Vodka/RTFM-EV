/**
 * Config of the entity cards (one node + one metric, as value, gauge, graph or
 * status). A config from an import is never trusted: `parseEntityConfig`
 * normalises the fields these cards read and keeps every other field, so a
 * newer install's extra fields survive a re-export.
 */
import { BASE_TIME_RANGES } from '../../../../utils/timeRanges';

export type EntitySource =
  | 'own_radio'
  | 'contact_telemetry'
  | 'repeater_telemetry'
  | 'snmp'
  | 'signal'
  | 'contact'
  | 'node_watch';

export const ENTITY_SOURCES: readonly EntitySource[] = [
  'own_radio',
  'contact_telemetry',
  'repeater_telemetry',
  'snmp',
  'signal',
  'contact',
  'node_watch',
];

/** A node by public key; the name is only a hint for another install. */
export interface EntityNodeRef {
  public_key: string;
  name_hint: string;
}

/** `channel` is set for an LPP sensor; null for a plain field. */
export interface EntityMetricRef {
  source: EntitySource;
  key: string;
  channel: number | null;
}

export interface EntityThresholds {
  warn_below: number | null;
  warn_above: number | null;
}

/** `node: null` with an `own_radio` metric is the connected radio. */
export interface EntityBaseConfig {
  node: EntityNodeRef | null;
  metric: EntityMetricRef | null;
  label: string;
}

export type EntityValueConfig = EntityBaseConfig;

export interface EntityGaugeConfig extends EntityBaseConfig, EntityThresholds {
  min: number | null;
  max: number | null;
}

export interface EntityGraphConfig extends EntityBaseConfig {
  /** A `BASE_TIME_RANGES` id; null follows the dashboard. */
  time_range: string | null;
}

export interface EntityStatusConfig extends EntityBaseConfig, EntityThresholds {
  stale_after_minutes: number;
}

export type EntityPresentation = 'value' | 'gauge' | 'graph' | 'status';

export type EntityConfig = EntityBaseConfig & Record<string, unknown>;

export const LABEL_MAX = 60;
export const STALE_DEFAULT_MINUTES = 120;
const STALE_MAX_MINUTES = 43200; // 30 days
const KEY_RE = /^[0-9a-f]{64}$/;

const EXTRA_DEFAULTS: Record<EntityPresentation, Record<string, unknown>> = {
  value: {},
  gauge: { min: null, max: null, warn_below: null, warn_above: null },
  graph: { time_range: null },
  status: { warn_below: null, warn_above: null, stale_after_minutes: STALE_DEFAULT_MINUTES },
};

export function defaultEntityConfig(kind: EntityPresentation): EntityConfig {
  return { node: null, metric: null, label: '', ...EXTRA_DEFAULTS[kind] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function parseNode(raw: unknown): EntityNodeRef | null {
  if (!isRecord(raw) || typeof raw.public_key !== 'string') return null;
  const key = raw.public_key.toLowerCase();
  if (!KEY_RE.test(key)) return null;
  return { public_key: key, name_hint: typeof raw.name_hint === 'string' ? raw.name_hint : '' };
}

function parseMetric(raw: unknown): EntityMetricRef | null {
  if (!isRecord(raw)) return null;
  const { source, key, channel } = raw;
  if (typeof source !== 'string' || !ENTITY_SOURCES.includes(source as EntitySource)) return null;
  if (typeof key !== 'string' || key === '') return null;
  return {
    source: source as EntitySource,
    key,
    channel: typeof channel === 'number' && Number.isInteger(channel) ? channel : null,
  };
}

export function parseEntityConfig(raw: unknown, kind: EntityPresentation): EntityConfig {
  const src = isRecord(raw) ? raw : {};
  const out: EntityConfig = {
    ...src,
    node: parseNode(src.node),
    metric: parseMetric(src.metric),
    label: typeof src.label === 'string' ? src.label.slice(0, LABEL_MAX) : '',
  };
  if (kind === 'gauge' || kind === 'status') {
    out.warn_below = finiteOrNull(src.warn_below);
    out.warn_above = finiteOrNull(src.warn_above);
  }
  if (kind === 'gauge') {
    out.min = finiteOrNull(src.min);
    out.max = finiteOrNull(src.max);
  }
  if (kind === 'status') {
    const minutes = finiteOrNull(src.stale_after_minutes);
    out.stale_after_minutes =
      minutes === null
        ? STALE_DEFAULT_MINUTES
        : Math.min(STALE_MAX_MINUTES, Math.max(1, Math.round(minutes)));
  }
  if (kind === 'graph') {
    const id = src.time_range;
    out.time_range =
      typeof id === 'string' && BASE_TIME_RANGES.some((range) => range.id === id) ? id : null;
  }
  return out;
}
