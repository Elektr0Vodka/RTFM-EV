/**
 * Stored data for entity cards, read-only. Every request is a GET to this
 * server: nothing here asks the radio or a node for anything. Cards that need
 * the same source and window share one request through `useSharedQuery`.
 */
import { useEffect, useState } from 'react';
import { api } from '../../../../api';
import type { Contact, DashboardTimeRange } from '../../../../types';
import { CUSTOM_RANGE_ID, resolveRange } from '../../../../utils/timeRanges';
import { DASHBOARD_RANGE_EXTRAS } from '../../../../lib/dashboards/timeRange';
import { radioKey, useDashboardContext } from '../../data/dashboardContext';
import { useSharedQuery, type SharedQueryState } from '../../data/sharedQuery';
import type { EntityBaseConfig, EntityMetricRef } from './entityConfig';
import { relayPrefixes, RELAY_TYPES } from './relayPrefixes';
import {
  inWindow,
  latestPoint,
  ownRadioPoints,
  signalPoints,
  snmpPoints,
  telemetryPoints,
  type Point,
} from './series';

const MIN = 60_000;
const CONTACTS_PAGE = 1000;
const LATEST_SECONDS = 86400;
const AIRTIME_BINS = 60;
const CONTACT_TYPE_REPEATER = 2;

/** A card's time window: `'latest'` for value, gauge and status; a range for graphs. */
export type EntityWindow = { id: string; startTs: number; endTs: number } | 'latest';

export type EntityData =
  | { status: 'unset' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'unknown_node'; nameHint: string }
  | { status: 'unsupported' }
  | { status: 'no_data'; contact: Contact | null }
  | { status: 'ok'; contact: Contact | null; points: Point[]; latest: Point };

export type EntityOk = Extract<EntityData, { status: 'ok' }>;

async function fetchAllContacts(): Promise<Contact[]> {
  let all: Contact[] = [];
  for (let offset = 0; ; offset += CONTACTS_PAGE) {
    const page = await api.getContacts(CONTACTS_PAGE, offset);
    all = all.concat(page);
    if (page.length < CONTACTS_PAGE) return all;
  }
}

/** Every contact on this install, shared by all entity cards and pickers. */
export function useEntityContacts(enabled = true): SharedQueryState<Contact[]> {
  return useSharedQuery(enabled ? 'entity-contacts' : null, fetchAllContacts, {
    refreshMs: 5 * MIN,
  });
}

