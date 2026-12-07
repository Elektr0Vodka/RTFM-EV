/**
 * MeshPacketTypesPanel.tsx
 *
 * The "Packet types" view of the Mesh Health page: received packets over time,
 * split by payload type, route (flood, transport flood, direct, transport
 * direct) or path hash size (1, 2 or 3 bytes). The other two dimensions work as
 * filters, so a flood of, say, transport-flood text messages with 2-byte
 * hashes stands out. Read-only: it counts stored packets and sends nothing.
 *
 * One report (`GET /api/packets/type-traffic`, from a per-minute rollup) feeds
 * the tiles and the chart; switching the split, a filter or the chart style
 * needs no new request.
 *
 * Rendered inside the MeshHealthView shell, which owns the header, the tab
 * pill, the shared time-window selector and refresh.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useT, type TFn } from '../i18n';
import { useSeriesColor } from '../hooks/useCvdColors';
import { ZoomableBinChart } from './charts/ZoomableBinChart';
import { typeColor } from './mynode/packetTypeColors';
import {
  type TimeWindow,
  StatTile,
  fmtBucketTime,
  ChartYGrid,
  ChartTimeAxis,
} from './meshHealthShared';
import {
  NOTHING_HIDDEN,
  TRAFFIC_DIMENSIONS,
  buildBuckets,
  bucketTotal,
  dimensionValues,
  toggleHidden,
  type DimensionValue,
  type HiddenValues,
  type PacketTypeTrafficReport,
  type TrafficBucket,
  type TrafficDimension,
} from '../utils/packetTypeTraffic';

interface Props {
  selectedWindow: TimeWindow;
  /** Incremented by the shell's refresh button to force a re-fetch. */
  refreshKey: number;
  /** Reports loading state up to the shell so the refresh spinner can reflect it. */
  onLoadingChange?: (loading: boolean) => void;
}

type ChartStyle = 'lines' | 'stacked';

const DIMENSION_LABEL_KEYS: Record<TrafficDimension, string> = {
  type: 'mesh_ptypes_split_type',
  route: 'mesh_ptypes_split_route',
  hash: 'mesh_ptypes_split_hash',
};

const ROUTE_LABEL_KEYS: Record<string, string> = {
  Flood: 'mesh_ptypes_route_flood',
  TransportFlood: 'mesh_ptypes_route_transport_flood',
  Direct: 'mesh_ptypes_route_direct',
  TransportDirect: 'mesh_ptypes_route_transport_direct',
  Unknown: 'mesh_ptypes_unknown',
};

const HASH_LABEL_KEYS: Record<string, string> = {
  '1': 'mesh_ptypes_hash_1',
  '2': 'mesh_ptypes_hash_2',
  '3': 'mesh_ptypes_hash_3',
  '0': 'mesh_ptypes_unknown',
};

// Own colours, not theme tokens: several themes give --info and --primary the
// same blue. Unknown values are grey.
const UNKNOWN_COLOR = 'hsl(220, 9%, 55%)';
const ROUTE_COLORS: Record<string, string> = {
  Flood: 'hsl(192, 78%, 46%)',
  TransportFlood: 'hsl(336, 70%, 56%)',
  Direct: 'hsl(135, 60%, 44%)',
  TransportDirect: 'hsl(40, 85%, 50%)',
};
const HASH_COLORS: Record<string, string> = {
  '1': 'hsl(222, 68%, 58%)',
  '2': 'hsl(28, 82%, 54%)',
  '3': 'hsl(282, 58%, 54%)',
};

/** Shown name of a dimension value; payload types keep their protocol names. */
function valueLabel(dimension: TrafficDimension, value: string, t: TFn): string {
  if (dimension === 'route') return ROUTE_LABEL_KEYS[value] ? t(ROUTE_LABEL_KEYS[value]) : value;
  if (dimension === 'hash') return HASH_LABEL_KEYS[value] ? t(HASH_LABEL_KEYS[value]) : value;
  return value === 'UNKNOWN' ? t('mesh_ptypes_unknown') : value;
}

