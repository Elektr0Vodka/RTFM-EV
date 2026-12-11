/**
 * My Node data for the dashboard cards. Every source is a shared query keyed
 * by source, time range and radio, so it loads once however many cards read
 * it; a card with its own time range uses its own key. The live window (20m)
 * reads the in-memory packet feed and the page-load seeds, as the old My Node
 * page did. Everything here only reads; nothing talks to the radio.
 */
import { useMemo } from 'react';
import { api, apiFetch } from '../../../../../api';
import { useRawPackets, useRawPacketStatsSession } from '../../../../../stores/rawPacketStore';
import type {
  AirtimeSample,
  BatterySample,
  DashboardTimeRange,
  HealthStatus,
  NoiseFloorSample,
  RadioConfig,
  RadioIdentityList,
  RawPacket,
  StatisticsResponse,
} from '../../../../../types';
import {
  rangeKey,
  resolveDashboardRange,
  type ResolvedRange,
} from '../../../../../lib/dashboards/timeRange';
import { buildRawPacketStatsSnapshot } from '../../../../../utils/rawPacketStats';
import { getContactDisplayName } from '../../../../../utils/pubkey';
import { BIN_COUNT, buildLiveBins, type Bin } from '../../../../mynode/charts';
import { radioKey, useDashboardContext } from '../../../data/dashboardContext';
import { useSharedQuery } from '../../../data/sharedQuery';
import { useNowSec } from './useNowSec';

const PRESET_REFRESH_MS = 30_000;
const DISCONNECTED = 'radio-disconnected';

export interface HistoricalNeighbor {
  public_key: string;
  name: string | null;
  heard_count: number;
  first_seen: number | null;
  last_seen: number | null;
  lat: number | null;
  lon: number | null;
  min_path_len: number | null;
  best_rssi?: number | null;
  best_snr?: number | null;
}

export interface HistoricalBusiestChannel {
  channel_key: string;
  channel_name: string | null;
  message_count: number;
}

export interface HistoricalStatsResponse {
  start_ts: number;
  end_ts: number;
  total_packets: number;
  total_bytes: number;
  packets_per_minute: number;
  avg_rssi: number | null;
  avg_snr: number | null;
  best_rssi: number | null;
  type_counts: Record<string, number>;
  has_signal_data: boolean;
  has_type_data: boolean;
  neighbors_by_count: HistoricalNeighbor[];
  neighbors_by_signal: HistoricalNeighbor[];
  busiest_channels?: HistoricalBusiestChannel[];
}

export interface DirectNeighbor {
  key: string;
  label: string;
  count: number;
  bestRssi: number | null;
  lastSeen: number;
  type: number;
}

function errorText(err: unknown): string | null {
  if (err === undefined || err === null) return null;
  return err instanceof Error ? err.message : String(err);
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

/** The time range resolved against the shared 30 s clock. */
export function useResolvedRange(tr: DashboardTimeRange): ResolvedRange {
  const now = useNowSec();
  return useMemo(() => resolveDashboardRange(tr, now), [tr, now]);
}

// ── Radio config, health and 24 h statistics (the old page load) ───────────

interface MyNodeBaseData {
  config: RadioConfig;
  health: HealthStatus | null;
  stats: StatisticsResponse | null;
  loadedAt: number;
}

async function fetchBase(): Promise<MyNodeBaseData> {
  const cfgRes = await apiFetch('/radio/config');
  if (cfgRes.status === 503) throw new Error(DISCONNECTED);
  if (!cfgRes.ok) throw new Error('Could not load radio config');
  const [config, healthRes, statsRes] = await Promise.all([
    cfgRes.json() as Promise<RadioConfig>,
    apiFetch('/health'),
    apiFetch('/statistics'),
  ]);
  const health = healthRes.ok ? ((await healthRes.json()) as HealthStatus) : null;
  const stats = statsRes.ok ? ((await statsRes.json()) as StatisticsResponse) : null;
  return { config, health, stats, loadedAt: Date.now() };
}

export interface MyNodeBase {
  config: RadioConfig | null;
  health: HealthStatus | null;
  stats: StatisticsResponse | null;
  loading: boolean;
  /** 'radio-disconnected', another message, or null. */
  error: string | null;
  loadedAt: number;
}

export function useMyNodeBase(enabled = true): MyNodeBase {
  const q = useSharedQuery(enabled ? 'mynode:base' : null, fetchBase);
  return {
    config: q.data?.config ?? null,
    health: q.data?.health ?? null,
    stats: q.data?.stats ?? null,
    loading: q.loading,
    error: errorText(q.error),
    loadedAt: q.data?.loadedAt ?? 0,
  };
}

// ── Packet bins (charts, activity summary) ─────────────────────────────────

let livePackets: RawPacket[] | null = null;
let liveCache = new Map<number, Bin[]>();

/** Live bins computed once per packet update and window, however many cards ask. */
function liveBinsFor(packets: RawPacket[], windowMs: number): Bin[] {
  if (packets !== livePackets) {
    livePackets = packets;
    liveCache = new Map();
  }
  let bins = liveCache.get(windowMs);
  if (!bins) {
    bins = buildLiveBins(packets, windowMs);
    liveCache.set(windowMs, bins);
  }
  return bins;
}

interface TimeseriesBin {
  start_ts: number;
  packet_count: number;
  byte_count: number;
  avg_rssi?: number | null;
  avg_snr?: number | null;
  type_counts?: Record<string, number>;
}

async function fetchTimeseries(tr: DashboardTimeRange): Promise<Bin[]> {
  const r = resolveDashboardRange(tr, nowSeconds());
  const res = await apiFetch(
    `/packets/timeseries?start_ts=${r.startTs}&end_ts=${r.endTs}&bin_count=${BIN_COUNT}`
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.detail ?? `HTTP ${res.status}`);
  }
  const data = (await res.json()) as { bins: TimeseriesBin[] };
  return data.bins.map((b) => ({
    time: b.start_ts * 1000,
    packets: b.packet_count,
    bytes: b.byte_count,
    // Average signal as one-value arrays so mean() works the same as for live bins.
    rssis: b.avg_rssi != null ? [b.avg_rssi] : [],
    snrs: b.avg_snr != null ? [b.avg_snr] : [],
    types: b.type_counts ?? {},
  }));
}

