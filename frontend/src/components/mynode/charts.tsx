/**
 * My Node chart primitives: the small SVG bar and line charts and the bin
 * helpers behind them. Used by the My Node dashboard cards.
 */
import { useState } from 'react';
import type { AirtimeSample, BatterySample, NoiseFloorSample, RawPacket } from '../../types';
import { formatDateTime } from '../../utils/dateTimeFormat';
import { mvToPercent } from '../../utils/batteryDisplay';
import type { TFn } from '../../i18n';
import { typeColor } from './packetTypeColors';

export const BIN_COUNT = 40;

// ─── Data types ─────────────────────────────────────────────────────────────

export interface Bin {
  time: number;
  packets: number;
  bytes: number;
  types: Record<string, number>;
  snrs: number[];
  rssis: number[];
}

function fmtTime(ms: number, windowSeconds: number): string {
  const d = new Date(ms);
  if (windowSeconds <= 3600) return formatDateTime(d, { hour: '2-digit', minute: '2-digit' });
  if (windowSeconds <= 7 * 24 * 3600)
    return formatDateTime(d, { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  return formatDateTime(d, { month: 'short', day: 'numeric' });
}

function hexBytes(hex: string): number {
  return Math.floor(hex.length / 2);
}
export function mean(arr: number[]): number | null {
  if (!arr.length) return null;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

/**
 * Plan [21] S4: the radio's polled noise floor (dBm, one sample a minute) laid
 * over the RSSI bins. Each bin gets the latest sample taken in or before it
 * (carry-forward), null until the first sample; bins are assumed to be evenly
 * spaced so a bin ends where the next one starts.
 */
export function noiseFloorPerBin(bins: Bin[], samples: NoiseFloorSample[]): (number | null)[] {
  if (!bins.length || !samples.length) return bins.map(() => null);
  const sorted = [...samples].sort((a, b) => a.timestamp - b.timestamp);
  const gapMs = bins.length > 1 ? bins[1].time - bins[0].time : 60_000;
  let j = 0;
  let last: number | null = null;
  return bins.map((b) => {
    const end = b.time + gapMs;
    while (j < sorted.length && sorted[j].timestamp * 1000 <= end) {
      last = sorted[j].noise_floor_dbm;
      j++;
    }
    return last;
  });
}

/**
 * Plan [21] S4: estimated noise floor per bin as mean RSSI minus mean SNR
 * (dBm), the same estimate the reference signal tester shades. Null when a
 * bin has no RSSI or no SNR reading.
 */
export function estimatedNoiseFloorPerBin(bins: Bin[]): (number | null)[] {
  return bins.map((b) => {
    const rssi = mean(b.rssis);
    const snr = mean(b.snrs);
    return rssi != null && snr != null ? rssi - snr : null;
  });
}

export function buildLiveBins(packets: RawPacket[], windowMs: number): Bin[] {
  const now = Date.now();
  const start = now - windowMs;
  const binMs = windowMs / BIN_COUNT;
  const bins: Bin[] = Array.from({ length: BIN_COUNT }, (_, i) => ({
    time: start + i * binMs,
    packets: 0,
    bytes: 0,
    types: {},
    snrs: [],
    rssis: [],
  }));
  for (const pkt of packets) {
    const ts = pkt.timestamp * 1000;
    if (ts < start || ts > now) continue;
    const idx = Math.min(Math.floor((ts - start) / binMs), BIN_COUNT - 1);
    const b = bins[idx];
    b.packets++;
    b.bytes += hexBytes(pkt.data);
    b.types[pkt.payload_type] = (b.types[pkt.payload_type] ?? 0) + 1;
    if (pkt.snr != null) b.snrs.push(pkt.snr);
    if (pkt.rssi != null) b.rssis.push(pkt.rssi);
  }
  return bins;
}

// ─── SVG chart constants ────────────────────────────────────────────────────

const CW = 300;
const CH = 70;
const PAD_L = 28;
const PAD_B = 16;
const INNER_W = CW - PAD_L;
const INNER_H = CH - PAD_B;

// ─── BarChart ──────────────────────────────────────────────────────────────

export function BarChart({
  bins,
  valueKey,
  color = 'hsl(var(--primary))',
  formatY,
  id,
  tooltipLabel,
  windowSeconds,
}: {
  bins: Bin[];
  valueKey: 'packets' | 'bytes';
  color?: string;
  formatY?: (v: number) => string;
  id: string;
  tooltipLabel?: string;
  windowSeconds: number;
}) {
  const [hov, setHov] = useState<number | null>(null);
  const values = bins.map((b) => b[valueKey]);
  const max = Math.max(...values, 1);
  const barW = (INNER_W / values.length) * 0.6;
  const gap = INNER_W / values.length;
  const yLabels = [0, Math.round(max / 2), max];
  const showIdx = [0, Math.floor(values.length / 2), values.length - 1];
  // Guard the hovered bar: after a zoom/pan the sliced `bins` shrinks while
  // `hov` (set on a prior hover) can still point past the new end, so read it
  // defensively instead of `values[hov]` / `bins[hov]` directly (which crashed
  // the page).
  const hovV = hov != null && hov < values.length ? values[hov] : null;
  const hovX = hov != null ? PAD_L + hov * gap + gap / 2 : 0;
  let tipX = hovX;
  let tipY = INNER_H - (hovV != null ? Math.max(0, (hovV / max) * INNER_H) : 0) - 16;
  if (tipX < PAD_L + 24) tipX = PAD_L + 24;
  if (tipX > CW - 24) tipX = CW - 24;
  if (tipY < 0) tipY = 2;

  return (
    <svg
      width="100%"
      className="mynode-chart"
      viewBox={`0 0 ${CW} ${CH}`}
      preserveAspectRatio="none"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.9" />
          <stop offset="100%" stopColor={color} stopOpacity="0.5" />
        </linearGradient>
        <linearGradient id={`${id}-h`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="1" />
          <stop offset="100%" stopColor={color} stopOpacity="0.7" />
        </linearGradient>
      </defs>
      {yLabels.map((v) => {
        const y = INNER_H - (v / max) * INNER_H;
        return (
          <g key={v}>
            <line
              x1={PAD_L}
              x2={CW}
              y1={y.toFixed(1)}
              y2={y.toFixed(1)}
              stroke="hsl(var(--border))"
              strokeWidth="0.5"
              strokeDasharray="2,2"
            />
            <text
              x={PAD_L - 3}
              y={y.toFixed(1)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize="8"
              fill="hsl(var(--muted-foreground))"
            >
              {formatY ? formatY(v) : v}
            </text>
          </g>
        );
      })}
      {values.map((v, i) => {
        const bH = Math.max(0, (v / max) * INNER_H);
        const x = PAD_L + i * gap + (gap - barW) / 2;
        return (
          <rect
            key={i}
            x={x.toFixed(1)}
            y={(INNER_H - bH).toFixed(1)}
            width={barW.toFixed(1)}
            height={bH.toFixed(1)}
            fill={hov === i ? `url(#${id}-h)` : `url(#${id})`}
            rx="1"
          />
        );
      })}
      <line
        x1={PAD_L}
        x2={CW}
        y1={INNER_H}
        y2={INNER_H}
        stroke="hsl(var(--border))"
        strokeWidth="0.5"
      />
      {showIdx.map((i) => (
        <text
          key={i}
          x={(PAD_L + i * gap + gap / 2).toFixed(1)}
          y={CH - 2}
          textAnchor={i === 0 ? 'start' : i === values.length - 1 ? 'end' : 'middle'}
          fontSize="7"
          fill="hsl(var(--muted-foreground))"
        >
          {fmtTime(bins[i].time, windowSeconds)}
        </text>
      ))}
      {hov !== null && hovV !== null && (
        <g transform={`translate(${tipX.toFixed(1)},${tipY.toFixed(1)})`}>
          <rect
            x="-28"
            y="-11"
            width="56"
            height="22"
            rx="2"
            fill="hsl(var(--popover))"
            stroke="hsl(var(--border))"
            strokeWidth="0.5"
            style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.3))' }}
          />
          <text
            textAnchor="middle"
            y="1"
            fontSize="8.5"
            fontWeight="600"
            fill="hsl(var(--popover-foreground))"
          >
            {formatY ? formatY(hovV) : String(hovV)}
          </text>
          <text textAnchor="middle" fontSize="6.5" fill="hsl(var(--muted-foreground))" dy="-12">
            {tooltipLabel ? `${tooltipLabel} · ` : ''}
            {fmtTime(bins[hov].time, windowSeconds)}
          </text>
        </g>
      )}
      {values.map((_, i) => (
        <rect
          key={i}
          x={(PAD_L + i * gap).toFixed(1)}
          y="0"
          width={gap.toFixed(1)}
          height={`${INNER_H}`}
          fill="transparent"
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
    </svg>
  );
}

// ─── LineChart ─────────────────────────────────────────────────────────────

export function LineChart({
  bins,
  valueKey,
  color = 'hsl(var(--primary))',
  formatY,
  id,
  tooltipLabel,
  windowSeconds,
  t,
  overlay,
  band,
}: {
  bins: Bin[];
  valueKey: 'snr' | 'rssi';
  color?: string;
  formatY?: (v: number) => string;
  id: string;
  tooltipLabel?: string;
  windowSeconds: number;
  t: TFn;
  /** Dashed reference series on the same axis, one value per bin (plan [21] S4). */
  overlay?: { values: (number | null)[]; label: string };
  /** Shaded region from the chart floor up to these values, one per bin (plan [21] S4). */
  band?: { values: (number | null)[]; label: string };
}) {
  const [hov, setHov] = useState<number | null>(null);
  const values = bins.map((b): number | null =>
    valueKey === 'snr' ? mean(b.snrs) : mean(b.rssis)
  );
  const nonNull = values.filter((v): v is number => v != null);
  const overlayValues = overlay?.values ?? [];
  const bandValues = band?.values ?? [];
  const extraNonNull = [...overlayValues, ...bandValues].filter((v): v is number => v != null);
  const gap = INNER_W / values.length;
  function xPos(i: number) {
    return PAD_L + i * gap + gap / 2;
  }

  if (nonNull.length < 2)
    return (
      <svg
        width="100%"
        className="mynode-chart"
        viewBox={`0 0 ${CW} ${CH}`}
        style={{ display: 'block' }}
      >
        <text
          x={(PAD_L + INNER_W / 2).toFixed(1)}
          y={(CH / 2).toFixed(1)}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="9"
          fill="hsl(var(--muted-foreground))"
        >
          {t('node_chart_no_data')}
        </text>
        {[0, Math.floor(values.length / 2), values.length - 1].map((i) => (
          <text
            key={i}
            x={xPos(i).toFixed(1)}
            y={CH - 2}
            textAnchor={i === 0 ? 'start' : i === values.length - 1 ? 'end' : 'middle'}
            fontSize="7"
            fill="hsl(var(--muted-foreground))"
          >
            {fmtTime(bins[i].time, windowSeconds)}
          </text>
        ))}
      </svg>
    );

  const yMin = Math.min(...nonNull, ...extraNonNull);
  const yMax = Math.max(...nonNull, ...extraNonNull);
  const range = yMax - yMin || 1;
  const yLabels = [yMin, (yMin + yMax) / 2, yMax].map(Math.round);
  function yPos(v: number) {
    return INNER_H - ((v - yMin) / range) * INNER_H;
  }

  let linePath = '';
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v == null) continue;
    linePath += `${i === 0 || values[i - 1] == null ? 'M' : 'L'}${xPos(i).toFixed(1)},${yPos(v).toFixed(1)}`;
  }
  let areaPath = '';
  let segStart: number | null = null;
  for (let i = 0; i <= values.length; i++) {
    const v = values[i] ?? null;
    if (v != null && segStart == null) segStart = i;
    if ((v == null || i === values.length) && segStart != null) {
      const end = i - 1;
      const pts = [];
      for (let j = segStart; j <= end; j++)
        pts.push(`${xPos(j).toFixed(1)},${yPos(values[j]!).toFixed(1)}`);
      areaPath += `M${xPos(segStart).toFixed(1)},${INNER_H} L${pts.join(' L')} L${xPos(end).toFixed(1)},${INNER_H} Z `;
      segStart = null;
    }
  }

  // Overlay: dashed line through the non-null overlay values (gaps break it).
  let overlayPath = '';
  for (let i = 0; i < overlayValues.length && i < values.length; i++) {
    const v = overlayValues[i];
    if (v == null) continue;
    overlayPath += `${i === 0 || overlayValues[i - 1] == null ? 'M' : 'L'}${xPos(i).toFixed(1)},${yPos(v).toFixed(1)}`;
  }
  // Band: shaded region from the chart floor up to the band value.
  let bandPath = '';
  let bandStart: number | null = null;
  for (let i = 0; i <= values.length; i++) {
    const v = i < bandValues.length ? (bandValues[i] ?? null) : null;
    if (v != null && bandStart == null) bandStart = i;
    if ((v == null || i === values.length) && bandStart != null) {
      const end = i - 1;
      const pts = [];
      for (let j = bandStart; j <= end; j++)
        pts.push(`${xPos(j).toFixed(1)},${yPos(bandValues[j]!).toFixed(1)}`);
      bandPath += `M${xPos(bandStart).toFixed(1)},${INNER_H} L${pts.join(' L')} L${xPos(end).toFixed(1)},${INNER_H} Z `;
      bandStart = null;
    }
  }

  let tipX = 0,
    tipY = 0;
  let tipVal: number | null = null;
  let tipExtra = '';
  if (hov !== null) {
    const parts: string[] = [];
    const ov = overlayValues[hov];
    if (overlay && ov != null) {
      const r = Math.round(ov);
      parts.push(`${overlay.label} ${formatY ? formatY(r) : r}`);
    }
    const bv = bandValues[hov];
    if (band && bv != null) {
      const r = Math.round(bv);
      parts.push(`${band.label} ${formatY ? formatY(r) : r}`);
    }
    tipExtra = parts.join(' · ');
    tipVal = values[hov] ?? null;
    tipX = xPos(hov);
    tipY = tipVal != null ? yPos(tipVal) - 20 : 10;
    if (tipX < PAD_L + 28) tipX = PAD_L + 28;
    if (tipX > CW - 28) tipX = CW - 28;
    if (tipY < 2) tipY = 2;
  }

  return (
    <svg
      width="100%"
      className="mynode-chart"
      viewBox={`0 0 ${CW} ${CH}`}
      preserveAspectRatio="none"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {yLabels.map((v, li) => {
        const y = yPos(v);
        return (
          <g key={li}>
            <line
              x1={PAD_L}
              x2={CW}
              y1={y.toFixed(1)}
              y2={y.toFixed(1)}
              stroke="hsl(var(--border))"
              strokeWidth="0.5"
              strokeDasharray="2,2"
            />
            <text
              x={PAD_L - 3}
              y={y.toFixed(1)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize="8"
              fill="hsl(var(--muted-foreground))"
            >
              {formatY ? formatY(v) : v}
            </text>
          </g>
        );
      })}
      {bandPath && (
        <path
          d={bandPath}
          data-testid={`${id}-band`}
          fill="hsl(var(--muted-foreground))"
          fillOpacity="0.18"
        />
      )}
      <path d={areaPath} fill={`url(#${id})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {overlayPath && (
        <path
          d={overlayPath}
          data-testid={`${id}-overlay`}
          fill="none"
          stroke="hsl(var(--muted-foreground))"
          strokeWidth="1"
          strokeDasharray="3,2"
          strokeLinejoin="round"
        />
      )}
      {hov !== null && tipVal != null && (
        <circle
          cx={xPos(hov).toFixed(1)}
          cy={yPos(tipVal).toFixed(1)}
          r="3"
          fill={color}
          stroke="hsl(var(--background))"
          strokeWidth="1.5"
        />
      )}
      {hov !== null && tipVal !== null && (
        <g transform={`translate(${tipX.toFixed(1)},${tipY.toFixed(1)})`}>
          <rect
            x={tipExtra ? '-40' : '-28'}
            y="-11"
            width={tipExtra ? '80' : '56'}
            height={tipExtra ? '31' : '22'}
            rx="2"
            fill="hsl(var(--popover))"
            stroke="hsl(var(--border))"
            strokeWidth="0.5"
            style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.3))' }}
          />
          <text
            textAnchor="middle"
            y="1"
            fontSize="8.5"
            fontWeight="600"
            fill="hsl(var(--popover-foreground))"
          >
            {formatY ? formatY(tipVal) : String(Math.round(tipVal))}
          </text>
          <text textAnchor="middle" fontSize="6.5" fill="hsl(var(--muted-foreground))" dy="-12">
            {tooltipLabel ? `${tooltipLabel} · ` : ''}
            {fmtTime(bins[hov].time, windowSeconds)}
          </text>
          {tipExtra && (
            <text
              textAnchor="middle"
              fontSize="6.5"
              fill="hsl(var(--muted-foreground))"
              dy="10"
              data-testid={`${id}-tooltip-extra`}
            >
              {tipExtra}
            </text>
          )}
        </g>
      )}
      <line
        x1={PAD_L}
        x2={CW}
        y1={INNER_H}
        y2={INNER_H}
        stroke="hsl(var(--border))"
        strokeWidth="0.5"
      />
      {[0, Math.floor(values.length / 2), values.length - 1].map((i) => (
        <text
          key={i}
          x={xPos(i).toFixed(1)}
          y={CH - 2}
          textAnchor={i === 0 ? 'start' : i === values.length - 1 ? 'end' : 'middle'}
          fontSize="7"
          fill="hsl(var(--muted-foreground))"
        >
          {fmtTime(bins[i].time, windowSeconds)}
        </text>
      ))}
      {values.map((_, i) => (
        <rect
          key={i}
          x={(PAD_L + i * gap).toFixed(1)}
          y="0"
          width={gap.toFixed(1)}
          height={`${INNER_H}`}
          fill="transparent"
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
    </svg>
  );
}

// ─── StackedBarChart ────────────────────────────────────────────────────────

export function StackedBarChart({
  bins,
  windowSeconds,
  t,
}: {
  bins: Bin[];
  windowSeconds: number;
  t: TFn;
}) {
  const [hov, setHov] = useState<number | null>(null);
  const allTypes = [...new Set(bins.flatMap((b) => Object.keys(b.types)))];
  const maxTotal = Math.max(...bins.map((b) => b.packets), 1);
  const gap = INNER_W / bins.length;
  const barW = gap * 0.6;
  const showIdx = [0, Math.floor(bins.length / 2), bins.length - 1];
  const hovBin = hov != null ? bins[hov] : null;
  const hovX = hov != null ? PAD_L + hov * gap + gap / 2 : 0;
  let tipX = hovX;
  const tipY = hovBin ? Math.max(4, INNER_H - (hovBin.packets / maxTotal) * INNER_H - 24) : 4;
  if (tipX < PAD_L + 36) tipX = PAD_L + 36;
  if (tipX > CW - 36) tipX = CW - 36;

  return (
    <svg
      width="100%"
      className="mynode-chart"
      viewBox={`0 0 ${CW} ${CH}`}
      preserveAspectRatio="none"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <line
        x1={PAD_L}
        x2={CW}
        y1={INNER_H}
        y2={INNER_H}
        stroke="hsl(var(--border))"
        strokeWidth="0.5"
      />
      <text
        x={PAD_L - 3}
        y={0}
        textAnchor="end"
        dominantBaseline="hanging"
        fontSize="8"
        fill="hsl(var(--muted-foreground))"
      >
        {maxTotal}
      </text>
      <text
        x={PAD_L - 3}
        y={INNER_H}
        textAnchor="end"
        dominantBaseline="auto"
        fontSize="8"
        fill="hsl(var(--muted-foreground))"
      >
        0
      </text>
      {bins.map((bin, i) => {
        const x = PAD_L + i * gap + (gap - barW) / 2;
        let yOff = INNER_H;
        return allTypes.map((pt) => {
          const count = bin.types[pt] ?? 0;
          if (!count) return null;
          const h = (count / maxTotal) * INNER_H;
          yOff -= h;
          return (
            <rect
              key={pt}
              x={x.toFixed(1)}
              y={yOff.toFixed(1)}
              width={barW.toFixed(1)}
              height={h.toFixed(1)}
              fill={typeColor(pt)}
              fillOpacity={hov === i ? 1 : 0.85}
              rx="0.5"
            />
          );
        });
      })}
      {showIdx.map((i) => (
        <text
          key={i}
          x={(PAD_L + i * gap + gap / 2).toFixed(1)}
          y={CH - 2}
          textAnchor={i === 0 ? 'start' : i === bins.length - 1 ? 'end' : 'middle'}
          fontSize="7"
          fill="hsl(var(--muted-foreground))"
        >
          {fmtTime(bins[i].time, windowSeconds)}
        </text>
      ))}
      {hovBin && hovBin.packets > 0 && (
        <g transform={`translate(${tipX.toFixed(1)},${tipY.toFixed(1)})`}>
          <rect
            x="-36"
            y="-2"
            width="72"
            height={`${10 + Object.keys(hovBin.types).length * 9}`}
            rx="2"
            fill="hsl(var(--popover))"
            stroke="hsl(var(--border))"
            strokeWidth="0.5"
            style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.3))' }}
          />
          <text
            textAnchor="middle"
            y="8"
            fontSize="8"
            fontWeight="600"
            fill="hsl(var(--popover-foreground))"
          >
            {t('node_pkts_time_suffix', {
              count: hovBin.packets,
              time: fmtTime(hovBin.time, windowSeconds),
            })}
          </text>
          {Object.entries(hovBin.types).map(([pt, c], ti) => (
            <text
              key={pt}
              textAnchor="middle"
              y={`${17 + ti * 9}`}
              fontSize="7"
              fill={typeColor(pt)}
            >
              {pt}: {c}
            </text>
          ))}
        </g>
      )}
      {bins.map((_, i) => (
        <rect
          key={i}
          x={(PAD_L + i * gap).toFixed(1)}
          y="0"
          width={gap.toFixed(1)}
          height={`${INNER_H}`}
          fill="transparent"
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
    </svg>
  );
}

// ─── AirtimeLineChart (TX/RX utilization %) ─────────────────────────────────

// niceCeilPct rounds a percentage up to a "nice" 1/2/5x10^k bound (min 1, cap
// 100), so a chart whose peak is e.g. 1.8% scales to a 0..2 axis instead of
// wasting the plot on the empty 2..100 range.
function niceCeilPct(v: number): number {
  if (!(v > 0)) return 1;
  if (v >= 100) return 100;
  const exp = Math.floor(Math.log10(v));
  const base = Math.pow(10, exp);
  const f = v / base;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10;
  return Math.min(100, nf * base);
}

// Receive errors per bin, shaped as BarChart bins so the RX error card reuses
// the packet-count bar chart (and its zoom frame). Bins whose counter was
// unknown (older firmware, OpenHop source) draw as 0.
export function rxErrorBins(samples: AirtimeSample[]): Bin[] {
  return samples.map((s) => ({
    time: s.timestamp * 1000,
    packets: s.rx_errors ?? 0,
    bytes: 0,
    types: {},
    snrs: [],
    rssis: [],
  }));
}

export function hasRxErrorData(samples: AirtimeSample[]): boolean {
  return samples.some((s) => s.rx_errors !== null && s.rx_errors !== undefined);
}

export function AirtimeLineChart({
  samples,
  windowSeconds,
  t,
}: {
  samples: AirtimeSample[];
  windowSeconds: number;
  t: TFn;
}) {
  const [hov, setHov] = useState<number | null>(null);
  if (samples.length < 2)
    return (
      <svg
        width="100%"
        className="mynode-chart"
        viewBox={`0 0 ${CW} ${CH}`}
        style={{ display: 'block' }}
      >
        <text
          x={(PAD_L + INNER_W / 2).toFixed(1)}
          y={(CH / 2).toFixed(1)}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="9"
          fill="hsl(var(--muted-foreground))"
        >
          {samples.length === 0 ? t('node_chart_no_data') : t('node_chart_need_more_samples')}
        </text>
      </svg>
    );

  const timestamps = samples.map((s) => s.timestamp * 1000);
  const tMin = timestamps[0];
  const tMax = timestamps[timestamps.length - 1];
  const tRange = tMax - tMin || 1;
  const yMin = 0;
  // Auto-scale to the visible peak so low utilization is readable, instead of
  // pinning the axis at a full 100%.
  const peakPct = samples.reduce((m, s) => Math.max(m, s.tx_pct ?? 0, s.rx_pct ?? 0), 0);
  const yMax = niceCeilPct(peakPct);

  const xPos = (i: number) => PAD_L + ((timestamps[i] - tMin) / tRange) * INNER_W;
  const yPos = (v: number) => INNER_H - ((v - yMin) / (yMax - yMin)) * INNER_H;

  const buildPath = (key: 'tx_pct' | 'rx_pct') => {
    let p = '';
    for (let i = 0; i < samples.length; i++) {
      p += `${i === 0 ? 'M' : 'L'}${xPos(i).toFixed(1)},${yPos(samples[i][key]).toFixed(1)}`;
    }
    return p;
  };

  const rxColor = 'hsl(var(--info))';
  const txColor = 'hsl(var(--destructive))';
  const yLabels = [0, yMax / 2, yMax];
  const fmtPct = (v: number) => (yMax >= 10 ? String(Math.round(v)) : String(Number(v.toFixed(2))));

  const hovZoneW = INNER_W / samples.length;
  // Guard the hovered sample: after a zoom/pan the sliced `samples` shrinks while
  // `hov` (set on a prior hover) can still point past the new end, so read it
  // defensively instead of `samples[hov]` directly (which crashed the page).
  const hs = hov !== null && hov < samples.length ? samples[hov] : null;
  let tipX = 0;
  let tipY = 0;
  if (hs !== null) {
    tipX = xPos(hov as number);
    tipY = Math.min(yPos(hs.rx_pct), yPos(hs.tx_pct)) - 20;
    if (tipX < PAD_L + 40) tipX = PAD_L + 40;
    if (tipX > CW - 40) tipX = CW - 40;
    if (tipY < 2) tipY = 2;
  }

  return (
    <svg
      width="100%"
      className="mynode-chart"
      viewBox={`0 0 ${CW} ${CH}`}
      preserveAspectRatio="none"
      style={{ display: 'block', overflow: 'visible' }}
    >
      {yLabels.map((v, li) => {
        const y = yPos(v);
        return (
          <g key={li}>
            <line
              x1={PAD_L}
              x2={CW}
              y1={y.toFixed(1)}
              y2={y.toFixed(1)}
              stroke="hsl(var(--border))"
              strokeWidth="0.5"
              strokeDasharray="2,2"
            />
            <text
              x={PAD_L - 3}
              y={y.toFixed(1)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize="8"
              fill="hsl(var(--muted-foreground))"
            >
              {fmtPct(v)}
            </text>
          </g>
        );
      })}
      <path
        d={buildPath('rx_pct')}
        fill="none"
        stroke={rxColor}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path
        d={buildPath('tx_pct')}
        fill="none"
        stroke={txColor}
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      {hs !== null && (
        <>
          <circle
            cx={xPos(hov as number).toFixed(1)}
            cy={yPos(hs.rx_pct).toFixed(1)}
            r="2.5"
            fill={rxColor}
            stroke="hsl(var(--background))"
            strokeWidth="1"
          />
          <circle
            cx={xPos(hov as number).toFixed(1)}
            cy={yPos(hs.tx_pct).toFixed(1)}
            r="2.5"
            fill={txColor}
            stroke="hsl(var(--background))"
            strokeWidth="1"
          />
          <g transform={`translate(${tipX.toFixed(1)},${tipY.toFixed(1)})`}>
            <rect
              x="-40"
              y="-11"
              width="80"
              height="22"
              rx="2"
              fill="hsl(var(--popover))"
              stroke="hsl(var(--border))"
              strokeWidth="0.5"
              style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.3))' }}
            />
            <text
              textAnchor="middle"
              y="1"
              fontSize="8.5"
              fontWeight="600"
              fill="hsl(var(--popover-foreground))"
            >
              {t('node_chart_airtime_stat', {
                rx: hs.rx_pct.toFixed(1),
                tx: hs.tx_pct.toFixed(1),
              })}
            </text>
            <text textAnchor="middle" fontSize="6.5" fill="hsl(var(--muted-foreground))" dy="-12">
              {fmtTime(timestamps[hov as number], windowSeconds)}
            </text>
          </g>
        </>
      )}
      <line
        x1={PAD_L}
        x2={CW}
        y1={INNER_H}
        y2={INNER_H}
        stroke="hsl(var(--border))"
        strokeWidth="0.5"
      />
      {[0, Math.floor(samples.length / 2), samples.length - 1].map((i) => (
        <text
          key={`x${i}`}
          x={xPos(i).toFixed(1)}
          y={CH - 2}
          textAnchor={i === 0 ? 'start' : i === samples.length - 1 ? 'end' : 'middle'}
          fontSize="7"
          fill="hsl(var(--muted-foreground))"
        >
          {fmtTime(timestamps[i], windowSeconds)}
        </text>
      ))}
      {samples.map((_, i) => (
        <rect
          key={i}
          x={(PAD_L + i * hovZoneW).toFixed(1)}
          y="0"
          width={hovZoneW.toFixed(1)}
          height={`${INNER_H}`}
          fill="transparent"
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
    </svg>
  );
}

// ─── NoiseFloorLineChart ────────────────────────────────────────────────────

export function NoiseFloorLineChart({
  samples,
  windowSeconds,
  t,
}: {
  samples: NoiseFloorSample[];
  windowSeconds: number;
  t: TFn;
}) {
  const [hov, setHov] = useState<number | null>(null);
  if (samples.length < 2)
    return (
      <svg
        width="100%"
        className="mynode-chart"
        viewBox={`0 0 ${CW} ${CH}`}
        style={{ display: 'block' }}
      >
        <text
          x={(PAD_L + INNER_W / 2).toFixed(1)}
          y={(CH / 2).toFixed(1)}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="9"
          fill="hsl(var(--muted-foreground))"
        >
          {samples.length === 0 ? t('node_chart_no_data') : t('node_chart_need_more_samples')}
        </text>
      </svg>
    );

  const values = samples.map((s) => s.noise_floor_dbm);
  const timestamps = samples.map((s) => s.timestamp * 1000);
  const yMin = Math.min(...values);
  const yMax = Math.max(...values);
  const range = yMax - yMin || 1;
  const tMin = timestamps[0];
  const tMax = timestamps[timestamps.length - 1];
  const tRange = tMax - tMin || 1;
  const color = '#8b5cf6';
  const id = 'noise-floor-grad';

  function xPos(i: number): number {
    return PAD_L + ((timestamps[i] - tMin) / tRange) * INNER_W;
  }
  function yPos(v: number): number {
    return INNER_H - ((v - yMin) / range) * INNER_H;
  }

  const yLabels = [yMin, Math.round((yMin + yMax) / 2), yMax];

  let linePath = '';
  let areaPath = `M${xPos(0).toFixed(1)},${INNER_H} `;
  for (let i = 0; i < samples.length; i++) {
    const x = xPos(i).toFixed(1);
    const y = yPos(values[i]).toFixed(1);
    linePath += `${i === 0 ? 'M' : 'L'}${x},${y}`;
    areaPath += `L${x},${y} `;
  }
  areaPath += `L${xPos(samples.length - 1).toFixed(1)},${INNER_H} Z`;

  const showIdx = [0, Math.floor(samples.length / 2), samples.length - 1];

  let tipX = 0,
    tipY = 0,
    tipVal: number | null = null;
  // Guard the hovered sample: after a zoom/pan the sliced `samples` shrinks
  // while `hov` (set on a prior hover) can still point past the new end, so
  // leave the tooltip off unless the index is still in range (a stale
  // `timestamps[hov]` fed `fmtTime` an invalid date, which crashed the page).
  if (hov !== null && hov < values.length) {
    tipVal = values[hov];
    tipX = xPos(hov);
    tipY = yPos(tipVal) - 20;
    if (tipX < PAD_L + 28) tipX = PAD_L + 28;
    if (tipX > CW - 28) tipX = CW - 28;
    if (tipY < 2) tipY = 2;
  }

  const hovZoneW = INNER_W / samples.length;

  return (
    <svg
      width="100%"
      className="mynode-chart"
      viewBox={`0 0 ${CW} ${CH}`}
      preserveAspectRatio="none"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
      </defs>
      {yLabels.map((v, li) => {
        const y = yPos(v);
        return (
          <g key={li}>
            <line
              x1={PAD_L}
              x2={CW}
              y1={y.toFixed(1)}
              y2={y.toFixed(1)}
              stroke="hsl(var(--border))"
              strokeWidth="0.5"
              strokeDasharray="2,2"
            />
            <text
              x={PAD_L - 3}
              y={y.toFixed(1)}
              textAnchor="end"
              dominantBaseline="middle"
              fontSize="8"
              fill="hsl(var(--muted-foreground))"
            >
              {v}
            </text>
          </g>
        );
      })}
      <path d={areaPath} fill={`url(#${id})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {hov !== null && tipVal != null && (
        <circle
          cx={xPos(hov).toFixed(1)}
          cy={yPos(tipVal).toFixed(1)}
          r="3"
          fill={color}
          stroke="hsl(var(--background))"
          strokeWidth="1.5"
        />
      )}
      {hov !== null && tipVal !== null && (
        <g transform={`translate(${tipX.toFixed(1)},${tipY.toFixed(1)})`}>
          <rect
            x="-28"
            y="-11"
            width="56"
            height="22"
            rx="2"
            fill="hsl(var(--popover))"
            stroke="hsl(var(--border))"
            strokeWidth="0.5"
            style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.3))' }}
          />
          <text
            textAnchor="middle"
            y="1"
            fontSize="8.5"
            fontWeight="600"
            fill="hsl(var(--popover-foreground))"
          >
            {t('node_value_dbm', { value: tipVal })}
          </text>
          <text textAnchor="middle" fontSize="6.5" fill="hsl(var(--muted-foreground))" dy="-12">
            {t('node_tooltip_time_suffix', {
              label: t('node_tooltip_noise_floor'),
              time: fmtTime(timestamps[hov], windowSeconds),
            })}
          </text>
        </g>
      )}
      <line
        x1={PAD_L}
        x2={CW}
        y1={INNER_H}
        y2={INNER_H}
        stroke="hsl(var(--border))"
        strokeWidth="0.5"
      />
      {showIdx.map((i) => (
        <text
          key={i}
          x={xPos(i).toFixed(1)}
          y={CH - 2}
          textAnchor={i === 0 ? 'start' : i === samples.length - 1 ? 'end' : 'middle'}
          fontSize="7"
          fill="hsl(var(--muted-foreground))"
        >
          {fmtTime(timestamps[i], windowSeconds)}
        </text>
      ))}
      {samples.map((_, i) => (
        <rect
          key={i}
          x={(PAD_L + i * hovZoneW).toFixed(1)}
          y="0"
          width={hovZoneW.toFixed(1)}
          height={`${INNER_H}`}
          fill="transparent"
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
    </svg>
  );
}

// ─── BatteryLineChart ───────────────────────────────────────────────────────

export function BatteryLineChart({
  samples,
  windowSeconds,
  t,
}: {
  samples: BatterySample[];
  windowSeconds: number;
  t: TFn;
}) {
  const [hov, setHov] = useState<number | null>(null);
  if (samples.length < 2)
    return (
      <svg
        width="100%"
        className="mynode-chart"
        viewBox={`0 0 ${CW} ${CH}`}
        style={{ display: 'block' }}
      >
        <text
          x={(PAD_L + INNER_W / 2).toFixed(1)}
          y={(CH / 2).toFixed(1)}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize="9"
          fill="hsl(var(--muted-foreground))"
        >
          {samples.length === 0 ? t('node_chart_no_data') : t('node_chart_need_more_samples')}
        </text>
      </svg>
    );

  const values = samples.map((s) => s.battery_mv);
  const timestamps = samples.map((s) => s.timestamp * 1000);
  const yMin = Math.min(...values);
  const yMax = Math.max(...values);
  const range = yMax - yMin || 1;
  const tMin = timestamps[0];
  const tMax = timestamps[timestamps.length - 1];
  const tRange = tMax - tMin || 1;
  const color = '#22c55e';
  const id = 'battery-grad';

  function xPos(i: number): number {
    return PAD_L + ((timestamps[i] - tMin) / tRange) * INNER_W;
  }
  function yPos(v: number): number {
    return INNER_H - ((v - yMin) / range) * INNER_H;
  }

  const yLabels = [yMin, Math.round((yMin + yMax) / 2), yMax];

  let linePath = '';
  let areaPath = `M${xPos(0).toFixed(1)},${INNER_H} `;
  for (let i = 0; i < samples.length; i++) {
    const x = xPos(i).toFixed(1);
    const y = yPos(values[i]).toFixed(1);
    linePath += `${i === 0 ? 'M' : 'L'}${x},${y}`;
    areaPath += `L${x},${y} `;
  }
  areaPath += `L${xPos(samples.length - 1).toFixed(1)},${INNER_H} Z`;

  const showIdx = [0, Math.floor(samples.length / 2), samples.length - 1];

  let tipX = 0,
    tipY = 0,
    tipVal: number | null = null;
  // Guard the hovered sample: after a zoom/pan the sliced `samples` shrinks
  // while `hov` (set on a prior hover) can still point past the new end, so
  // leave the tooltip off unless the index is still in range (a stale
  // `timestamps[hov]` fed `fmtTime` an invalid date, which crashed the page).
  if (hov !== null && hov < values.length) {
    tipVal = values[hov];
    tipX = xPos(hov);
    tipY = yPos(tipVal) - 20;
    if (tipX < PAD_L + 28) tipX = PAD_L + 28;
    if (tipX > CW - 28) tipX = CW - 28;
    if (tipY < 2) tipY = 2;
  }

  const hovZoneW = INNER_W / samples.length;

  return (
    <svg
      width="100%"
      className="mynode-chart"
      viewBox={`0 0 ${CW} ${CH}`}
      preserveAspectRatio="none"
      style={{ display: 'block', overflow: 'visible' }}
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </linearGradient>
        <clipPath id="battery-clip">
          <rect x={PAD_L} y="0" width={INNER_W} height={INNER_H} />
        </clipPath>
      </defs>

      {/* Y-axis labels */}
      {yLabels.map((v, i) => (
        <text
          key={i}
          x={PAD_L - 3}
          y={yPos(v).toFixed(1)}
          textAnchor="end"
          dominantBaseline="middle"
          fontSize="7"
          fill="hsl(var(--muted-foreground))"
        >
          {t('node_value_v_compact', { value: (v / 1000).toFixed(2) })}
        </text>
      ))}

      {/* Grid lines */}
      {yLabels.map((v, i) => (
        <line
          key={i}
          x1={PAD_L}
          x2={CW}
          y1={yPos(v).toFixed(1)}
          y2={yPos(v).toFixed(1)}
          stroke="hsl(var(--border))"
          strokeWidth="0.5"
          strokeDasharray="2 2"
        />
      ))}

      {/* Area fill */}
      <path d={areaPath} fill={`url(#${id})`} clipPath="url(#battery-clip)" />

      {/* Line */}
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        clipPath="url(#battery-clip)"
      />

      {/* Hover dot */}
      {hov !== null && tipVal !== null && (
        <circle
          cx={xPos(hov).toFixed(1)}
          cy={yPos(tipVal).toFixed(1)}
          r="3"
          fill={color}
          stroke="hsl(var(--popover))"
          strokeWidth="1.5"
        />
      )}

      {hov !== null && tipVal !== null && (
        <g transform={`translate(${tipX.toFixed(1)},${tipY.toFixed(1)})`}>
          <rect
            x="-30"
            y="-11"
            width="60"
            height="22"
            rx="2"
            fill="hsl(var(--popover))"
            stroke="hsl(var(--border))"
            strokeWidth="0.5"
            style={{ filter: 'drop-shadow(0 1px 3px rgba(0,0,0,0.3))' }}
          />
          <text
            textAnchor="middle"
            y="1"
            fontSize="8.5"
            fontWeight="600"
            fill="hsl(var(--popover-foreground))"
          >
            {t('node_battery_voltage_percent', {
              voltage: (tipVal / 1000).toFixed(2),
              percent: mvToPercent(tipVal),
            })}
          </text>
          <text textAnchor="middle" fontSize="6.5" fill="hsl(var(--muted-foreground))" dy="-12">
            {t('node_tooltip_time_suffix', {
              label: t('node_tooltip_battery'),
              time: fmtTime(timestamps[hov], windowSeconds),
            })}
          </text>
        </g>
      )}
      <line
        x1={PAD_L}
        x2={CW}
        y1={INNER_H}
        y2={INNER_H}
        stroke="hsl(var(--border))"
        strokeWidth="0.5"
      />
      {showIdx.map((i) => (
        <text
          key={i}
          x={xPos(i).toFixed(1)}
          y={CH - 2}
          textAnchor={i === 0 ? 'start' : i === samples.length - 1 ? 'end' : 'middle'}
          fontSize="7"
          fill="hsl(var(--muted-foreground))"
        >
          {fmtTime(timestamps[i], windowSeconds)}
        </text>
      ))}
      {samples.map((_, i) => (
        <rect
          key={i}
          x={(PAD_L + i * hovZoneW).toFixed(1)}
          y="0"
          width={hovZoneW.toFixed(1)}
          height={`${INNER_H}`}
          fill="transparent"
          onMouseEnter={() => setHov(i)}
          onMouseLeave={() => setHov(null)}
        />
      ))}
    </svg>
  );
}

// ─── Sub-components ────────────────────────────────────────────────────────

/** Unix seconds of a bin / sample, for the chart share clock. */
export const binTime = (b: Bin) => b.time / 1000;
export const sampleTime = (s: { timestamp: number }) => s.timestamp;

/** Left gutter of the bin charts as a fraction of their width, to anchor the zoom cursor. */
export const binPlotLeftFrac = PAD_L / CW;
