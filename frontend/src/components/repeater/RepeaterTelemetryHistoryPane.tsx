import { CHART, CHART_AXIS_TICK, CHART_TOOLTIP_STYLE } from '../charts/chartTheme';
import { chartColor } from '../../utils/dataPalette';
import { fileStamp, toLocalIsoString } from '../../utils/timeStamp';
import { csvNumber, escapeCsvValue } from '../../utils/csv';
import { downloadBlob } from '../../utils/download';
import { useState, useMemo, useEffect, useRef } from 'react';
import { useCvdColor, useSeriesColor } from '../../hooks/useCvdColors';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  Brush,
} from 'recharts';
import { ResponsiveContainer } from '../charts/ResponsiveContainer';
import { ExpandableChart } from '../charts/ChartExpand';
import { Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Separator } from '../ui/separator';
import { lppDisplayUnit } from './repeaterPaneShared';
import { RepeaterClockSyncToggle } from './RepeaterClockSyncToggle';
import { formatShortDateTime } from '../../utils/dateTimeFormat';
import { useDistanceUnit } from '../../contexts/DistanceUnitContext';
import { useT, type TFn } from '../../i18n';
import {
  zoomAtFraction,
  panByFraction,
  WHEEL_IN,
  WHEEL_OUT,
  type ChartWindow,
} from '../../lib/chartZoom';
import type { TelemetryHistoryEntry, TelemetryLppSensor, Contact } from '../../types';
import { contactSubject } from '../../eventMarks/subject';

const INDEX_MIN_SPAN = 2; // smallest zoom window, in samples

const MAX_TRACKED = 8;

type BuiltinMetric =
  | 'battery_volts'
  | 'noise_floor_dbm'
  | 'packets'
  | 'recv_errors'
  | 'uptime_seconds'
  | 'neighbor_count'
  | 'region_count';

interface MetricConfig {
  label: string;
  unit: string;
  color: string;
}

interface BuiltinMetricConfig {
  labelKey: string;
  unit: string;
  color: string;
}

const BUILTIN_METRIC_CONFIG: Record<BuiltinMetric, BuiltinMetricConfig> = {
  battery_volts: {
    labelKey: 'repeater_metric_voltage',
    unit: 'V',
    color: chartColor(1, 'var(--cat-green)'),
  },
  noise_floor_dbm: {
    labelKey: 'repeater_noise_floor_label',
    unit: 'dBm',
    color: CHART.violet,
  },
  packets: { labelKey: 'repeater_packets_label', unit: '', color: CHART.sky },
  recv_errors: { labelKey: 'repeater_rx_errors_label', unit: '', color: 'var(--cat-red)' },
  uptime_seconds: { labelKey: 'repeater_uptime_label', unit: 's', color: CHART.amber },
  neighbor_count: {
    labelKey: 'repeater_metric_neighbor_count',
    unit: '',
    color: chartColor(6, 'var(--cat-cyan)'),
  },
  region_count: {
    labelKey: 'repeater_metric_region_count',
    unit: '',
    color: chartColor(7, 'var(--cat-purple)'),
  },
};

const BUILTIN_METRICS: BuiltinMetric[] = Object.keys(BUILTIN_METRIC_CONFIG) as BuiltinMetric[];

// Stable color rotation for dynamic LPP sensors
const LPP_COLORS = [
  CHART.pink,
  CHART.teal,
  'var(--cat-orange)',
  'var(--cat-indigo)',
  CHART.lime,
  CHART.rose,
];

/** Assign disambiguated flat keys to an array of LPP sensors.
 *  First occurrence keeps the base key; duplicates of the same (type, channel) get _2, _3, etc. */
function assignLppKeys(
  sensors: TelemetryLppSensor[]
): { sensor: TelemetryLppSensor; key: string; occurrence: number }[] {
  const counts = new Map<string, number>();
  return sensors.map((s) => {
    const base = `lpp_${s.type_name}_ch${s.channel}`;
    const n = (counts.get(base) ?? 0) + 1;
    counts.set(base, n);
    return { sensor: s, key: n === 1 ? base : `${base}_${n}`, occurrence: n };
  });
}

