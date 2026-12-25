/**
 * MeshRequestsPanel.tsx
 *
 * The "Requests" view of the Mesh Health page. Single-node view of REQUEST /
 * ANON_REQUEST / RESPONSE traffic this node has actually heard over RF. It makes
 * no answered/unanswered ("wasted") judgment, because a RESPONSE routed back
 * along a path this node is not on is never heard here.
 *
 * Mirrors the shape of the EU Meshcore Analyzer's request-health tab (stat
 * cards, a flood/direct split, a volume-over-time chart, and a src->dest pair
 * table) but reframed honestly for one connected node.
 *
 * Rendered inside the MeshHealthView shell, which owns the header, the
 * Adverts/Requests pill, the shared time-window selector, and refresh. This
 * panel returns only its content blocks.
 */

import { useEffect, useState } from 'react';
import { apiFetch } from '../api';
import { useT } from '../i18n';
import { ZoomableBinChart } from './charts/ZoomableBinChart';
import { ChartHoverTooltip } from './charts/ChartHoverTooltip';
import { useChartHeight, useChartWidth } from './charts/useChartSize';
import {
  type TimeWindow,
  relTime,
  StatTile,
  DistBars,
  fmtBucketTime,
  ChartYGrid,
  ChartTimeAxis,
} from './meshHealthShared';
import { setVisibleInterval } from '../utils/visibleInterval';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableScroll,
} from './ui/table';
import { INSTALL } from '../eventMarks/subject';

// ─── Types ──────────────────────────────────────────────────────────────────

interface RequestTrafficTotals {
  requests: number;
  anon_requests: number;
  responses: number;
  flood_requests: number;
  direct_requests: number;
}
export interface RequestTrafficBucket {
  bucket_ts: number;
  flood: number;
  direct: number;
  responses: number;
}
interface RequestTrafficPair {
  src_hash: string;
  dest_hash: string;
  requests: number;
  flood: number;
  direct: number;
  last_ts: number;
}
export interface RequestTrafficResponse {
  start_ts: number;
  end_ts: number;
  totals: RequestTrafficTotals;
  series: RequestTrafficBucket[];
  pairs: RequestTrafficPair[];
}

interface Props {
  selectedWindow: TimeWindow;
  /** Incremented by the shell's refresh button to force a re-fetch. */
  refreshKey: number;
  /** Reports loading state up to the shell so the refresh spinner can reflect it. */
  onLoadingChange?: (loading: boolean) => void;
}

const FLOOD_COLOR = 'hsl(var(--warning))';
const DIRECT_COLOR = 'hsl(var(--success))';
const RESPONSE_COLOR = 'hsl(var(--info))';

/** Chart padding in pixels; the left gutter holds the y labels. */
const CHART_PAD = { top: 10, right: 8, bottom: 22, left: 32 };

// ─── Volume over time (stacked flood/direct bars + responses line) ─────────────

