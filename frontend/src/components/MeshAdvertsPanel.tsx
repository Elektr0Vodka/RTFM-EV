/**
 * MeshAdvertsPanel.tsx
 *
 * The "Adverts" view of the Mesh Health page: advert-frequency alerts for
 * contacts advertising too often, signal/hop distributions, SNR-RSSI scatter,
 * hourly heatmap, relay pairs, and a sortable, paginated contacts table.
 *
 * Rendered inside the MeshHealthView shell, which owns the page header, the
 * Adverts/Requests pill, the shared time-window selector, and the refresh
 * control. This panel returns only its content blocks.
 */

import { CHART_COLORS } from './charts/chartTheme';
import { haversineKm } from '../utils/geo';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../api';
import { AlertTriangle, ChevronDown, ChevronUp, ChevronsUpDown, Map } from 'lucide-react';
import type { AppSettingsUpdate, RadioConfig } from '../types';
import { useT } from '../i18n';
import { SvgZoomBox } from './charts/SvgZoomBox';
import { ChartHoverTooltip } from './charts/ChartHoverTooltip';
import { ExpandableChart, useChartExpanded, useChartPanelReport } from './charts/ChartExpand';
import { useChartHeight, useChartWidth } from './charts/useChartSize';
import type { ChartBox } from '../lib/chartZoom2d';
import { type TimeWindow, relTime, StatTile, DistBars } from './meshHealthShared';
import { handleKeyboardActivate } from '../utils/a11y';
import { isNarrowerHash, ownHashBytes } from '../utils/hashWidth';
import { NarrowHashMarker } from './NarrowHashMarker';
import { MeshIngestLimits } from './MeshIngestLimits';
import { setVisibleInterval } from '../utils/visibleInterval';
import { Select } from './ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from './ui/table';

// ─── Extra analytics types ───────────────────────────────────────────────────

interface ScatterPoint {
  rssi: number;
  snr: number;
}
interface HeatmapCell {
  dow: number;
  hour: number;
  count: number;
}
interface HeatmapData {
  cells: HeatmapCell[];
  max_count: number;
  total: number;
}
interface RelayPair {
  hop_a: string;
  hop_b: string;
  count: number;
}
interface ReachabilityRing {
  hops: number | null;
  count: number;
  label: string;
}

// ─── Types ──────────────────────────────────────────────────────────────────

export interface MeshHealthContact {
  public_key: string;
  name: string | null;
  advert_count: number;
  direct_count: number;
  flood_count: number;
  first_seen: number | null;
  last_seen: number | null;
  lat: number | null;
  lon: number | null;
  min_path_len: number | null;
  /** 0=1-byte hops, 1=2-byte hops, 2=3-byte hops, null=unknown/legacy */
  hash_mode: number | null;
}

interface MeshHealthAlert {
  level: 'HIGH' | 'MEDIUM';
  public_key: string;
  name: string | null;
  advert_count: number;
  adverts_per_hour: number;
}

export interface MeshHealthResponse {
  start_ts: number;
  end_ts: number;
  window_hours: number;
  total_contacts: number;
  high_alert_count: number;
  medium_alert_count: number;
  high_advert_threshold: number;
  medium_advert_threshold: number;
  alerts: MeshHealthAlert[];
  contacts: MeshHealthContact[];
}

type SortKey =
  | 'name'
  | 'advert_count'
  | 'direct_count'
  | 'flood_count'
  | 'last_seen'
  | 'first_seen'
  | 'min_path_len'
  | 'distance'
  | 'status'
  | 'hash_mode';
type SortDir = 'asc' | 'desc';

// ─── Props ──────────────────────────────────────────────────────────────────

interface Props {
  config: RadioConfig | null;
  selectedWindow: TimeWindow;
  /** Incremented by the shell's refresh button to force a re-fetch. */
  refreshKey: number;
  onNavigateToMap?: (focusKey?: string) => void;
  /** Opens a node's detail page (contact conversation) by public key. */
  onOpenNode?: (publicKey: string, name: string | null) => void;
  /** Public key to scroll to and highlight when the view loads */
  focusKey?: string;
  /** Reports loading state up to the shell so the refresh spinner can reflect it. */
  onLoadingChange?: (loading: boolean) => void;
  /** Server-persisted page size for the contacts table; 0 = show all. */
  pageSize?: number;
  onSaveAppSettings?: (update: AppSettingsUpdate) => Promise<void> | void;
}

/** Allowed page sizes for the contacts table; 0 = show all (no pagination). */
const PAGE_SIZE_OPTIONS = [10, 25, 50, 100, 0] as const;

// ─── Helpers ────────────────────────────────────────────────────────────────

// ─── SNR vs RSSI scatter plot ─────────────────────────────────────────────────

/** Scatter padding in pixels: y labels + axis title on the left, x labels + title below. */
const SCATTER_PAD = { top: 10, right: 12, bottom: 34, left: 44 };
const SCATTER_HEIGHT = 240;