/** Unix seconds, re-rendered every `intervalMs` so ages and windows move on. */
export function useNowSec(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The card's own range id, else the dashboard's (custom ranges included). */
export function entityWindow(
  cardRange: string | null,
  dashboard: DashboardTimeRange
): EntityWindow {
  const id = cardRange ?? dashboard.window;
  const range = resolveRange(id, {
    customStartSec: dashboard.start,
    customEndSec: dashboard.end,
    // The dashboard header also offers the longer extras (1y).
    extras: DASHBOARD_RANGE_EXTRAS,
  });
  if (range) return { id, ...range };
  // An unknown id or a custom range without its ends: the last hour.
  const now = Math.floor(Date.now() / 1000);
  return { id: '1h', startTs: now - 3600, endTs: now };
}

/** The window as absolute seconds now; ranges other than custom slide with time. */
function resolveWindow(win: EntityWindow): { startTs: number; endTs: number } {
  const now = Math.floor(Date.now() / 1000);
  if (win === 'latest') return { startTs: now - LATEST_SECONDS, endTs: now };
  if (win.id === CUSTOM_RANGE_ID) return { startTs: win.startTs, endTs: win.endTs };
  return (
    resolveRange(win.id, { extras: DASHBOARD_RANGE_EXTRAS }) ?? {
      startTs: win.startTs,
      endTs: win.endTs,
    }
  );
}

function windowKey(win: EntityWindow): string {
  if (win === 'latest') return 'latest';
  return win.id === CUSTOM_RANGE_ID ? `custom-${win.startTs}-${win.endTs}` : win.id;
}

export const OWN_DATASET: Record<string, 'battery' | 'noise' | 'airtime' | 'stats'> = {
  battery_volts: 'battery',
  noise_floor_dbm: 'noise',
  airtime_tx_pct: 'airtime',
  airtime_rx_pct: 'airtime',
  rx_errors: 'airtime',
  packets_per_hour: 'stats',
};

function isSupported(metric: EntityMetricRef, contact: Contact, prefixes: string[]): boolean {
  if (metric.source === 'repeater_telemetry') return contact.type === CONTACT_TYPE_REPEATER;
  if (metric.source === 'signal') return prefixes.length > 0;
  return metric.source !== 'own_radio';
}

export function useEntityData(config: EntityBaseConfig, win: EntityWindow): EntityData {
  const nowSec = useNowSec();
  const { radioFilter } = useDashboardContext();
  const { node, metric } = config;
  const own = metric?.source === 'own_radio' && node === null;
  const contacts = useEntityContacts(node !== null && metric !== null);
  const contact = node
    ? (contacts.data?.find((c) => c.public_key === node.public_key) ?? null)
    : null;
  const relayKeys = (contacts.data ?? [])
    .filter((c) => RELAY_TYPES.includes(c.type))
    .map((c) => c.public_key);
  const prefixes =
    contact && metric?.source === 'signal'
      ? relayPrefixes(contact.public_key, contact.type, relayKeys)
      : [];
  const ready = contact !== null && metric !== null && isSupported(metric, contact, prefixes);
  const source = ready ? metric.source : null;
  const pk = contact?.public_key ?? '';
  const wk = windowKey(win);
  const ownSet = own && metric ? OWN_DATASET[metric.key] : undefined;

  const ct = useSharedQuery(
    source === 'contact_telemetry' ? `entity:ct:${pk}` : null,
    () => api.contactTelemetryHistory(pk),
    { refreshMs: 5 * MIN }
  );
  const rt = useSharedQuery(
    source === 'repeater_telemetry' ? `entity:rt:${pk}` : null,
    () => api.repeaterTelemetryHistory(pk),
    { refreshMs: 5 * MIN }
  );
  const snmp = useSharedQuery(
    source === 'snmp' ? `entity:snmp:${pk}:${wk}` : null,
    (signal) => {
      const { startTs, endTs } = resolveWindow(win);
      return api.snmpHistoryRange(pk, startTs, endTs, signal);
    },
    { refreshMs: MIN }
  );
  const sig = useSharedQuery(
    source === 'signal' ? `entity:signal:${pk}:${wk}` : null,
    (signal) => {
      const { startTs, endTs } = resolveWindow(win);
      return api.getRelayReceptionDetail(startTs, endTs, prefixes, signal);
    },
    { refreshMs: 5 * MIN }
  );
  const nw = useSharedQuery(
    source === 'node_watch' ? `entity:nw:${pk}` : null,
    (signal) => api.getNodeWatch(pk, signal),
    { refreshMs: MIN }
  );
  const ownRange = useSharedQuery(
    // The dashboard's radio picker narrows these to one radio; statistics has no such split.
    ownSet && ownSet !== 'stats' ? `entity:own:${ownSet}:${wk}:${radioKey(radioFilter)}` : null,
    async () => {
      const { startTs, endTs } = resolveWindow(win);
      if (ownSet === 'battery') {
        return { battery: await api.getBatteryRange(startTs, endTs, radioFilter) };
      }
      if (ownSet === 'noise') {
        return { noise: await api.getNoiseFloorHistory(startTs, endTs, radioFilter) };
      }
      return { airtime: await api.getAirtimeRange(startTs, endTs, AIRTIME_BINS, radioFilter) };
    },
    { refreshMs: MIN }
  );
  const ownStats = useSharedQuery(
    ownSet === 'stats' ? 'entity:own:stats' : null,
    async () => ({ stats: await api.getStatistics() }),
    { refreshMs: 5 * MIN }
  );

  if (metric === null || (node === null && !own)) return { status: 'unset' };

  let query: SharedQueryState<unknown>;
  let toPoints: (data: unknown) => Point[];
  if (own) {
    query = ownSet === 'stats' ? ownStats : ownRange;
    if (!ownSet) return { status: 'unsupported' };
    toPoints = (data) => ownRadioPoints(metric.key, data as Parameters<typeof ownRadioPoints>[1]);
  } else {
    if (contacts.data === undefined) {
      return contacts.error ? { status: 'error' } : { status: 'loading' };
    }
    if (contact === null) return { status: 'unknown_node', nameHint: node?.name_hint ?? '' };
    if (!ready) return { status: 'unsupported' };
    if (metric.source === 'contact') {
      if (metric.key !== 'last_heard') return { status: 'unsupported' };
      const ts = contact.last_seen ?? contact.last_advert;
      if (ts === null) return { status: 'no_data', contact };
      const point = { ts, value: ts };
      return { status: 'ok', contact, points: [point], latest: point };
    }
    switch (metric.source) {
      case 'contact_telemetry':
        query = ct;
        toPoints = (data) => telemetryPoints(data as Parameters<typeof telemetryPoints>[0], metric);
        break;
      case 'repeater_telemetry':
        query = rt;
        toPoints = (data) => telemetryPoints(data as Parameters<typeof telemetryPoints>[0], metric);
        break;
      case 'snmp':
        query = snmp;
        toPoints = (data) => snmpPoints(data as Parameters<typeof snmpPoints>[0], metric.key);
        break;
      case 'signal':
        if (metric.key !== 'snr' && metric.key !== 'rssi') return { status: 'unsupported' };
        query = sig;
        toPoints = (data) =>
          signalPoints(data as Parameters<typeof signalPoints>[0], metric.key as 'snr' | 'rssi');
        break;
      case 'node_watch':
        query = nw;
        toPoints = (data) =>
          data && metric.key === 'open_events'
            ? [{ ts: nowSec, value: (data as { open_events: unknown[] }).open_events.length }]
            : [];
        break;
      default:
        return { status: 'unsupported' };
    }
  }

  if (query.data === undefined) return query.error ? { status: 'error' } : { status: 'loading' };
  const all = toPoints(query.data);
  const latest = latestPoint(all);
  if (latest === null) return { status: 'no_data', contact };
  // Stored data exists; a graph window may still hold none of it (`points` empty).
  let points = all;
  if (win !== 'latest') {
    const { startTs, endTs } = resolveWindow(win);
    points = inWindow(all, startTs, endTs);
  }
  return { status: 'ok', contact, points, latest };
}