export interface BinsState {
  bins: Bin[];
  /** True when the bins come from the database (not the live fallback). */
  historical: boolean;
  loading: boolean;
  error: string | null;
  range: ResolvedRange;
}

export function useBins(tr: DashboardTimeRange): BinsState {
  const range = useResolvedRange(tr);
  const packets = useRawPackets();
  const windowMs = range.windowSeconds * 1000;
  const liveBins = useMemo(() => liveBinsFor(packets, windowMs), [packets, windowMs]);
  const key = range.isLive || !range.valid ? null : `mynode:timeseries:${rangeKey(tr)}`;
  const q = useSharedQuery(key, () => fetchTimeseries(tr), {
    refreshMs: range.isCustom ? undefined : PRESET_REFRESH_MS,
  });
  const historical = key !== null && q.data !== undefined;
  return {
    // While history loads, or when it fails, show the live bins (as the old page did).
    bins: historical && q.data ? q.data : liveBins,
    historical,
    loading: q.loading,
    error: errorText(q.error),
    range,
  };
}

// ── Historical stats (stats card, neighbours, radar) ───────────────────────

async function fetchHistoricalStats(tr: DashboardTimeRange): Promise<HistoricalStatsResponse> {
  const r = resolveDashboardRange(tr, nowSeconds());
  const res = await apiFetch(`/packets/historical-stats?start_ts=${r.startTs}&end_ts=${r.endTs}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.detail ?? `HTTP ${res.status}`);
  }
  return (await res.json()) as HistoricalStatsResponse;
}

export interface HistoricalStatsState {
  data: HistoricalStatsResponse | null;
  loading: boolean;
  error: string | null;
}

export function useHistoricalStats(tr: DashboardTimeRange, enabled = true): HistoricalStatsState {
  const range = useResolvedRange(tr);
  const key = enabled && range.valid ? `mynode:hstats:${rangeKey(tr)}` : null;
  const q = useSharedQuery(key, () => fetchHistoricalStats(tr), {
    refreshMs: range.isCustom ? undefined : PRESET_REFRESH_MS,
  });
  return { data: key ? (q.data ?? null) : null, loading: q.loading, error: errorText(q.error) };
}

// ── Own-radio samples: noise floor, battery, airtime ───────────────────────

function trimTo(samples: { timestamp: number }[] | undefined, cutoff: number) {
  return (samples ?? []).filter((s) => s.timestamp >= cutoff);
}

export function useNoiseFloor(tr: DashboardTimeRange): NoiseFloorSample[] {
  const { radioFilter } = useDashboardContext();
  const range = useResolvedRange(tr);
  const fromSeed = range.isLive && radioFilter === null;
  const base = useMyNodeBase(fromSeed);
  const key =
    !fromSeed && range.valid ? `mynode:noise:${rangeKey(tr)}:${radioKey(radioFilter)}` : null;
  const q = useSharedQuery(
    key,
    () => {
      const r = resolveDashboardRange(tr, nowSeconds());
      return api.getNoiseFloorHistory(r.startTs, r.endTs, radioFilter);
    },
    { refreshMs: range.isCustom ? undefined : PRESET_REFRESH_MS }
  );
  const seed = base.stats?.noise_floor_24h?.samples;
  const cutoff = range.endTs - range.windowSeconds;
  return useMemo(
    () => (fromSeed ? (trimTo(seed, cutoff) as NoiseFloorSample[]) : key ? (q.data ?? []) : []),
    [fromSeed, seed, cutoff, key, q.data]
  );
}

const fetchBatteryHistory = () => api.getBatteryHistory();

export function useBattery(tr: DashboardTimeRange): BatterySample[] {
  const { radioFilter } = useDashboardContext();
  const range = useResolvedRange(tr);
  const fromSeed = range.isLive && radioFilter === null;
  // Same key as the core battery card: one request for both.
  const seed = useSharedQuery(fromSeed ? 'own-battery' : null, fetchBatteryHistory, {
    refreshMs: 60_000,
  });
  const key =
    !fromSeed && range.valid ? `mynode:battery:${rangeKey(tr)}:${radioKey(radioFilter)}` : null;
  const q = useSharedQuery(
    key,
    () => {
      const r = resolveDashboardRange(tr, nowSeconds());
      return api.getBatteryRange(r.startTs, r.endTs, radioFilter);
    },
    { refreshMs: range.isCustom ? undefined : PRESET_REFRESH_MS }
  );
  const cutoff = range.endTs - range.windowSeconds;
  const seedSamples = seed.data?.samples;
  return useMemo(
    () => (fromSeed ? (trimTo(seedSamples, cutoff) as BatterySample[]) : key ? (q.data ?? []) : []),
    [fromSeed, seedSamples, cutoff, key, q.data]
  );
}

export function useAirtime(tr: DashboardTimeRange): AirtimeSample[] {
  const { radioFilter } = useDashboardContext();
  const range = useResolvedRange(tr);
  const key = range.valid ? `mynode:airtime:${rangeKey(tr)}:${radioKey(radioFilter)}` : null;
  const q = useSharedQuery(
    key,
    () => {
      const r = resolveDashboardRange(tr, nowSeconds());
      return api.getAirtimeRange(r.startTs, r.endTs, BIN_COUNT, radioFilter);
    },
    { refreshMs: range.isCustom ? undefined : PRESET_REFRESH_MS }
  );
  return key ? (q.data ?? []) : [];
}

const fetchRadios = () => api.getRadioIdentities();

export function useRadioList(enabled: boolean): RadioIdentityList | null {
  return useSharedQuery(enabled ? 'mynode:radios' : null, fetchRadios).data ?? null;
}

// ── Session (WebSocket) statistics ─────────────────────────────────────────

export function useSessionSnapshot() {
  const session = useRawPacketStatsSession();
  const now = useNowSec();
  const snapshot = useMemo(
    () => buildRawPacketStatsSnapshot(session, 'session', now),
    [session, now]
  );
  return { session, snapshot };
}

/**
 * Direct (0-hop) neighbours of this session: nodes heard with no relay in the
 * path. Flood / relayed arrivals are left out so the list shows genuine direct
 * RF neighbours, not inferred last-hop relayers. Top five by count and by RSSI.
 */
export function useDirectNeighbors(): {
  mostActive: DirectNeighbor[];
  strongest: DirectNeighbor[];
} {
  const { contacts } = useDashboardContext();
  const session = useRawPacketStatsSession();
  return useMemo(() => {
    const map = new Map<string, Omit<DirectNeighbor, 'key'>>();
    for (const o of session.observations) {
      if (o.pathTokenCount !== 0) continue;
      if (!o.sourceKey) continue;
      const key = o.sourceKey;
      const prefix = key.toLowerCase().replace('hash1:', '');
      const contact = contacts.find((c) => c.public_key.toLowerCase().startsWith(prefix));
      const label = contact
        ? getContactDisplayName(
            contact.name,
            contact.public_key,
            contact.last_advert,
            contact.nickname
          )
        : (o.sourceLabel ?? key.slice(0, 12));
      const type = contact?.type ?? 0;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, { label, count: 1, bestRssi: o.rssi, lastSeen: o.timestamp, type });
      } else {
        existing.count++;
        existing.lastSeen = Math.max(existing.lastSeen, o.timestamp);
        if (o.rssi != null && (existing.bestRssi == null || o.rssi > existing.bestRssi))
          existing.bestRssi = o.rssi;
        existing.label = label;
        existing.type = type;
      }
    }
    const all = [...map.entries()].map(([key, v]) => ({ key, ...v }));
    return {
      mostActive: [...all].sort((a, b) => b.count - a.count || b.lastSeen - a.lastSeen).slice(0, 5),
      strongest: all
        .filter((n) => n.bestRssi != null)
        .sort((a, b) => (b.bestRssi ?? -999) - (a.bestRssi ?? -999))
        .slice(0, 5),
    };
  }, [session.observations, contacts]);
}