export function VolumeChart({ series }: { series: RequestTrafficBucket[] }) {
  const t = useT();
  const [hov, setHov] = useState<number | null>(null);
  const [boxRef, W] = useChartWidth();
  const H = useChartHeight();
  const pad = CHART_PAD;
  const pw = W - pad.left - pad.right;
  const ph = H - pad.top - pad.bottom;

  const maxStack = Math.max(...series.map((b) => b.flood + b.direct), 0);
  const maxResp = Math.max(...series.map((b) => b.responses), 0);
  const maxVal = Math.max(maxStack, maxResp, 1);

  const n = series.length;
  const slot = pw / Math.max(n, 1);
  const barW = Math.max(slot * 0.7, 1);

  const yOf = (v: number) => pad.top + ph - (v / maxVal) * ph;
  const centerX = (i: number) => pad.left + i * slot + slot / 2;

  const respPoints = series.map((b, i) => `${centerX(i)},${yOf(b.responses)}`).join(' ');

  const spanSeconds = n > 1 ? series[n - 1].bucket_ts - series[0].bucket_ts : 0;

  // Guard the hovered bucket: after a zoom/pan the sliced `series` shrinks while
  // `hov` (set on a prior hover) can still point past the new end, so read it
  // defensively instead of `series[hov]` directly (which crashed the page).
  const hb = hov !== null && hov < series.length ? series[hov] : null;

  return (
    <div ref={boxRef} className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        width="100%"
        height={H}
        className="block"
        role="img"
        aria-label={t('mesh_health_req_volume_heading')}
      >
        <ChartYGrid max={maxVal} left={pad.left} right={W - pad.right} yOf={yOf} />
        <ChartTimeAxis times={series.map((b) => b.bucket_ts)} xOf={centerX} y={H - 6} />
        {series.map((b, i) => {
          const x = pad.left + i * slot + (slot - barW) / 2;
          const floodH = (b.flood / maxVal) * ph;
          const directH = (b.direct / maxVal) * ph;
          const floodY = pad.top + ph - floodH;
          const directY = floodY - directH;
          return (
            <g key={i}>
              {b.flood > 0 && (
                <rect x={x} y={floodY} width={barW} height={floodH} fill={FLOOD_COLOR} />
              )}
              {b.direct > 0 && (
                <rect x={x} y={directY} width={barW} height={directH} fill={DIRECT_COLOR} />
              )}
            </g>
          );
        })}
        {maxResp > 0 && (
          <polyline
            points={respPoints}
            fill="none"
            stroke={RESPONSE_COLOR}
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        )}
        {hb !== null && (
          <>
            <line
              x1={centerX(hov as number)}
              x2={centerX(hov as number)}
              y1={pad.top}
              y2={pad.top + ph}
              stroke="hsl(var(--muted-foreground))"
              strokeWidth={1}
              strokeDasharray="3,3"
            />
            <circle
              cx={centerX(hov as number)}
              cy={yOf(hb.responses)}
              r={3.5}
              fill={RESPONSE_COLOR}
              stroke="hsl(var(--background))"
              strokeWidth={1}
            />
          </>
        )}
        {series.map((_, i) => (
          <rect
            key={i}
            x={pad.left + i * slot}
            y={pad.top}
            width={slot}
            height={ph}
            fill="transparent"
            onMouseEnter={() => setHov(i)}
            onMouseLeave={() => setHov(null)}
          />
        ))}
      </svg>
      {hb !== null && (
        <ChartHoverTooltip
          xFrac={centerX(hov as number) / W}
          yFrac={(pad.top + 2) / H}
          title={fmtBucketTime(hb.bucket_ts * 1000, spanSeconds)}
          rows={[
            {
              key: 'flood',
              text: t('mesh_health_req_tooltip_flood', { count: hb.flood }),
              color: FLOOD_COLOR,
            },
            {
              key: 'direct',
              text: t('mesh_health_req_tooltip_direct', { count: hb.direct }),
              color: DIRECT_COLOR,
            },
            {
              key: 'responses',
              text: t('mesh_health_req_tooltip_responses', { count: hb.responses }),
              color: RESPONSE_COLOR,
            },
          ]}
        />
      )}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1 text-micro text-muted-foreground">
      <span className="inline-block h-2 w-2 rounded-sm" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
}

// ─── Main panel ───────────────────────────────────────────────────────────────

export function MeshRequestsPanel({ selectedWindow, refreshKey, onLoadingChange }: Props) {
  const t = useT();
  const [data, setData] = useState<RequestTrafficResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    onLoadingChange?.(loading);
  }, [loading, onLoadingChange]);

  useEffect(() => {
    const endTs = Math.floor(Date.now() / 1000);
    const startTs = endTs - selectedWindow.hours * 3600;
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch(`/packets/request-traffic?start_ts=${startTs}&end_ts=${endTs}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json() as Promise<RequestTrafficResponse>;
      })
      .then((d) => {
        if (cancelled) return;
        setData(d);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : t('mesh_health_error_failed_to_load'));
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedWindow, refreshKey, t]);

  // Auto-refresh: only for short windows, minimum 30s cadence.
  useEffect(() => {
    if (!selectedWindow.autoRefresh) return;
    return setVisibleInterval(() => {
      const endTs = Math.floor(Date.now() / 1000);
      const startTs = endTs - selectedWindow.hours * 3600;
      apiFetch(`/packets/request-traffic?start_ts=${startTs}&end_ts=${endTs}`)
        .then((r) => (r.ok ? (r.json() as Promise<RequestTrafficResponse>) : null))
        .then((d) => {
          if (d) setData(d);
        })
        .catch(() => {});
    }, 30_000);
  }, [selectedWindow]);

  const totals = data?.totals;
  const hasData = totals != null && (totals.requests > 0 || totals.responses > 0);

  const splitItems =
    totals != null
      ? [
          { label: t('mesh_health_col_flood'), count: totals.flood_requests, color: FLOOD_COLOR },
          {
            label: t('mesh_health_col_direct'),
            count: totals.direct_requests,
            color: DIRECT_COLOR,
          },
        ].filter((x) => x.count > 0)
      : [];

  const typeItems =
    totals != null
      ? [
          {
            label: t('mesh_health_req_type_standard'),
            count: totals.requests - totals.anon_requests,
            color: 'hsl(var(--primary))',
          },
          {
            label: t('mesh_health_req_type_anon'),
            count: totals.anon_requests,
            color: 'hsl(var(--muted-foreground))',
          },
        ].filter((x) => x.count > 0)
      : [];

  return (
    <>
      <p className="text-xs text-muted-foreground">{t('mesh_health_req_caption')}</p>

      {error && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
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

      {totals && (
        <div data-slot="stat-strip" className="grid grid-cols-2 gap-2 md:grid-cols-4">
          <StatTile
            label={t('mesh_health_req_stat_total')}
            value={totals.requests}
            sub={t('mesh_health_req_stat_total_sub')}
          />
          <StatTile label={t('mesh_health_req_stat_flood')} value={totals.flood_requests} />
          <StatTile label={t('mesh_health_req_stat_direct')} value={totals.direct_requests} />
          <StatTile label={t('mesh_health_req_stat_responses')} value={totals.responses} />
        </div>
      )}

      {hasData && (splitItems.length > 0 || typeItems.length > 0) && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {splitItems.length > 0 && (
            <div className="rounded border border-border bg-background p-2.5">
              <div className="mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {t('mesh_health_req_split_heading')}
              </div>
              <DistBars items={splitItems} />
            </div>
          )}
          {typeItems.length > 0 && (
            <div className="rounded border border-border bg-background p-2.5">
              <div className="mb-2 text-micro font-medium uppercase tracking-wide text-muted-foreground">
                {t('mesh_health_req_type_heading')}
              </div>
              <DistBars items={typeItems} />
            </div>
          )}
        </div>
      )}

      {hasData && data && data.series.some((b) => b.flood || b.direct || b.responses) && (
        <div className="rounded border border-border bg-background p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <div className="text-micro font-medium uppercase tracking-wide text-muted-foreground">
              {t('mesh_health_req_volume_heading')}
            </div>
            <div className="flex items-center gap-2">
              <LegendDot color={FLOOD_COLOR} label={t('mesh_health_col_flood')} />
              <LegendDot color={DIRECT_COLOR} label={t('mesh_health_col_direct')} />
              <LegendDot color={RESPONSE_COLOR} label={t('mesh_health_req_legend_responses')} />
            </div>
          </div>
          <ZoomableBinChart
            items={data.series}
            plotLeftPx={CHART_PAD.left}
            title={t('mesh_health_req_volume_heading')}
            timeOf={(b) => b.bucket_ts}
            marks={{
              graph: 'mesh-requests',
              subject: INSTALL,
              pads: CHART_PAD,
            }}
            legend={[
              { label: t('mesh_health_col_flood'), color: FLOOD_COLOR },
              { label: t('mesh_health_col_direct'), color: DIRECT_COLOR },
              { label: t('mesh_health_req_legend_responses'), color: RESPONSE_COLOR },
            ]}
          >
            {(s) => <VolumeChart series={s} />}
          </ZoomableBinChart>
        </div>
      )}

      {hasData && data && (
        <div className="rounded-lg border border-border bg-card overflow-hidden">
          <div className="border-b border-border px-3 py-2">
            <span className="text-sm font-semibold text-foreground">
              {t('mesh_health_req_pairs_heading')}
            </span>
            <p className="mt-0.5 text-micro text-muted-foreground">
              {t('mesh_health_req_pairs_note')}
            </p>
          </div>
          {data.pairs.length > 0 ? (
            <TableScroll>
              <Table className="w-full text-xs">
                <TableHeader>
                  <TableRow className="border-b border-border bg-background">
                    <TableHead className="px-2 py-1.5 text-left font-semibold text-muted-foreground">
                      {t('mesh_health_req_col_pair')}
                    </TableHead>
                    <TableHead className="px-2 py-1.5 text-right font-semibold text-muted-foreground">
                      {t('mesh_health_req_col_requests')}
                    </TableHead>
                    <TableHead className="px-2 py-1.5 text-right font-semibold text-muted-foreground hidden sm:table-cell">
                      {t('mesh_health_col_flood')}
                    </TableHead>
                    <TableHead className="px-2 py-1.5 text-right font-semibold text-muted-foreground hidden sm:table-cell">
                      {t('mesh_health_col_direct')}
                    </TableHead>
                    <TableHead className="px-2 py-1.5 text-right font-semibold text-muted-foreground">
                      {t('mesh_health_col_last_heard')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.pairs.map((p) => (
                    <TableRow
                      key={`${p.src_hash}-${p.dest_hash}`}
                      className="border-b border-border last:border-0 hover:bg-background transition-colors"
                    >
                      <TableCell className="px-2 py-1.5 font-mono text-tiny text-foreground">
                        {p.src_hash} → {p.dest_hash}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums text-foreground">
                        {p.requests}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums text-muted-foreground hidden sm:table-cell">
                        {p.flood}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums text-muted-foreground hidden sm:table-cell">
                        {p.direct}
                      </TableCell>
                      <TableCell className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                        {relTime(p.last_ts, t)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableScroll>
          ) : (
            <div className="px-4 py-5 text-center text-sm text-muted-foreground">
              {t('mesh_health_req_no_pairs')}
            </div>
          )}
        </div>
      )}

      {data && !hasData && !loading && (
        <div className="rounded-lg border border-border bg-card px-4 py-6 text-center text-sm text-muted-foreground">
          {t('mesh_health_req_empty', { window: selectedWindow.label })}
        </div>
      )}
    </>
  );
}