function ScatterPlot({ points }: { points: ScatterPoint[] }) {
  const t = useT();
  const [view, setView] = useState<ChartBox | null>(null);
  const [hov, setHov] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const clipId = useRef(`scatter-clip-${Math.random().toString(36).slice(2)}`).current;
  const [boxRef, W] = useChartWidth();
  const H = useChartHeight(SCATTER_HEIGHT);
  const pad = SCATTER_PAD;
  const pw = W - pad.left - pad.right;
  const ph = H - pad.top - pad.bottom;
  const plotFrac = { left: pad.left / W, top: pad.top / H, width: pw / W, height: ph / H };
  // In the "+" panel, tell the share animation where the plot sits.
  useChartPanelReport(useChartExpanded() ? { plot: plotFrac } : null);

  // Reset zoom when the point set changes (window selector / refresh): old domain
  // bounds no longer describe the new cloud.
  useEffect(() => {
    setView(null);
    setHov(null);
  }, [points.length]);

  if (!points.length) return null;

  const rssis = points.map((p) => p.rssi);
  const snrs = points.map((p) => p.snr);
  const minR = Math.min(...rssis),
    maxR = Math.max(...rssis, minR + 1);
  const minS = Math.min(...snrs),
    maxS = Math.max(...snrs, minS + 1);

  const full: ChartBox = { x: [minR, maxR], y: [minS, maxS] };
  const box = view ?? full;

  const xOf = (r: number) => pad.left + ((r - box.x[0]) / (box.x[1] - box.x[0])) * pw;
  const yOf = (s: number) => pad.top + ph - ((s - box.y[0]) / (box.y[1] - box.y[0])) * ph;

  // Ticks follow the current (possibly zoomed) box.
  const xTicks = [box.x[0], (box.x[0] + box.x[1]) / 2, box.x[1]];
  const yTicks = [box.y[0], (box.y[0] + box.y[1]) / 2, box.y[1]];
  const fmtTick = (v: number) => (Math.abs(v) >= 10 ? String(Math.round(v)) : v.toFixed(1));

  // Nearest-point-in-pixel-space hover: convert the cursor to viewBox units and
  // pick the closest point within a small radius.
  const onMove = (e: React.MouseEvent) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const vx = ((e.clientX - rect.left) / rect.width) * W;
    const vy = ((e.clientY - rect.top) / rect.height) * H;
    let best = -1;
    let bestD = 64; // (8px)^2 threshold; the viewBox is in pixels
    for (let i = 0; i < points.length; i++) {
      const dx = xOf(points[i].rssi) - vx;
      const dy = yOf(points[i].snr) - vy;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    setHov(best >= 0 ? best : null);
  };

  return (
    <SvgZoomBox full={full} view={box} onChange={setView} plotFrac={plotFrac}>
      <div ref={boxRef} className="relative">
        <svg
          ref={svgRef}
          viewBox={`0 0 ${W} ${H}`}
          width="100%"
          height={H}
          role="img"
          aria-label={t('mesh_health_scatter_aria_label')}
          style={{ display: 'block', cursor: 'grab' }}
          onMouseMove={onMove}
          onMouseLeave={() => setHov(null)}
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={pad.left} y={pad.top} width={pw} height={ph} />
            </clipPath>
          </defs>
          {/* Grid lines */}
          {yTicks.map((s, i) => (
            <g key={`y${i}`}>
              <line
                x1={pad.left}
                x2={W - pad.right}
                y1={yOf(s)}
                y2={yOf(s)}
                stroke={CHART_COLORS.grid}
                strokeWidth={1}
              />
              <text
                x={pad.left - 4}
                y={yOf(s) + 3}
                textAnchor="end"
                fontSize={10}
                fill={CHART_COLORS.axisText}
              >
                {fmtTick(s)}
              </text>
            </g>
          ))}
          {xTicks.map((r, i) => (
            <text
              key={`x${i}`}
              x={xOf(r)}
              y={H - 18}
              textAnchor="middle"
              fontSize={10}
              fill={CHART_COLORS.axisText}
            >
              {fmtTick(r)}
            </text>
          ))}
          {/* Axis labels */}
          <text x={W / 2} y={H - 3} textAnchor="middle" fontSize={9} fill={CHART_COLORS.axisText}>
            {t('mesh_health_axis_rssi_dbm')}
          </text>
          <text
            x={10}
            y={H / 2}
            textAnchor="middle"
            fontSize={9}
            fill={CHART_COLORS.axisText}
            transform={`rotate(-90, 10, ${H / 2})`}
          >
            {t('mesh_health_axis_snr_db')}
          </text>
          {/* Points (clipped to the plot so zoom/pan doesn't spill over the axes) */}
          <g clipPath={`url(#${clipId})`}>
            {points.map((p, i) => (
              <circle
                key={i}
                cx={xOf(p.rssi)}
                cy={yOf(p.snr)}
                r={i === hov ? 4 : 2.5}
                fill="#2563eb"
                fillOpacity={i === hov ? 0.95 : 0.45}
                stroke={i === hov ? 'hsl(var(--background))' : undefined}
                strokeWidth={i === hov ? 1 : undefined}
              />
            ))}
          </g>
        </svg>
        {hov !== null && (
          <ChartHoverTooltip
            xFrac={xOf(points[hov].rssi) / W}
            yFrac={yOf(points[hov].snr) / H}
            centerY
            title={t('mesh_health_scatter_tooltip', {
              rssi: points[hov].rssi,
              snr: points[hov].snr,
            })}
          />
        )}
      </div>
    </SvgZoomBox>
  );
}

// ─── 7×24 hourly heatmap ──────────────────────────────────────────────────────

const DOW_LABEL_KEYS = [
  'mesh_health_dow_sun',
  'mesh_health_dow_mon',
  'mesh_health_dow_tue',
  'mesh_health_dow_wed',
  'mesh_health_dow_thu',
  'mesh_health_dow_fri',
  'mesh_health_dow_sat',
] as const;