function valueColor(dimension: TrafficDimension, value: string): string {
  if (dimension === 'route') return ROUTE_COLORS[value] ?? UNKNOWN_COLOR;
  if (dimension === 'hash') return HASH_COLORS[value] ?? UNKNOWN_COLOR;
  return value === 'UNKNOWN' ? UNKNOWN_COLOR : typeColor(value);
}

const compact = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat();

function bucketSizeText(seconds: number, t: TFn): string {
  if (seconds < 3600) return t('mesh_ptypes_bucket_minutes', { count: Math.round(seconds / 60) });
  if (seconds < 86400) return t('mesh_ptypes_bucket_hours', { count: Math.round(seconds / 3600) });
  return t('mesh_ptypes_bucket_days', { count: Math.round(seconds / 86400) });
}

function trafficUrl(selectedWindow: TimeWindow): string {
  const endTs = Math.floor(Date.now() / 1000);
  const startTs = Math.floor(endTs - selectedWindow.hours * 3600);
  return `./api/packets/type-traffic?start_ts=${startTs}&end_ts=${endTs}`;
}

interface Series {
  value: string;
  label: string;
  color: string;
}

// ─── Chart ────────────────────────────────────────────────────────────────────

function TrafficChart({
  buckets,
  series,
  style,
  label,
}: {
  buckets: TrafficBucket[];
  /** Series to draw, bottom of the stack first. */
  series: Series[];
  style: ChartStyle;
  label: string;
}) {
  const t = useT();
  const [hov, setHov] = useState<number | null>(null);
  const W = 360;
  const H = 150;
  const pad = { top: 8, right: 8, bottom: 18, left: 30 };
  const pw = W - pad.left - pad.right;
  const ph = H - pad.top - pad.bottom;
  const n = buckets.length;
  const shown = series.map((s) => s.value);

  const maxVal = Math.max(
    1,
    ...buckets.map((b) =>
      style === 'stacked'
        ? bucketTotal(b, shown)
        : Math.max(0, ...shown.map((v) => b.counts[v] ?? 0))
    )
  );
  const xOf = (i: number) => pad.left + (n > 1 ? (i / (n - 1)) * pw : pw / 2);
  const yOf = (v: number) => pad.top + ph - (v / maxVal) * ph;
  const spanSeconds = n > 1 ? buckets[n - 1].ts - buckets[0].ts : 0;
  const slot = n > 1 ? pw / (n - 1) : pw;

  // Running totals for the stacked style: base[k][i] is the bottom of series k.
  const tops: number[][] = [];
  if (style === 'stacked') {
    const running = new Array<number>(n).fill(0);
    for (const value of shown) {
      for (let i = 0; i < n; i++) running[i] += buckets[i].counts[value] ?? 0;
      tops.push([...running]);
    }
  }

  const hb = hov !== null && hov < n ? buckets[hov] : null;
  const tipRows = hb
    ? series
        .map((s) => ({ ...s, count: hb.counts[s.value] ?? 0 }))
        .filter((s) => s.count > 0)
        .sort((a, b) => b.count - a.count)
        .slice(0, 8)
    : [];
  const TIP_W = 132;
  const TIP_H = 25 + tipRows.length * 10;
  let tipX = 0;
  if (hb !== null) {
    tipX = xOf(hov as number);
    if (tipX < pad.left + TIP_W / 2) tipX = pad.left + TIP_W / 2;
    if (tipX > W - pad.right - TIP_W / 2) tipX = W - pad.right - TIP_W / 2;
  }

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full h-auto"
      role="img"
      aria-label={label}
      data-testid="packet-types-chart"
    >
      <ChartYGrid
        max={maxVal}
        left={pad.left}
        right={W - pad.right}
        yOf={yOf}
        format={(v) => compact.format(v)}
      />
      {style === 'stacked'
        ? series.map((s, k) => {
            const top = tops[k];
            const bottom = k > 0 ? tops[k - 1] : new Array<number>(n).fill(0);
            const upper = top.map((v, i) => `${xOf(i)},${yOf(v)}`);
            const lower = bottom.map((v, i) => `${xOf(i)},${yOf(v)}`).reverse();
            return (
              <polygon
                key={s.value}
                data-testid="packet-types-area"
                points={[...upper, ...lower].join(' ')}
                fill={s.color}
                fillOpacity={0.75}
                stroke={s.color}
                strokeWidth={0.6}
                strokeLinejoin="round"
              />
            );
          })
        : series.map((s) => (
            <polyline
              key={s.value}
              data-testid="packet-types-line"
              points={buckets.map((b, i) => `${xOf(i)},${yOf(b.counts[s.value] ?? 0)}`).join(' ')}
              fill="none"
              stroke={s.color}
              strokeWidth={1.2}
              strokeLinejoin="round"
            />
          ))}
      <ChartTimeAxis times={buckets.map((b) => b.ts)} xOf={xOf} y={H - 4} />
      {hb !== null && (
        <>
          <line
            x1={xOf(hov as number)}
            x2={xOf(hov as number)}
            y1={pad.top}
            y2={pad.top + ph}
            stroke="hsl(var(--muted-foreground))"
            strokeWidth={0.5}
            strokeDasharray="2,2"
          />
          <g transform={`translate(${tipX},${pad.top + 2})`} data-testid="packet-types-tooltip">
            <rect
              x={-TIP_W / 2}
              y={0}
              width={TIP_W}
              height={TIP_H}
              rx={2}
              fill="hsl(var(--popover))"
              stroke="hsl(var(--border))"
              strokeWidth={0.5}
              style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.3))' }}
            />
            <text
              x={0}
              y={10}
              textAnchor="middle"
              fontSize={7}
              fontWeight={600}
              fill="hsl(var(--popover-foreground))"
            >
              {fmtBucketTime(hb.ts * 1000, spanSeconds)}
            </text>
            <text
              x={0}
              y={19}
              textAnchor="middle"
              fontSize={7}
              fill="hsl(var(--popover-foreground))"
            >
              {t('mesh_ptypes_tooltip_total', { count: whole.format(bucketTotal(hb, shown)) })}
            </text>
            {tipRows.map((row, index) => (
              <text
                key={row.value}
                x={-TIP_W / 2 + 6}
                y={29 + index * 10}
                fontSize={7}
                fill={row.color}
              >
                {`${row.label}: ${whole.format(row.count)}`}
              </text>
            ))}
          </g>
        </>
      )}
      {buckets.map((_, i) => (
        <rect
          key={i}
          data-testid="packet-types-hover-target"
          x={Math.max(pad.left, xOf(i) - slot / 2)}
          y={pad.top}
          width={n > 1 ? slot : pw}
          height={ph}
          fill="transparent"
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
    </svg>
  );
}

// ─── Small pieces ─────────────────────────────────────────────────────────────

function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { key: T; label: string }[];
  value: T;
  onChange: (key: T) => void;
}) {
  return (
    <div role="group" aria-label={label} className="flex gap-1 rounded-md bg-muted p-0.5">
      {options.map((option) => (
        <button
          key={option.key}
          type="button"
          aria-pressed={value === option.key}
          onClick={() => onChange(option.key)}
          className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
            value === option.key
              ? 'bg-primary text-primary-foreground'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A value that can be switched on or off, with its colour and total. */
function ToggleChip({
  label,
  color,
  total,
  on,
  onToggle,
}: {
  label: string;
  color?: string;
  total: number;
  on: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      className={`flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
        on
          ? 'border-border text-foreground hover:bg-accent'
          : 'border-dashed border-border text-muted-foreground line-through opacity-60 hover:opacity-100'
      }`}
    >
      {color && (
        <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: color }} />
      )}
      {label}
      <span className="tabular-nums text-muted-foreground">{compact.format(total)}</span>
    </button>
  );
}

// ─── Main panel ───────────────────────────────────────────────────────────────

export function MeshPacketTypesPanel({ selectedWindow, refreshKey, onLoadingChange }: Props) {
  const t = useT();
  const seriesColor = useSeriesColor();
  const [report, setReport] = useState<PacketTypeTrafficReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [splitBy, setSplitBy] = useState<TrafficDimension>('type');
  const [style, setStyle] = useState<ChartStyle>('lines');
  const [hidden, setHidden] = useState<HiddenValues>(NOTHING_HIDDEN);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  // Every request gets a number and only the newest may show its answer, so a
  // slow refresh that lands after a window switch is dropped.
  const latestRequest = useRef(0);
  const load = useCallback(
    (visible: boolean) => {
      const request = ++latestRequest.current;
      if (visible) {
        setLoading(true);
        setError(null);
      }
      fetch(trafficUrl(selectedWindow))
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<PacketTypeTrafficReport>;
        })
        .then((body) => {
          if (request !== latestRequest.current) return;
          setReport(body);
          setLoading(false);
        })
        .catch((err: unknown) => {
          if (request !== latestRequest.current) return;
          // A failed background refresh keeps what is on the page.
          if (visible) {
            setError(err instanceof Error ? err.message : t('mesh_health_error_failed_to_load'));
          }
          setLoading(false);
        });
    },
    [selectedWindow, t]
  );

  useEffect(() => {
    load(true);
    const requests = latestRequest;
    return () => {
      requests.current += 1;
    };
  }, [load, refreshKey]);

  // Auto-refresh: only for short windows, minimum 30s cadence.
  useEffect(() => {
    if (!selectedWindow.autoRefresh) return;
    const id = setInterval(() => load(false), 30_000);
    return () => clearInterval(id);
  }, [selectedWindow, load]);

  // Every value of each dimension, with a stable colour index for colourblind mode.
  const values = useMemo(() => {
    const empty: Record<TrafficDimension, DimensionValue[]> = { type: [], route: [], hash: [] };
    if (!report) return empty;
    return {
      type: dimensionValues(report, 'type'),
      route: dimensionValues(report, 'route'),
      hash: dimensionValues(report, 'hash'),
    };
  }, [report]);

  const allSeries: Series[] = useMemo(
    () =>
      values[splitBy].map((v, index) => ({
        value: v.value,
        label: valueLabel(splitBy, v.value, t),
        color: seriesColor(index, valueColor(splitBy, v.value)),
      })),
    [values, splitBy, seriesColor, t]
  );
  const shownSeries = useMemo(
    () => allSeries.filter((s) => !hidden[splitBy].has(s.value)),
    [allSeries, hidden, splitBy]
  );

  const buckets = useMemo(
    () => (report ? buildBuckets(report, splitBy, hidden) : []),
    [report, splitBy, hidden]
  );

  // Totals per series value under the filters of the other two dimensions.
  const seriesTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const bucket of buckets) {
      for (const [value, count] of Object.entries(bucket.counts)) {
        totals[value] = (totals[value] ?? 0) + count;
      }
    }
    return totals;
  }, [buckets]);

  const shownValues = shownSeries.map((s) => s.value);
  const shownTotal = shownValues.reduce((sum, v) => sum + (seriesTotals[v] ?? 0), 0);
  let peak: TrafficBucket | null = null;
  let peakCount = 0;
  for (const bucket of buckets) {
    const total = bucketTotal(bucket, shownValues);
    if (total > peakCount) {
      peak = bucket;
      peakCount = total;
    }
  }
  const top = shownSeries.reduce<Series | null>(
    (best, s) =>
      best === null || (seriesTotals[s.value] ?? 0) > (seriesTotals[best.value] ?? 0) ? s : best,
    null
  );
  const topCount = top ? (seriesTotals[top.value] ?? 0) : 0;
  const percent = (count: number) => (shownTotal > 0 ? Math.round((count / shownTotal) * 100) : 0);

  const anyHidden = TRAFFIC_DIMENSIONS.some((d) => hidden[d].size > 0);
  const hasData = report != null && report.total_packets > 0;
  const heading = t('mesh_ptypes_chart_heading');
  const windowSpan = report ? report.bucket_count * report.bucket_seconds : 0;

  return (
    <>
      <p className="text-xs text-muted-foreground">{t('mesh_ptypes_caption')}</p>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {report && !hasData && !error && (
        <p className="text-xs text-muted-foreground">{t('mesh_ptypes_empty')}</p>
      )}

      {report && hasData && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatTile
            label={t('mesh_ptypes_tile_packets')}
            value={whole.format(shownTotal)}
            sub={
              anyHidden
                ? t('mesh_ptypes_tile_packets_filtered', {
                    count: whole.format(report.total_packets),
                  })
                : undefined
            }
          />
          <StatTile
            label={t('mesh_ptypes_tile_peak')}
            value={whole.format(peakCount)}
            sub={peak ? fmtBucketTime(peak.ts * 1000, windowSpan) : undefined}
          />
          <StatTile
            label={t('mesh_ptypes_tile_top')}
            value={top && topCount > 0 ? top.label : '-'}
            sub={
              top && topCount > 0
                ? t('mesh_ptypes_share', { percent: percent(topCount) })
                : undefined
            }
          />
          <StatTile
            label={t('mesh_ptypes_tile_bucket')}
            value={bucketSizeText(report.bucket_seconds, t)}
            sub={t('mesh_ptypes_tile_bucket_sub', { count: report.bucket_count })}
          />
        </div>
      )}

      {report && hasData && (
        <div className="rounded border border-border bg-background p-2.5">
          <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
            <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              {heading}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[10px] text-muted-foreground">
                {t('mesh_ptypes_split_label')}
              </span>
              <Segmented
                label={t('mesh_ptypes_split_label')}
                options={TRAFFIC_DIMENSIONS.map((d) => ({
                  key: d,
                  label: t(DIMENSION_LABEL_KEYS[d]),
                }))}
                value={splitBy}
                onChange={setSplitBy}
              />
              <Segmented
                label={t('mesh_ptypes_style_label')}
                options={[
                  { key: 'lines' as const, label: t('mesh_ptypes_style_lines') },
                  { key: 'stacked' as const, label: t('mesh_ptypes_style_stacked') },
                ]}
                value={style}
                onChange={setStyle}
              />
            </div>
          </div>

          <div
            className="mb-1.5 flex flex-wrap items-center gap-1"
            data-testid="packet-types-legend"
          >
            {allSeries.map((s) => (
              <ToggleChip
                key={s.value}
                label={s.label}
                color={s.color}
                total={seriesTotals[s.value] ?? 0}
                on={!hidden[splitBy].has(s.value)}
                onToggle={() => setHidden((h) => toggleHidden(h, splitBy, s.value))}
              />
            ))}
          </div>

          {shownSeries.length > 0 ? (
            <ZoomableBinChart
              items={buckets}
              plotLeftFrac={30 / 360}
              title={heading}
              timeOf={(b) => b.ts}
              legend={shownSeries.map((s) => ({ label: s.label, color: s.color }))}
            >
              {(visible) => (
                <TrafficChart
                  buckets={visible}
                  series={shownSeries}
                  style={style}
                  label={heading}
                />
              )}
            </ZoomableBinChart>
          ) : (
            <p className="py-6 text-center text-xs text-muted-foreground">
              {t('mesh_ptypes_none_shown')}
            </p>
          )}

          <div className="mt-2 space-y-1">
            {TRAFFIC_DIMENSIONS.filter((d) => d !== splitBy).map((dimension) => (
              <div
                key={dimension}
                className="flex flex-wrap items-center gap-1"
                data-testid={`packet-types-filter-${dimension}`}
              >
                <span className="mr-1 text-[10px] text-muted-foreground">
                  {t(DIMENSION_LABEL_KEYS[dimension])}
                </span>
                {values[dimension].map((v) => (
                  <ToggleChip
                    key={v.value}
                    label={valueLabel(dimension, v.value, t)}
                    total={v.total}
                    on={!hidden[dimension].has(v.value)}
                    onToggle={() => setHidden((h) => toggleHidden(h, dimension, v.value))}
                  />
                ))}
              </div>
            ))}
            {anyHidden && (
              <button
                type="button"
                onClick={() => setHidden(NOTHING_HIDDEN)}
                className="rounded px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                {t('mesh_ptypes_show_all')}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