function formatUptime(seconds: number): string {
  if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)}h`;
  return `${(seconds / 86400).toFixed(1)}d`;
}

/**
 * Where a stored telemetry row came from: read over SNMP, a signed reading
 * another observer polled and published over MQTT, or an RF request.
 */
export function telemetryPointSource(
  data: Record<string, unknown>
): 'snmp' | 'observer_poll' | 'rf' {
  if (data.source === 'snmp') return 'snmp';
  if (data.source === 'observer_poll') return 'observer_poll';
  return 'rf';
}

/** Provenance of an observer poll row (backend: app/services/observer_poll_ingest.py). */
export interface ObserverPollPointInfo {
  name: string;
  originId: string;
  access: string | null;
  keyStatus: 'verified' | 'unverified' | 'none';
  snr: number | null;
  rssi: number | null;
}

export function observerPollInfo(data: Record<string, unknown>): ObserverPollPointInfo | null {
  if (telemetryPointSource(data) !== 'observer_poll') return null;
  const o = data.observer;
  if (!o || typeof o !== 'object') return null;
  const obs = o as Record<string, unknown>;
  const originId = typeof obs.origin_id === 'string' ? obs.origin_id : '';
  const name = typeof obs.name === 'string' && obs.name ? obs.name : originId.slice(0, 12);
  const keyStatus =
    obs.poll_key_status === 'verified' || obs.poll_key_status === 'unverified'
      ? obs.poll_key_status
      : 'none';
  return {
    name,
    originId,
    access: typeof obs.access === 'string' ? obs.access : null,
    keyStatus,
    snr: typeof obs.snr === 'number' ? obs.snr : null,
    rssi: typeof obs.rssi === 'number' ? obs.rssi : null,
  };
}

/** Collect all numeric values for the given keys across a set of chart points. */

function collectValues(data: Array<Record<string, number | undefined>>, keys: string[]): number[] {
  const out: number[] = [];
  for (const d of data) {
    for (const k of keys) {
      const v = d[k];
      if (typeof v === 'number' && Number.isFinite(v)) out.push(v);
    }
  }
  return out;
}

/** Bound a Y axis to the data range padded by 10% on each side.
 *  Returns undefined (recharts auto-domain) when there is nothing to plot. */
function paddedDomain(values: number[]): [number, number] | undefined {
  if (values.length === 0) return undefined;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo;
  // Flat series (single value / no spread): pad relative to magnitude so the
  // line doesn't sit on a degenerate zero-height axis.
  const pad = span === 0 ? Math.abs(lo) * 0.1 || 1 : span * 0.1;
  return [lo - pad, hi + pad];
}

/** Decimal places to render axis ticks at, derived from the axis span so a
 *  tightly-zoomed range (e.g. battery voltage varying in the 5th decimal)
 *  shows distinct, clean labels instead of raw floating-point tick values
 *  like "4.0487999999999996". Aims for ~5 ticks across the span. */
function tickDecimals(span: number | undefined): number {
  if (span == null || !isFinite(span) || span <= 0) return 2;
  const step = span / 5;
  return Math.min(8, Math.max(0, Math.ceil(-Math.log10(step))));
}

/** Round away floating-point noise, then drop trailing zeros so a real data
 *  value reads as e.g. "4.0488" rather than "4.0487999999999996". Integers
 *  pass through unchanged. */
function cleanNumber(value: number): string {
  if (Number.isInteger(value)) return `${value}`;
  return `${Number(value.toFixed(4))}`;
}

// --- CSV export ---

export { toLocalIsoString };

/** `<repeaterName>_data_YYYYMMDD_HHMMSS.csv`, reduced to filesystem-safe
 *  characters. Falls back to "repeater" when a name sanitizes away entirely. */
export function telemetryCsvFilename(repeaterName: string, at: Date): string {
  const safeName =
    repeaterName
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/_{2,}/g, '_')
      .replace(/^_|_$/g, '') || 'repeater';
  const stamp = fileStamp(at);
  return `${safeName}_data_${stamp}.csv`;
}

interface CsvColumn {
  key: string;
  header: string;
}

/** Columns mirror the flattened point shape built by `chartData` below, so every
 *  metric the pane can plot - builtins, their derived series, and each
 *  discovered LPP sensor - gets a column. Keep the two in step. */
function buildCsvColumns(lppMetrics: { key: string; config: MetricConfig }[], t: TFn): CsvColumn[] {
  const withUnit = (label: string, unit: string) => (unit ? `${label} (${unit})` : label);
  return [
    { key: 'timestamp_iso', header: t('repeater_csv_header_timestamp_iso') },
    { key: 'timestamp', header: t('repeater_csv_header_timestamp_unix') },
    {
      key: 'battery_volts',
      header: withUnit(t('repeater_metric_voltage'), BUILTIN_METRIC_CONFIG.battery_volts.unit),
    },
    {
      key: 'noise_floor_dbm',
      header: withUnit(t('repeater_noise_floor_label'), BUILTIN_METRIC_CONFIG.noise_floor_dbm.unit),
    },
    { key: 'packets_received', header: t('repeater_csv_header_packets_received') },
    { key: 'packets_sent', header: t('repeater_csv_header_packets_sent') },
    { key: 'packets_received_delta', header: t('repeater_csv_header_packets_received_delta') },
    { key: 'packets_sent_delta', header: t('repeater_csv_header_packets_sent_delta') },
    { key: 'recv_errors', header: t('repeater_rx_errors_label') },
    { key: 'recv_error_pct', header: t('repeater_csv_header_rx_error_rate') },
    {
      key: 'uptime_seconds',
      header: withUnit(t('repeater_uptime_label'), BUILTIN_METRIC_CONFIG.uptime_seconds.unit),
    },
    { key: 'neighbor_count', header: t('repeater_metric_neighbor_count') },
    { key: 'region_count', header: t('repeater_metric_region_count') },
    ...lppMetrics.map((m) => ({
      key: m.key,
      // Unit already reflects the active distance-unit preference, as the chart does.
      header: withUnit(m.config.label, m.config.unit),
    })),
  ];
}

/** Serialize chart points to CSV. Missing samples become empty cells rather
 *  than zeros, so gaps stay distinguishable from real readings. */
export function buildTelemetryCsv(
  rows: Array<Record<string, number | undefined>>,
  columns: CsvColumn[]
): string {
  const lines = [columns.map((c) => escapeCsvValue(c.header)).join(',')];
  for (const row of rows) {
    lines.push(
      columns
        .map((c) => {
          if (c.key === 'timestamp_iso') {
            const ts = row.timestamp;
            return ts == null ? '' : escapeCsvValue(toLocalIsoString(new Date(ts * 1000)));
          }
          const v = row[c.key];
          return typeof v === 'number' && Number.isFinite(v) ? csvNumber(v) : '';
        })
        .join(',')
    );
  }
  return lines.join('\r\n');
}

interface TelemetryHistoryPaneProps {
  /** Status snapshots (repeater telemetry history). */
  entries: TelemetryHistoryEntry[];
  /** Sensor-only rows: telemetry pushes and LPP fetches (contact telemetry history). */
  sensorEntries: TelemetryHistoryEntry[];
  publicKey: string;
  contacts: Contact[];
  trackedTelemetryRepeaters: string[];
  onToggleTrackedTelemetry: (publicKey: string) => Promise<void>;
}

interface BrushZoom {
  view: ChartWindow;
  full: ChartWindow;
  apply: (w: ChartWindow) => void;
  onPanning: (on: boolean) => void;
}

/** Wheel-zoom / drag-pan / double-click reset over the brush window. Holds its
 *  own element, so the inline chart and its large-panel copy both work. */
function BrushZoomWrap({
  zoom,
  isPanning,
  hint,
  children,
}: {
  zoom: BrushZoom;
  isPanning: boolean;
  hint: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      const z = zoomRef.current;
      if (z.full[1] < INDEX_MIN_SPAN) return;
      ev.preventDefault();
      const rect = el.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
      const factor = ev.deltaY < 0 ? WHEEL_IN : WHEEL_OUT;
      z.apply(zoomAtFraction(z.view, z.full, frac, factor, INDEX_MIN_SPAN));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const onMouseDown = (e: React.MouseEvent) => {
    const z = zoomRef.current;
    if (z.full[1] < INDEX_MIN_SPAN) return;
    // Let the brush handle its own traveller drags.
    if ((e.target as Element).closest?.('.recharts-brush')) return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const startX = e.clientX;
    const startView = z.view.slice() as ChartWindow;
    z.onPanning(true);
    const move = (ev: MouseEvent) => {
      const deltaFrac = -((ev.clientX - startX) / rect.width);
      const cur = zoomRef.current;
      cur.apply(panByFraction(startView, cur.full, deltaFrac, INDEX_MIN_SPAN));
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
      zoomRef.current.onPanning(false);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  return (
    <div
      ref={ref}
      onMouseDown={onMouseDown}
      onDoubleClick={() => zoomRef.current.apply(zoomRef.current.full)}
      title={hint}
      style={{ cursor: isPanning ? 'grabbing' : 'grab', touchAction: 'pan-y' }}
    >
      {children}
    </div>
  );
}

export function TelemetryHistoryPane({
  entries,
  sensorEntries,
  publicKey,
  contacts,
  trackedTelemetryRepeaters,
  onToggleTrackedTelemetry,
}: TelemetryHistoryPaneProps) {
  const t = useT();
  // Several series in one chart: colourblind palette when a mode is on.
  const seriesColor = useSeriesColor();
  const cvdColor = useCvdColor();
  const { distanceUnit } = useDistanceUnit();
  const [metric, setMetric] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);
  const [brushRange, setBrushRange] = useState<{ start: number; end: number } | null>(null);

  // Reset the zoom window when switching to a different repeater.
  useEffect(() => {
    setBrushRange(null);
  }, [publicKey]);

  const isTracked = trackedTelemetryRepeaters.includes(publicKey);
  const slotsFull = trackedTelemetryRepeaters.length >= MAX_TRACKED && !isTracked;

  const allEntries = useMemo(() => [...entries, ...sensorEntries], [entries, sensorEntries]);

  // Discover unique LPP sensors across all history entries
  const lppMetrics = useMemo(() => {
    const seen = new Map<string, { type_name: string; channel: number; occurrence: number }>();
    for (const e of allEntries) {
      for (const { sensor: s, key: k, occurrence } of assignLppKeys(e.data.lpp_sensors ?? [])) {
        if (typeof s.value !== 'number') continue; // GPS and other multi-value readings
        if (!seen.has(k)) seen.set(k, { type_name: s.type_name, channel: s.channel, occurrence });
      }
    }
    const result: { key: string; config: MetricConfig; type_name: string; channel: number }[] = [];
    let colorIdx = 0;
    for (const [k, info] of seen) {
      const label =
        info.type_name.charAt(0).toUpperCase() +
        info.type_name.slice(1).replace(/_/g, ' ') +
        ` Ch${info.channel}` +
        (info.occurrence > 1 ? ` (${info.occurrence})` : '');
      const { unit } = lppDisplayUnit(info.type_name, 0, distanceUnit);
      result.push({
        key: k,
        config: { label, unit, color: LPP_COLORS[colorIdx % LPP_COLORS.length] },
        type_name: info.type_name,
        channel: info.channel,
      });
      colorIdx++;
    }
    return result;
  }, [allEntries, distanceUnit]);

  const allMetricKeys = useMemo(
    () => [...BUILTIN_METRICS, ...lppMetrics.map((m) => m.key)],
    [lppMetrics]
  );

  // Nothing picked, or the picked metric disappeared (e.g. different repeater):
  // battery, or the first sensor when there are only sensor rows.
  const defaultMetric =
    entries.length === 0 ? (lppMetrics[0]?.key ?? 'battery_volts') : 'battery_volts';
  const activeMetric = metric !== null && allMetricKeys.includes(metric) ? metric : defaultMetric;

  const isBuiltin = BUILTIN_METRICS.includes(activeMetric as BuiltinMetric);

  // The two kinds of metric can plot a different number of rows, so an
  // index-based zoom window does not carry over.
  const hasSensorEntries = sensorEntries.length > 0;
  useEffect(() => {
    if (hasSensorEntries) setBrushRange(null);
  }, [isBuiltin, hasSensorEntries]);

  const activeConfig: MetricConfig = useMemo(
    () =>
      isBuiltin
        ? {
            label: t(BUILTIN_METRIC_CONFIG[activeMetric as BuiltinMetric].labelKey),
            unit: BUILTIN_METRIC_CONFIG[activeMetric as BuiltinMetric].unit,
            color: BUILTIN_METRIC_CONFIG[activeMetric as BuiltinMetric].color,
          }
        : (lppMetrics.find((m) => m.key === activeMetric)?.config ?? {
            label: activeMetric,
            unit: '',
            color: 'hsl(var(--muted-foreground))',
          }),
    [isBuiltin, activeMetric, lppMetrics, t]
  );

  // Observer poll provenance per row, for the tooltip (chart points hold numbers only).
  const observerByTimestamp = useMemo(() => {
    const map = new Map<number, ObserverPollPointInfo>();
    for (const e of entries) {
      const info = observerPollInfo(e.data as Record<string, unknown>);
      if (info) map.set(e.timestamp, info);
    }
    return map;
  }, [entries]);

  const allPoints = useMemo(() => {
    // Sort chronologically so per-sample deltas compare against the true
    // predecessor (entries are not guaranteed ordered by the API).
    const sensorOnly = new Set(sensorEntries);
    const ordered = [...allEntries].sort((a, b) => a.timestamp - b.timestamp);
    let prevRecv: number | undefined;
    let prevSent: number | undefined;
    return ordered.map((e) => {
      const d = e.data;
      const recvErrors = d.recv_errors ?? undefined;
      const packetsReceived = d.packets_received;
      const packetsSent = d.packets_sent;
      // Per-sample deltas off the cumulative lifetime counters. A drop
      // (counter < previous) means the repeater rebooted and reset its
      // counters, so we emit no delta for that sample rather than a large
      // negative spike. The first sample has no predecessor, so no delta.
      const recvDelta =
        prevRecv != null && packetsReceived != null && packetsReceived >= prevRecv
          ? packetsReceived - prevRecv
          : undefined;
      const sentDelta =
        prevSent != null && packetsSent != null && packetsSent >= prevSent
          ? packetsSent - prevSent
          : undefined;
      if (packetsReceived != null) prevRecv = packetsReceived;
      if (packetsSent != null) prevSent = packetsSent;
      const point: Record<string, number | undefined> = {
        timestamp: e.timestamp,
        battery_volts: d.battery_volts,
        noise_floor_dbm: d.noise_floor_dbm,
        packets_received: packetsReceived,
        packets_sent: packetsSent,
        packets_received_delta: recvDelta,
        packets_sent_delta: sentDelta,
        recv_errors: recvErrors,
        recv_error_pct:
          recvErrors != null && packetsReceived != null && packetsReceived + recvErrors > 0
            ? +((recvErrors / (packetsReceived + recvErrors)) * 100).toFixed(2)
            : undefined,
        uptime_seconds: d.uptime_seconds,
        neighbor_count: d.neighbor_count,
        region_count: d.region_count,
        // 1 for a row read over SNMP (shown in the tooltip); not a chart series.
        from_snmp: telemetryPointSource(d as Record<string, unknown>) === 'snmp' ? 1 : undefined,
        // 1 for a sensor-only row; not a chart series.
        sensor_only: sensorOnly.has(e) ? 1 : undefined,
      };
      // Flatten LPP sensors into the point, converting units as needed
      for (const { sensor: s, key } of assignLppKeys(d.lpp_sensors ?? [])) {
        if (typeof s.value === 'number') {
          point[key] = lppDisplayUnit(s.type_name, s.value, distanceUnit).value;
        }
      }
      return point;
    });
  }, [allEntries, sensorEntries, distanceUnit]);

  // Sensor-only rows hold no status values: in a status metric they would cut
  // the line into loose dots, so they only join the sensor metrics.
  const chartData = useMemo(
    () => (isBuiltin ? allPoints.filter((p) => p.sensor_only !== 1) : allPoints),
    [allPoints, isBuiltin]
  );

  // Series descriptors drive axes, colors, labels, and tooltip formatting.
  // Cumulative counters render as filled areas on the left axis; derived
  // per-sample deltas render as gapped lines on a secondary right axis.
  const series = useMemo(() => {
    if (activeMetric === 'packets') {
      return [
        {
          key: 'packets_received',
          color: seriesColor(0, 'var(--cat-sky)'),
          axis: 'left' as const,
          line: false,
          label: t('repeater_series_received'),
        },
        {
          key: 'packets_sent',
          color: seriesColor(1, 'var(--cat-rose)'),
          axis: 'left' as const,
          line: false,
          label: t('repeater_series_sent'),
        },
        {
          key: 'packets_received_delta',
          color: seriesColor(2, 'var(--cat-teal)'),
          axis: 'right' as const,
          line: true,
          label: t('repeater_series_received_delta'),
        },
        {
          key: 'packets_sent_delta',
          color: seriesColor(3, 'var(--cat-amber)'),
          axis: 'right' as const,
          line: true,
          label: t('repeater_series_sent_delta'),
        },
      ];
    }
    // Errors have a meaning: no series of a made theme.
    if (activeMetric === 'recv_errors') {
      return [
        {
          key: 'recv_errors',
          color: cvdColor(0, 'var(--cat-red)'),
          axis: 'left' as const,
          line: false,
          label: t('repeater_rx_errors_label'),
        },
        {
          key: 'recv_error_pct',
          color: cvdColor(1, 'var(--cat-amber)'),
          axis: 'right' as const,
          line: false,
          label: t('repeater_series_error_rate'),
        },
      ];
    }
    return [
      {
        key: activeMetric,
        color: activeConfig.color,
        axis: 'left' as const,
        line: false,
        label: activeConfig.label,
      },
    ];
  }, [activeMetric, activeConfig, t, seriesColor, cvdColor]);

  const leftKeys = useMemo(
    () => series.filter((s) => s.axis === 'left').map((s) => s.key),
    [series]
  );
  const rightKeys = useMemo(
    () => series.filter((s) => s.axis === 'right').map((s) => s.key),
    [series]
  );

  // Brush-controlled viewport. Indices are clamped to the current data length
  // so a stale range from a previous repeater can never index out of bounds.
  const lastIndex = Math.max(0, chartData.length - 1);
  const brushStart = brushRange ? Math.min(brushRange.start, lastIndex) : 0;
  const brushEnd = brushRange ? Math.min(brushRange.end, lastIndex) : lastIndex;

  const visibleData = useMemo(
    () => chartData.slice(brushStart, brushEnd + 1),
    [chartData, brushStart, brushEnd]
  );

  // Y extents bound to the visible window so zooming re-tightens the axis.
  const leftDomain = useMemo(
    () => paddedDomain(collectValues(visibleData, leftKeys)),
    [visibleData, leftKeys]
  );
  const rightDomain = useMemo(
    () => (rightKeys.length ? paddedDomain(collectValues(visibleData, rightKeys)) : undefined),
    [visibleData, rightKeys]
  );

  // Tick precision tracks each axis's current span so zooming into a flat
  // series (e.g. battery voltage) keeps labels clean instead of leaking
  // floating-point noise into the rendered tick text.
  const leftTickDecimals = useMemo(
    () => tickDecimals(leftDomain ? leftDomain[1] - leftDomain[0] : undefined),
    [leftDomain]
  );
  const rightTickDecimals = useMemo(
    () => tickDecimals(rightDomain ? rightDomain[1] - rightDomain[0] : undefined),
    [rightDomain]
  );

  const handleBrushChange = (range: { startIndex?: number; endIndex?: number }) => {
    if (typeof range.startIndex === 'number' && typeof range.endIndex === 'number') {
      setBrushRange({ start: range.startIndex, end: range.endIndex });
    }
  };

  // Reference-style wheel-zoom / drag-pan driving the existing brush window
  // (index space). The pure math is shared with the other charts via chartZoom.
  // The handlers live in <BrushZoomWrap> so the large chart panel's copy zooms too.
  const [isPanning, setIsPanning] = useState(false);
  const zoom: BrushZoom = {
    view: [brushStart, brushEnd],
    full: [0, lastIndex],
    apply: (w: ChartWindow) => {
      const s = Math.max(0, Math.round(w[0]));
      const e = Math.min(lastIndex, Math.round(w[1]));
      if (e - s < 1) return;
      if (s <= 0 && e >= lastIndex) setBrushRange(null);
      else setBrushRange({ start: s, end: e });
    },
    onPanning: setIsPanning,
  };

  const formatSeriesValue = (key: string, value: number): string => {
    if (key === 'recv_error_pct') return `${cleanNumber(value)}%`;
    if (activeMetric === 'uptime_seconds') return formatUptime(value);
    const suffix =
      activeConfig.unit && activeMetric !== 'packets' && activeMetric !== 'recv_errors'
        ? ` ${activeConfig.unit}`
        : '';
    return `${cleanNumber(value)}${suffix}`;
  };

  // Custom tooltip so each row carries a color swatch matching its line -
  // essential for the multi-series packets view where four values overlap.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderTooltip = ({ active, payload, label }: any) => {
    if (!active || !Array.isArray(payload) || payload.length === 0) return null;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rows = (payload as any[]).filter((p) => p.value != null);
    if (rows.length === 0) return null;
    const fromSnmp = payload[0]?.payload?.from_snmp === 1;
    const observer = observerByTimestamp.get(Number(label));
    return (
      <div style={{ ...CHART_TOOLTIP_STYLE.contentStyle, padding: '6px 9px' }}>
        <div style={{ ...CHART_TOOLTIP_STYLE.labelStyle, marginBottom: 4 }}>
          {formatShortDateTime(Number(label))}
        </div>
        {fromSnmp && (
          <div style={{ ...CHART_TOOLTIP_STYLE.labelStyle, marginBottom: 4 }}>
            {t('repeater_telemetry_source_snmp')}
          </div>
        )}
        {observer && (
          <div style={{ ...CHART_TOOLTIP_STYLE.labelStyle, marginBottom: 4 }}>
            <div>{t('repeater_telemetry_source_observer_poll', { name: observer.name })}</div>
            <div>
              {observer.keyStatus === 'verified'
                ? t('repeater_telemetry_observer_key_verified')
                : observer.keyStatus === 'unverified'
                  ? t('repeater_telemetry_observer_key_unverified')
                  : t('repeater_telemetry_observer_key_none')}
              {observer.access === 'guest'
                ? ` · ${t('repeater_telemetry_observer_access_guest')}`
                : observer.access === 'read_only'
                  ? ` · ${t('repeater_telemetry_observer_access_read_only')}`
                  : observer.access === 'read_write'
                    ? ` · ${t('repeater_telemetry_observer_access_read_write')}`
                    : ''}
            </div>
            {(observer.snr !== null || observer.rssi !== null) && (
              <div>
                {t('repeater_telemetry_observer_signal', {
                  snr: observer.snr ?? '-',
                  rssi: observer.rssi ?? '-',
                })}
              </div>
            )}
          </div>
        )}
        {rows.map((p) => {
          const key = String(p.dataKey ?? p.name);
          const s = series.find((x) => x.key === key);
          const color = s?.color ?? (p.color as string);
          const numVal = typeof p.value === 'number' ? p.value : Number(p.value);
          return (
            <div key={key} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  backgroundColor: color,
                  flexShrink: 0,
                }}
              />
              <span style={CHART_TOOLTIP_STYLE.labelStyle}>{s?.label ?? key}:</span>
              <span style={{ color: 'hsl(var(--popover-foreground))' }}>
                {formatSeriesValue(key, numVal)}
              </span>
            </div>
          );
        })}
      </div>
    );
  };

  const handleToggle = async () => {
    setToggling(true);
    try {
      await onToggleTrackedTelemetry(publicKey);
    } finally {
      setToggling(false);
    }
  };

  const repeaterName = useMemo(
    () => contacts.find((c) => c.public_key === publicKey)?.name ?? publicKey.slice(0, 12),
    [contacts, publicKey]
  );

  // Exports the full stored history, not the brushed viewport - the button is
  // about archiving the data, while the brush is a chart-reading aid.
  const handleDownloadCsv = () => {
    const csv = buildTelemetryCsv(allPoints, buildCsvColumns(lppMetrics, t));
    // Excel only detects UTF-8 in a CSV via the BOM, and LPP units include
    // non-ASCII characters such as "°C".
    const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8;' });
    downloadBlob(blob, telemetryCsvFilename(repeaterName, new Date()));
  };

  const trackedNames = useMemo(() => {
    if (!slotsFull) return [];
    return trackedTelemetryRepeaters.map((key) => {
      const contact = contacts.find((c) => c.public_key === key);
      return { key, name: contact?.name ?? key.slice(0, 12) };
    });
  }, [slotsFull, trackedTelemetryRepeaters, contacts]);

  return (
    <div className="border border-border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-3 py-2 bg-muted/50 border-b border-border">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-medium">{t('repeater_telemetry_history_title')}</h3>
          {allEntries.length > 0 && (
            <span className="text-micro text-muted-foreground">
              {t('repeater_samples_count', { count: allEntries.length })}
            </span>
          )}
        </div>
        {allEntries.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={handleDownloadCsv}
            title={t('repeater_download_csv_title')}
          >
            <Download className="h-3.5 w-3.5 mr-1.5" aria-hidden="true" />
            {t('repeater_download_csv_button')}
          </Button>
        )}
      </div>
      <div className="p-3">
        {/* Explanation + tracking toggle */}
        <div className="mb-3 space-y-3">
          <p className="text-xs text-muted-foreground leading-relaxed">
            {t('repeater_history_explanation_before_endpoint')}{' '}
            {/* eslint-disable-next-line i18next/no-literal-string */}
            <code className="text-tiny">POST /api/contacts/&lt;key&gt;/repeater/status</code>
            {t('repeater_history_explanation_after_endpoint')}{' '}
            <a
              href="#settings/contacts"
              className="underline text-primary hover:text-primary/80 transition-colors"
            >
              {t('repeater_history_explanation_link_label')}
            </a>
            {t('repeater_history_explanation_after_link', { max: MAX_TRACKED })}
          </p>

          {isTracked ? (
            <Button
              variant="outline"
              onClick={handleToggle}
              disabled={toggling}
              className="border-destructive/50 text-destructive hover:bg-destructive/10"
            >
              {toggling ? t('repeater_updating') : t('repeater_remove_tracking_button')}
            </Button>
          ) : slotsFull ? (
            <div className="space-y-2">
              <Button variant="outline" disabled>
                {t('repeater_tracking_full', {
                  count: trackedTelemetryRepeaters.length,
                  max: MAX_TRACKED,
                })}
              </Button>
              <p className="text-xs text-muted-foreground">
                {t('repeater_disable_tracking_hint', {
                  names: trackedNames.map((tr) => tr.name).join(', '),
                })}
              </p>
            </div>
          ) : (
            <Button
              variant="outline"
              onClick={handleToggle}
              disabled={toggling}
              className="border-success/50 text-success-text hover:bg-success/10"
            >
              {toggling ? t('repeater_updating') : t('repeater_opt_in_tracking_button')}
            </Button>
          )}

          {isTracked && <RepeaterClockSyncToggle publicKey={publicKey} />}
        </div>

        <Separator className="mb-3" />

        {/* Metric selector */}
        <div className="flex flex-wrap gap-1 mb-2">
          {BUILTIN_METRICS.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMetric(m)}
              className={cn(
                'text-tiny px-2 py-0.5 rounded transition-colors',
                activeMetric === m
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent'
              )}
            >
              {t(BUILTIN_METRIC_CONFIG[m].labelKey)}
            </button>
          ))}
          {lppMetrics.map((m) => (
            <button
              key={m.key}
              type="button"
              onClick={() => setMetric(m.key)}
              className={cn(
                'text-tiny px-2 py-0.5 rounded transition-colors',
                activeMetric === m.key
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent'
              )}
            >
              {m.config.label}
            </button>
          ))}
        </div>

        {chartData.length === 0 ? (
          <p className="text-sm text-muted-foreground italic">{t('repeater_history_no_data')}</p>
        ) : (
          <ExpandableChart
            title={t('repeater_telemetry_history_title')}
            marks={{ graph: 'repeater-telemetry', subject: contactSubject(publicKey) }}
            timeRange={
              visibleData.length > 1
                ? [
                    Number(visibleData[0].timestamp),
                    Number(visibleData[visibleData.length - 1].timestamp),
                  ]
                : null
            }
          >
            <BrushZoomWrap zoom={zoom} isPanning={isPanning} hint={t('chart_zoom_hint')}>
              <ResponsiveContainer width="100%" height={210}>
                <AreaChart
                  // recharts' brush draws NaN when its end index outruns the rows it
                  // still holds, so start fresh when the number of rows changes.
                  key={chartData.length}
                  data={chartData}
                  margin={{
                    top: 4,
                    right: rightKeys.length ? 8 : 4,
                    bottom: 0,
                    left: -8,
                  }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="hsl(var(--border))"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="timestamp"
                    type="number"
                    domain={['dataMin', 'dataMax']}
                    tick={CHART_AXIS_TICK}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={formatShortDateTime}
                  />
                  <YAxis
                    yAxisId="left"
                    domain={leftDomain}
                    tick={CHART_AXIS_TICK}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(v) =>
                      activeMetric === 'uptime_seconds'
                        ? formatUptime(v)
                        : v.toFixed(leftTickDecimals)
                    }
                  />
                  {rightKeys.length > 0 && (
                    <YAxis
                      yAxisId="right"
                      orientation="right"
                      domain={rightDomain}
                      tick={CHART_AXIS_TICK}
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v) =>
                        activeMetric === 'recv_errors'
                          ? `${v.toFixed(rightTickDecimals)}%`
                          : v.toFixed(rightTickDecimals)
                      }
                    />
                  )}
                  {!isPanning && (
                    <RechartsTooltip
                      cursor={{
                        stroke: 'hsl(var(--muted-foreground))',
                        strokeWidth: 1,
                        strokeDasharray: '3 3',
                      }}
                      content={renderTooltip}
                    />
                  )}
                  {series.map((s) => (
                    <Area
                      key={s.key}
                      type="linear"
                      dataKey={s.key}
                      yAxisId={s.axis}
                      isAnimationActive={false}
                      // Status rows without sensor readings sit between the
                      // pushed ones; do not let them break a sensor line.
                      connectNulls={!isBuiltin && hasSensorEntries}
                      stroke={s.color}
                      fill={s.color}
                      fillOpacity={s.line ? 0 : 0.15}
                      strokeWidth={1.5}
                      dot={{
                        r: 4,
                        fill: s.color,
                        strokeWidth: 1.5,
                        stroke: 'hsl(var(--popover))',
                      }}
                      activeDot={{
                        r: 6,
                        fill: s.color,
                        strokeWidth: 2,
                        stroke: 'hsl(var(--popover))',
                      }}
                    />
                  ))}
                  {chartData.length > 2 && (
                    <Brush
                      dataKey="timestamp"
                      height={22}
                      travellerWidth={8}
                      stroke="hsl(var(--muted-foreground))"
                      fill="hsl(var(--muted))"
                      tickFormatter={(ts) => formatShortDateTime(Number(ts))}
                      startIndex={brushStart}
                      endIndex={brushEnd}
                      onChange={handleBrushChange}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </BrushZoomWrap>
          </ExpandableChart>
        )}
      </div>
    </div>
  );
}