function HourlyHeatmap({ data }: { data: HeatmapData }) {
  const t = useT();
  const dowLabels = useMemo(() => DOW_LABEL_KEYS.map((key) => t(key)), [t]);
  const cellMap = useMemo(() => {
    const m: Record<string, number> = {};
    for (const c of data.cells) m[`${c.dow}:${c.hour}`] = c.count;
    return m;
  }, [data.cells]);

  const maxCount = Math.max(data.max_count, 1);

  const cellColor = (count: number) => {
    if (!count) return 'hsl(var(--muted))';
    const ratio = count / maxCount;
    if (ratio < 0.25) return '#1e40af';
    if (ratio < 0.5) return '#2563eb';
    if (ratio < 0.75) return 'var(--cat-amber)';
    return 'var(--cat-red)';
  };

  return (
    <div className="overflow-x-auto">
      <div
        className="grid gap-px"
        style={{ display: 'grid', gridTemplateColumns: '28px repeat(24, 1fr)', minWidth: 380 }}
      >
        {/* Empty corner + hour headers */}
        <div />
        {Array.from({ length: 24 }, (_, h) => (
          <div
            key={h}
            className="text-center text-micro text-muted-foreground pb-0.5"
            style={{ lineHeight: 1 }}
          >
            {h % 6 === 0 ? t('mesh_health_heatmap_hour_label', { hour: h }) : ''}
          </div>
        ))}
        {/* Rows: one per day */}
        {Array.from({ length: 7 }, (_, dow) => (
          <div key={dow} style={{ display: 'contents' }}>
            <div
              className="text-micro text-muted-foreground flex items-center pr-1"
              style={{ justifyContent: 'flex-end' }}
            >
              {dowLabels[dow]}
            </div>
            {Array.from({ length: 24 }, (_, h) => {
              const count = cellMap[`${dow}:${h}`] ?? 0;
              return (
                <div
                  key={h}
                  title={t('mesh_health_heatmap_cell_title', {
                    count,
                    day: dowLabels[dow],
                    hour: h,
                  })}
                  className="rounded-sm"
                  style={{ backgroundColor: cellColor(count), height: 10 }}
                />
              );
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-2 mt-1.5 text-micro text-muted-foreground">
        <span>{t('mesh_health_heatmap_low')}</span>
        <div className="flex gap-px">
          {['#1e40af', '#2563eb', 'var(--cat-amber)', 'var(--cat-red)'].map((c) => (
            <div key={c} className="w-4 h-2 rounded-sm" style={{ backgroundColor: c }} />
          ))}
        </div>
        <span>{t('mesh_health_heatmap_high')}</span>
        <span className="ml-auto">
          {t('mesh_health_heatmap_total_packets', {
            count: data.total,
            n: data.total.toLocaleString(),
          })}
        </span>
      </div>
    </div>
  );
}

// ─── Relay pair bars ──────────────────────────────────────────────────────────

function RelayPairBars({ pairs }: { pairs: RelayPair[] }) {
  const max = Math.max(...pairs.map((p) => p.count), 1);
  return (
    <div className="space-y-1.5">
      {pairs.slice(0, 10).map((p, i) => (
        <div key={i} className="flex items-center gap-2">
          <span
            className="w-32 shrink-0 font-mono text-micro text-muted-foreground truncate"
            title={`${p.hop_a} → ${p.hop_b}`}
          >
            {p.hop_a}→{p.hop_b}
          </span>
          <div className="flex-1 overflow-hidden rounded-full bg-muted h-1.5">
            <div
              className="h-full rounded-full"
              style={{ width: `${(p.count / max) * 100}%`, background: 'hsl(var(--primary))' }}
            />
          </div>
          <span className="w-6 shrink-0 text-right text-micro tabular-nums text-muted-foreground">
            {p.count}
          </span>
        </div>
      ))}
    </div>
  );
}

function SortIcon({ col, sortKey, sortDir }: { col: SortKey; sortKey: SortKey; sortDir: SortDir }) {
  if (col !== sortKey) return <ChevronsUpDown className="ml-1 inline h-3 w-3 opacity-40" />;
  return sortDir === 'asc' ? (
    <ChevronUp className="ml-1 inline h-3 w-3" />
  ) : (
    <ChevronDown className="ml-1 inline h-3 w-3" />
  );
}

// ─── Main panel ───────────────────────────────────────────────────────────────

export function MeshAdvertsPanel({
  config,
  selectedWindow,
  refreshKey,
  onNavigateToMap,
  onOpenNode,
  focusKey,
  onLoadingChange,
  pageSize = 50,
  onSaveAppSettings,
}: Props) {
  const t = useT();
  const [data, setData] = useState<MeshHealthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [, setNowSec] = useState(() => Math.floor(Date.now() / 1000));

  const [sortKey, setSortKey] = useState<SortKey>('advert_count');
  const [sortDir, setSortDir] = useState<SortDir>('desc');
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');

  const lastFetchRef = useRef<number>(0);
  const focusRowRef = useRef<HTMLTableRowElement>(null);
  const focusDoneRef = useRef(false);

  // ── Extra analytics state ─────────────────────────────────────────────────
  const [scatter, setScatter] = useState<ScatterPoint[]>([]);
  const [heatmapData, setHeatmapData] = useState<HeatmapData | null>(null);
  const [relayPairs, setRelayPairs] = useState<RelayPair[]>([]);
  const [reachability, setReachability] = useState<ReachabilityRing[]>([]);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  const fetchHealth = useCallback(
    (win: TimeWindow) => {
      const endTs = Math.floor(Date.now() / 1000);
      const startTs = endTs - win.hours * 3600;
      lastFetchRef.current = endTs;
      setLoading(true);
      setError(null);
      setNowSec(endTs);
      apiFetch(`/packets/mesh-health?start_ts=${startTs}&end_ts=${endTs}`)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<MeshHealthResponse>;
        })
        .then((d) => {
          setData(d);
          setLoading(false);
        })
        .catch((err: unknown) => {
          setError(err instanceof Error ? err.message : t('mesh_health_error_failed_to_load'));
          setLoading(false);
        });
    },
    [t]
  );

  // Initial fetch, window-change fetch, and manual-refresh fetch (refreshKey)
  useEffect(() => {
    fetchHealth(selectedWindow);
    setPage(0);
  }, [selectedWindow, refreshKey, fetchHealth]);

  // Fetch extra analytics charts on window change / refresh
  useEffect(() => {
    const endTs = Math.floor(Date.now() / 1000);
    const startTs = endTs - selectedWindow.hours * 3600;

    apiFetch(`/packets/snr-rssi-scatter?start_ts=${startTs}&end_ts=${endTs}&limit=1500`)
      .then((r) => r.json() as Promise<ScatterPoint[]>)
      .then(setScatter)
      .catch(() => {});

    apiFetch(`/packets/hourly-heatmap?start_ts=${startTs}&end_ts=${endTs}`)
      .then((r) => r.json() as Promise<HeatmapData>)
      .then(setHeatmapData)
      .catch(() => {});

    apiFetch('/packets/relay-pairs?limit=10')
      .then((r) => r.json() as Promise<RelayPair[]>)
      .then(setRelayPairs)
      .catch(() => {});

    apiFetch(`/packets/reachability-rings?start_ts=${startTs}&end_ts=${endTs}`)
      .then((r) => r.json() as Promise<ReachabilityRing[]>)
      .then(setReachability)
      .catch(() => {});
  }, [selectedWindow, refreshKey]);

  // Auto-refresh: only for short windows (30m/1h), minimum 30s between refreshes
  useEffect(() => {
    if (!selectedWindow.autoRefresh) return;
    return setVisibleInterval(() => {
      const age = Math.floor(Date.now() / 1000) - lastFetchRef.current;
      if (age >= 30) fetchHealth(selectedWindow);
    }, 30_000);
  }, [selectedWindow, fetchHealth]);

  // Reset page when sort, page size, or the search query changes
  useEffect(() => {
    setPage(0);
  }, [sortKey, sortDir, pageSize, search]);

  // Scroll to focused node after data loads (only once per focusKey)
  useEffect(() => {
    if (!focusKey || !data || focusDoneRef.current) return;
    // Give the DOM a tick to render the rows
    const id = setTimeout(() => {
      focusRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      focusDoneRef.current = true;
    }, 100);
    return () => clearTimeout(id);
  }, [data, focusKey]);

  const handleSort = (col: SortKey) => {
    if (col === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(col);
      setSortDir(col === 'name' ? 'asc' : 'desc');
    }
  };

  // Pre-compute distances once per data load
  const contactsWithDist = useMemo(() => {
    if (!data) return [];
    const nowSecLocal = Math.floor(Date.now() / 1000);
    return data.contacts.map((n) => ({
      ...n,
      distKm:
        config?.lat != null && config?.lon != null && n.lat != null && n.lon != null
          ? haversineKm(config.lat, config.lon, n.lat, n.lon)
          : null,
      isActive: n.last_seen != null && nowSecLocal - n.last_seen < selectedWindow.hours * 3600,
    }));
  }, [data, config, selectedWindow]);

  const sorted = useMemo(() => {
    const arr = [...contactsWithDist];
    const dir = sortDir === 'asc' ? 1 : -1;
    arr.sort((a, b) => {
      switch (sortKey) {
        case 'name': {
          const na = (a.name ?? a.public_key).toLowerCase();
          const nb = (b.name ?? b.public_key).toLowerCase();
          return dir * na.localeCompare(nb);
        }
        case 'advert_count':
          return dir * (a.advert_count - b.advert_count);
        case 'direct_count':
          return dir * (a.direct_count - b.direct_count);
        case 'flood_count':
          return dir * (a.flood_count - b.flood_count);
        case 'last_seen':
          return dir * ((a.last_seen ?? 0) - (b.last_seen ?? 0));
        case 'first_seen':
          return dir * ((a.first_seen ?? 0) - (b.first_seen ?? 0));
        case 'min_path_len':
          return dir * ((a.min_path_len ?? 999) - (b.min_path_len ?? 999));
        case 'distance':
          return dir * ((a.distKm ?? Infinity) - (b.distKm ?? Infinity));
        case 'status':
          return dir * ((a.isActive ? 0 : 1) - (b.isActive ? 0 : 1));
        case 'hash_mode':
          return dir * ((a.hash_mode ?? -1) - (b.hash_mode ?? -1));
        default:
          return 0;
      }
    });
    return arr;
  }, [contactsWithDist, sortKey, sortDir]);

  // Free-text filter over the sorted rows (name or public key, case-insensitive).
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter(
      (n) => (n.name ?? '').toLowerCase().includes(q) || n.public_key.toLowerCase().includes(q)
    );
  }, [sorted, search]);

  // pageSize 0 means "show all": one page holding every contact.
  const showAll = pageSize <= 0;
  const effectivePageSize = showAll ? Math.max(filtered.length, 1) : pageSize;
  const totalPages = showAll ? 1 : Math.max(1, Math.ceil(filtered.length / effectivePageSize));
  const paginated = showAll
    ? filtered
    : filtered.slice(page * effectivePageSize, (page + 1) * effectivePageSize);

  const highAlerts = data?.alerts.filter((a) => a.level === 'HIGH') ?? [];
  const mediumAlerts = data?.alerts.filter((a) => a.level === 'MEDIUM') ?? [];

  const hopDist = useMemo(() => {
    if (!contactsWithDist.length) return [];
    const b = [
      { label: t('mesh_health_hop_direct'), count: 0, color: 'hsl(var(--success))' },
      { label: t('contact_hop_count', { count: 1 }), count: 0, color: 'hsl(var(--primary))' },
      { label: t('contact_hop_count', { count: 2 }), count: 0, color: 'hsl(var(--info))' },
      { label: t('mesh_health_hop_three_plus'), count: 0, color: 'hsl(var(--warning))' },
      { label: t('common_unknown'), count: 0, color: 'hsl(var(--muted-foreground))' },
    ];
    for (const c of contactsWithDist) {
      const h = c.min_path_len;
      if (h === null) b[4].count++;
      else if (h === 0) b[0].count++;
      else if (h === 1) b[1].count++;
      else if (h === 2) b[2].count++;
      else b[3].count++;
    }
    return b.filter((x) => x.count > 0);
  }, [contactsWithDist, t]);

  const ownBytes = ownHashBytes(config);
  const narrowNodes = useMemo(
    () =>
      contactsWithDist.flatMap((n) => {
        const bytes = n.hash_mode === null ? null : n.hash_mode + 1;
        return bytes !== null && isNarrowerHash(bytes, ownBytes) ? [{ ...n, bytes }] : [];
      }),
    [contactsWithDist, ownBytes]
  );

  const hashModeDist = useMemo(() => {
    if (!contactsWithDist.length) return [];
    const b = [
      { label: t('channel_hop_width_1byte'), count: 0, color: 'hsl(var(--primary))' },
      { label: t('channel_hop_width_2byte'), count: 0, color: 'hsl(var(--info))' },
      { label: t('channel_hop_width_3byte'), count: 0, color: 'hsl(var(--success))' },
      { label: t('common_unknown'), count: 0, color: 'hsl(var(--muted-foreground))' },
    ];
    for (const c of contactsWithDist) {
      const m = c.hash_mode;
      if (m === null) b[3].count++;
      else if (m === 0) b[0].count++;
      else if (m === 1) b[1].count++;
      else b[2].count++;
    }
    // Our radio's row stays even when no heard node uses that width.
    return b
      .map((x, i) => ({
        ...x,
        badge:
          ownBytes === i + 1 ? (
            <span className="whitespace-nowrap rounded border border-success/50 px-1 text-micro text-success-text">
              {t('mesh_health_your_radio')}
            </span>
          ) : undefined,
      }))
      .filter((x) => x.count > 0 || x.badge);
  }, [contactsWithDist, ownBytes, t]);

  const directFloodDist = useMemo(() => {
    if (!contactsWithDist.length) return [];
    let direct = 0;
    let flood = 0;
    for (const c of contactsWithDist) {
      direct += c.direct_count;
      flood += c.flood_count;
    }
    const items = [
      { label: t('mesh_health_col_direct'), count: direct, color: 'hsl(var(--success))' },
      { label: t('mesh_health_col_flood'), count: flood, color: 'hsl(var(--warning))' },
    ];
    return items.filter((x) => x.count > 0);
  }, [contactsWithDist, t]);

  const thClass =
    'px-2 py-1.5 font-semibold text-muted-foreground cursor-pointer select-none hover:text-foreground transition-colors';

  return (
    <>
      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Summary tiles */}
      {data && (
        <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatTile
            label={t('mesh_health_stat_contacts_heard')}
            value={data.total_contacts}
            sub={t('mesh_health_stat_sub_last_window', { window: selectedWindow.label })}
          />
          <StatTile
            label={t('mesh_health_stat_high_alerts_label')}
            value={data.high_alert_count}
            sub={t('mesh_health_stat_sub_threshold_adverts', {
              threshold: data.high_advert_threshold,
            })}
          />
          <StatTile
            label={t('mesh_health_stat_medium_alerts_label')}
            value={data.medium_alert_count}
            sub={t('mesh_health_stat_sub_threshold_adverts', {
              threshold: data.medium_advert_threshold,
            })}
          />
          <StatTile
            label={t('packet_window_label')}
            value={selectedWindow.label}
            sub={t('mesh_health_stat_window_hours', { hours: data.window_hours.toFixed(1) })}
          />
        </div>
      )}
      {loading && !data && (
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-16 animate-pulse rounded border border-border bg-background"
            />
          ))}
        </div>
      )}

      {/* Limits on what adverts may add, and what was left out */}
      <MeshIngestLimits />

      {/* Direct vs flood advert split */}
      {directFloodDist.length > 0 && (
        <div className="rounded border border-border bg-background p-2.5">
          <div className="mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground">
            {t('mesh_health_direct_flood_heading')}
          </div>
          <DistBars items={directFloodDist} />
        </div>
      )}

      {/* Hop distance + hash mode distributions */}
      {(hopDist.length > 0 || hashModeDist.length > 0) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {hopDist.length > 0 && (
            <div className="rounded border border-border bg-background p-2.5">
              <div className="mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {t('mesh_health_hop_distance_heading')}
              </div>
              <DistBars items={hopDist} />
            </div>
          )}
          {hashModeDist.length > 0 && (
            <div className="rounded border border-border bg-background p-2.5">
              <div className="mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {t('mesh_health_hash_mode_heading')}
              </div>
              <DistBars items={hashModeDist} />
              {ownBytes !== null && narrowNodes.length > 0 && (
                <div
                  data-testid="narrow-hash-warning"
                  className="mt-3 rounded border border-warning/50 bg-warning/10 p-2"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-warning-text">
                    <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    {t('mesh_health_narrow_hash_heading', { count: narrowNodes.length })}
                  </div>
                  <p className="mt-1 text-micro text-muted-foreground">
                    {t('mesh_health_narrow_hash_note')}
                  </p>
                  <div className="mt-1.5 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                    {narrowNodes.map((n) => {
                      const chip = (
                        <>
                          <AlertTriangle
                            aria-hidden="true"
                            className="h-3 w-3 shrink-0 text-warning-text"
                          />
                          <span className="truncate">{n.name ?? n.public_key.slice(0, 12)}</span>
                          <span className="shrink-0 text-muted-foreground">
                            {t(
                              n.bytes === 1 ? 'channel_hop_width_1byte' : 'channel_hop_width_2byte'
                            )}
                          </span>
                        </>
                      );
                      const chipClass =
                        'flex max-w-full items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-micro text-foreground';
                      return onOpenNode ? (
                        <button
                          key={n.public_key}
                          type="button"
                          onClick={() => onOpenNode(n.public_key, n.name)}
                          className={`${chipClass} hover:bg-accent`}
                        >
                          {chip}
                        </button>
                      ) : (
                        <span key={n.public_key} className={chipClass}>
                          {chip}
                        </span>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Reachability rings */}
      {reachability.length > 0 && (
        <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {reachability.map((r) => (
            <StatTile
              key={String(r.hops)}
              label={r.label}
              value={r.count}
              sub={t('mesh_health_stat_sub_unique_nodes')}
            />
          ))}
        </div>
      )}

      {/* SNR vs RSSI scatter + hourly heatmap */}
      {(scatter.length > 0 || heatmapData) && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {scatter.length > 0 && (
            <div className="rounded border border-border bg-background p-2.5">
              <div className="mb-1.5 text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {t('mesh_health_scatter_heading', {
                  count: scatter.length,
                  n: scatter.length.toLocaleString(),
                })}
              </div>
              <ExpandableChart
                title={t('mesh_health_scatter_heading', {
                  count: scatter.length,
                  n: scatter.length.toLocaleString(),
                })}
                marks={null}
              >
                <ScatterPlot points={scatter} />
              </ExpandableChart>
            </div>
          )}
          {heatmapData && heatmapData.total > 0 && (
            <div className="rounded border border-border bg-background p-2.5">
              <div className="mb-1.5 text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {t('mesh_health_heatmap_heading')}
              </div>
              <HourlyHeatmap data={heatmapData} />
            </div>
          )}
        </div>
      )}

      {/* Relay pairs */}
      {relayPairs.length > 0 && (
        <div className="rounded border border-border bg-background p-2.5">
          <div className="mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground">
            {t('mesh_health_relay_pairs_heading')}
          </div>
          <RelayPairBars pairs={relayPairs} />
        </div>
      )}

      {/* Full contacts table (kept above the flood-advert alerts so a long
          alert list never pushes the table off-screen) */}
      {data && data.contacts.length > 0 && (
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="border-b border-border px-3 py-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-foreground">
              {t('mesh_health_contacts_table_heading')}
            </span>
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('mesh_health_contacts_search_placeholder')}
                aria-label={t('mesh_health_contacts_search_placeholder')}
                className="h-7 w-40 rounded-md border border-input bg-background px-2 text-tiny text-foreground placeholder:text-muted-foreground"
              />
              <span className="text-micro text-muted-foreground">
                {t('mesh_health_contacts_summary', {
                  count: filtered.length,
                  window: selectedWindow.label,
                })}
                {totalPages > 1 &&
                  t('mesh_health_page_indicator', { page: page + 1, total: totalPages })}
              </span>
              <Select
                fieldSize="xs"
                value={pageSize}
                onChange={(e) =>
                  onSaveAppSettings?.({ mesh_health_page_size: Number(e.target.value) })
                }
                aria-label={t('mesh_health_page_size_label')}
                title={t('mesh_health_page_size_label')}
                className="text-foreground h-7 px-1.5 text-tiny w-auto"
              >
                {PAGE_SIZE_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n === 0 ? t('mesh_health_page_size_all') : n}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <TableScroll>
            <Table className="w-full text-xs">
              <TableHeader>
                <TableRow className="border-b border-border bg-background">
                  <TableHead className="px-2 py-1.5 text-left font-semibold text-muted-foreground w-8">
                    {t('mesh_health_col_id')}
                  </TableHead>
                  <th
                    className={`${thClass} text-left`}
                    onClick={() => handleSort('name')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('common_name')} <SortIcon col="name" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right`}
                    onClick={() => handleSort('direct_count')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('mesh_health_col_direct')}{' '}
                    <SortIcon col="direct_count" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right`}
                    onClick={() => handleSort('flood_count')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('mesh_health_col_flood')}{' '}
                    <SortIcon col="flood_count" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right`}
                    onClick={() => handleSort('advert_count')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('mesh_health_col_total')}{' '}
                    <SortIcon col="advert_count" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right`}
                    onClick={() => handleSort('last_seen')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('mesh_health_col_last_heard')}{' '}
                    <SortIcon col="last_seen" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right hidden sm:table-cell`}
                    onClick={() => handleSort('first_seen')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('mesh_health_col_first_heard')}{' '}
                    <SortIcon col="first_seen" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right hidden md:table-cell`}
                    onClick={() => handleSort('min_path_len')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('mesh_health_col_hops')}{' '}
                    <SortIcon col="min_path_len" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right hidden md:table-cell`}
                    onClick={() => handleSort('hash_mode')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                    title={t('mesh_health_col_mode_title')}
                  >
                    {t('mesh_health_col_mode')}{' '}
                    <SortIcon col="hash_mode" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right hidden md:table-cell`}
                    onClick={() => handleSort('distance')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('contact_distance')}{' '}
                    <SortIcon col="distance" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                  <th
                    className={`${thClass} text-right`}
                    onClick={() => handleSort('status')}
                    tabIndex={0}
                    onKeyDown={handleKeyboardActivate}
                  >
                    {t('channel_registry_status_label')}{' '}
                    <SortIcon col="status" sortKey={sortKey} sortDir={sortDir} />
                  </th>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginated.map((n) => {
                  const shortId = n.public_key.slice(0, 4).toUpperCase();
                  // Only flood-routed adverts drive the warning highlight; direct
                  // adverts are expected and do not count toward the alert level.
                  const isHighAlert = n.flood_count > 8;
                  const isMedAlert = !isHighAlert && n.flood_count > 2;
                  const isFocused = focusKey === n.public_key;
                  const bytes = n.hash_mode === null ? null : n.hash_mode + 1;
                  return (
                    <TableRow
                      key={n.public_key}
                      ref={isFocused ? focusRowRef : undefined}
                      className={`border-b border-border last:border-0 hover:bg-background transition-colors ${
                        isFocused ? 'bg-primary/10 outline-solid outline-1 outline-primary' : ''
                      }`}
                    >
                      <TableCell className="px-2 py-1.5 font-mono text-micro text-muted-foreground">
                        {shortId}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 font-medium max-w-[180px]">
                        <div className="flex items-center gap-1">
                          {bytes !== null && ownBytes !== null && bytes < ownBytes && (
                            <NarrowHashMarker nodeBytes={bytes} ownBytes={ownBytes} />
                          )}
                          {onOpenNode ? (
                            <button
                              onClick={() => onOpenNode(n.public_key, n.name)}
                              className="max-w-full truncate text-left text-primary hover:underline"
                              title={n.name ?? n.public_key}
                            >
                              {n.name ?? n.public_key.slice(0, 12)}
                            </button>
                          ) : (
                            <span className="truncate text-foreground">
                              {n.name ?? n.public_key.slice(0, 12)}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                        {n.direct_count}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums">
                        <span
                          className={
                            isHighAlert
                              ? 'font-semibold text-destructive'
                              : isMedAlert
                                ? 'font-semibold text-warning-text'
                                : 'text-muted-foreground'
                          }
                        >
                          {n.flood_count}
                        </span>
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                        {n.advert_count}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right text-muted-foreground tabular-nums">
                        {n.last_seen != null ? relTime(n.last_seen, t) : '-'}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right text-muted-foreground tabular-nums hidden sm:table-cell">
                        {n.first_seen != null ? relTime(n.first_seen, t) : '-'}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right text-muted-foreground tabular-nums hidden md:table-cell">
                        {n.min_path_len != null ? n.min_path_len : '-'}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums hidden md:table-cell">
                        <span
                          className="font-mono text-muted-foreground"
                          title={
                            n.hash_mode != null
                              ? t('mesh_health_hop_address_width_title', {
                                  bytes: n.hash_mode + 1,
                                })
                              : t('mesh_health_hop_address_width_unknown_title')
                          }
                        >
                          {n.hash_mode != null ? n.hash_mode + 1 : '?'}
                        </span>
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right text-muted-foreground tabular-nums hidden md:table-cell">
                        {n.distKm != null
                          ? t('mesh_health_distance_km', { km: n.distKm.toFixed(0) })
                          : '-'}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-micro font-semibold ${
                            n.isActive
                              ? 'bg-success/15 text-success-text'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {n.isActive
                            ? t('mesh_health_status_active')
                            : t('mesh_health_status_inactive')}
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {paginated.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={10}
                      className="px-3 py-6 text-center text-sm text-muted-foreground"
                    >
                      {t('mesh_health_contacts_no_matches', { query: search.trim() })}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </TableScroll>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="border-t border-border px-3 py-2 flex items-center justify-between gap-2">
              <span className="text-micro text-muted-foreground">
                {t('mesh_health_pagination_range', {
                  start: page * effectivePageSize + 1,
                  end: Math.min((page + 1) * effectivePageSize, filtered.length),
                  total: filtered.length,
                })}
              </span>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setPage(0)}
                  aria-label={t('mesh_health_pagination_first')}
                  disabled={page === 0}
                  className="rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-30"
                >
                  «
                </button>
                <button
                  onClick={() => setPage((p) => p - 1)}
                  disabled={page === 0}
                  className="rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-30"
                >
                  {t('mesh_health_pagination_prev')}
                </button>
                {Array.from({ length: totalPages }, (_, i) => i)
                  .filter((i) => Math.abs(i - page) <= 2)
                  .map((i) => (
                    <button
                      key={i}
                      onClick={() => setPage(i)}
                      className={`rounded px-2 py-0.5 text-xs transition-colors ${
                        i === page
                          ? 'bg-primary text-primary-foreground font-medium'
                          : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                      }`}
                    >
                      {i + 1}
                    </button>
                  ))}
                <button
                  onClick={() => setPage((p) => p + 1)}
                  disabled={page >= totalPages - 1}
                  className="rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-30"
                >
                  {t('mesh_health_pagination_next')}
                </button>
                <button
                  onClick={() => setPage(totalPages - 1)}
                  aria-label={t('mesh_health_pagination_last')}
                  disabled={page >= totalPages - 1}
                  className="rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground transition-colors disabled:opacity-30"
                >
                  »
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* HIGH alerts */}
      {highAlerts.length > 0 && (
        <div className="rounded-lg border border-destructive/40 bg-card overflow-hidden">
          <div className="border-b border-destructive/30 bg-destructive/10 px-3 py-2 flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
            <span className="text-sm font-semibold text-destructive">
              {t('mesh_health_high_alert_heading')}
            </span>
            <span className="text-micro text-destructive/70">
              · {t('mesh_health_stat_sub_last_window', { window: selectedWindow.label })}
            </span>
            <span className="ml-auto text-micro text-destructive/70">
              {t('mesh_health_alert_node_count', { count: highAlerts.length })}
            </span>
          </div>
          <div className="divide-y divide-border">
            {highAlerts.map((a) => {
              const contact = data?.contacts.find((c) => c.public_key === a.public_key);
              return (
                <AlertRow
                  key={a.public_key}
                  alert={a}
                  lat={contact?.lat}
                  lon={contact?.lon}
                  onNavigateToMap={onNavigateToMap}
                />
              );
            })}
          </div>
        </div>
      )}

      {/* MEDIUM alerts */}
      {mediumAlerts.length > 0 && (
        <div className="rounded-lg border border-warning/40 bg-card overflow-hidden">
          <div className="border-b border-warning/30 bg-warning/10 px-3 py-2 flex items-center gap-2">
            <AlertTriangle className="h-3.5 w-3.5 text-warning-text" />
            <span className="text-sm font-semibold text-warning-text">
              {t('mesh_health_medium_alert_heading')}
            </span>
            <span className="text-micro text-warning-text/70">
              · {t('mesh_health_stat_sub_last_window', { window: selectedWindow.label })}
            </span>
            <span className="ml-auto text-micro text-warning-text/70">
              {t('mesh_health_alert_node_count', { count: mediumAlerts.length })}
            </span>
          </div>
          <div className="divide-y divide-border">
            {mediumAlerts.map((a) => {
              const contact = data?.contacts.find((c) => c.public_key === a.public_key);
              return (
                <AlertRow
                  key={a.public_key}
                  alert={a}
                  lat={contact?.lat}
                  lon={contact?.lon}
                  onNavigateToMap={onNavigateToMap}
                />
              );
            })}
          </div>
        </div>
      )}

      {data && data.alerts.length === 0 && (
        <div className="rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          {t('mesh_health_no_alerts_message', { window: selectedWindow.label })}
        </div>
      )}

      {data && data.contacts.length === 0 && !loading && (
        <div className="rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          {t('mesh_health_no_contacts_message', { window: selectedWindow.label })}
        </div>
      )}
    </>
  );
}

// ─── Alert row sub-component ─────────────────────────────────────────────────

function AlertRow({
  alert,
  lat,
  lon,
  onNavigateToMap,
}: {
  alert: MeshHealthAlert;
  lat?: number | null;
  lon?: number | null;
  onNavigateToMap?: (focusKey?: string) => void;
}) {
  const t = useT();
  const shortId = alert.public_key.slice(0, 4).toUpperCase();
  const isHigh = alert.level === 'HIGH';
  const hasLocation = lat != null && lon != null && (lat !== 0 || lon !== 0);

  return (
    <div className="flex items-center gap-3 px-3 py-2">
      <span className="font-mono text-micro text-muted-foreground w-8 shrink-0">{shortId}</span>
      <span className="flex-1 truncate font-medium text-foreground text-xs">
        {alert.name ?? alert.public_key.slice(0, 12)}
      </span>
      <span className="text-xs tabular-nums text-muted-foreground">
        {t('mesh_health_alert_advert_count', { count: alert.advert_count })}
      </span>
      <span className="text-xs tabular-nums text-muted-foreground hidden sm:inline">
        {t('mesh_health_alert_adverts_per_hour', { value: alert.adverts_per_hour.toFixed(1) })}
      </span>
      {hasLocation && onNavigateToMap && (
        <button
          onClick={() => onNavigateToMap(alert.public_key)}
          title={t('mesh_health_show_on_map_title')}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-micro text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
        >
          <Map className="h-3 w-3" />
          <span className="hidden sm:inline">{t('mesh_health_map_button_label')}</span>
        </button>
      )}
      <span
        className={`inline-block rounded px-1.5 py-0.5 text-micro font-semibold ${
          isHigh ? 'bg-destructive/15 text-destructive' : 'bg-warning/15 text-warning-text'
        }`}
      >
        {isHigh ? t('mesh_health_level_high') : t('mesh_health_level_medium')}
      </span>
    </div>
  );
}
